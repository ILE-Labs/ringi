// An item is what one member's Ringi tells all the others: a signed Nostr event, whose content is one JSON text in the
// form that RFC 8785 gives it. So there's one way to write each item, and its id is the hash of what it says: nobody can
// change one, and anybody may pass one on. Whoever sent it, it's read as if by an enemy.

import { canonicalText, readCanonical, type JsonObject, type JsonValue } from "../engine/json.ts";
import { isGenuine, isKey, readEvent, sign, type NostrEvent } from "../nostr/event.ts";
import { isUnknown, object } from "./fields.ts";
import { LIMITS } from "./limits.ts";
import { InField, Stop, whyOf, type Why } from "./reasons.ts";
import { TYPES, type Contents, type ItemType } from "./types.ts";

/**
 * The kind of event that an item is, a number that Nostr itself gives no meaning. It never goes to a relay as it is, but
 * only inside an encrypted one.
 */
export const ITEM_KIND = 3_716;

/** The latest moment that a computer's calendar can show, in seconds. */
const LAST_SECOND = 8_640_000_000_000;

/** What every item has, also one that a newer Ringi made. */
interface Frame {
  readonly id: string;
  /** The message key of the program that made it. */
  readonly key: string;
  /** When it was made, in milliseconds, as whoever made it says. Nothing may depend on it. */
  readonly time: number;
  /** The id of the group that it belongs to. */
  readonly group: string;
}

export type Item<T extends ItemType = ItemType> = {
  readonly [Type in T]: Frame & { readonly type: Type; readonly content: Contents[Type] };
}[T];

/** Something in it isn't known here. It's kept and passed on, and counts for nothing. */
export interface Newer extends Frame {
  readonly type: "newer";
}

export interface Refusal extends Why {
  readonly outcome: "refused";
}

export type Read =
  | { readonly outcome: "item"; readonly item: Item }
  | { readonly outcome: "newer"; readonly item: Newer }
  | Refusal;

/** What `writeItem` makes an item of. Only the first version of a group has no group to name. */
export type Draft = {
  readonly [Type in ItemType]: {
    readonly type: Type;
    readonly group: string | null;
    readonly content: Contents[Type];
  };
}[ItemType];

export interface Written {
  readonly outcome: "written";
  /** The item's one text: what's kept, and what's sent. */
  readonly text: string;
  readonly item: Item;
}

const refused = (error: unknown): Refusal => Object.freeze({ outcome: "refused", ...whyOf(error) });

/** One JSON text in its one form. Halves of characters pass the engine's reader, which is made for plain ASCII. */
function valueOf(text: string): JsonValue {
  if (!text.isWellFormed()) throw new Stop("item.form");
  try {
    return readCanonical(text);
  } catch {
    throw new Stop("item.form");
  }
}

function eventOf(text: string): NostrEvent {
  // A character has at least one byte: a text that's far too long isn't even counted.
  if (text.length > LIMITS.itemBytes || Buffer.byteLength(text) > LIMITS.itemBytes) {
    throw new Stop("item.large", LIMITS.itemBytes);
  }
  const value = valueOf(text);
  // Exactly the seven fields that an event has.
  const event = value instanceof Map && value.size === 7 ? readEvent(Object.fromEntries(value)) : undefined;
  if (event === undefined || event.created_at > LAST_SECOND) throw new Stop("item.form");
  if (event.kind !== ITEM_KIND) throw new Stop("item.kind");
  if (!isGenuine(event)) throw new Stop("item.signature");
  return event;
}

const isKnownType = (type: string): type is ItemType => Object.hasOwn(TYPES, type);

/** What an item of this type holds, from everything in it but its type and its group. */
function readContent<T extends ItemType>(type: T, value: JsonObject, isFirst: boolean): Contents[T] {
  const { fields, check } = TYPES[type];
  const content = object<Contents[T]>(fields)(value);
  if ("version" in content && (content.version === 1) !== isFirst) {
    throw new InField("version", new Stop("group.version"));
  }
  check?.(content);
  return content;
}

const itemOf = <T extends ItemType>(frame: Frame, type: T, content: Contents[T]): Item =>
  Object.freeze({ ...frame, type, content }) as Item;

/** Reads what anybody may have sent. */
export function readItem(text: string): Read {
  try {
    const { id, pubkey: key, created_at, content, tags } = eventOf(text);
    const value = valueOf(content);
    if (!(value instanceof Map)) throw new Stop("item.form");
    const fields = new Map<string, JsonValue>(value);
    const [type, named] = [fields.get("type"), fields.get("group")];
    fields.delete("type");
    fields.delete("group");
    if (typeof type !== "string") throw new Stop("item.form");
    const isFirst = type === "group" && named === undefined;
    if (!isFirst && !isKey(named)) throw new Stop("item.group");
    const frame: Frame = { id, key, time: created_at * 1000, group: isFirst ? id : (named as string) };
    const newer = (): Read => Object.freeze({ outcome: "newer", item: Object.freeze({ ...frame, type: "newer" }) });
    if (!isKnownType(type) || tags.length > 0) return newer();
    try {
      const read = readContent(type, fields, isFirst);
      return Object.freeze({ outcome: "item", item: itemOf(frame, type, read) });
    } catch (error) {
      if (isUnknown(error)) return newer();
      throw error;
    }
  } catch (error) {
    return refused(error);
  }
}

/** The same value as JSON has it: amounts as text, and nothing for what isn't there. */
function jsonOf(value: unknown): JsonValue {
  if (typeof value === "bigint") return `${value}`;
  if (typeof value !== "object" || value === null) return value as JsonValue;
  if (Array.isArray(value)) return value.map(jsonOf);
  const there = Object.entries(value).filter(([, each]) => each !== undefined);
  return new Map(there.map(([name, each]) => [name, jsonOf(each)]));
}

/**
 * Makes an item: `key` is the program's message key, `time` what its clock says, in milliseconds. What comes out has
 * been read back like anybody else's. If something in it can't be so, the answer says which field, and why.
 */
export function writeItem({ type, group, content }: Draft, key: Uint8Array, time: number): Written | Refusal {
  try {
    const fields = new Map(jsonOf(content) as JsonObject);
    readContent(type, fields, group === null);
    fields.set("type", type);
    if (group !== null) fields.set("group", group);
    const created_at = Math.floor(time / 1000);
    const event = sign({ created_at, kind: ITEM_KIND, tags: [], content: canonicalText(fields) }, key);
    const text = canonicalText({ ...event });
    const read = readItem(text);
    if (read.outcome === "refused") return read;
    if (read.outcome === "newer") throw new Stop("field.unknown");
    return Object.freeze({ outcome: "written", text, item: read.item });
  } catch (error) {
    return refused(error);
  }
}
