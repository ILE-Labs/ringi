// Items for the store's tests. Each has an id that's worked out from its body, so the tests' reader notices every change.

import { createHash } from "node:crypto";

import type { Item } from "../../src/store/index.ts";

const idOf = (body: string): string => createHash("sha256").update(body).digest("hex");
const textOf = (body: string): string => JSON.stringify({ id: idOf(body), body });

/** The item with this number, so many bytes long. */
export function item(number: number, size = 200, filler = "x"): Item {
  const begin = `${number} ${filler}`;
  const body = begin + "x".repeat(Math.max(0, size - Buffer.byteLength(textOf(begin))));
  return { id: idOf(body), text: textOf(body) };
}

export const items = (from: number, count: number, size?: number): Item[] =>
  Array.from({ length: count }, (_, i) => item(from + i, size));

/** The item with this number: always of the same size, up to `most` bytes, and not of the size of its neighbours. */
export const numbered = (number: number, most: number): Item => item(number, 100 + ((number * 7919) % (most - 100)));

/** Gives an item's id, and null for everything else. */
export function read(text: string): string | null {
  try {
    const { body } = JSON.parse(text);
    return typeof body === "string" && textOf(body) === text ? idOf(body) : null;
  } catch {
    return null;
  }
}

export const numberOf = (text: string): number => Number.parseInt(JSON.parse(text).body, 10);
