// A note is a name with a value, and only this computer knows it. Nobody signs a note, so its line ends with a sum that
// gives away every change to it.

import { createHash } from "node:crypto";

import { fits } from "./lines.ts";

export type Json = null | boolean | number | string | readonly Json[] | { readonly [name: string]: Json };

export interface Note {
  readonly name: string;
  readonly value: Json;
}

const sumOf = (text: string): string => createHash("sha256").update(text).digest("hex").slice(0, 16);

/** A note's line, a JSON object. */
export function lineOf({ name, value }: Note): string {
  const text = JSON.stringify({ name, value });
  return `${text.slice(0, -1)},"sum":"${sumOf(text)}"}`;
}

/** The note as the next start will read it, or null if it can't be a line. */
export function asKept(note: Note): Note | null {
  try {
    const line = lineOf(note);
    return fits(line) ? readNote(line) : null;
  } catch {
    // JSON has no form for some things, whatever the types say.
    return null;
  }
}

/** The note in a line, or null if the line isn't exactly as `lineOf` makes it. */
export function readNote(line: string): Note | null {
  try {
    const { name, value } = JSON.parse(line, (_, each) => Object.freeze(each));
    const isNote = typeof name === "string" && value !== undefined && lineOf({ name, value }) === line;
    return isNote ? Object.freeze({ name, value }) : null;
  } catch {
    return null;
  }
}
