// Notes on the disk, for this computer only. Many are made at once, so they're written together, a moment later. If that
// fails, they're written with the next ones, or after a minute.

import { Later, type Clock } from "./clock.ts";
import { NOTE_AGAIN, NOTE_SOON } from "./limits.ts";
import { isSaved, type Json, type Store } from "./outside.ts";

interface Due {
  /** Asked for when it's written: by then there may be a newer one. */
  readonly value: () => Json;
  readonly saved: (value: Json) => void;
}

export class Notebook {
  readonly #store: Store;
  readonly #later: Later;
  #due = new Map<string, Due>();
  #isWaiting = false;
  #writing: Promise<void> | undefined;

  constructor(store: Store, clock: Clock) {
    this.#store = store;
    this.#later = new Later(clock);
  }

  read(name: string): Json {
    return this.#store.notes.get(name) ?? null;
  }

  /** Writes a note soon. `saved` hears of it once it's on the disk. */
  write(name: string, value: () => Json, saved: (value: Json) => void = () => {}): void {
    this.#due.set(name, { value, saved });
    this.#wait(NOTE_SOON);
  }

  #wait(milliseconds: number): void {
    if (this.#isWaiting || this.#writing !== undefined) return;
    this.#isWaiting = true;
    this.#later.after(milliseconds, () => {
      this.#isWaiting = false;
      this.#writing = this.#write();
    });
  }

  async #write(): Promise<void> {
    const due = [...this.#due].map(([name, { value, saved }]) => ({ name, value: value(), saved }));
    const before = this.#due;
    this.#due = new Map();
    const isDone = isSaved(await this.#store.note(due.map(({ name, value }) => ({ name, value }))));
    this.#writing = undefined;
    // What's newer stays: each note is asked for when it's written.
    if (!isDone) this.#due = new Map([...before, ...this.#due]);
    if (this.#due.size > 0) this.#wait(isDone ? NOTE_SOON : NOTE_AGAIN);
    if (isDone) for (const { value, saved } of due) saved(value);
  }

  /** Writes what's still due, at the end. */
  async close(): Promise<void> {
    this.#later.clear();
    await this.#writing;
    this.#later.clear();
    if (this.#due.size > 0) await this.#write();
    this.#later.clear();
  }
}
