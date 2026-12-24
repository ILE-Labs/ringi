// A note is a name with a value, and only this computer knows it. Nobody signs a note, so its line ends with a sum that
// gives away every change to it.

import { createHash } from "node:crypto";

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
