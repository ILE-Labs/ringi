// How one field of an item is read. Every reader takes a value of any kind and gives it in the form that the rules work
// with, or throws why it isn't taken.

import type { JsonValue } from "../engine/json.ts";
import { Stopped } from "../engine/reasons.ts";
import type { Hex } from "../engine/sheet.ts";
import { canRead, isKey } from "../nostr/event.ts";
import { InField, Stop, type OwnReason } from "./reasons.ts";
import { isAddressOnTheWeb, isBlank, isDay, isPlainLine, lengthOf } from "./text.ts";

export type Reader<T> = (value: JsonValue) => T;

/** A field that may be missing. There's no other way to write that nothing is there. */
export interface Optional<T> {
  readonly optional: Reader<T>;
}

export const optional = <T>(read: Reader<T>): Optional<T> => ({ optional: read });

/** A reader for every field, and those that may be missing marked as such. */
export type Fields<T> = {
  readonly [Name in keyof T]-?: object extends Pick<T, Name> ? Optional<NonNullable<T[Name]>> : Reader<T[Name]>;
};

/** Whether the thing that's wrong is that something isn't known here. */
export const isUnknown = (error: unknown): boolean =>
  error instanceof InField ? isUnknown(error.error) : error instanceof Stop && error.reason === "field.unknown";

/**
 * Of everything that's wrong with a value, the one thing to say: that there's something unknown in it, wherever that
 * is. A newer Ringi wrote it then, and its other fields may follow newer rules too.
 */
function throwFirst(problems: readonly unknown[]): void {
  if (problems.length > 0) throw problems.find(isUnknown) ?? problems[0];
}

/** An object with exactly these fields. */
export const object =
  <T extends object>(fields: Fields<T>): Reader<T> =>
  (value) => {
    if (!(value instanceof Map)) throw new Stop("field.form");
    const problems: unknown[] = [];
    const read: Record<string, unknown> = {};
    const known = Object.entries<Reader<unknown> | Optional<unknown>>(fields);
    for (const [name, field] of known) {
      const given: JsonValue | undefined = value.get(name);
      const isOptional = typeof field !== "function";
      if (given === undefined) {
        if (!isOptional) problems.push(new InField(name, new Stop("field.missing")));
        continue;
      }
      try {
        read[name] = (isOptional ? field.optional : field)(given);
      } catch (error) {
        problems.push(new InField(name, error));
      }
    }
    // Which ones aren't known isn't said: their names are somebody else's text.
    const names = new Set(known.map(([name]) => name));
    if ([...value.keys()].some((name: string) => !names.has(name))) problems.push(new Stop("field.unknown"));
    throwFirst(problems);
    return Object.freeze(read) as T;
  };

/** A list, whose order says something. */
export const list =
  <T>(read: Reader<T>, most: number): Reader<readonly T[]> =>
  (value) => {
    if (!Array.isArray(value)) throw new Stop("field.form");
    if (value.length > most) throw new Stop("list.long", most);
    const problems: unknown[] = [];
    const items = value.flatMap((each: JsonValue, i) => {
      try {
        return [read(each)];
      } catch (error) {
        problems.push(new InField(`${i}`, error));
        return [];
      }
    });
    throwFirst(problems);
    return Object.freeze(items);
  };

const matching =
  <T extends string>(form: RegExp, reason: OwnReason = "field.form"): Reader<T> =>
  (value) => {
    if (typeof value !== "string" || !form.test(value)) throw new Stop(reason);
    return value as T;
  };

/** One line of plain text that shows something, of so many characters at most. */
export const line =
  (most: number): Reader<string> =>
  (value) => {
    if (typeof value !== "string") throw new Stop("field.form");
    // Its half-characters and what can't be shown come first: they can't be counted.
    if (!isPlainLine(value)) throw new Stop("text.characters");
    if (isBlank(value)) throw new Stop("text.empty");
    if (lengthOf(value) > most) throw new Stop("text.long", most);
    return value;
  };

/** A line that's an address as a browser writes it. */
export const webAddress =
  (protocol: "https:" | "wss:", most: number): Reader<string> =>
  (value) => {
    const text = line(most)(value);
    if (!isAddressOnTheWeb(text, protocol)) throw new Stop(protocol === "https:" ? "link.form" : "relay.form");
    return text;
  };

export const day: Reader<string> = (value) => {
  if (typeof value !== "string" || !isDay(value)) throw new Stop("day.form");
  return value;
};

/** A number from `least` on. */
export const whole =
  (least: number, most: number = Number.MAX_SAFE_INTEGER): Reader<number> =>
  (value) => {
    if (!Number.isSafeInteger(value)) throw new Stop("field.form");
    const number = value as number;
    if (number < least || number > most) throw new Stop("field.form");
    return number;
  };

/** The id of an item: written as Nostr writes them. */
export const id: Reader<string> = (value) => {
  if (!isKey(value)) throw new Stop("field.form");
  return value;
};

/**
 * A message key, written in the same way. Not every 32 bytes are one, and nobody could write to those that aren't: whoever
 * was let in with them would never hear of anything.
 */
export const messageKey: Reader<string> = (value) => {
  const key = id(value);
  if (!canRead(key)) throw new Stop("field.form");
  return key;
};

/** Ids whose order says nothing, so there's one way to write them: from the lowest to the highest, each of them once. */
export const ids: Reader<readonly string[]> = (value) => {
  // How many there can be is up to the size of an item.
  const read = list(id, Number.MAX_SAFE_INTEGER)(value);
  if (read.some((each, i) => i > 0 && each <= (read[i - 1] as string))) throw new Stop("list.order");
  return read;
};

/** A cell's amount has 8 bytes. */
const MOST_SHANNONS = 2n ** 64n - 1n;

/** Shannons, written as a decimal number in quotes: JSON's own numbers aren't exact for so many. */
export const amount: Reader<bigint> = (value) => {
  const shannons = BigInt(matching(/^(?:0|-?[1-9][0-9]*)$/)(value));
  if (shannons < 0n) throw new Stopped("amount.negative");
  if (shannons === 0n) throw new Stopped("amount.zero");
  if (shannons > MOST_SHANNONS) throw new Stop("amount.too-large");
  return shannons;
};

/** What CKB's address can be made of. Whether it is one, and can be paid, is the engine's question. */
export const address: Reader<string> = matching(/^[0-9A-Za-z]+$/);

/** How the chat knows somebody. */
export const chatName = (most: number): Reader<string> => {
  const form = matching<string>(/^[A-Za-z0-9._@-]+$/);
  return (value) => {
    const text = form(value);
    if (text.length > most) throw new Stop("text.long", most);
    return text;
  };
};

/** CKB's own things, in the forms of its RPC and of a payment file. */
export const hex = (bytes: number): Reader<Hex> => matching(new RegExp(`^0x[0-9a-f]{${2 * bytes}}$`));
export const someHex: Reader<Hex> = matching(/^0x(?:[0-9a-f]{2})*$/);
export const index: Reader<Hex> = matching(/^0x(?:0|[1-9a-f][0-9a-f]{0,7})$/);
export const hashType = matching<"data" | "type" | "data1" | "data2">(/^(?:data|type|data1|data2)$/);
