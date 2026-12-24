// Looks again and again for as long as Ringi runs: every ten seconds while something is open, and now and then otherwise.

import { setTimeout as sleep } from "node:timers/promises";

import type { Clocks } from "./outside.ts";
import type { Running } from "./run.ts";

export interface Pauses {
  /** Milliseconds between two looks while something is open. */
  readonly busy: number;
  /** The same while nothing is. The page calls what's older than ten minutes "not up to date". */
  readonly idle: number;
}
export const PAUSES: Pauses = { busy: 10_000, idle: 180_000 };

/** The first look comes at once. This comes back when the signal says that it's over, and the last look has ended. */
export async function keepLooking(
  { look, isBusy }: Pick<Running, "look" | "isBusy">,
  { now, passed }: Clocks,
  signal: AbortSignal,
  { busy, idle }: Pauses = PAUSES,
): Promise<void> {
  let last: { readonly now: number; readonly passed: number } | null = null;
  while (!signal.aborted) {
    // Something can be asked for at any moment. While a computer sleeps, only one of its two clocks may go on.
    const gone = last === null ? Infinity : Math.max(passed() - last.passed, Math.abs(now() - last.now));
    if (isBusy() || gone >= idle) {
      last = { now: now(), passed: passed() };
      await look();
    }
    await sleep(busy, undefined, { signal }).catch(() => {});
  }
}
