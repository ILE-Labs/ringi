// Looks again and again for as long as Ringi runs. The nodes are public, so how often depends on what's going on.

import { setTimeout as sleep } from "node:timers/promises";

import type { Clocks } from "./outside.ts";
import type { Running } from "./run.ts";

/**
 * soon: a payment is on its way, something lies at this member's Neuron, or something has just been written or come in.
 * later: a request waits for people, and that can take days. seldom: nothing is open.
 */
export type Pace = "soon" | "later" | "seldom";

/** Milliseconds between two looks. The page calls what's older than ten minutes "not up to date". */
export type Pauses = Readonly<Record<Pace, number>>;
export const PAUSES: Pauses = { soon: 10_000, later: 60_000, seldom: 180_000 };

/** The first look comes at once. This comes back when the signal says that it's over, and the last look has ended. */
export async function keepLooking(
  { look, pace }: Pick<Running, "look" | "pace">,
  { now, passed }: Clocks,
  signal: AbortSignal,
  pauses: Pauses = PAUSES,
): Promise<void> {
  let last: { readonly now: number; readonly passed: number } | null = null;
  while (!signal.aborted) {
    const pause = pauses[pace()];
    // While a computer sleeps, only one of its two clocks may go on.
    const gone = last === null ? Infinity : Math.max(passed() - last.passed, Math.abs(now() - last.now));
    // Every turn is as long as the shortest pause, and a timer can go off a little early.
    if (pause <= pauses.soon || gone >= pause) {
      last = { now: now(), passed: passed() };
      await look();
    }
    // The pace can change at any moment: a member asks for something.
    await sleep(pauses.soon, undefined, { signal }).catch(() => {});
  }
}
