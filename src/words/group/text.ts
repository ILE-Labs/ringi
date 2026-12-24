// Putting sentences together. Whatever a person wrote stays apart from Ringi's own words, all the way to the screen.

import type { Theirs, Words } from "../../program/calls.ts";

/**
 * Characters that hide, break the line or turn the writing direction around. The group's rules take no item with one of
 * them (`src/group/text.ts`), nor one that's too long. So this changes nothing, as long as they do their work.
 */
const HIDING = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/g;

/** Somebody's own text, as plain characters, and never more of them than its limit. */
export function theirs(text: string, most: number): Theirs {
  // No character takes more than two places in a string: whatever comes after so many can't be among the first ones.
  const start = [...text.slice(0, 2 * most + 2).toWellFormed().replace(HIDING, " ").trim()];
  return { theirs: start.length <= most ? start.join("") : `${start.slice(0, most - 1).join("")}…` };
}

/** Words in one piece: what's Ringi's own next to each other becomes one string, and nothing is empty. */
function joined(parts: readonly (string | Theirs)[]): Words {
  const all: (string | Theirs)[] = [];
  for (const part of parts) {
    const last = all.at(-1);
    if (typeof part === "string" && typeof last === "string") all[all.length - 1] = last + part;
    else if (part !== "") all.push(part);
  }
  return all;
}

/** say`${name} signed, ${day}` */
export const say = (texts: TemplateStringsArray, ...values: readonly (string | Theirs | Words)[]): Words =>
  joined(texts.flatMap((text, i) => {
    const value = values[i];
    return value === undefined ? [text] : typeof value === "string" || "theirs" in value ? [text, value] : [text, ...value];
  }));

/** "Kai", "Kai and Lin", "Kai, Lin and Sam". */
export const listed = (items: readonly Words[]): Words =>
  joined(items.flatMap((item, i) => [...(i === 0 ? [] : [i === items.length - 1 ? " and " : ", "]), ...item]));

/** All of it as one text, for whatever can't keep the two apart. */
export const plain = (words: Words): string => words.map((part) => (typeof part === "string" ? part : part.theirs)).join("");
