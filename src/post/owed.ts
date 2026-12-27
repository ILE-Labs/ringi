// Who has which item, and who still has to get it from here. Every item of mine goes to every other key that counts, and
// whoever lacks another one gets it when they ask. What a relay gave back is noted before it's shown: so whatever was
// shown as sent stays so, also after a power cut.

import { Later, type Clock } from "./clock.ts";
import { AS_LONG_AS, ASK, LACKING, MOST_AT_ONCE, NEWCOMER, NOTE_PROGRESS, doubled } from "./limits.ts";
import type { Notebook } from "./notebook.ts";
import type { Item, Json } from "./outside.ts";
import { NO_HURRY, REPAIR, URGENT, type Errand, type Sending } from "./send.ts";

/** What this part works with. */
export interface Around {
  readonly me: string;
  /** The relays' addresses, in the order in which `sending` has them. */
  readonly relays: readonly string[];
  readonly sending: Sending;
  readonly notebook: Notebook;
  readonly clock: Clock;
  /** What the outside world has as the time now, in seconds, if it's known. */
  readonly time: () => number | undefined;
  /** Every item that's on the disk, in the order in which they were written. */
  readonly items: ReadonlyMap<string, Item>;
  readonly text: (id: string) => string | undefined;
  /** What `shown` says is different now. */
  readonly changed: () => void;
}

export interface Shown {
  /** The keys for which at least one relay has given the item back. */
  readonly sent: readonly string[];
  /** The keys whose Ringis have shown that they hold it. */
  readonly has: readonly string[];
}

/** All the items that there were when somebody was let in, on their way to that key. */
interface Everything {
  /** Their ids, each with its place among them: the order in which they were written never changes. */
  readonly places: ReadonlyMap<string, number>;
  readonly until: number;
  /** By relay: a bit for each place, set once the item is there. */
  readonly there: readonly Buffer[];
}

const isSet = (bits: Buffer, place: number): boolean => ((bits[place >> 3]! >> (place & 7)) & 1) === 1;
const set = (bits: Buffer, place: number): void => void (bits[place >> 3]! |= 1 << (place & 7));

/** An item that a key lacked, and that went there. */
interface Repair {
  readonly times: number;
  readonly notBefore: number;
  /** The relay that gave it back. If the key asks once more, it goes over another one. */
  by: number | undefined;
}

/** What a key lacked. */
interface Lacking {
  /** By item. */
  readonly repairs: Map<string, Repair>;
  /** The items that no relay has given back yet. */
  readonly open: Set<string>;
}

const nameOf = (id: string, key: string): string => `${id} ${key}`;
const repairOf = (id: string, key: string): string => `repair ${id} ${key}`;
const fieldsOf = (value: Json): readonly (readonly [string, Json])[] =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? Object.entries(value) : [];
const textsOf = (value: Json): readonly string[] =>
  Array.isArray(value) ? value.filter((each: Json) => typeof each === "string") : [];

export class Owed {
  readonly #around: Around;
  readonly #later: Later;
  #readers: ReadonlySet<string> = new Set();
  /** By item: each relay, and the keys for which it gave the item back. */
  readonly #back = new Map<string, Map<string, Set<string>>>();
  /** By item: the keys for which that's noted. */
  readonly #sent = new Map<string, readonly string[]>();
  /** By key: the items that it has shown it holds. */
  readonly #has = new Map<string, Set<string>>();
  readonly #everything = new Map<string, Everything | "sent">();
  /** Whose progress will be noted soon, and how to call that off. */
  readonly #toNote = new Map<string, () => void>();
  readonly #lacking = new Map<string, Lacking>();

  constructor(around: Around) {
    this.#around = around;
    this.#later = new Later(around.clock);
  }

  /** What was noted before, and what's still owed after that. */
  start(readers: readonly string[]): void {
    const { items, notebook, me } = this.#around;
    for (const { id, key } of items.values()) {
      if (key !== me) continue;
      const back = new Map(fieldsOf(notebook.read(`back ${id}`)).map(([relay, keys]) => [relay, new Set(textsOf(keys))]));
      if (back.size > 0) this.#back.set(id, back);
      this.#sent.set(id, this.#keysOf(back));
      for (const each of textsOf(notebook.read(`has ${id}`))) this.#hasOf(each).add(id);
    }
    this.#readers = new Set(readers);
    for (const key of readers) this.#goOnAfterStart(key);
    this.#around.sending.add(readers.flatMap((key) => this.#mineFor(key)));
  }

  stop(): void {
    for (const key of this.#toNote.keys()) this.#noteAll(key);
    this.#later.clear();
  }

  shown(id: string): Shown {
    return { sent: this.#sent.get(id) ?? [], has: [...this.#has].flatMap(([key, ids]) => (ids.has(id) ? [key] : [])) };
  }

  #hasOf(key: string): Set<string> {
    const has = this.#has.get(key) ?? new Set();
    this.#has.set(key, has);
    return has;
  }

  #keysOf(back: ReadonlyMap<string, ReadonlySet<string>>): readonly string[] {
    return [...new Set([...back.values()].flatMap((keys) => [...keys]))];
  }

  #isBack(id: string, relay: string, key: string): boolean {
    return this.#back.get(id)?.get(relay)?.has(key) ?? false;
  }

  // What's owed

  /** An item of mine that has just been written, for everybody who counts. */
  send(item: Item): void {
    this.#around.sending.add([...this.#readers].flatMap((key) => this.#errand(item, key) ?? []));
  }

  /** The keys that count now have changed, maybe. */
  counts(readers: readonly string[]): void {
    const { sending } = this.#around;
    const before = this.#readers;
    this.#readers = new Set(readers);
    for (const key of before) {
      if (this.#readers.has(key)) continue;
      sending.dropAll(key);
      this.#lacking.delete(key);
      if (this.#everything.delete(key)) this.#noteAll(key);
    }
    // Whoever let them in sends them everything, and soon they say themselves what they have.
    for (const key of readers) {
      if (!before.has(key)) this.#later.after(NEWCOMER, () => this.#readers.has(key) && sending.add(this.#mineFor(key)));
    }
  }

  #mineFor(key: string): readonly Errand[] {
    const mine = [...this.#around.items.values()].filter((item) => item.key === this.#around.me);
    return mine.flatMap((item) => this.#errand(item, key) ?? []);
  }

  /** An item on its way to a key, unless it's there. */
  #errand(item: Item, key: string, all?: Everything): Errand | undefined {
    const { relays, time, text } = this.#around;
    const { id } = item;
    if (this.#hasOf(key).has(id)) return undefined;
    const place = all?.places.get(id);
    const isThere = (relay: string, i: number) =>
      this.#isBack(id, relay, key) || (place !== undefined && isSet(all!.there[i]!, place));
    const there = relays.flatMap((relay, i) => (isThere(relay, i) ? [i] : []));
    const now = time() ?? 0;
    const until = all?.until ?? item.time / 1000 + AS_LONG_AS;
    if (there.length === relays.length || (there.length > 0 && until < now)) return undefined;
    const isNew = item.time / 1000 + AS_LONG_AS >= now && all === undefined;
    return {
      name: nameOf(id, key),
      reader: key,
      text: () => text(id),
      rank: isNew ? URGENT : NO_HURRY,
      isOnce: false,
      until,
      there,
      back: (relay) => this.#cameBack(item, key, relay),
    };
  }

  /** Everything that's here now, for a key that has been let in. Goes on after a restart, and is done once in all. */
  sendAll(key: string): void {
    const { items, time, relays } = this.#around;
    if (this.#everything.has(key) || !this.#readers.has(key)) return;
    const ids = [...items.keys()].slice(0, MOST_AT_ONCE);
    const there = relays.map(() => Buffer.alloc(Math.ceil(ids.length / 8)));
    this.#goOn(key, { places: new Map(ids.map((id, i) => [id, i])), until: (time() ?? 0) + AS_LONG_AS, there });
    this.#noteAll(key);
  }

  #goOn(key: string, all: Everything): void {
    const { items, sending } = this.#around;
    this.#everything.set(key, all);
    const errands = [...all.places.keys()].flatMap((id) => (items.has(id) && this.#errand(items.get(id)!, key, all)) || []);
    if (errands.length === 0) this.#isThere(key, []);
    sending.add(errands);
  }

  /** Goes on where it was when the program ended. */
  #goOnAfterStart(key: string): void {
    const { items, notebook, relays } = this.#around;
    const note = notebook.read(`all ${key}`);
    if (note === "sent") return void this.#everything.set(key, note);
    const noted = new Map(fieldsOf(note));
    const [upto, until, there] = [noted.get("upto"), noted.get("until"), new Map(fieldsOf(noted.get("there") ?? null))];
    if (typeof upto !== "number" || typeof until !== "number") return;
    const ids = [...items.keys()].slice(0, upto);
    const bits = relays.map((relay) => {
      const bytes = Buffer.alloc(Math.ceil(ids.length / 8));
      bytes.write(String(there.get(relay) ?? ""), "base64");
      return bytes;
    });
    this.#goOn(key, { places: new Map(ids.map((id, i) => [id, i])), until, there: bits });
  }

  /** These items are there, at one relay or because the key has them. Notes how far it has come, now and then. */
  #isThere(key: string, ids: Iterable<string>, relay?: number): void {
    const { relays, time } = this.#around;
    const all = this.#everything.get(key);
    if (all === undefined || all === "sent") return;
    for (const id of ids) {
      const place = all.places.get(id);
      for (const i of relay === undefined ? relays.keys() : [relay]) if (place !== undefined) set(all.there[i]!, place);
    }
    const isAll = (bits: Buffer, i: number) =>
      [...all.places].every(([id, place]) => isSet(bits, place) || this.#isBack(id, relays[i]!, key) || this.#hasOf(key).has(id));
    const full = all.there.filter(isAll).length;
    if (full === relays.length || (full > 0 && all.until < (time() ?? 0))) {
      this.#everything.set(key, "sent");
      this.#noteAll(key);
    } else {
      this.#toNote.set(key, this.#toNote.get(key) ?? this.#later.after(NOTE_PROGRESS, () => this.#noteAll(key)));
    }
  }

  #noteAll(key: string): void {
    const { notebook, relays } = this.#around;
    this.#toNote.get(key)?.();
    this.#toNote.delete(key);
    notebook.write(`all ${key}`, () => {
      const all = this.#everything.get(key) ?? null;
      if (all === null || all === "sent") return all;
      const there = Object.fromEntries(relays.map((relay, i) => [relay, all.there[i]!.toString("base64")]));
      return { upto: all.places.size, until: all.until, there };
    });
  }

  /**
   * An item that a key lacks. If it lacked it before, it takes a while until it goes there again: whoever always says that
   * they lack something doesn't keep this computer busy. And only so many are on their way to one key, so that nobody else
   * has to wait long for theirs. Says whether it goes there now.
   */
  repair(id: string, key: string): boolean {
    const { clock, items, sending, text } = this.#around;
    const item = items.get(id);
    const lacking = this.#lacking.get(key) ?? { repairs: new Map<string, Repair>(), open: new Set<string>() };
    this.#lacking.set(key, lacking);
    const before = lacking.repairs.get(id);
    if (item === undefined || lacking.open.size >= ASK.items) return false;
    if (before !== undefined && clock.now() < before.notBefore) return false;
    const times = before === undefined ? 0 : before.times + 1;
    const repair: Repair = { times, notBefore: clock.now() + doubled(LACKING, times), by: undefined };
    lacking.repairs.set(id, repair);
    lacking.open.add(id);
    const back = (relay: number) => {
      repair.by = relay;
      lacking.open.delete(id);
      this.#cameBack(item, key, relay);
    };
    // Not the same errand as the first one: that may still wait for a relay that's away.
    const errand = { name: repairOf(id, key), reader: key, text: () => text(id), rank: REPAIR, isOnce: true, until: 0 };
    sending.add([{ ...errand, there: [], avoid: before?.by, back }]);
    return true;
  }

  // What's there

  #cameBack({ id, key: author }: Item, key: string, relay: number): void {
    const { me, notebook, relays, changed } = this.#around;
    this.#isThere(key, [id], relay);
    if (author !== me) return;
    const back = this.#back.get(id) ?? new Map<string, Set<string>>();
    this.#back.set(id, back);
    const keys = back.get(relays[relay]!) ?? new Set();
    back.set(relays[relay]!, keys.add(key));
    notebook.write(
      `back ${id}`,
      () => Object.fromEntries([...back].map(([address, given]) => [address, [...given]])),
      (value) => {
        this.#sent.set(id, [...new Set(fieldsOf(value).flatMap(([, given]) => textsOf(given)))]);
        changed();
      },
    );
  }

  /** A key has shown that it holds these. */
  shows(key: string, ids: Iterable<string>): void {
    const { items, me, notebook, sending, changed } = this.#around;
    const has = this.#hasOf(key);
    const news = [...ids].filter((id) => items.has(id) && !has.has(id));
    if (news.length === 0) return;
    for (const id of news) {
      has.add(id);
      sending.drop(nameOf(id, key));
      sending.drop(repairOf(id, key));
      // How often it went there stays known: or they could say that they have it, lack it again, and get it at once.
      this.#lacking.get(key)?.open.delete(id);
      if (items.get(id)!.key === me) notebook.write(`has ${id}`, () => [...this.shown(id).has]);
    }
    this.#isThere(key, news);
    changed();
  }
}
