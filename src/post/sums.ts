// What two Ringis tell each other to find out which items one of them lacks. A list of all ids would be long: 340 kB for
// 8,000 items, every ten minutes, to everybody. So the ids are split into ranges of about 64, and a list has only a sum
// for each: how many ids there are, and a hash over them. Where a sum differs, whoever may lack something names their own
// ids of these ranges to the other, and gets what isn't among them.

import { createHash } from "node:crypto";

import { isGenuine, isKey, readEvent, sign, type NostrEvent } from "../nostr/event.ts";
import { ASK, IN_A_RANGE, RANGES, WITHIN } from "./limits.ts";
import type { Item } from "./outside.ts";

/**
 * The kind of event that these messages are inside their wrap, a number that Nostr itself gives no meaning: see
 * https://github.com/nostr-protocol/registry-of-kinds. If one ever came to a relay as it is, it wouldn't be kept.
 */
export const LIST_KIND = 23_716;

/**
 * Two bytes for the number of ids and 16 of a hash. With 8 it would take a member four billion tries to make two sets of
 * items with the same sum, and then two people see different things, and nobody ever notices.
 */
const SUM = 18;
const ID = 32;
/** So many keys can be named as full: more than there are places in a group. */
export const MOST_FULL = 100;

/** How ids are split into ranges: by four hexadecimal digits of each. */
export interface Cut {
  /** Into how many ranges: a power of two. */
  readonly of: number;
  /**
   * Which digits, from this one on. Each list takes others, at random. If they were always the same, a member could make
   * hundreds of items that all fall into one range: too many for a question, so nobody could ever ask what's lacking there.
   */
  readonly at: number;
}
/** The last place where four digits begin. */
const LAST_PLACE = 60;

interface Frame {
  /** Whoever brings a message, and however often: it always has the same id. */
  readonly id: string;
  /** The message key that signed it. */
  readonly from: string;
  /** Its own time, in seconds: what's compared is told apart by this. */
  readonly time: number;
  readonly group: string;
  /** Keys that have made more items than one may: theirs aren't in here. */
  readonly full: readonly string[];
  readonly cut: Cut;
}

/** What somebody holds, in short. */
export interface List extends Frame {
  readonly type: "list";
  /** They have just started, and would like to have our list too. */
  readonly isFirst: boolean;
  /** One for each range. */
  readonly sums: Buffer;
}

/** Everything that the asker holds in these ranges. What else there is, they would like to have. */
export interface Ask extends Frame {
  readonly type: "ask";
  /** Whom it's for. Nobody else has to do anything. */
  readonly to: string;
  readonly ranges: readonly number[];
  readonly ids: readonly string[];
}

export type Message = List | Ask;
type Draft<T extends Message> = Omit<T, "id" | "from">;

// Ranges and sums

/** A good way to split so many ids. `random` is between 0 and 1. */
export function cutFor(count: number, random: number): Cut {
  let of = 1;
  while (of < RANGES && of * IN_A_RANGE < count) of *= 2;
  return { of, at: Math.floor(random * (LAST_PLACE + 1)) };
}

/** In which range an id is. */
export const rangeOf = (id: string, { of, at }: Cut): number => (parseInt(id.slice(at, at + 4), 16) * of) >> 16;

/** Each range's ids, from ids that are in order. */
export function split(ids: readonly string[], cut: Cut): readonly (readonly string[])[] {
  const ranges: string[][] = Array.from({ length: cut.of }, () => []);
  for (const id of ids) ranges[rangeOf(id, cut)]!.push(id);
  return ranges;
}

function sumOf(ids: readonly string[]): Buffer {
  const sum = Buffer.alloc(SUM);
  sum.writeUInt16BE(Math.min(ids.length, 65_535));
  createHash("sha256").update(ids.join("")).digest().copy(sum, 2, 0, SUM - 2);
  return sum;
}

export const sumsOf = (ids: readonly string[], cut: Cut): Buffer => Buffer.concat(split(ids, cut).map(sumOf));

/** One range where somebody has other items than I do. */
export interface Difference {
  readonly range: number;
  /** How many I have there, and how many they say they have. */
  readonly mine: number;
  readonly theirs: number;
}

/** Compares what I hold with somebody's sums: the ids that they have as well, and the ranges that differ. */
export function compare(ids: readonly string[], { cut, sums }: Pick<List, "cut" | "sums">) {
  const same: string[] = [];
  const different: Difference[] = [];
  for (const [range, mine] of split(ids, cut).entries()) {
    const sum = sums.subarray(range * SUM, (range + 1) * SUM);
    if (sumOf(mine).equals(sum)) same.push(...mine);
    else different.push({ range, mine: mine.length, theirs: sum.readUInt16BE() });
  }
  return { same, different } as const;
}

/**
 * Whether an item is in a list of this time. What's just on its way makes no difference: it's in the next one. Only what's
 * dated close to the list's own time is left out, before it or after it. A date far ahead changes nothing: otherwise a
 * member could give an item to some and not to the others, and no list would ever show it.
 */
export const isIn = (item: Item, time: number): boolean => Math.abs(item.time / 1000 - time) > WITHIN;

// The messages

const isWhole = (value: unknown, most: number): value is number =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) <= most;

const isCut = (of: unknown, at: unknown): boolean =>
  isWhole(of, RANGES) && Number.isInteger(Math.log2(of)) && isWhole(at, LAST_PLACE);

const bytesIn = (value: unknown): Buffer => Buffer.from(typeof value === "string" ? value : "", "base64");

export function writeMessage(message: Draft<List> | Draft<Ask>, secret: Uint8Array): string {
  const { type, time, group, full, cut } = message;
  const more =
    message.type === "list"
      ? { first: message.isFirst, sums: message.sums.toString("base64") }
      : {
          to: message.to,
          of: cut.of,
          ranges: message.ranges,
          ids: Buffer.from(message.ids.join(""), "hex").toString("base64"),
        };
  const content = JSON.stringify({ type, group, full, at: cut.at, ...more });
  return JSON.stringify(sign({ created_at: time, kind: LIST_KIND, tags: [], content }, secret));
}

/** Reads what anybody may have sent. The signature is checked last: `isWanted` says whether that's worth it. */
export function readMessage(text: string, isWanted: (message: Message) => boolean): Message | undefined {
  try {
    const event = readEvent(JSON.parse(text));
    if (event === undefined || event.kind !== LIST_KIND) return undefined;
    const message = messageIn(event, JSON.parse(event.content) as Record<string, unknown>);
    if (message === undefined || !isWanted(message) || !isGenuine(event)) return undefined;
    return message;
  } catch {
    return undefined;
  }
}

function messageIn({ id, pubkey, created_at }: NostrEvent, content: Record<string, unknown>): Message | undefined {
  const { type, group, full, at, first, sums, to, of, ranges, ids } = content;
  if (!isKey(group) || !Array.isArray(full) || full.length > MOST_FULL || !full.every(isKey)) return undefined;
  const frame = { id, from: pubkey, time: created_at, group, full };
  if (type === "list") {
    const bytes = bytesIn(sums);
    const cut = { of: bytes.length / SUM, at } as Cut;
    return isCut(cut.of, at) ? { type, ...frame, cut, isFirst: first === true, sums: bytes } : undefined;
  }
  if (type !== "ask" || !isKey(to) || !isCut(of, at) || !Array.isArray(ranges)) return undefined;
  const cut = { of, at } as Cut;
  const bytes = bytesIn(ids);
  if (ranges.length > cut.of || !ranges.every((range) => isWhole(range, cut.of - 1))) return undefined;
  if (bytes.length % ID !== 0 || bytes.length > ASK.ids * ID) return undefined;
  const named = Array.from({ length: bytes.length / ID }, (_, i) => bytes.toString("hex", i * ID, (i + 1) * ID));
  return { type, ...frame, cut, to, ranges, ids: named };
}
