// The time for waiting, and the work that has to wait its turn.

import { SLICE } from "./limits.ts";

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
