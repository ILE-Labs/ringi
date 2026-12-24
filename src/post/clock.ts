// The time for waiting, the work that has to wait its turn, and chance: tests bring their own.

import { randomInt } from "node:crypto";

import { SLICE } from "./limits.ts";

/** Between 0 and 1, and nobody can foresee it. */
export const CHANCE = (): number => randomInt(2 ** 32) / 2 ** 32;

export interface Clock {
  /** Milliseconds, from any moment on. It never goes back, whatever happens to the computer's date. */
  readonly now: () => number;
  /** Does something later, unless what this gives back is called before. */
  readonly after: (milliseconds: number, what: () => void) => () => void;
}

export const CLOCK: Clock = {
  now: () => performance.now(),
  after: (milliseconds, what) => {
    const timer = setTimeout(what, milliseconds);
    return () => clearTimeout(timer);
  },
};

/** What's still to be done later, or to be ended: it can all be called off at once. */
export class Later {
  readonly #clock: Clock;
  readonly #stops = new Set<() => void>();

  constructor(clock: Clock) {
    this.#clock = clock;
  }

  /** Does something later, unless what this gives back is called before, or `clear`. */
  after(milliseconds: number, what: () => void): () => void {
    const stop = this.add(
      this.#clock.after(milliseconds, () => {
        this.#stops.delete(stop);
        what();
      }),
    );
    return stop;
  }

  /** Something that `clear` has to end. What this gives back ends it before. */
  add(end: () => void): () => void {
    const stop = () => {
      if (this.#stops.delete(stop)) end();
    };
    this.#stops.add(stop);
    return stop;
  }

  clear(): void {
    for (const stop of [...this.#stops]) stop();
  }
}

/** Somebody whose work comes in pieces. */
export interface Worker {
  /** Does one piece, and says whether there's more. */
  readonly work: () => boolean;
}

/**
 * Where the relays' messages are worked through, one of each relay in turn. A relay that sends without end can't keep
 * the others' messages waiting for long, nor the rest of the program.
 */
export class Desk {
  readonly #clock: Clock;
  readonly #waiting: Worker[] = [];
  #stop: (() => void) | undefined;

  constructor(clock: Clock) {
    this.#clock = clock;
  }

  /** The worker has work, and isn't in line yet. */
  add(worker: Worker): void {
    this.#waiting.push(worker);
    this.#stop ??= this.#clock.after(0, this.#run);
  }

  readonly #run = (): void => {
    const start = this.#clock.now();
    let took = 0;
    while (this.#waiting.length > 0 && took < SLICE) {
      const worker = this.#waiting.shift()!;
      if (worker.work()) this.#waiting.push(worker);
      took = this.#clock.now() - start;
    }
    this.#stop = this.#waiting.length > 0 ? this.#clock.after(took, this.#run) : undefined;
  };

  close(): void {
    this.#waiting.length = 0;
    this.#stop?.();
    this.#stop = undefined;
  }
}
