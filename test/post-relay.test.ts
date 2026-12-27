// One relay, played by hand, in a time that passes when the test says so.

import assert from "node:assert/strict";
import { test } from "node:test";

import { CHECKED, DEAD, PATIENCE, REFUSED, TOO_MUCH, WAITING } from "../src/post/limits.ts";
import { refusalIn, type Asking, type Refusal } from "../src/post/relay.ts";
import type { NostrEvent } from "../src/nostr/event.ts";
import { played, type Played } from "./post/line.ts";

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

/** What an answer brought, in order. */
interface Told extends Asking {
  readonly told: unknown[];
}
const listener = (cost: (value: unknown) => number = () => 0): Told => {
  const told: unknown[] = [];
  return {
    told,
    event: (value) => {
      told.push(value);
      return cost(value);
    },
    end: () => void told.push("end"),
    refused: (reason) => void told.push(`refused: ${reason}`),
  };
};

/** An event as far as a relay looks at it here. */
const event = (id: string) => ({ id }) as NostrEvent;
/** Hands in an event with this id, and keeps what became of it. */
function hand({ hopper, relay }: Played, id: string, said: string[] = []): string[] {
  hopper.push({ event: event(id), done: (what) => void said.push(`${id}: ${what}`) });
  relay.wake();
  return said;
}

test("a question goes out, its answer comes in, and it's taken away", async () => {
  const at = await played();
  const about = listener();
  const enough = at.relay.ask({ kinds: [1059], "#p": ["ab"], limit: 2 }, about);
  assert.deepEqual(at.call().came, [["REQ", "1", { kinds: [1059], "#p": ["ab"], limit: 2 }]]);
  assert.deepEqual(at.relay.standing, { state: "starting" });

  const { say } = at.call();
  say("EVENT", "1", "a");
  say("EVENT", "2", "for a question that nobody asked");
  say("EVENT", "1", "b");
  say("EVENT", "1", "one more than was asked for");
  say("EOSE", "1");
  say("EOSE", "1");
  say("EVENT", "1", "live");
  await at.time.pass(SECOND);
  assert.deepEqual(about.told, ["a", "b", "end", "live"]);
  assert.deepEqual(at.relay.standing, { state: "fine" });

  enough();
  enough();
  assert.deepEqual(at.call().came.slice(1), [["CLOSE", "1"]]);
  say("EVENT", "1", "after the end");
  await at.time.pass(SECOND);
  assert.equal(about.told.length, 4);
});

test("a relay that doesn't answer, or stops in the middle: the question ends after half a minute", async () => {
  const at = await played();
  const [never, begun, whole] = [listener(), listener(), listener()];
  for (const each of [never, begun, whole]) at.relay.ask({ limit: 9 }, each);
  const { say } = at.call();
  say("EOSE", "3");
  await at.time.pass(20 * SECOND);
  say("EVENT", "2", "a");
  await at.time.pass(20 * SECOND);
  assert.deepEqual(never.told, ["refused: silent"]);
  assert.deepEqual(begun.told, ["a"]);
  await at.time.pass(20 * SECOND);
  assert.deepEqual(begun.told, ["a", "refused: silent"]);
  assert.deepEqual(at.relay.standing, { state: "refuses", reason: "silent" });
  await at.time.pass(20 * SECOND);
  assert.deepEqual(whole.told, ["end"], "a question that was answered stays open");
});

test("the reasons for a refusal, as relays write them", async () => {
  // What relays said on 8 December 2026, and what strfry 1.1.3 says in its source.
  for (const [text, reason] of [
    ["auth-required: we only serve wraps to their readers", "auth-required"],
    ["ERROR: auth-required: requested filter requires authentication", "auth-required"],
    ["rate-limited: you are noting too much", "rate-limited"],
    ["invalid: event too large: 76965", "invalid"],
    ["invalid: created_at too late", "time"],
    ["invalid: created_at too early", "time"],
    ["invalid: ephemeral event expired", "time"],
    ["blocked: pubkey not admitted", "blocked"],
    ["restricted: must be published by the author", "restricted"],
    ["pow: difficulty 25>=24", "pow"],
    ["error: could not connect to the database", "error"],
    ["ERROR: bad req: too many tags in filter", "other"],
    ["Policy violated and pubkey is not in our web of trust.", "other"],
    ["Write error: disk full", "other"],
    ["", "other"],
    [undefined, "other"],
    [{ auth: "auth-required:" }, "other"],
    ["x".repeat(500_000), "other"],
  ] as readonly (readonly [unknown, Refusal])[]) {
    assert.equal(refusalIn(text), reason, String(text).slice(0, 60));
    const at = await played();
    const about = listener();
    at.relay.ask({ limit: 9 }, about);
    at.call().say("CLOSED", "1", text);
    await at.time.pass(SECOND);
    assert.deepEqual(about.told, [`refused: ${reason}`]);
    assert.deepEqual(
      at.relay.standing,
      reason === "auth-required" ? { state: "wants-login" } : { state: "refuses", reason },
    );
  }
});

test("two events a second are handed in at most, and each hears what became of it", async () => {
  const at = await played();
  const said: string[] = [];
  for (const id of ["a", "b", "c", "d"]) hand(at, id, said);
  const { came, say } = at.call();
  const ids = () => came.map(([type, sent]) => `${type} ${(sent as NostrEvent).id}`);
  assert.deepEqual(ids(), ["EVENT a"]);
  await at.time.pass(499);
  assert.deepEqual(ids(), ["EVENT a"]);
  await at.time.pass(1_001);
  assert.deepEqual(ids(), ["EVENT a", "EVENT b", "EVENT c", "EVENT d"]);

  say("OK", "b", true, "");
  say("OK", "b", false, "invalid: too late to say so");
  say("OK", "c", false, "invalid: event too large: 76965");
  say("OK", "z", true, "nobody handed that in");
  await at.time.pass(SECOND);
  assert.deepEqual(said, ["b: taken", "c: invalid"]);
  assert.deepEqual(at.relay.standing, { state: "refuses", reason: "invalid" });
  await at.time.pass(15 * SECOND);
  assert.deepEqual(said, ["b: taken", "c: invalid", "a: silent", "d: silent"]);

  // As much time as you like without anything to do, and then at once.
  await at.time.pass(MINUTE);
  hand(at, "e", said);
  assert.equal(ids().at(-1), "EVENT e");
});

/** When the relay was handed something, as long as it says `answer` to everything. */
async function pauses(answer: readonly unknown[], hours: number): Promise<number[]> {
  const at = await played();
  const times: number[] = [];
  at.relay.ask({ limit: 1 }, listener());
  at.call().say("EOSE", "1");
  const waiting = () =>
    hand(at, String(times.length)) && at.call().came.flatMap(([type, sent]) => (type === "EVENT" ? [sent] : []));
  waiting();
  while (at.time.now() < hours * HOUR) {
    const sent = waiting() as NostrEvent[];
    if (sent.length > times.length) {
      times.push(at.time.now());
      at.call().say("OK", sent.at(-1)!.id, false, ...answer);
    }
    // Something else keeps the connection alive.
    at.call().say("NOTICE", "hello");
    await at.time.pass(5 * SECOND);
  }
  return times.slice(1).map((time, i) => Math.round((time - times[i]!) / SECOND));
}

test("a relay that has had too much gets a rest, a longer one each time, and more if it says so", async () => {
  assert.deepEqual((await pauses(["rate-limited: slow down"], 3)).slice(0, 8), [30, 60, 120, 240, 480, 960, 1_800, 1_800]);
  assert.deepEqual((await pauses(["rate-limited: slow down", "90000"], 1)).slice(0, 4), [90, 90, 120, 240]);
  // Nobody can make me wait for ever, nor not at all.
  assert.deepEqual((await pauses(["rate-limited: slow down", "999999999"], 3)).slice(0, 2), [3_600, 3_600]);
  assert.deepEqual((await pauses(["rate-limited: slow down", "-1"], 1)).slice(0, 2), [30, 60]);
  assert.deepEqual((await pauses(["rate-limited: slow down", 90_000], 1)).slice(0, 2), [30, 60]);
  assert.deepEqual([TOO_MUCH.most, REFUSED.most], [30 * MINUTE, HOUR]);
});

test("a relay that doesn't want me is asked again after five minutes, then less and less often", async () => {
  for (const [text, standing] of [
    ["auth-required: log in", { state: "wants-login" }],
    ["blocked: not you", { state: "refuses", reason: "blocked" }],
    ["We don't like this.", { state: "refuses", reason: "other" }],
  ] as const) {
    assert.deepEqual((await pauses([text], 5)).slice(0, 6), [300, 600, 1_200, 2_400, 3_600, 3_600], text);
    const at = await played();
    at.relay.ask({ limit: 1 }, listener());
    at.call().say("EOSE", "1");
    hand(at, "a");
    at.call().say("OK", "a", false, text);
    await at.time.pass(SECOND);
    assert.deepEqual(at.relay.standing, standing);
    // Once it takes something, all is well again.
    await at.time.pass(5 * MINUTE);
    hand(at, "b");
    at.call().say("OK", "b", true, "");
    await at.time.pass(SECOND);
    assert.deepEqual(at.relay.standing, { state: "fine" });
  }
});

test("a relay that takes things and doesn't have them afterwards", async () => {
  const at = await played();
  at.relay.ask({ limit: 1 }, listener());
  at.call().say("EOSE", "1");
  await at.time.pass(SECOND);
  for (const isThere of [false, false, true, false, false]) at.relay.gaveBack(isThere);
  assert.deepEqual(at.relay.standing, { state: "fine" });
  at.relay.gaveBack(false);
  assert.deepEqual(at.relay.standing, { state: "keeps-nothing" });
  at.relay.gaveBack(true);
  assert.deepEqual(at.relay.standing, { state: "fine" });
});

test("it connects again, slower and slower, and faster after a connection that was of use", async () => {
  let opens = false;
  const about = listener();
  const at = await played({ opened: () => void at.relay.ask({ limit: 5 }, about) }, () => opens);
  assert.deepEqual(at.relay.standing, { state: "starting" });
  const starts: number[] = [];
  while (at.time.now() < 2 * HOUR) {
    starts.push(at.time.now());
    // It hangs up as soon as somebody calls.
    at.call().ears.closed();
    const { length } = at.calls;
    await at.time.pass(HOUR, () => at.calls.length > length);
  }
  const waits = starts.slice(1).map((time, i) => Math.round((time - starts[i]!) / SECOND));
  assert.deepEqual(waits.slice(0, 11), [4, 8, 16, 32, 64, 128, 256, 512, 600, 600, 600]);
  assert.deepEqual(at.relay.standing, { state: "unreachable" });

  opens = true;
  await at.time.pass(15 * MINUTE, () => at.heard.includes("opened"));
  at.call().say("EVENT", at.call().came[0]![1], "something new");
  await at.time.pass(SECOND);
  assert.deepEqual(about.told, ["something new"]);
  at.call().ears.closed();
  const closed = at.time.now();
  await at.time.pass(HOUR, () => at.heard.filter((each) => each === "opened").length === 2);
  assert.ok(at.time.now() - closed <= 3 * SECOND);
});

test("a connection that never opens, and one that died without a word, are given up", async () => {
  const at = await played({}, () => false);
  await at.time.pass(14 * SECOND);
  assert.equal(at.call().isCut, false);
  await at.time.pass(2 * SECOND);
  assert.equal(at.call().isCut, true);

  const dead = await played();
  dead.call().isDead = true;
  await dead.time.pass(DEAD - 10 * SECOND);
  assert.ok(dead.call().pings > 0);
  assert.equal(dead.call().isCut, false);
  await dead.time.pass(30 * SECOND);
  assert.equal(dead.calls[0]!.isCut, true);
  assert.deepEqual(dead.heard.slice(0, 2), ["opened", "lost"]);
  assert.ok(dead.calls.length > 1);

  // One that says nothing but answers is alive.
  const quiet = await played();
  await quiet.time.pass(2 * HOUR);
  assert.equal(quiet.calls.length, 1);
});

test("what's lost with a connection is let known", async () => {
  const at = await played();
  const said = hand(at, "a");
  at.call().ears.closed();
  assert.deepEqual(said, ["a: lost"]);
  assert.deepEqual(at.heard, ["opened", "lost"]);
  // An answer on the old connection reaches nobody.
  await at.time.pass(MINUTE);
  at.call().say("OK", "a", true, "");
  await at.time.pass(SECOND);
  assert.deepEqual(said, ["a: lost"]);
});

test("what a relay said just before it hung up still counts", async () => {
  const at = await played();
  const about = listener();
  at.relay.ask({ limit: 9 }, about);
  const said = hand(at, "a");
  at.call().say("EVENT", "1", "one");
  at.call().say("OK", "a", true, "");
  at.call().say("EVENT", "1", "two");
  at.call().ears.closed();
  assert.deepEqual(at.heard, ["opened"]);
  await at.time.pass(SECOND);
  assert.deepEqual([about.told, said, at.heard], [["one", "two"], ["a: taken"], ["opened", "lost"]]);
});

test("rubbish of every kind does nothing", async () => {
  const at = await played();
  const about = listener();
  at.relay.ask({ limit: 9 }, about);
  const said = hand(at, "a");
  const { ears } = at.call();
  for (const text of [
    "",
    "null",
    "7",
    '"EVENT"',
    "{}",
    "[]",
    "[[]]",
    "[null,null,null]",
    '["EVENT"]',
    '["EVENT",1,{}]',
    '["EVENT",["1"],{}]',
    '["EOSE"]',
    '["EOSE",{"toString":1}]',
    '["OK"]',
    '["OK",null,true]',
    '["OK","b",true]',
    '["CLOSED"]',
    '["CLOSED",null,"auth-required: "]',
    '["NOTICE"]',
    '["NOTICE",{"a":1}]',
    '["AUTH","a challenge"]',
    '["event","1",{}]',
    '["__proto__","1",{}]',
    '["EVENT","__proto__",{}]',
    '["EVENT","constructor",{}]',
    '["EVENT","1",{}',
    "\u0000",
    "[".repeat(100_000),
    `${"[".repeat(100_000)}${"]".repeat(100_000)}`,
    `["EVENT","2",${"9".repeat(10_000)}]`,
  ]) {
    ears.text(text);
  }
  await at.time.pass(SECOND);
  assert.deepEqual([about.told, said, at.calls.length], [[], [], 1]);
  assert.deepEqual(at.relay.standing, { state: "starting" });
});

test("a relay that sends without end has to wait, and then it's hung up on", async () => {
  const at = await played();
  at.relay.ask({ limit: 9 }, listener());
  // While nothing is worked through, it isn't read any further.
  let sent = 0;
  while (!at.call().isHeld && sent <= WAITING.texts) {
    at.call().say("NOTICE", "hello");
    sent += 1;
  }
  assert.equal(sent, WAITING.texts);
  await at.time.pass(1);
  assert.equal(at.call().isHeld, false);

  // Large ones: a few are enough.
  at.call().say("NOTICE", "x".repeat(WAITING.characters));
  assert.equal(at.call().isHeld, true);
  await at.time.pass(1);
  assert.equal(at.call().isHeld, false);

  for (const [text, most] of [
    ['["NOTICE","hello"]', PATIENCE],
    [`["NOTICE","${"x".repeat(1_000_000)}"]`, PATIENCE / 1_000],
  ] as const) {
    const flood = await played();
    let count = 0;
    while (flood.calls.length === 1 && !flood.call().isCut && count <= most) {
      for (let i = 0; i < 60; i += 1) flood.call().ears.text(text);
      count += 60;
      await flood.time.pass(1);
    }
    assert.ok(count > most * 0.9 && count <= most + 60, String(count));
    assert.deepEqual(flood.relay.standing, { state: "refuses", reason: "floods" });
    await flood.time.pass(2 * MINUTE);
    assert.equal(flood.calls.length, 1, "it isn't called again soon");
    await flood.time.pass(MINUTE);
    assert.equal(flood.calls.length, 2);
  }
});

test("events that cost work and are of no use wear the patience out sooner, useful ones don't", async () => {
  const enough = PATIENCE / CHECKED;
  for (const [useful, most] of [
    ["none", enough],
    ["all", Infinity],
    ["one in a thousand", Infinity],
  ] as const) {
    const at = await played();
    let count = 0;
    const about = listener(() => {
      count += 1;
      return useful === "all" || (useful !== "none" && count % 1_000 === 0) ? 0 : CHECKED;
    });
    at.relay.ask({ limit: 9 }, about);
    at.call().say("EOSE", "1");
    for (let count = 0; count < 10_000 && !at.call().isCut; count += 50) {
      for (let i = 0; i < 50; i += 1) at.call().say("EVENT", "1", "a");
      await at.time.pass(1);
    }
    const events = about.told.length - 1;
    if (most === Infinity) assert.equal(events, 10_000);
    else assert.ok(events > most * 0.9 && events <= most + 50, String(events));
  }
});

test("after the end nothing goes out any more, and nothing is asked for", async () => {
  const at = await played();
  const said = hand(at, "a");
  hand(at, "b");
  at.relay.stop();
  assert.equal(at.call().isCut, true);
  await at.time.pass(HOUR);
  assert.deepEqual([at.calls.length, at.call().came.length, at.hopper.length], [1, 1, 1]);
  assert.deepEqual(said, ["a: lost"]);
});
