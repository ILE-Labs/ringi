// A group's folder, opened: all that's in it, and the two ways to add to it.

import { join, resolve } from "node:path";

import { DISK, type Disk } from "./disk.ts";
import { flushAllNames, lookAtFolder } from "./folder.ts";
import { keyOf } from "./key.ts";
import { LineFile, fits, type Damage } from "./lines.ts";
import type { Unlock } from "./lock.ts";
import { lineOf, readNote, type Json, type Note } from "./notes.ts";
import { Stop, cannot, type Cannot } from "./reasons.ts";
import { together } from "./together.ts";

export interface Item {
  readonly id: string;
  /** The text as it came: one line, not empty, 40,960 bytes at most. */
  readonly text: string;
}

/** Gives the id of an item's text, or null if this isn't an item, or isn't any more what it was. */
export type Reader = (text: string) => string | null;

/** The items' texts by their ids, in the order in which they were written. A `Map` is one as well. */
export interface Items extends Iterable<readonly [string, string]> {
  readonly size: number;
  has(id: string): boolean;
  get(id: string): string | undefined;
  keys(): Iterable<string>;
}

export interface Saved {
  readonly outcome: "saved";
}

export interface Store {
  readonly outcome: "opened";
  /** Everything that's on the disk now. */
  readonly items: Items;
  /** The newest note of each name. */
  readonly notes: ReadonlyMap<string, Json>;
  /** What wasn't in order at the start. */
  readonly damage: readonly Damage[];
  /**
   * "saved": all of them are on the disk. An item that's there already isn't written again. "can't": none of them is
   * known here, but if the program ends now, some may be found at the next start.
   */
  readonly add: (items: readonly Item[]) => Promise<Saved | Cannot>;
  /** The same for notes. The newest of a name counts, and null takes a note away. */
  readonly note: (notes: readonly Note[]) => Promise<Saved | Cannot>;
  /** The message key's 32 bytes. This is a function, so that nothing that prints a store prints the key. */
  readonly key: () => Uint8Array;
  /** Waits for what's being written, and then lets the next program in. */
  readonly close: () => Promise<void>;
}

export interface Options {
  /** Makes the folder if there's none. Without this it's said: a new one would hide that everything is gone. */
  readonly create?: boolean;
  /** For tests, which bring their own. */
  readonly disk?: Disk;
}

const SAVED: Saved = Object.freeze({ outcome: "saved" });

/** From this size on, the notes are written anew at a start if three quarters of their file don't count any more. */
const MANY_BYTES = 256 * 1024;

async function readItems(disk: Disk, folder: string, idOf: Reader) {
  // As strings the largest items could take twice the room, two bytes for each character.
  const texts = new Map<string, Buffer>();
  const file = new LineFile(disk, join(folder, "items"), "items");
  const damage = await file.readBack((text) => {
    const id = idOf(text);
    if (id === null || texts.has(id)) return false;
    texts.set(id, Buffer.from(text));
    return true;
  });
  const add = together(async (all: readonly Item[]) => {
    const fresh = new Map<string, string>();
    for (const { id, text } of all) if (!texts.has(id) && !fresh.has(id)) fresh.set(id, text);
    if (fresh.size > 0) await file.append([...fresh.values()]);
    for (const [id, text] of fresh) texts.set(id, Buffer.from(text));
  });
  const items: Items = {
    get size() {
      return texts.size;
    },
    has: (id) => texts.has(id),
    get: (id) => texts.get(id)?.toString(),
    keys: () => texts.keys(),
    *[Symbol.iterator]() {
      for (const [id, text] of texts) yield [id, text.toString()];
    },
  };
  return { items, damage, add };
}

const isSame = (a: Json, b: Json): boolean => JSON.stringify(a) === JSON.stringify(b);

async function readNotes(disk: Disk, folder: string) {
  const notes = new Map<string, Json>();
  const keep = ({ name, value }: Note) => (value === null ? notes.delete(name) : notes.set(name, value));
  const file = new LineFile(disk, join(folder, "notes"), "notes");
  const damage = await file.readBack((text) => {
    const note = readNote(text);
    if (note !== null) keep(note);
    return note !== null;
  });
  // Bad lines stay where they are, and so does all the rest then.
  if (file.size > MANY_BYTES && damage === null) {
    const lines = [...notes].map(([name, value]) => lineOf({ name, value }));
    if (4 * Buffer.byteLength(lines.join("\n")) < file.size) await file.rewrite(lines);
  }
  const add = together(async (all: readonly Note[]) => {
    const newest = new Map(all.map((note) => [note.name, note]));
    const changed = [...newest.values()].filter(({ name, value }) => !isSame(value, notes.get(name) ?? null));
    if (changed.length > 0) await file.append(changed.map(lineOf));
    changed.forEach(keep);
  });
  return { notes, damage, add };
}

/**
 * Opens a group's folder for this program alone, and reads back everything that's in it: `idOf` gets each item's line
 * once, in order. It never throws: there's a store, or the reason why there's none.
 */
export async function openStore(folder: string, idOf: Reader, options: Options = {}): Promise<Store | Cannot> {
  const { create = false, disk = DISK } = options;
  const path = resolve(folder);
  let unlock: Unlock | null = null;
  try {
    if (create) await disk.mkdir(path);
    unlock = await disk.lock(path, await lookAtFolder(disk, path));
    if (unlock === null) throw new Stop("folder.in-use");
    const key = await keyOf(disk, path, create);
    const items = await readItems(disk, path, idOf);
    const notes = await readNotes(disk, path);
    await flushAllNames(disk, path);
    return storeOf(key, items, notes, unlock);
  } catch (error) {
    await unlock?.();
    return cannot(error);
  }
}

function storeOf(
  key: Buffer,
  { items, damage, add }: Awaited<ReturnType<typeof readItems>>,
  { notes, ...ofNotes }: Awaited<ReturnType<typeof readNotes>>,
  unlock: Unlock,
): Store {
  let closing: Promise<void> | null = null;
  const answer = async (work: () => Promise<void>): Promise<Saved | Cannot> => {
    try {
      if (closing !== null) throw new Stop("store.closed");
      await work();
      return SAVED;
    } catch (error) {
      return cannot(error);
    }
  };
  const store: Store = {
    outcome: "opened",
    items,
    notes,
    damage: Object.freeze([damage, ofNotes.damage].filter((each) => each !== null)),
    add: (some) =>
      answer(async () => {
        if (!some.every(({ text }) => fits(text))) throw new Stop("line.unfit", "items");
        await add(some);
      }),
    note: (some) =>
      answer(async () => {
        // What's kept is what the next start will read.
        const read = some.map((note) => {
          const line = lineOf(note);
          return fits(line) ? readNote(line) : null;
        });
        if (!read.every((note) => note !== null)) throw new Stop("line.unfit", "notes");
        await ofNotes.add(read);
      }),
    key: () => new Uint8Array(key),
    close: () => (closing ??= Promise.allSettled([add([]), ofNotes.add([])]).then(unlock)),
  };
  return Object.freeze(store);
}
