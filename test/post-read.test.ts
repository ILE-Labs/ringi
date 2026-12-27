// Reading what a relay has: all of it, once, whatever the relay does. In time that passes only when the test says so.

import assert from "node:assert/strict";
import { test } from "node:test";

import type { NostrEvent } from "../src/nostr/event.ts";
import { Desk } from "../src/post/clock.ts";
import { CHECKED } from "../src/post/limits.ts";
import { Reading } from "../src/post/read.ts";
import { Relay } from "../src/post/relay.ts";
import { KEPT, PASSING } from "../src/post/wrap.ts";
import { Keeper } from "./post/keeper.ts";
import { Time } from "./post/time.ts";

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const me = "a".repeat(64);
/** The time outside when a test begins, in seconds. */
const START = 1_800_000_000;

let made = 0;
/** A wrap for me, as far as reading looks at it. */
const wrapAt = (created_at: number, kind: number = KEPT): NostrEvent => ({
  id: (made += 1).toString(16).padStart(64, "0"),
  pubkey: "b".repeat(64),
  created_at,
  kind,
  tags: [["p", me]],
  content: "",
  sig: "c".repeat(128),
});
const wrapsAt = (times: readonly number[]) => times.map((time) => wrapAt(time));

interface Desktop {
  readonly time: Time;
  readonly keeper: Keeper;
  readonly relay: Relay;
  readonly reading: Reading;
  /** What was taken, in order, each once. */
  readonly taken: string[];
  /** How often something came that had been taken before. */
  again: number;
  /** What a wrap costs that wasn't there before. */
  cost: number;
  /** The time outside goes on by so much more than here. */
  ahead: number;
  isTimeKnown: boolean;
  readonly now: () => number;
}

/** Somebody who reads from one relay. */
function reader(since?: number, delay?: () => number): Desktop {
  const time = new Time();
  const now = () => START + at.ahead + Math.floor(time.now() / 1_000);
  const keeper = new Keeper("wss://relay.example/", time, now, delay);
  const relay = new Relay(keeper.address, keeper.dial, time, new Desk(time), () => 0.5);
  const seen = new Set<string>();
  const take = ({ id }: NostrEvent) => {
    if (seen.has(id)) return (at.again += 1), 1;
    seen.add(id);
    at.taken.push(id);
    return at.cost;
  };
  const reading = new Reading(relay, time, { me, time: () => (at.isTimeKnown ? now() : undefined), take }, since);
  const at: Desktop = { time, keeper, relay, reading, taken: [], again: 0, cost: 0, ahead: 0, isTimeKnown: true, now };
  return at;
}
const start = ({ relay, reading }: Desktop) =>
  relay.start({ opened: () => reading.opened(), lost: () => reading.lost(), next: () => undefined });

const ids = (events: readonly NostrEvent[]) => events.map(({ id }) => id).sort();
const pagesOf = ({ keeper }: Desktop) => keeper.asked.filter(({ kinds, limit }) => kinds?.[0] === KEPT && limit !== 1);

test("everything that a relay has for me is read, page by page, and what comes later too", async () => {
  const at = reader();
  // Three each with the same time, so that a page ends between them.
  const old = wrapsAt(Array.from({ length: 1_734 }, (_, i) => START - 10 - Math.floor(i / 3)));
  at.keeper.put(...old, ...[wrapAt(START - 5)].map((event) => ({ ...event, tags: [["p", "d".repeat(64)]] })));
  start(at);
  // Something comes while it still reads.
  const between = wrapAt(START - 100_000);
  at.time.after(35, () => at.keeper.meet(() => {}, () => {}).hear(JSON.stringify(["EVENT", between])));
  await at.time.pass(5 * SECOND);
  assert.deepEqual([...at.taken].sort(), ids([...old, between]));
  assert.equal(at.reading.isWhole, true);
  assert.ok(pagesOf(at).length <= 6, String(pagesOf(at).length));
  assert.ok(at.again <= 12, `${at.again} came twice`);
  // Lists are of no use after a while, whatever a relay keeps.
  assert.deepEqual(at.keeper.asked.filter(({ kinds }) => kinds?.[0] === PASSING).map(({ since }) => since), [START - 600]);
  const [later, list] = [wrapAt(START - 150_000), wrapAt(START, PASSING)];
  at.keeper.meet(() => {}, () => {}).hear(JSON.stringify(["EVENT", later]));
  at.keeper.meet(() => {}, () => {}).hear(JSON.stringify(["EVENT", list]));
  await at.time.pass(SECOND);
  assert.deepEqual(at.taken.slice(-2), ids([later, list]));
});

test("more wraps with one time than a relay gives at once don't keep it from the older ones", async () => {
  const at = reader();
  const older = wrapsAt([START - 9_000, START - 9_001]);
  at.keeper.put(...older, ...wrapsAt(Array(700).fill(START - 50)));
  start(at);
  await at.time.pass(5 * SECOND);
  assert.equal(at.taken.length, 502);
  assert.deepEqual(at.taken.slice(-2).sort(), ids(older));
  assert.equal(at.reading.isWhole, true);
});

test("a relay that breaks off in the middle of each answer is read to the end all the same", async () => {
  const at = reader();
  const old = wrapsAt(Array.from({ length: 100 }, (_, i) => START - 10 - 7 * i));
  at.keeper.put(...old);
  at.keeper.breaksOffAfter = 7;
  start(at);
  // Something comes while nobody is connected. It's younger than what's being read, and not the youngest of all.
  const between = wrapAt(START - 12);
  at.time.after(20 * SECOND, () => at.keeper.put(between));
  await at.time.pass(2 * MINUTE);
  assert.deepEqual([...at.taken].sort(), ids(at.taken.includes(between.id) ? [...old, between] : old));
  await at.time.pass(20 * MINUTE);
  assert.deepEqual([...at.taken].sort(), ids([...old, between]));
});

test("what came while I was away is read, however old it says it is, and what I've read isn't given again", async () => {
  const at = reader(START - 3 * 86_400);
  const [read, new1, new2] = wrapsAt([START - 4 * 86_400, START - 2.9 * 86_400, START - 60]);
  at.keeper.put(read!, new1!, new2!);
  start(at);
  await at.time.pass(5 * SECOND);
  assert.deepEqual([...at.taken].sort(), ids([new1!, new2!]));
  // From here on it's known what was read: three days before this moment, whatever comes.
  assert.equal(at.reading.since, START - 3 * 86_400);
  await at.time.pass(HOUR);
  assert.ok(at.reading.since! >= START + 3_600 - 120 - 3 * 86_400);
  at.keeper.isDown = true;
  at.keeper.hangUp();
  await at.time.pass(2 * DAY);
  assert.ok(at.reading.since! <= START + 3_600 - 3 * 86_400);
  const back = wrapAt(at.now() - 4 * 86_400);
  at.keeper.put(back);
  at.keeper.isDown = false;
  await at.time.pass(20 * MINUTE);
  assert.deepEqual(at.taken.slice(-1), [back.id]);
});

test("a connection that never lasts doesn't bring the same wraps every time", async () => {
  const at = reader();
  at.keeper.put(...wrapsAt(Array.from({ length: 50 }, (_, i) => START - i)));
  start(at);
  for (let i = 0; i < 60; i += 1) {
    await at.time.pass(MINUTE);
    at.keeper.hangUp();
  }
  const through = pagesOf(at).filter(({ until }) => until === undefined).length;
  assert.ok(through >= 4 && through <= 7, `${through} times through in an hour`);
});

test("a computer that slept doesn't take what it missed for read", async () => {
  const at = reader();
  start(at);
  await at.time.pass(HOUR);
  const since = at.reading.since!;
  // Five days in which nothing here goes on. The relay has hung up, and nobody could say so.
  at.ahead += 5 * 86_400;
  const [early, late] = wrapsAt([START + 0.5 * 86_400, START + 4 * 86_400]);
  at.keeper.put(early!, late!);
  at.keeper.forgetQuestions();
  await at.time.pass(3 * MINUTE);
  assert.deepEqual([...at.taken].sort(), ids([early!, late!]));
  assert.ok(since <= START + 3_600 - 3 * 86_400);
});

test("a relay that has forgotten what was asked is asked again", async () => {
  const at = reader();
  start(at);
  await at.time.pass(HOUR);
  at.keeper.forgetQuestions();
  const [missed, list] = [wrapAt(START - 86_400), wrapAt(START + 6 * 3_600 + 200, PASSING)];
  at.keeper.put(missed);
  await at.time.pass(5 * HOUR + MINUTE);
  at.keeper.meet(() => {}, () => {}).hear(JSON.stringify(["EVENT", list]));
  await at.time.pass(MINUTE);
  assert.deepEqual([...at.taken].sort(), ids([missed, list]));
});

test("a relay that doesn't answer is asked again after a minute, then less and less often", async () => {
  const at = reader();
  const old = wrapAt(START - 9);
  at.keeper.put(old);
  at.keeper.declines = () => "error: not now";
  start(at);
  await at.time.pass(DAY);
  const times = at.keeper.asked.length;
  assert.ok(times >= 3 * 24 && times <= 3 * 40, `asked ${times} times in a day`);
  assert.equal(at.reading.isWhole, false);
  assert.equal(at.reading.since, undefined);
  at.keeper.declines = () => undefined;
  await at.time.pass(HOUR + MINUTE);
  assert.deepEqual(at.taken, [old.id]);
  assert.equal(at.reading.isWhole, true);

  // Only the question that stays open: from then on something may come that nobody tells me of.
  const since = at.reading.since!;
  at.keeper.declines = ({ limit }) => (limit === 1 ? "error: too much" : undefined);
  at.keeper.hangUp();
  await at.time.pass(5 * HOUR);
  assert.equal(at.reading.isWhole, false);
  assert.ok(at.reading.since! >= since);
});

test("a relay that makes things up for ever gets a rest, and a little memory", async () => {
  const at = reader();
  at.cost = CHECKED;
  let given = 0;
  at.keeper.invents = ({ until = START, kinds, limit }) =>
    limit === 1 || kinds?.[0] === PASSING ? [] : wrapsAt(Array.from({ length: 500 }, (_, i) => until - 1 - i));
  const count = () => (given = at.taken.length);
  start(at);
  await at.time.pass(HOUR);
  assert.ok(count() >= 20_000 && given <= 20_500, `${given} in the first hour`);
  await at.time.pass(3 * HOUR);
  assert.ok(count() >= 60_000 && given <= 82_000, `${given} in four hours`);
  // It can't end the rest by hanging up, nor bring one more page each time.
  await at.time.pass(5 * MINUTE);
  const before = count();
  for (let i = 0; i < 40; i += 1) {
    at.keeper.hangUp();
    await at.time.pass(MINUTE);
  }
  assert.equal(count(), before);
  await at.time.pass(HOUR);
  assert.ok(count() > before);

  // Always the same time: it goes on to the next one after a while.
  const same = reader();
  same.cost = CHECKED;
  const untils = new Set<number>();
  same.keeper.invents = ({ until = START, limit }) => {
    untils.add(until);
    return limit === 1 ? [] : wrapsAt(Array(500).fill(until));
  };
  start(same);
  await same.time.pass(HOUR);
  assert.ok(untils.size >= 3 && untils.size <= 6, `${untils.size} times`);
});

test("what wasn't asked for doesn't count for where to go on", async () => {
  const at = reader(START - 1_000);
  const mine = wrapsAt([START - 10, START - 20]);
  at.keeper.invents = ({ until, kinds, limit }) => {
    if (limit === 1 || kinds?.[0] === PASSING) return [];
    return until === undefined ? [mine[0]!, wrapAt(START - 5_000), mine[1]!] : [mine[1]!, wrapAt(until + 1)];
  };
  start(at);
  await at.time.pass(5 * SECOND);
  assert.deepEqual([...at.taken].sort(), ids(mine));
  assert.equal(at.reading.isWhole, true);
});

test("what couldn't be kept is read again, also when that was long ago", async () => {
  const at = reader();
  const [old, young] = wrapsAt([START - 30 * 86_400, START - 60]);
  at.keeper.put(old!, young!);
  start(at);
  await at.time.pass(HOUR);
  // The youngest one comes to whoever starts to listen, and once more with the others.
  assert.equal(at.again, 1);
  at.reading.again(old!.created_at);
  assert.equal(at.reading.since, old!.created_at);
  await at.time.pass(MINUTE);
  assert.equal(at.again, 4);
  assert.ok(at.reading.since! > START - 4 * 86_400);
  // At once, also when everything has just been read.
  at.reading.again(young!.created_at);
  await at.time.pass(MINUTE);
  assert.equal(at.again, 6);

  // And also while it's still being read, and that place is passed already.
  const middle = reader();
  middle.keeper.put(...wrapsAt(Array.from({ length: 1_600 }, (_, i) => START - i)));
  start(middle);
  await middle.time.pass(SECOND, () => middle.taken.length > 700);
  middle.reading.again(START - 3);
  await middle.time.pass(MINUTE);
  assert.equal(middle.taken.length, 1_600);
  assert.ok(middle.again > 700, `${middle.again} came twice`);
});

test("as long as nobody says what time it is, nothing counts as read for the next start", async () => {
  const at = reader();
  const old = wrapAt(START - 86_400);
  at.keeper.put(old);
  at.isTimeKnown = false;
  start(at);
  await at.time.pass(HOUR);
  assert.deepEqual(at.taken, [old.id]);
  assert.deepEqual([at.reading.isWhole, at.reading.since], [true, undefined]);
  at.isTimeKnown = true;
  await at.time.pass(10 * MINUTE);
  assert.ok(at.reading.since! > START - 3 * 86_400);
});
