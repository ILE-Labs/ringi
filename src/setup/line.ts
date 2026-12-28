// The line that lets one person into a group: `ringi1`, and then small letters and digits only, so every chat passes it on
// as it is. It ends with a checksum, as CKB's addresses do (Bech32m), so a changed character is always noticed.
//
// Whoever pastes it first gets the place. So it's for one person's eyes, it works once, and for a day.

import { bech32m } from "@scure/base";

import { LIMITS } from "../group/limits.ts";
import { isAddressOnTheWeb, isBlank, isPlainLine, lengthOf } from "../group/text.ts";
import { canRead } from "../nostr/event.ts";
import type { LineReason } from "../words/setup/joining.ts";

export interface Line {
  /** The group's id: its first item has to be this very one. */
  readonly group: string;
  /** The message key of whoever made the line. */
  readonly creator: string;
  /** 16 random bytes, as hex digits. Whoever knows them gets in. */
  readonly secret: string;
  readonly seat: number;
  readonly relays: readonly string[];
  /** The name of whoever made the line, for the one who waits for them. */
  readonly from: string;
}

const PREFIX = "ringi";
const VERSION = 1;
/** Before the texts: the version, the group's id, the creator's key, the secret and the seat. */
const HEAD = 1 + 32 + 32 + 16 + 1;
/** In characters. Five of the longest relays and the longest name take less. */
const LONGEST = 3_000;

/**
 * A line that names no relay means these three. They belong to its form, as the version does: with others here, somebody
 * with an older Ringi would wait at the wrong ones.
 */
export const USUAL: readonly string[] = ["wss://nos.lol/", "wss://nostr.mom/", "wss://nostr.bitcoiner.social/"];

export function writeLine({ group, creator, secret, seat, relays, from }: Line): string {
  const isUsual = JSON.stringify(relays) === JSON.stringify(USUAL);
  const ids = [group, creator, secret].map((each) => Buffer.from(each, "hex"));
  const texts = Buffer.from([from, ...(isUsual ? [] : relays)].join("\n"));
  return bech32m.encode(PREFIX, bech32m.toWords(Buffer.concat([Buffer.of(VERSION), ...ids, Buffer.of(seat), texts])), false);
}

function bytesIn(text: string): Buffer | null {
  const { words } = bech32m.decodeUnsafe(text, LONGEST) ?? {};
  const bytes = words && bech32m.fromWordsUnsafe(words);
  return bytes ? Buffer.from(bytes) : null;
}

/** Anybody can put a right checksum to anything. So everything in it is looked at. */
function lineIn(bytes: Buffer): Line | null {
  const hex = (from: number, to: number) => bytes.toString("hex", from, to);
  const texts = bytes.toString("utf8", HEAD);
  const [from = "", ...named] = texts.split("\n");
  const relays = named.length === 0 ? USUAL : named;
  const line = { group: hex(1, 33), creator: hex(33, 65), secret: hex(65, 81), seat: bytes[81] ?? 0, relays, from };
  const isRight =
    Buffer.from(texts).equals(bytes.subarray(HEAD)) &&
    canRead(line.creator) &&
    !isBlank(from) &&
    isPlainLine(from) &&
    lengthOf(from) <= LIMITS.name &&
    relays.length <= LIMITS.relays &&
    new Set(relays).size === relays.length &&
    relays.every((relay) => relay.length <= LIMITS.link && isAddressOnTheWeb(relay, "wss:"));
  return isRight ? Object.freeze(line) : null;
}

/** What Bech32 writes. Whatever else follows a line belongs to the message around it. */
const LETTERS = /^[qpzry9x8gf2tvdw0s3jn54khce6mua7l]*/;

/**
 * Every text in there that may be a line. A chat can have put spaces and line breaks into it, and some put in characters
 * that nobody sees. Where it ends, only the checksum says.
 */
function* linesIn(pasted: string): Generator<string> {
  const text = [...pasted.toLowerCase()].filter((each) => /\s/.test(each) || !isBlank(each)).join("");
  for (const part of text.split(/(?=ringi1)/).filter((each) => each.startsWith(`${PREFIX}1`)).slice(0, 5)) {
    let line = `${PREFIX}1`;
    for (const piece of part.slice(line.length).split(/\s+/).slice(0, 50)) {
      const [letters = ""] = LETTERS.exec(piece) ?? [];
      line += letters;
      yield line;
      if (letters !== piece) break;
    }
  }
}

/** Reads what somebody has pasted: the line alone, or the whole message that it came in. */
export function readLine(pasted: string): Line | LineReason {
  let isLine = false;
  for (const text of linesIn(pasted)) {
    isLine = true;
    const bytes = bytesIn(text);
    if (bytes !== null) return bytes[0] === VERSION ? (lineIn(bytes) ?? "line.broken") : "line.newer";
  }
  if (isLine) return "line.broken";
  return isBlank(pasted.replace(/\s/g, "")) ? "line.empty" : "line.form";
}
