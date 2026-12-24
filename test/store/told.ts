// What the store's callers were told, and what they may expect after a new start.

import assert from "node:assert/strict";

import type { Item, Json, Note, Store } from "../../src/store/index.ts";
import { numberOf } from "./items.ts";

export const textsIn = (store: Store): string[] => Array.from(store.items, ([, text]) => text);

const write = (value: Json | undefined): string => JSON.stringify(value ?? null);

/** Every third item has a note of its own, and is never given without it. */
export const notesOf = (some: readonly Item[]): Note[] =>
  some
    .map(({ text }) => numberOf(text))
    .filter((number) => number % 3 === 0)
    .map((number) => ({ name: `about ${number}`, value: number }));

export class Told {
  /** All that's on the disk, in order. */
  texts: string[] = [];
  notes = new Map<string, string>();
  /** What was given to the store, and nobody has heard that it's saved. It may be on the disk or not. */
  readonly #tried = new Set<string>();
  readonly #triedNotes = new Map<string, Set<string>>();
  #key: Uint8Array | null = null;
  /** After a power cut there can be pieces of what was never told, and they stay. */
  hasPieces = false;

  tries(some: readonly Item[]): void {
    for (const { text } of some) this.#tried.add(text);
  }
  triesNotes(some: readonly Note[]): void {
    for (const { name, value } of some) {
      this.#triedNotes.set(name, (this.#triedNotes.get(name) ?? new Set()).add(write(value)));
    }
  }

  /** The store has answered: all that it holds now is on the disk. */
  hears(store: Store): void {
    this.texts = textsIn(store);
    this.notes = new Map([...store.notes].map(([name, value]) => [name, write(value)]));
    this.#key ??= store.key();
  }

  /** After a new start: whole, once, in order, and nothing that nobody ever gave. */
  check(store: Store): void {
    const now = textsIn(store);
    assert.deepEqual(now.slice(0, this.texts.length), this.texts, "what was saved is there, in order");
    const others = now.slice(this.texts.length);
    assert.equal(new Set(now).size, now.length, "each is there once");
    for (const text of others) assert.ok(this.#tried.has(text), `nobody gave this: ${text.slice(0, 80)}`);
    for (const name of new Set([...this.notes.keys(), ...store.notes.keys()])) {
      const value = write(store.notes.get(name));
      const isFine = value === (this.notes.get(name) ?? "null") || this.#triedNotes.get(name)?.has(value);
      assert.ok(isFine, `the note ${name} is ${value}, and was ${this.notes.get(name)}`);
    }
    for (const { name } of notesOf([...store.items].map(([id, text]) => ({ id, text })))) {
      assert.ok(store.notes.has(name), `an item came without its note ${name}`);
    }
    if (this.#key !== null) assert.deepEqual(store.key(), this.#key, "the key is the same");
    if (!this.hasPieces) for (const { file, bad } of store.damage) assert.equal(bad, 0, `bad lines in ${file}`);
    this.#tried.clear();
    this.#triedNotes.clear();
    this.hears(store);
  }
}
