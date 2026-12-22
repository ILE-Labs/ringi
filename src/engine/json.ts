// Strict reading of JSON, and the one form a Sigsheet file is written in (specification, section 3).
//
// The parser keeps apart everything that JSON.parse would silently merge or round: a key given twice, a number that no
// double holds, a "__proto__" key. It never calls itself, so no nesting can exhaust the call stack.

import { Refused } from "./checks.ts";

export type JsonValue =
  null | boolean | number | string | JsonArray | JsonObject;
export type JsonArray = readonly JsonValue[];
export interface JsonObject extends ReadonlyMap<string, JsonValue> {}

/** How many arrays and objects may be inside one another: a valid file nests 6, and parsers fail at different depths. */
const MAX_DEPTH = 64;

const NO_ITEMS: JsonArray = Object.freeze([]);
const NO_MEMBERS: JsonObject = new Map<string, JsonValue>();

const TAB = 0x09;
const LINE_FEED = 0x0a;
const CARRIAGE_RETURN = 0x0d;
const SPACE = 0x20;
const QUOTE = 0x22;
const COMMA = 0x2c;
const DIGIT_0 = 0x30;
const DIGIT_9 = 0x39;
const COLON = 0x3a;
const OPEN_ARRAY = 0x5b;
const BACKSLASH = 0x5c;
const CLOSE_ARRAY = 0x5d;
const OPEN_OBJECT = 0x7b;
const CLOSE_OBJECT = 0x7d;

const ESCAPES: ReadonlyMap<string, string> = new Map([
  ['"', '"'],
  ["\\", "\\"],
  ["/", "/"],
  ["b", "\b"],
  ["f", "\f"],
  ["n", "\n"],
  ["r", "\r"],
  ["t", "\t"],
]);
const LITERALS: readonly (readonly [string, JsonValue])[] = [
  ["null", null],
  ["true", true],
  ["false", false],
];

/** The text of a file, which must be ASCII. */
export function textOf(file: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < file.length; i += 4096) {
    const codes: ArrayLike<number> = file.subarray(i, i + 4096);
    parts.push(String.fromCharCode.apply(null, codes as number[]));
  }
  // From here on only this text counts. The bytes were read once: whoever holds them can still change them.
  const text = parts.join("");
  if (/[^\0-\x7f]/.test(text)) throw new Refused("canonical.json");
  return text;
}

/** The bytes of an ASCII text. */
export function bytesOf(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
}

/**
 * Checks 1 and 2: the value of a text that is one JSON value of the domain (ASCII, integers below 2^53, no key twice
 * in one object, nested at most 64 deep) in its RFC 8785 form: no white space, keys in the order of their UTF-16 code
 * units, and every string and number as JSON.stringify writes it, which is how RFC 8785 defines them.
 */
export function readCanonical(text: string): JsonValue {
  let at = 0;
  let canonical = true;

  const refuse: () => never = () => {
    throw new Refused("canonical.json");
  };

  /** The code of the next character that isn't white space, which stays unread; NaN at the end of the text. */
  const peek = (): number => {
    for (;;) {
      const c = text.charCodeAt(at);
      if (
        c !== SPACE &&
        c !== LINE_FEED &&
        c !== CARRIAGE_RETURN &&
        c !== TAB
      ) {
        return c;
      }
      canonical = false;
      at += 1;
    }
  };

  const readEscape = (): string => {
    const start = at++;
    const letter = text.charAt(at++);
    let read = ESCAPES.get(letter);
    if (letter === "u") {
      const digits = text.slice(at, at + 4);
      if (!/^[0-9a-fA-F]{4}$/.test(digits)) refuse();
      at += 4;
      const code = parseInt(digits, 16);
      if (code <= 0x7f) read = String.fromCharCode(code);
    }
    if (read === undefined) return refuse();
    if (JSON.stringify(read) !== `"${text.slice(start, at)}"`) canonical = false;
    return read;
  };

  const readString = (): string => {
    let start = ++at;
    let read = "";
    for (;;) {
      const c = text.charCodeAt(at);
      if (c === QUOTE) return read + text.slice(start, at++);
      if (c === BACKSLASH) {
        read += text.slice(start, at);
        read += readEscape();
        start = at;
      } else if (c >= SPACE) {
        at += 1;
      } else {
        refuse(); // a control character, or NaN at the end of the text
      }
    }
  };

  const readInteger = (): number => {
    const start = at;
    if (text.charAt(at) === "-") at += 1;
    const first = at;
    let c = text.charCodeAt(at);
    while (c >= DIGIT_0 && c <= DIGIT_9) c = text.charCodeAt(++at);
    const digits = at - first;
    if (digits === 0) refuse();
    if (digits > 1 && text.charCodeAt(first) === DIGIT_0) refuse();
    const next = text.charAt(at);
    if (next === "." || next === "e" || next === "E") refuse();
    // 2^53 has 16 digits. The length comes first: a number can have as many digits as the file has bytes.
    if (digits > 16) refuse();
    const value = Number(text.slice(start, at));
    if (!Number.isSafeInteger(value)) refuse();
    if (Object.is(value, -0)) canonical = false;
    return value;
  };

  const readScalar = (): JsonValue => {
    for (const [word, value] of LITERALS) {
      if (text.startsWith(word, at)) {
        at += word.length;
        return value;
      }
    }
    return readInteger();
  };

  const readKey = (members: JsonObject, last: string): string => {
    if (peek() !== QUOTE) refuse();
    const key = readString();
    if (members.has(key)) refuse();
    if (key < last) canonical = false;
    if (peek() !== COLON) refuse();
    at += 1;
    return key;
  };

  // The containers around the next value, the outermost first: an array, null for an array without an item so far, or
  // an object, whose pending key is the last one in `keys`.
  const open: (JsonValue[] | Map<string, JsonValue> | null)[] = [];
  const keys: string[] = [];
  for (;;) {
    let value: JsonValue;
    const c = peek();
    const opens = c === OPEN_ARRAY || c === OPEN_OBJECT;
    if (opens && open.length === MAX_DEPTH) refuse();
    if (c === OPEN_ARRAY) {
      at += 1;
      if (peek() !== CLOSE_ARRAY) {
        open.push(null);
        continue;
      }
      at += 1;
      value = NO_ITEMS;
    } else if (c === OPEN_OBJECT) {
      at += 1;
      if (peek() !== CLOSE_OBJECT) {
        const members = new Map<string, JsonValue>();
        keys.push(readKey(members, ""));
        open.push(members);
        continue;
      }
      at += 1;
      value = NO_MEMBERS;
    } else if (c === QUOTE) {
      value = readString();
    } else {
      value = readScalar();
    }

    // The value is complete: put it in its container, and that in the one around it when it ends here.
    for (;;) {
      const next = peek();
      const container = open.at(-1);
      if (container === undefined) {
        if (at !== text.length) refuse();
        if (!canonical) throw new Refused("canonical.form");
        return value;
      }
      at += 1;
      if (container instanceof Map) {
        const key = keys.pop() ?? refuse();
        container.set(key, value);
        if (next === COMMA) {
          keys.push(readKey(container, key));
          break;
        }
        if (next !== CLOSE_OBJECT) refuse();
        value = container;
      } else {
        const items = container ?? [value];
        if (container === null) open[open.length - 1] = items;
        else items.push(value);
        if (next === COMMA) break;
        if (next !== CLOSE_ARRAY) refuse();
        value = items;
      }
      open.pop();
    }
  }
}

/** What can be written: a value of the domain, whose objects may also be plain ones with fixed names. */
export type Writable =
  | null
  | boolean
  | number
  | string
  | readonly Writable[]
  | ReadonlyMap<string, Writable>
  | { readonly [name: string]: Writable };

/** The RFC 8785 text of a value that the engine made or has checked, so its nesting is known to be shallow. */
export function canonicalText(value: Writable): string {
  if (typeof value !== "object" || value === null) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalText).join(",")}]`;
  const members: readonly (readonly [string, Writable])[] =
    value instanceof Map ? [...value] : Object.entries(value);
  const written = new Map(
    members.map(([key, member]) => [key, canonicalText(member)]),
  );
  // The default order compares UTF-16 code units, as RFC 8785 asks.
  const keys = [...written.keys()].sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${written.get(key)}`).join(",")}}`;
}
