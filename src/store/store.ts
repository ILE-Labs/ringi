// A group's folder, opened: all that's in it, and the way to add to it.

import { join } from "node:path";

import { DISK, type Disk } from "./disk.ts";
import * as folders from "./folder.ts";
import { flushAllNames, folderOf, groupsAt, lookAtFolder } from "./folder.ts";
import { keyOf, newKey } from "./key.ts";
import { LineFile, fits, type Damage } from "./lines.ts";
import type { Unlock } from "./lock.ts";
import { asKept, lineOf, readNote, type Json, type Note } from "./notes.ts";
import { Stop, cannot, type Cannot } from "./reasons.ts";
import { together } from "./together.ts";

export interface Item {
  /** The same that the reader gives for the text. */
  readonly id: string;
  /** The text as it came: one line, not empty, 40,960 bytes at most. */
  readonly text: string;
}

/** Gives the id of an item's text. For what isn't an item, or isn't any more what it was, it gives null or throws. */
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
  /**
   * What wasn't in order at the start. Bad lines stay where they are, so they're told at every start, always with the
   * same numbers. A caller that shows them to a person saves that in a note, and next time shows only what's new.
   */
  readonly damage: readonly Damage[];
  /**
   * Saves items, and notes that belong to them.
   *
   * "saved": all of it is on the disk, and nothing is left there of what had failed before. An item that's there already
   * isn't written again. "can't": nothing of it is known here. But if everything ends before the next "saved", the next
   * start may find some of it.
   *
   * These are two files, and no disk writes two at the same moment. So the notes go first, and the items are written
   * once the notes are on the disk. When everything ends in between, the next start finds a note without its item, but
   * never a new item without its notes. So let a note hold its item's id: if `items` doesn't have that one, what the
   * note says was never finished. And let its name be its own: it takes the place of the older note with that name.
   */
  readonly add: (items: readonly Item[], notes?: readonly Note[]) => Promise<Saved | Cannot>;
  /** Saves notes alone. The newest of a name counts, and null takes a note away. */
  readonly note: (notes: readonly Note[]) => Promise<Saved | Cannot>;
  /** The message key's 32 bytes. This is a function, so that nothing that prints a store prints the key. */
  readonly key: () => Uint8Array;
  /** Waits for what's being written, and then lets the next program in. */
  readonly close: () => Promise<void>;
}

/** The groups that have something below a folder, by their ids. */
export interface Found {
  readonly outcome: "found";
  readonly groups: readonly string[];
}

export interface Options {
  /** For `openStore`: makes the folder if there's none. Otherwise it's said: a new one would hide that all is gone. */
  readonly create?: boolean;
  /** For tests, which bring their own. */
  readonly disk?: Disk;
}

const SAVED: Saved = Object.freeze({ outcome: "saved" });

/** From this size on, the notes are written anew at a start if three quarters of their file don't count any more. */
const MANY_BYTES = 256 * 1024;

function idOrNull(text: string, idOf: Reader): string | null {
  try {
    return idOf(text);
  } catch {
    // One strange line mustn't keep all the others from being read.
    return null;
  }
}

async function readItems(disk: Disk, folder: string, idOf: Reader) {
  // As strings the largest items could take twice the room, two bytes for each character.
  const texts = new Map<string, Buffer>();
  const file = new LineFile(disk, join(folder, "items"), "items");
  const damage = await file.readBack((text) => {
    const id = idOrNull(text, idOf);
    if (id === null || texts.has(id)) return false;
    texts.set(id, Buffer.from(text));
    return true;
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
  const add = async (all: readonly Item[]): Promise<void> => {
    const fresh = new Map<string, string>();
    for (const { id, text } of all) if (!texts.has(id) && !fresh.has(id)) fresh.set(id, text);
    if (fresh.size > 0) await file.append([...fresh.values()]);
    for (const [id, text] of fresh) texts.set(id, Buffer.from(text));
  };
  return { items, damage, add, clean: () => file.clean() };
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
  /** Adds notes, then does what comes after them. If that fails, they don't count either. */
  const add = async (all: readonly Note[], next: () => Promise<void>): Promise<void> => {
    const newest = new Map(all.map((note) => [note.name, note]));
    const changed = [...newest.values()].filter(({ name, value }) => !isSame(value, notes.get(name) ?? null));
    if (changed.length === 0) return next();
    const size = file.size;
    await file.append(changed.map(lineOf));
    try {
      await next();
    } catch (error) {
      file.takeBack(size);
      throw error;
    }
    changed.forEach(keep);
  };
  return { notes, damage, add, clean: () => file.clean() };
}

/**
 * Opens the folder of one group below `data`, for this program alone, and reads back everything that's in it: `idOf`
 * gets each item's line once, in order. It never throws: there's a store, or the reason why there's none.
 */
export const openStore = (
  data: string,
  group: string,
  idOf: Reader,
  { create = false, disk = DISK }: Options = {},
): Promise<Store | Cannot> => open(disk, data, group, idOf, create ? newKey() : null);

/**
 * Makes the folder of a group that's new to everybody. The group is named by the id of its first item, and nobody can
 * sign that one without a key. So the key is made before the folder: `first` gets it, and gives the item. If `first`
 * throws, this throws the same: it's the caller's own failure and none of the disk, and nothing was made yet.
 *
 * If the program ends in the middle, or the item can't be saved, the next start may find a group with a key and without
 * items. Nobody knows of it.
 */
export async function createStore(
  data: string,
  idOf: Reader,
  first: (key: Uint8Array) => Item,
  { disk = DISK }: Options = {},
): Promise<Store | Cannot> {
  const key = newKey();
  const item = first(new Uint8Array(key));
  const store = await open(disk, data, item.id, idOf, key);
  if (store.outcome === "can't") return store;
  const answer = await store.add([item]);
  if (answer.outcome === "saved") return store;
  await store.close();
  return answer;
}

async function open(
  disk: Disk,
  data: string,
  group: string,
  idOf: Reader,
  fresh: Buffer | null,
): Promise<Store | Cannot> {
  let unlock: Unlock | null = null;
  try {
    const folder = folderOf(data, group);
    if (fresh !== null) await disk.mkdir(folder);
    unlock = await disk.lock(folder, await lookAtFolder(disk, folder));
    if (unlock === null) throw new Stop("folder.in-use");
    const key = await keyOf(disk, folder, fresh);
    const items = await readItems(disk, folder, idOf);
    const notes = await readNotes(disk, folder);
    await flushAllNames(disk, folder);
    return storeOf(key, items, notes, unlock);
  } catch (error) {
    await unlock?.();
    return cannot(error);
  }
}

function storeOf(
  key: Buffer,
  ofItems: Awaited<ReturnType<typeof readItems>>,
  ofNotes: Awaited<ReturnType<typeof readNotes>>,
  unlock: Unlock,
): Store {
  /**
   * What a failed saving has left goes away: first the items, and their notes only when those are gone from the disk.
   * Until both are done nothing is saved, not even what changes nothing: a power cut could still bring it all back.
   */
  const clean = async (): Promise<void> => {
    await ofItems.clean();
    await ofNotes.clean();
  };
  const save = together(async (all: readonly { items: readonly Item[]; notes: readonly Note[] }[]) => {
    await clean();
    try {
      await ofNotes.add(
        all.flatMap(({ notes }) => notes),
        () => ofItems.add(all.flatMap(({ items }) => items)),
      );
    } catch (error) {
      // At once, so that little is left if everything ends now. If it can't be done, the next saving begins with it.
      await clean().catch(() => {});
      throw error;
    }
  });
  let closing: Promise<void> | null = null;
  const add: Store["add"] = async (items, some = []) => {
    try {
      if (closing !== null) throw new Stop("store.closed");
      if (!items.every(({ text }) => fits(text))) throw new Stop("line.unfit", { file: "items" });
      const notes = some.map(asKept);
      if (!notes.every((note) => note !== null)) throw new Stop("line.unfit", { file: "notes" });
      await save({ items, notes });
      return SAVED;
    } catch (error) {
      return cannot(error);
    }
  };
  return Object.freeze({
    outcome: "opened",
    items: ofItems.items,
    notes: ofNotes.notes,
    damage: Object.freeze([ofItems.damage, ofNotes.damage].filter((each) => each !== null)),
    add,
    note: (notes: readonly Note[]) => add([], notes),
    key: () => new Uint8Array(key),
    close: () => (closing ??= save({ items: [], notes: [] }).then(unlock, unlock)),
  });
}

/** Puts a group's folder aside under another name, so that a new one with a new key can begin. Its store has to be closed. */
export async function putAside(data: string, group: string, { disk = DISK }: Options = {}): Promise<Cannot | null> {
  try {
    await folders.putAside(disk, data, group);
    return null;
  } catch (error) {
    return cannot(error);
  }
}

/** Finds the groups that this computer has. It doesn't open them: `openStore` tells what's wrong with one. */
export async function findGroups(data: string, { disk = DISK }: Options = {}): Promise<Found | Cannot> {
  try {
    return Object.freeze({ outcome: "found", groups: Object.freeze(await groupsAt(disk, data)) });
  } catch (error) {
    return cannot(error);
  }
}
