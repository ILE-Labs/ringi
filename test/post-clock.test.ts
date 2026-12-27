// The desk where the relays' messages are worked through.

import assert from "node:assert/strict";
import { test } from "node:test";

import { CLOCK, Desk, Later } from "../src/post/clock.ts";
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
  // More than there's time for in this test, but not without end: then it can fail.
  desk.add(worker("a flood", 50_000, 5));
  desk.add(worker("two messages", 2, 5));
  await time.pass(0);
  // Then the first slice is over.
  assert.deepEqual(did.slice(0, 5), ["a flood", "two messages", "a flood", "two messages"]);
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

test("what's still to be done can all be called off at once", async () => {
  const time = new Time();
  const later = new Later(time);
  const did: string[] = [];
  later.after(10, () => did.push("ten"));
  const stop = later.after(20, () => did.push("twenty"));
  const end = later.add(() => did.push("ended"));
  later.after(30, () => did.push("thirty"));
  await time.pass(10);
  stop();
  end();
  end();
  await time.pass(10);
  assert.deepEqual(did, ["ten", "ended"]);
  later.add(() => did.push("and this"));
  later.clear();
  await time.pass(60);
  assert.deepEqual(did, ["ten", "ended", "and this"]);
  later.after(1, () => did.push("again"));
  await time.pass(1);
  assert.equal(did.at(-1), "again");
});

test("the usual clock never goes back, and can be told not to", async () => {
  const start = CLOCK.now();
  let count = 0;
  CLOCK.after(1, () => void (count += 1))();
  await new Promise<void>((resolve) => void CLOCK.after(20, resolve));
  assert.equal(count, 0);
  assert.ok(CLOCK.now() - start >= 19);
});
