// Time that passes only when a test says so: a day in no time, and always in the same order.

import type { Clock } from "../../src/post/clock.ts";

interface Due {
  readonly at: number;
  readonly order: number;
  what: (() => void) | undefined;
}

const isBefore = (a: Due, b: Due) => a.at < b.at || (a.at === b.at && a.order < b.order);

export class Time implements Clock {
  #now = 0;
  #order = 0;
  /** A heap: what's due first is in front. */
  readonly #due: Due[] = [];

  readonly now = (): number => this.#now;

  readonly after = (milliseconds: number, what: () => void): (() => void) => {
    const due: Due = { at: this.#now + Math.max(0, milliseconds), order: (this.#order += 1), what };
    const heap = this.#due;
    let at = heap.push(due) - 1;
    while (at > 0) {
      const above = (at - 1) >> 1;
      if (!isBefore(due, heap[above]!)) break;
      heap[at] = heap[above]!;
      at = above;
    }
    heap[at] = due;
    return () => void (due.what = undefined);
  };

  #first(): Due | undefined {
    const heap = this.#due;
    const first = heap[0];
    const last = heap.pop();
    if (first === undefined || last === undefined || heap.length === 0) return first;
    let at = 0;
    for (;;) {
      let below = 2 * at + 1;
      if (below >= heap.length) break;
      if (below + 1 < heap.length && isBefore(heap[below + 1]!, heap[below]!)) below += 1;
      if (!isBefore(heap[below]!, last)) break;
      heap[at] = heap[below]!;
      at = below;
    }
    heap[at] = last;
    return first;
  }

  /** Lets time pass, with everything that's due in it, and with what that sets off without waiting. */
  async pass(milliseconds: number, until: () => boolean = () => false): Promise<void> {
    const end = this.#now + milliseconds;
    await settled();
    while (!until()) {
      const next = this.#due[0];
      if (next === undefined || next.at > end) break;
      this.#first();
      if (next.what === undefined) continue;
      this.#now = next.at;
      next.what();
      await settled();
    }
    if (!until()) this.#now = Math.max(this.#now, end);
  }
}

/**
 * Once every promise that can be kept now has been: a tick comes after all of them. A round of the event loop would do as
 * well, but on some computers it takes forty times as long, and a day in here has very many of these.
 */
const settled = () => new Promise<void>((resolve) => process.nextTick(resolve));
