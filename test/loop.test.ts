// When the running program looks: soon while a payment is on its way, seldom when nothing is open, and at once after a
// computer's sleep.

import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { PAUSES, keepLooking, type Pace } from "../src/program/loop.ts";

const MINUTE = 60_000;

test("it looks at once, and then every ten seconds, every minute or every three, as things are", async (t) => {
  // Each turn takes a millisecond here, and ten seconds by its clocks.
  let [now, passed, looks] = [1_800_000_000_000, 0, 0];
  let pace: Pace = "seldom";
  const over = new AbortController();
  t.after(() => over.abort());
  const turn = (): Pace => {
    now += PAUSES.soon;
    passed += PAUSES.soon;
    return pace;
  };
  const running = { look: async () => void (looks += 1), pace: turn };
  const ended = keepLooking(running, { now: () => now, passed: () => passed }, over.signal, { ...PAUSES, soon: 1 });
  /** The seconds from one look to the next, on average, while so many minutes pass. A busy computer lets more pass. */
  const pauseDuring = async (minutes: number): Promise<number> => {
    const [from, began] = [looks, passed];
    while (passed < began + minutes * MINUTE) await sleep(1);
    return (passed - began) / 1000 / (looks - from);
  };
  const isAbout = (pause: number, seconds: number): void => {
    assert.ok(Math.abs(pause - seconds) <= seconds / 5, `${pause} seconds between two looks, not ${seconds}`);
  };
  await sleep(5);
  assert.ok(looks >= 1, "the first one doesn't wait");
  isAbout(await pauseDuring(60), 180);
  pace = "later";
  isAbout(await pauseDuring(20), 60);
  pace = "soon";
  isAbout(await pauseDuring(5), 10);
  pace = "seldom";
  await pauseDuring(1);
  now += 8 * 60 * MINUTE;
  const before = looks;
  await pauseDuring(0.5);
  assert.ok(looks > before, "the computer has slept for a night, and only one of its clocks went on");
  over.abort();
  await ended;
  const then = looks;
  await sleep(10);
  assert.equal(looks, then, "nothing goes on after the end");
});
