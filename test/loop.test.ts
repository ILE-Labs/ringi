// When the running program looks: soon while something is open, seldom otherwise, and at once after a computer's sleep.

import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { keepLooking } from "../src/program/loop.ts";

const MINUTE = 60_000;

test("it looks at once, then at every turn while something is open, and every three minutes otherwise", async () => {
  // Each turn takes a millisecond here, and ten seconds by its clocks.
  let [now, passed, isOpen, looks] = [1_800_000_000_000, 0, false, 0];
  const over = new AbortController();
  const turn = () => {
    now += 10_000;
    passed += 10_000;
    return isOpen;
  };
  const running = { look: async () => void (looks += 1), isBusy: turn };
  const ended = keepLooking(running, { now: () => now, passed: () => passed }, over.signal, { busy: 1, idle: 3 * MINUTE });
  const during = async (turns: number): Promise<number> => {
    const [from, until] = [looks, passed + 10_000 * turns];
    while (passed < until) await sleep(1);
    return looks - from;
  };
  await sleep(5);
  assert.ok(looks >= 1, "the first one doesn't wait");
  const seldom = await during(36);
  assert.ok(seldom >= 1 && seldom <= 3, `${seldom} looks in six quiet minutes`);
  isOpen = true;
  assert.ok((await during(10)) >= 9);
  isOpen = false;
  await during(2);
  now += 8 * 60 * MINUTE;
  assert.ok((await during(2)) >= 1, "the computer has slept for a night, and only one of its clocks went on");
  over.abort();
  await ended;
  const then = looks;
  await sleep(10);
  assert.equal(looks, then, "nothing goes on after the end");
});
