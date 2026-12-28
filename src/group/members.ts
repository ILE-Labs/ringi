// Who's in the group, and whose items count. Only the program that set the group up lets others in and takes them out.
// If two could, they could remove each other, and "who's in?" would have no answer.

import { isSameScript } from "../engine/request.ts";
import type { Member } from "./answer.ts";
import type { Item, Newer } from "./items.ts";
import { LIMITS } from "./limits.ts";
import type { OwnReason } from "./reasons.ts";
import { TYPES, type Contents, type Seat } from "./types.ts";

export interface Membership {
  /** The newest version of the group. */
  readonly group: Contents["group"];
  /** The message key of the program that set it up. */
  readonly creator: string;
  /** When the chat got the link that it has now, if it had another one before. */
  readonly chatSince: number | null;
  readonly members: readonly Member[];
  /** Which seat a message key speaks for, also one that was taken out: some of its items may still count. */
  readonly seats: ReadonlyMap<string, number>;
  /** The keys that were taken out, the lowest first. */
  readonly removed: readonly string[];
  /** The keys that have as many items as one can have: no more of them are taken. */
  readonly full: readonly string[];
  /** Every item that was handed in, by its id, also those that count for nothing. */
  readonly all: ReadonlyMap<string, Item | Newer>;
  /** The items that count, each once, the lowest id first. */
  readonly items: readonly Item[];
  /** Those that count for nothing, by their ids. */
  readonly ignored: ReadonlyMap<string, OwnReason>;
}

const inOrder = (texts: Iterable<string>): readonly string[] => Object.freeze([...texts].sort());

/** Each item once, in an order that has nothing to do with how they came. */
function eachOnce<T extends { readonly id: string }>(items: readonly T[]): T[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  return [...byId.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** Whether a later version leaves alone what can't be changed: the lock, and who signs from which seat. */
function keepsSigners(first: Contents["group"], later: Contents["group"]): boolean {
  // The settings can't differ if the lock is the same: it holds their hash. Nor can the signers, except in their places.
  const count = Math.max(first.seats.length, later.seats.length);
  return (
    isSameScript(first.lock, later.lock) &&
    Array.from({ length: count }, (_, i) => first.seats[i]?.signer === later.seats[i]?.signer).every(Boolean)
  );
}

/** What the group is by all these items, worked out anew only when there are more of them. */
export function membersIn(items: ReadonlyMap<string, Item | Newer>, id: string): () => Membership | null {
  let last: { readonly size: number; readonly known: Membership | null } | null = null;
  return () => {
    if (last?.size !== items.size) {
      const about = [...items.values()].filter(({ type }) => type === "group" || type === "joined" || type === "removed");
      last = { size: items.size, known: membersOf(about, id) };
    }
    return last.known;
  };
}

/**
 * What the group is by these items, whatever their order. Null as long as its very first item isn't among them: then
 * nobody can say who set it up.
 */
export function membersOf(given: readonly (Item | Newer)[], id: string): Membership | null {
  const all = eachOnce(given);
  const start = all.find((item) => item.id === id);
  if (start?.type !== "group") return null;
  const creator = start.key;
  const ignored = new Map<string, OwnReason>();
  const isCounted = ({ id }: Item): boolean => !ignored.has(id);

  const known: Item[] = [];
  for (const item of all) {
    if (item.group !== id) ignored.set(item.id, "counts.other-group");
    else if (item.type === "newer") ignored.set(item.id, "counts.newer");
    else {
      if (TYPES[item.type].by === "creator" && item.key !== creator) ignored.set(item.id, "counts.creator");
      known.push(item);
    }
  }

  // The highest number is the newest. Two with the same number: the lower id, so that everybody takes the same one.
  const versions = known.filter((item) => item.type === "group").filter(isCounted).filter((item) => {
    const isSame = keepsSigners(start.content, item.content);
    if (!isSame) ignored.set(item.id, "counts.lock");
    return isSame;
  });
  versions.sort((a, b) => b.content.version - a.content.version);
  // Leaving a seat out of a later version takes nobody out: only `removed` does.
  const count = Math.max(...versions.map(({ content }) => content.seats.length));
  const seatAt = (i: number): Seat => versions.find(({ content }) => i < content.seats.length)?.content.seats[i] as Seat;

  const removed = new Map<string, Set<string>>();
  for (const item of known) {
    if (item.type !== "removed" || !isCounted(item)) continue;
    if (item.content.key === creator) {
      ignored.set(item.id, "counts.creator-stays");
      continue;
    }
    const counts = removed.get(item.content.key) ?? new Set();
    for (const each of item.content.items) counts.add(each);
    removed.set(item.content.key, counts);
  }

  const joined = known.filter((item) => item.type === "joined").filter(isCounted);
  const seats = new Map<string, number>();
  // A key speaks for one seat. If it was given two, the first of them.
  for (const { id, content } of joined.toSorted((a, b) => a.content.seat - b.content.seat)) {
    if (content.seat >= count) ignored.set(id, "counts.no-seat");
    else if (seats.has(content.key) && seats.get(content.key) !== content.seat) ignored.set(id, "counts.other-seat");
    else seats.set(content.key, content.seat);
  }

  for (const item of known) {
    if (TYPES[item.type].by !== "seat") continue;
    if (!seats.has(item.key)) ignored.set(item.id, "counts.stranger");
    else if (removed.get(item.key)?.has(item.id) === false) ignored.set(item.id, "counts.removed");
  }

  const members = Array.from({ length: count }, (_, seat): Member => {
    const { name, signer = null, chat = null } = seatAt(seat);
    const keys = [...seats].filter(([key, at]) => at === seat && !removed.has(key)).map(([key]) => key);
    const before = new Set(versions.flatMap(({ content }) => content.seats[seat]?.name ?? []));
    before.delete(name);
    return Object.freeze({ seat, name, ...(before.size === 0 ? {} : { before: inOrder(before) }), signer, chat, keys: inOrder(keys) });
  });
  // Newest first: the last one with this link brought it.
  const { chat } = versions[0]?.content ?? start.content;
  const before = versions.findIndex(({ content }) => content.chat !== chat);
  const hadAnother = before > 0 && versions.slice(before).some(({ content }) => content.chat !== undefined);
  const chatSince = chat !== undefined && hadAnother ? (versions[before - 1]?.time ?? null) : null;
  const perKey = Map.groupBy(all.filter((item) => item.group === id), ({ key }) => key);
  const full = [...perKey].filter(([, items]) => items.length >= LIMITS.itemsOfKey).map(([key]) => key);
  return {
    group: versions[0]?.content ?? start.content,
    creator,
    chatSince,
    members: Object.freeze(members),
    seats,
    removed: inOrder(removed.keys()),
    full: inOrder(full),
    all: new Map(all.map((item) => [item.id, item])),
    items: known.filter(isCounted),
    ignored,
  };
}
