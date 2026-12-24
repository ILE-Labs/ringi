// Whether this computer's clock is far off. What's written here carries its time, and the relays turn away what comes
// from the future. Blocks have times too, and no node takes one that's more than 15 seconds ahead of its own clock.

import type { DatedBlock } from "../chain/index.ts";
import type { Trouble } from "./group.ts";
import type { Clocks, Outside } from "./outside.ts";

const MINUTE = 60_000;
/** A block can't be further ahead than 15 seconds. The rest is for the way here, and for clocks that are nearly right. */
const AHEAD = 2 * MINUTE;
/** Blocks come every few seconds. Now and then one takes minutes. */
const BEHIND = 30 * MINUTE;
/** So long an answer holds, unless the clock jumps. */
const HOLDS = 10 * MINUTE;

const SLOW: Trouble = Object.freeze({
  about: "clock",
  reason: "clock.slow",
  sentence: "This computer's clock is slow: the newest blocks are from later than it says. Set it right, or what you write gets a wrong time.",
});
const FAST: Trouble = Object.freeze({
  about: "clock",
  reason: "clock.fast",
  sentence:
    "This computer's clock is fast, or both public nodes have stood still for half an hour. Look at the clock: if it's wrong, what you write gets a wrong time.",
});

/** What two newest blocks say of a clock. One node alone could have made up its block, so it takes both. */
export function troubleWith(now: number, [one, two]: readonly [DatedBlock, DatedBlock]): Trouble | null {
  if (Math.min(one.time, two.time) - now > AHEAD) return SLOW;
  return now - Math.max(one.time, two.time) > BEHIND ? FAST : null;
}

/** Compares the clock with the chain now and then, and whenever it has jumped. */
export class ClockCheck {
  readonly #nodes: Outside["nodes"];
  readonly #clocks: Clocks;
  /** When both nodes last answered, by both of this computer's clocks. */
  #last: { readonly now: number; readonly passed: number } | null = null;
  trouble: Trouble | null = null;

  constructor({ nodes, clocks }: Outside) {
    this.#nodes = nodes;
    this.#clocks = clocks;
  }

  async check(): Promise<void> {
    const [now, passed] = [this.#clocks.now(), this.#clocks.passed()];
    if (this.#last !== null) {
      const gone = passed - this.#last.passed;
      const hasJumped = Math.abs(now - this.#last.now - gone) > MINUTE;
      if (!hasJumped && gone < HOLDS) return;
    }
    const [one, two] = await this.#nodes.newestBlocks();
    if (!one.ok || !two.ok) return;
    this.#last = { now: this.#clocks.now(), passed: this.#clocks.passed() };
    this.trouble = troubleWith(this.#last.now, [one.block, two.block]);
  }
}
