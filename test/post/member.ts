// A group for tests: every member has a whole delivery part, with rules as small as they can be, on a disk in memory.
// Several relays are between them, and time passes only when the test says so.

import assert from "node:assert/strict";

import { publicKeyOf, type NostrEvent } from "../../src/nostr/event.ts";
import { Post } from "../../src/post/index.ts";
import { open } from "../../src/post/wrap.ts";
import { Disk } from "./disk.ts";
import { Keeper, readerOf } from "./keeper.ts";
import { Rules, readItem, writeItem, type Content, type Known } from "./rules.ts";
import { Time } from "./time.ts";

export { readItem, writeItem, type Content, type Known } from "./rules.ts";

export const SECOND = 1_000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
/** The time outside when a test begins, in seconds. */
export const START = 1_800_000_000;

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

  /** What was handed in until now isn't asked about any more. To open it all would take a while. */
  clearMail(): void {
    for (const { handedIn } of this.keepers) handedIn.splice(0);
  }

  /** Every wrap that was handed in at some relay since the last time, opened: what's in it, and whom it's for. */
  mail(): readonly Letter[] {
    // The same wrap goes to every relay.
    const opened = new Map<string, Omit<Letter, "relay">>();
    return this.keepers.flatMap(({ handedIn }, relay) =>
      handedIn.splice(0).map((event) => {
        const letter = opened.get(event.id) ?? this.#letterIn(event);
        opened.set(event.id, letter);
        return { relay, ...letter };
      }),
    );
  }

  #letterIn(event: NostrEvent): Omit<Letter, "relay"> {
    const to = this.members.findIndex(({ key }) => key === readerOf(event));
    const reader = this.members[to];
    const opened = reader && open(event, reader.secret, reader.key);
    const letter = { by: -1, to, id: event.id, time: 0, about: "?", ranges: [], holds: 0 };
    try {
      const { content, pubkey, created_at: time } = JSON.parse(opened !== undefined && "text" in opened ? opened.text : "");
      const { word, type, ranges = [], sums = "" } = JSON.parse(content) as Said;
      const by = this.members.findIndex(({ key }) => key === pubkey);
      return { ...letter, by, time, about: word ?? type ?? "?", ranges, holds: countIn(sums) };
    } catch {
      // Whatever it is, nobody here wrote it.
      return letter;
    }
  }
}

interface Said {
  readonly word?: string;
  readonly type?: string;
  readonly ranges?: readonly number[];
  readonly sums?: string;
}

/** How many items a list is about: each of its sums has 18 bytes, and the first two of them say it for one range. */
function countIn(sums: string): number {
  const bytes = Buffer.from(sums, "base64");
  let count = 0;
  for (let at = 0; at < bytes.length; at += 18) count += bytes.readUInt16BE(at);
  return count;
}

export interface Letter {
  readonly relay: number;
  /** The place in the group of whoever signed what's in it, and of whoever it's for. Or -1 for somebody else. */
  readonly by: number;
  readonly to: number;
  /** The wrap's id: the same at every relay that got it. */
  readonly id: string;
  /** The time that's on what's in it, in seconds. */
  readonly time: number;
  /** The word that's in it, or else its type: "list", "ask", "joined". */
  readonly about: string;
  /** What an "ask" is about. */
  readonly ranges: readonly number[];
  /** How many items whoever wrote a "list" holds, as it says. */
  readonly holds: number;
}

export class Member {
  readonly group: Group;
  readonly secret: Uint8Array;
  readonly key: string;
  readonly disk: Disk;
  /** All that's on the disk, as the rules see it. */
  rules: Rules;
  post: Post | undefined;
  /** How far this computer's date is off, and the newest block's time as its node says it, in seconds. */
  isOff = 0;
  isNodeOff = 0;
  /** This computer has no network. */
  isOffline = false;
  /** The program has found that something is missing on the disk. */
  isDamaged = false;
  /** Texts that weren't items. */
  readonly others: string[] = [];
  changes = 0;

  constructor(group: Group, place: number) {
    this.group = group;
    this.secret = secretOf(place);
    this.key = publicKeyOf(this.secret);
    this.disk = new Disk(group.time, group.random);
    this.rules = new Rules(group.id);
  }

  get items(): ReadonlyMap<string, Known> {
    return this.rules.items;
  }

  /** The requests that have no end, as far as this member knows. */
  get open(): readonly string[] {
    return this.rules.open;
  }

  keys(): readonly string[] {
    return this.rules.keys();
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

  // The program

  start(): this {
    const { group, disk } = this;
    const rules = new Rules(group.id, [...disk.items.values()].map((text) => readItem(text)!), group.members[0]!.key);
    this.rules = rules;
    this.post = new Post({
      secret: this.secret,
      group: group.id,
      relays: group.keepers.map(({ address }) => address),
      store: disk.open(),
      items: rules.items.values(),
      isDamaged: this.isDamaged,
      read: (text) => {
        const item = readItem(text);
        return item === undefined ? { outcome: "refused" } : { item };
      },
      takes: (item) => rules.takes(item),
      itemsOfKey: group.itemsOfKey,
      keys: () => rules.keys(),
      time: () => group.now() + this.isNodeOff + 0.25,
      isOpen: () => rules.open.length > 0,
      arrived: (items) => {
        for (const item of items as readonly Known[]) {
          assert.ok(!rules.items.has(item.id), "an item that's known already was told once more");
          rules.learn(item);
        }
      },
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
    return this.add(writeItem(content, this.group.id, this.secret, (this.group.now() + ahead) * 1_000));
  }

  add(item: Known): Known {
    this.has(item);
    this.rules.learn(item);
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
    let isOver = false;
    void this.post?.stop().then(() => (isOver = true));
    this.post = undefined;
    await this.group.pass(MINUTE, () => isOver);
  }

  /** The words of all items on the disk, in the order of the alphabet. */
  get words(): readonly string[] {
    return [...this.disk.items.values()].flatMap((text) => readItem(text)?.content.word ?? []).sort();
  }
}
