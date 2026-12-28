// What two Ringis write to each other before one of them is in the group: "let me in, here's my line", and, if the line
// doesn't work, why. Like an item, each letter is an event that its writer has signed, and it goes over the relays in an
// envelope for one reader. But it's no item: no rule knows it, and nobody passes it on.

import { isGenuine, isKey, readEvent, sign, type NostrEvent } from "../nostr/event.ts";
import type { Turned } from "../words/setup/joining.ts";

/** The kind of event that a letter is, the number after the one for items (`src/group/items.ts`). */
const KIND = 3_717;
/** In characters. A letter takes about 600. Whatever is longer isn't even looked at. */
const LONGEST = 1_024;

interface Letter {
  readonly group: string;
  /** Whose key has signed it. That's only sure once `isReal` has said so. */
  readonly key: string;
  /** Checks the signature. That takes most of the work, so whoever reads it first looks whether it's of any use. */
  readonly isReal: () => boolean;
}

/** From somebody who has pasted a line. */
export interface Knock extends Letter {
  readonly what: "knock";
  readonly seat: number;
  readonly secret: string;
}

/** From the Ringi that has made the line. */
export interface Answer extends Letter {
  readonly what: "answer";
  /** The line's name, as in `notes.ts`: whoever hasn't got its secret can't write it. */
  readonly line: string;
  readonly turned: Turned;
}

const write = (content: object, key: Uint8Array, now: number): string =>
  JSON.stringify(sign({ kind: KIND, created_at: Math.max(0, Math.floor(now / 1000)), tags: [], content: JSON.stringify(content) }, key));

export const writeKnock = ({ group, seat, secret }: Pick<Knock, "group" | "seat" | "secret">, key: Uint8Array, now: number): string =>
  write({ group, seat, secret }, key, now);
export const writeAnswer = ({ group, line, turned }: Pick<Answer, "group" | "line" | "turned">, key: Uint8Array, now: number): string =>
  write({ group, line, turned }, key, now);

function contentOf({ content, pubkey: key, ...event }: NostrEvent): Knock | Answer | null {
  const { group, seat, secret, line, turned } = JSON.parse(content) ?? {};
  if (!isKey(group)) return null;
  const letter = { group, key, isReal: () => isGenuine({ ...event, content, pubkey: key }) };
  if (Number.isInteger(seat) && typeof secret === "string" && /^[0-9a-f]{32}$/.test(secret)) return { what: "knock", ...letter, seat, secret };
  if (isKey(line) && (turned === "used" || turned === "old" || turned === "replaced")) return { what: "answer", ...letter, line, turned };
  return null;
}

/** Reads what anybody may have sent. Null for whatever isn't a letter. */
export function readLetter(text: string): Knock | Answer | null {
  if (text.length > LONGEST) return null;
  try {
    const event = readEvent(JSON.parse(text));
    return event?.kind === KIND ? contentOf(event) : null;
  } catch {
    return null;
  }
}
