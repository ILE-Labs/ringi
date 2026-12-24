// A group for tests: every member has a whole delivery part, with rules as small as they can be, on a disk in memory.
// Several relays are between them, and time passes only when the test says so.

import { isGenuine, publicKeyOf, readEvent, sign } from "../../src/nostr/event.ts";
import type { Item } from "../../src/post/outside.ts";
import { Post } from "../../src/post/index.ts";
import { open } from "../../src/post/wrap.ts";
import { Disk } from "./disk.ts";
import { Keeper, readerOf } from "./keeper.ts";
import { Time } from "./time.ts";

export const SECOND = 1_000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
/** The time outside when a test begins, in seconds. */
export const START = 1_800_000_000;

/**
 * What an item says. Only whoever wrote the first one lets keys in and takes them out. A request is open for whoever has
 * it, until an end comes that names it.
 */
export interface Content {
  readonly type: "group" | "joined" | "removed" | "request" | "end" | "word";
  readonly key?: string;
  /** Of a key that was taken out: the items that still count. */
  readonly items?: readonly string[];
  readonly word?: string;
  /** Items that this one is about. */
  readonly names?: readonly string[];
}
export interface Known extends Item {
  readonly group: string | null;
  readonly content: Content;
  readonly text: string;
}

const known = new Map<string, Known | undefined>();

/** Reads an item. Each text is checked once here, not once for every member: that saves tests a lot of time. */
export function readItem(text: string): Known | undefined {
  if (known.has(text)) return known.get(text);
  let item: Known | undefined;
  try {
    const event = readEvent(JSON.parse(text));
    if (event?.kind === 3_716 && isGenuine(event)) {
      const { group, time, ...content } = JSON.parse(event.content) as Content & { group: string | null; time: number };
      item = { id: event.id, key: event.pubkey, time, group, content, text, names: content.names ?? [] };
    }
  } catch {
    // Not an item.
  }
  known.set(text, item);
  return item;
}

export function writeItem(content: Content, group: string | null, secret: Uint8Array, time: number): Known {
  const event = { created_at: Math.floor(time / 1_000), kind: 3_716, tags: [], content: JSON.stringify({ group, time, ...content }) };
  return readItem(JSON.stringify(sign(event, secret)))!;
}

/** The secret of the member at this place. */
const secretOf = (place: number): Uint8Array => new Uint8Array(32).fill(place + 1);

/** A small generator of numbers between 0 and 1: from the same seed, always the same ones. */
export function chance(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

export class Group {
  readonly time = new Time();
  readonly random: () => number;
  readonly keepers: readonly Keeper[];
  readonly members: readonly Member[];
  /** The group's id, and its first items: one for the group, one for every other member, and maybe an open request. */
  readonly id: string;
  readonly first: readonly Known[];
  /** The most items of one key. */
  itemsOfKey = 2_000;

  /** So many members, all of them in it already and closed, with a disk that has the first items. */
  constructor(count: number, { relays = 3, seed = 1, joined = count, isOpen = true } = {}) {
    this.random = chance(seed);
    this.keepers = Array.from(
      { length: relays },
      (_, i) => new Keeper(`wss://${i}.relay.example/`, this.time, () => this.now(), () => 5 + this.random() * 50),
    );
    // Long ago.
    const time = (START - 30 * 86_400) * 1_000;
    const group = writeItem({ type: "group" }, null, secretOf(0), time);
    this.id = group.id;
    this.members = Array.from({ length: count }, (_, i) => new Member(this, i));
    const joins = this.members.slice(1, joined).map(({ key }, i) => writeItem({ type: "joined", key }, group.id, secretOf(0), time + i + 1));
    const request = writeItem({ type: "request" }, group.id, secretOf(0), time + count);
    this.first = [group, ...joins, ...(isOpen ? [request] : [])];
    for (const member of this.members.slice(0, joined)) member.has(...this.first);
  }

  now(): number {
    return START + Math.floor(this.time.now() / 1_000);
  }

  start(): this {
    for (const member of this.members) member.start();
    return this;
  }

  pass(milliseconds: number, until?: () => boolean): Promise<void> {
    return this.time.pass(milliseconds, until);
  }

  /** Every wrap that was handed in at some relay since the last time, opened: what's in it, and whom it's for. */
  mail(): readonly Letter[] {
    return this.keepers.flatMap(({ handedIn }, relay) =>
      handedIn.splice(0).map((event): Letter => {
        const to = this.members.findIndex(({ key }) => key === readerOf(event));
        const reader = this.members[to];
        const opened = reader && open(event, reader.secret, reader.key);
        const text = opened !== undefined && "text" in opened ? opened.text : "";
        const { content = "null" } = JSON.parse(text || "{}") as { content?: string };
        const said = (JSON.parse(content) ?? {}) as { type?: string; word?: string; ranges?: readonly number[] };
        return { relay, to, id: event.id, about: said.word ?? said.type ?? "?", ranges: said.ranges ?? [] };
      }),
    );
  }
}

export interface Letter {
  readonly relay: number;
  /** The member's place in the group. */
  readonly to: number;
  /** The wrap's id: the same at every relay that got it. */
  readonly id: string;
  /** The word that's in it, or else its type: "list", "ask", "joined". */
  readonly about: string;
  /** What an "ask" is about. */
  readonly ranges: readonly number[];
}

export class Member {
  readonly group: Group;
  readonly secret: Uint8Array;
  readonly key: string;
  readonly disk: Disk;
  /** All that's on the disk, as the rules see it. */
  items = new Map<string, Known>();
  post: Post | undefined;
  /** How far this computer's date is off, and the newest block's time as its node says it, in seconds. */
  isOff = 0;
  isNodeOff = 0;
  /** This computer has no network. */
  isOffline = false;
  /** Texts that weren't items. */
  readonly others: string[] = [];
  changes = 0;

  constructor(group: Group, place: number) {
    this.group = group;
    this.secret = secretOf(place);
    this.key = publicKeyOf(this.secret);
    this.disk = new Disk(group.time, group.random);
  }

  /** These are on the disk, however they got there. The program isn't running. What's old was sent to everybody then. */
  has(...items: readonly Known[]): void {
    const { keepers, members } = this.group;
    for (const { id, key, time, text } of items) {
      this.disk.items.set(id, text);
      if (key !== this.key || time > (START - 4 * 86_400) * 1_000) continue;
      this.disk.notes.set(`back ${id}`, { [keepers[0]!.address]: members.map((member) => member.key) });
    }
  }

  // The rules, as small as they can be

  /** Who's in, and what still counts of those who were put out. Worked out anew when one of these items comes. */
  #who: { readonly keys: ReadonlySet<string>; readonly removed: ReadonlyMap<string, ReadonlySet<string>> } | undefined;

  /** The requests that I know of, and the ones that an end names. */
  #requests = new Set<string>();
  #ended = new Set<string>();

  #learn(...items: readonly Known[]): void {
    for (const item of items) {
      const { id, content } = item;
      this.items.set(id, item);
      if (content.type === "request") this.#requests.add(id);
      if (content.type === "end") for (const name of content.names ?? []) this.#ended.add(name);
      if (["group", "joined", "removed"].includes(content.type)) this.#who = undefined;
    }
  }

  /** The requests that have no end, as far as this member knows. */
  get open(): readonly string[] {
    return [...this.#requests].filter((id) => !this.#ended.has(id));
  }

  #workOut() {
    const creator = this.items.get(this.group.id)?.key;
    const keys = new Set(creator === undefined ? [] : [creator]);
    const removed = new Map<string, Set<string>>();
    for (const { key, content } of this.items.values()) {
      if (key !== creator) continue;
      if (content.type === "joined") keys.add(content.key!);
      if (content.type === "removed") removed.set(content.key!, new Set(content.items));
    }
    for (const key of removed.keys()) keys.delete(key);
    return (this.#who = { keys, removed });
  }

  keys(): readonly string[] {
    return [...(this.#who ?? this.#workOut()).keys];
  }

  takes(item: Item): "yes" | "later" | "no" {
    const { id, key, group } = item as Known;
    const { keys, removed } = this.#who ?? this.#workOut();
    if (id === this.group.id) return "yes";
    if (group !== this.group.id) return "no";
    const counts = removed.get(key);
    if (counts !== undefined) return counts.has(id) ? "yes" : "no";
    return keys.has(key) ? "yes" : "later";
  }

  // The program

  start(): this {
    const { group, disk } = this;
    this.items = new Map();
    this.#who = undefined;
    this.#requests.clear();
    this.#ended.clear();
    this.#learn(...[...disk.items.values()].map((text) => readItem(text)!));
    this.post = new Post({
      secret: this.secret,
      group: group.id,
      relays: group.keepers.map(({ address }) => address),
      store: disk.open(),
      items: this.items.values(),
      read: (text) => {
        const item = readItem(text);
        return item === undefined ? { outcome: "refused" } : { item };
      },
      takes: (item) => this.takes(item),
      itemsOfKey: group.itemsOfKey,
      keys: () => this.keys(),
      time: () => group.now() + this.isNodeOff,
      isOpen: () => this.open.length > 0,
      arrived: (items) => this.#learn(...(items as readonly Known[])),
      changed: () => void (this.changes += 1),
      other: (text) => this.others.push(text) < 0,
      dial: (address, ears) => {
        const line = group.keepers.find((keeper) => keeper.address === address)!.dial(address, ears);
        if (this.isOffline) line.cut();
        return line;
      },
      clock: group.time,
      date: () => group.now() + this.isOff,
      random: group.random,
    });
    this.post.start();
    return this;
  }

  /** Writes an item to the disk, and hands it over. If the program isn't running, it finds it at its next start. */
  write(content: Content, ahead = 0): Known {
    const item = writeItem(content, this.group.id, this.secret, (this.group.now() + ahead) * 1_000);
    this.has(item);
    this.#learn(item);
    this.post?.send(item);
    return item;
  }

  word(word: string, ahead = 0): Known {
    return this.write({ type: "word", word }, ahead);
  }

  /** The program is gone, without a word. */
  kill(): this {
    this.disk.kill();
    void this.post?.stop();
    this.post = undefined;
    return this;
  }

  /** Somebody closes it. */
  async close(): Promise<void> {
    const over = this.post?.stop();
    this.post = undefined;
    await this.group.pass(SECOND);
    await over;
  }

  /** The words of all items on the disk, in the order of the alphabet. */
  get words(): readonly string[] {
    return [...this.disk.items.values()].flatMap((text) => readItem(text)?.content.word ?? []).sort();
  }
}
