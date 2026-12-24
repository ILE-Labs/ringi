// A disk for tests, in memory. Writing takes a while, it can fail, and the program can be killed at any moment: then
// what was being written is there or it isn't, and nobody was told.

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

  constructor(clock: Clock, random: () => number = () => 0.5) {
    this.#clock = clock;
    this.#random = random;
  }

  /** The store, for a program that starts now. The one before is dead. */
  open(): Store {
    const program = (this.#program += 1);
    const write = (what: () => void): Promise<Outcome> =>
      new Promise((resolve) => {
        this.#clock.after(this.takes, () => {
          if (this.isFull) return resolve({ outcome: "can't" });
          const isAlive = program === this.#program;
          if (isAlive || this.#random() < 0.5) what();
          if (isAlive) resolve({ outcome: "saved" });
        });
      });
    return {
      items: this.items,
      notes: this.notes,
      add: (items) =>
        write(() => {
          for (const { id, text } of items) this.items.set(id, text);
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
    this.#program += 1;
  }
}
