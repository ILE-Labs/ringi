// A disk for tests, in memory. Writing takes a while, it can fail, and the program can be killed at any moment: then
// what was being written is there or it isn't, and nobody was told. An item is written once.

import assert from "node:assert/strict";

import type { Clock } from "../../src/post/clock.ts";
import type { Json, Outcome, Store } from "../../src/post/outside.ts";

export class Disk {
  readonly items = new Map<string, string>();
  readonly notes = new Map<string, Json>();
  readonly #clock: Clock;
  readonly #random: () => number;
  /** How long writing takes. */
  takes = 2;
  /** Nothing can be written: it's full. */
  isFull = false;
  /** How many notes were written, and how many items. */
  written = 0;
  added = 0;
  #program = 0;
  #isAlive = false;

  constructor(clock: Clock, random: () => number = () => 0.5) {
    this.#clock = clock;
    this.#random = random;
  }

  /** The store, for a program that starts now. The one before is dead, and what it hasn't written by now never comes. */
  open(): Store {
    const program = (this.#program += 1);
    this.#isAlive = true;
    const write = (what: () => void): Promise<Outcome> =>
      new Promise((resolve) => {
        this.#clock.after(this.takes, () => {
          if (program !== this.#program) return;
          if (this.isFull) return resolve({ outcome: "can't" });
          if (this.#isAlive || this.#random() < 0.5) what();
          if (this.#isAlive) resolve({ outcome: "saved" });
        });
      });
    return {
      items: this.items,
      notes: this.notes,
      add: (items) =>
        write(() => {
          for (const { id, text } of items) {
            assert.ok(!this.items.has(id), "an item that's there already was written once more");
            this.items.set(id, text);
          }
          this.added += items.length;
        }),
      note: (notes) =>
        write(() => {
          for (const { name, value } of notes) {
            this.written += 1;
            if (value === null) this.notes.delete(name);
            // What comes back was read from a line of text.
            else this.notes.set(name, JSON.parse(JSON.stringify(value)) as Json);
          }
        }),
    };
  }

  kill(): void {
    this.#isAlive = false;
  }
}
