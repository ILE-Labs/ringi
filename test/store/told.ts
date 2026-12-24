// What the store's callers have asked for and what they were told, and so what they may expect after a new start.

import assert from "node:assert/strict";

import type { Cannot, Item, Json, Note, Saved, Store } from "../../src/store/index.ts";
import { numberOf } from "./items.ts";

export const textsIn = (store: Store): string[] => Array.from(store.items, ([, text]) => text);

const write = (value: Json | undefined): string => JSON.stringify(value ?? null);

/** Every third item has a note of its own, and is never given without it. */
export const notesOf = (some: readonly Item[]): Note[] =>
  some
    .map(({ text }) => numberOf(text))
    .filter((number) => number % 3 === 0)
    .map((number) => ({ name: `about ${number}`, value: number }));

/** One call to the store. Until it's answered, nobody knows what will be on the disk. */
interface Asked {
  readonly texts: ReadonlySet<string>;
  /** The last value for each name. */
  readonly notes: ReadonlyMap<string, string>;
  answer: "none" | "saved" | "can't";
}

export class Told {
  /** All the items that are on the disk, in order. */
  texts: string[] = [];
  /** The values that were on the disk at the start, or that were given since then and saved. */
  #notes = new Map<string, string>();
  /** The calls since then, in order. */
  #asked: Asked[] = [];
  #key: Uint8Array | null = null;
  /** After a power cut there can be pieces of what was never told, and they stay. */
  hasPieces = false;

  asks(items: readonly Item[], notes: readonly Note[]): Asked {
    const texts = new Set(items.map(({ text }) => text));
    const asked: Asked = { texts, notes: new Map(notes.map(({ name, value }) => [name, write(value)])), answer: "none" };
    this.#asked.push(asked);
    return asked;
  }

  hears(asked: Asked, { outcome }: Saved | Cannot, store: Store): void {
    asked.answer = outcome;
    if (outcome !== "saved") return;
    this.texts = textsIn(store);
    // From now on nothing of what had failed before may come back.
    this.#asked = this.#asked.filter(({ answer }) => answer !== "can't");
  }

  /** After a new start: whole, once, in order, and nothing that nobody gave or that was said to be gone. */
  check(store: Store): void {
    const now = textsIn(store);
    assert.deepEqual(now.slice(0, this.texts.length), this.texts, "what was saved is there, in order");
    assert.equal(new Set(now).size, now.length, "each is there once");
    for (const text of now.slice(this.texts.length)) {
      assert.ok(this.#asked.some(({ texts }) => texts.has(text)), `this can't be there: ${text.slice(0, 80)}`);
    }
    for (const name of new Set([...this.#notes.keys(), ...this.#asked.flatMap(({ notes }) => [...notes.keys()]), ...store.notes.keys()])) {
      // The last value that was saved, or any that somebody asked for after that.
      let values = [this.#notes.get(name) ?? "null"];
      for (const { notes, answer } of this.#asked) {
        const value = notes.get(name);
        if (value !== undefined) values = answer === "saved" ? [value] : [...values, value];
      }
      const value = write(store.notes.get(name));
      assert.ok(values.includes(value), `the note ${name} is ${value.slice(0, 80)}, not ${values.join(" or ").slice(0, 200)}`);
    }
    for (const { name } of notesOf([...store.items].map(([id, text]) => ({ id, text })))) {
      assert.ok(store.notes.has(name), `an item came without its note ${name}`);
    }
    if (this.#key !== null) assert.deepEqual(store.key(), this.#key, "the key is the same");
    if (!this.hasPieces) for (const { file, bad } of store.damage) assert.equal(bad, 0, `bad lines in ${file}`);
    this.texts = now;
    this.#notes = new Map([...store.notes].map(([name, value]) => [name, write(value)]));
    this.#asked = [];
    this.#key = store.key();
  }

  get notes(): ReadonlyMap<string, string> {
    return this.#notes;
  }
}
