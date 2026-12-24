// The desk where the relays' messages are worked through.

import assert from "node:assert/strict";
import { test } from "node:test";

import { CLOCK, Desk } from "../src/post/clock.ts";
import { SLICE } from "../src/post/limits.ts";
import { Time } from "./post/time.ts";

test("one of each in turn, and as much rest as work", async () => {
  const time = new Time();
  let worked = 0;
  const desk = new Desk({ now: () => time.now() + worked, after: time.after });
  const did: string[] = [];
  const worker = (name: string, pieces: number, takes: number) => ({
    work: () => {
      did.push(name);
      worked += takes;
      return (pieces -= 1) > 0;
    },
  });
  desk.add(worker("a flood", Infinity, 5));
  desk.add(worker("two messages", 2, 5));
  await time.pass(0);
  // Then the first slice is over.
  assert.deepEqual(did, ["a flood", "two messages", "a flood", "two messages"]);
  await time.pass(19);
  assert.equal(did.length, 4);
  await time.pass(1);
  assert.equal(did.length, 8);

  const before = worked;
  await time.pass(60_000);
  assert.ok(Math.abs(worked - before - 60_000) <= SLICE, "half of the time, not more");
  desk.close();
  const { length } = did;
  await time.pass(60_000);
  assert.equal(did.length, length);
  desk.add(worker("something new", 1, 1));
  await time.pass(60_000);
  assert.equal(did.length, length + 1);
});

test("the usual clock never goes back, and can be told not to", async () => {
  const start = CLOCK.now();
  let count = 0;
  CLOCK.after(1, () => void (count += 1))();
  await new Promise<void>((resolve) => void CLOCK.after(20, resolve));
  assert.equal(count, 0);
  assert.ok(CLOCK.now() - start >= 19);
});
