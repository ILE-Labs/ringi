// What this computer keeps in mind of lines, in the group's folder: those that were made here for others, and the one that
// was pasted here. A note that can't be read as what it should be is as good as none.

import { createHash } from "node:crypto";

import { canRead, isKey } from "../nostr/event.ts";
import type { Json, Note } from "../store/index.ts";
import type { Turned } from "../words/setup/joining.ts";
import type { Line } from "./line.ts";

/** A line works for so long, by the clock of the computer that has made it. */
export const LINE_WORKS = 24 * 60 * 60_000;

/** A line that was made here. */
export interface Made {
  readonly seat: number;
  /** The first line for this place has 1, the next one 2. Only the newest works. */
  readonly nth: number;
  /** In milliseconds, by this computer's clock. */
  readonly at: number;
  /** The message key that it has let in. Null as long as nobody has used it. */
  readonly by: string | null;
}

/**
 * The line that was pasted here. Who has made it, and the relays, are kept for good: before the group's first item is here,
 * and if this disk ever loses it, nothing else says where the group is.
 */
export interface Pasted extends Pick<Line, "creator" | "relays" | "from"> {
  /** What it lets in with. Null once this Ringi is in. */
  readonly ticket: Pick<Line, "seat" | "secret"> | null;
  /** Why it doesn't work, once the Ringi that has made it has said so. */
  readonly turned: Turned | null;
}

type Notes = ReadonlyMap<string, Json>;

const LINE = "line ";
const PASTED = "pasted line";
const PLACE = "my place";
const OUT = "out ";

/** A line's name on the disk of whoever made it. Its secret isn't kept: with what stands here, nobody gets in. */
export const nameOf = (secret: string): string => createHash("sha256").update(Buffer.from(secret, "hex")).digest("hex");

const isSeat = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) < 256;
const isMessageKey = (value: unknown): value is string => isKey(value) && canRead(value);

export const madeNote = (name: string, made: Made): Note => ({ name: LINE + name, value: { ...made } });

function readMade(value: any): Made | null {
  const isRight = isSeat(value?.seat) && Number.isSafeInteger(value.nth) && Number.isSafeInteger(value.at) && (value.by === null || isMessageKey(value.by));
  return isRight ? { seat: value.seat, nth: value.nth, at: value.at, by: value.by } : null;
}

export const madeIn = (notes: Notes, name: string): Made | null => readMade(notes.get(LINE + name));

/** Every line that was made here, by its name. */
export const allMade = (notes: Notes): ReadonlyMap<string, Made> =>
  new Map(
    [...notes].flatMap(([name, value]) => {
      const made = name.startsWith(LINE) ? readMade(value) : null;
      return made === null ? [] : [[name.slice(LINE.length), made] as const];
    }),
  );

/** Why a line lets nobody in any more. Null if it does. This computer's clock may have been set since, forwards or back. */
export function whyNot(made: Made, all: ReadonlyMap<string, Made>, now: number): Turned | null {
  if (made.by !== null) return "used";
  if ([...all.values()].some(({ seat, nth }) => seat === made.seat && nth > made.nth)) return "replaced";
  return Math.abs(now - made.at) > LINE_WORKS ? "old" : null;
}

export const pastedNote = ({ creator, relays, from, ticket, turned }: Pasted): Note => ({
  name: PASTED,
  value: { creator, relays, from, ticket: ticket === null ? null : { seat: ticket.seat, secret: ticket.secret }, turned },
});

const isTicket = (value: any): value is Pasted["ticket"] => value === null || (isSeat(value?.seat) && /^[0-9a-f]{32}$/.test(value.secret));

export function pastedIn(notes: Notes): Pasted | null {
  const value = notes.get(PASTED) as any;
  const isRight =
    isMessageKey(value?.creator) &&
    Array.isArray(value.relays) &&
    value.relays.every((each: unknown) => typeof each === "string") &&
    typeof value.from === "string" &&
    isTicket(value.ticket) &&
    [null, "used", "old", "replaced"].includes(value.turned);
  return isRight ? (value as Pasted) : null;
}

/** What ends the lines for this place that nobody has used: their day is over. Whoever is taken out may know one of them. */
export const endLines = (notes: Notes, seat: number): Note[] =>
  [...allMade(notes)].flatMap(([name, made]) => (made.seat === seat && made.by === null ? [madeNote(name, { ...made, at: 0 })] : []));

/** A key that was taken out here. `isTold`: it was told so, as far as a relay can show that. */
export const outNote = (key: string, isTold: boolean): Note => ({ name: OUT + key, value: { isTold } });
export const isNotedOut = (notes: Notes, key: string): boolean => notes.has(OUT + key);
export const allOut = (notes: Notes): ReadonlyMap<string, { readonly isTold: boolean }> =>
  new Map([...notes].flatMap(([name, value]) => (name.startsWith(OUT) ? [[name.slice(OUT.length), { isTold: (value as any)?.isTold === true }] as const] : [])));

/** The place of whoever has set the group up here. With this note, that's finished. */
export const placeNote = (seat: number): Note => ({ name: PLACE, value: seat });
export function placeIn(notes: Notes): number | null {
  const value = notes.get(PLACE);
  return isSeat(value) ? value : null;
}
