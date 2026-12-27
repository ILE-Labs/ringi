// Handing texts in at relays: they count as sent once a relay has given them back, and each is tried as long as it has to
// be, slower and slower. Three relays that do as strfry does, in time that passes only when the test says so.

import assert from "node:assert/strict";
import { test } from "node:test";

import { publicKeyOf, type NostrEvent } from "../src/nostr/event.ts";
import { Desk } from "../src/post/clock.ts";
import { Relay } from "../src/post/relay.ts";
import { NO_HURRY, REPAIR, Sending, URGENT, type Errand } from "../src/post/send.ts";
import { KEPT, PASSING, open } from "../src/post/wrap.ts";
import { Keeper, readerOf } from "./post/keeper.ts";
import { Time } from "./post/time.ts";

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** The time outside when a test begins, in seconds. */
const START = 1_800_000_000;

const secrets = [1, 2, 3, 4].map((i) => new Uint8Array(32).fill(i));
const readers = secrets.map(publicKeyOf);

interface Office {
  readonly time: Time;
  readonly keepers: readonly Keeper[];
  readonly relays: readonly Relay[];
  readonly sending: Sending;
  /** Which relay gave which errand back, in order. */
  readonly back: string[];
  isTimeKnown: boolean;
  readonly now: () => number;
  /** An errand that notes when it's there. */
  readonly errand: (name: string, more?: Partial<Errand>) => Errand;
}

function office(count = 3): Office {
  const time = new Time();
  const now = () => START + Math.floor(time.now() / 1_000);
  const keepers = Array.from({ length: count }, (_, i) => new Keeper(`wss://${i}.relay.example/`, time, now));
  const desk = new Desk(time);
  const relays = keepers.map(({ address, dial }) => new Relay(address, dial, time, desk, () => 0.5));
  const sending = new Sending(relays, time, () => (at.isTimeKnown ? now() : undefined));
  const at: Office = {
    time,
    keepers,
    relays,
    sending,
    back: [],
    isTimeKnown: true,
    now,
    errand: (name, more) => ({
      name,
      reader: readers[0]!,
      text: () => JSON.stringify({ name }),
      rank: URGENT,
      isOnce: false,
      until: START + 3 * 86_400,
      there: [],
      back: (relay) => void at.back.push(`${name} at ${relay}`),
      ...more,
    }),
  };
  for (const [i, relay] of relays.entries()) {
    relay.start({ opened: () => sending.opened(i), lost: () => sending.lost(i), next: () => sending.next(i) });
  }
  return at;
}

const idsIn = (events: readonly NostrEvent[]) => events.map(({ id }) => id);
const forWhom = (events: readonly NostrEvent[]) => events.map((event) => readers.indexOf(readerOf(event) ?? ""));

/** What a wrap holds, for whoever it's for. */
function textIn(event: NostrEvent): unknown {
  const reader = readers.indexOf(readerOf(event) ?? "");
  const opened = open(event, secrets[reader]!, readers[reader]!);
  return "text" in opened ? JSON.parse(opened.text) : opened.trouble;
}

test("a text goes to every relay, each begins with another reader, and it's there once it was given back", async () => {
  const at = office();
  at.sending.add([0, 1, 2].map((i) => at.errand(`item for ${i}`, { reader: readers[i]! })));
  await at.time.pass(300);
  // After the first round everybody has a copy at some relay.
  assert.deepEqual(at.keepers.flatMap(({ handedIn }) => forWhom(handedIn)).sort(), [0, 1, 2]);
  assert.deepEqual(at.back, []);
  await at.time.pass(5 * SECOND);
  assert.equal(at.back.length, 9);
  const [first] = at.keepers;
  for (const { handedIn } of at.keepers) {
    // The same wraps everywhere: whoever gets one three times opens it once.
    assert.deepEqual(idsIn(handedIn).sort(), idsIn(first!.handedIn).sort());
    for (const event of handedIn) assert.deepEqual(textIn(event), { name: `item for ${readers.indexOf(readerOf(event)!)}` });
  }
  await at.time.pass(DAY);
  assert.deepEqual(at.keepers.map(({ handedIn }) => handedIn.length), [3, 3, 3]);
});

test("a relay that says it took everything and has nothing: not sent, and seldom tried", async () => {
  const at = office(2);
  at.keepers[0]!.refuses = () => "lie";
  at.sending.add([0, 1, 2, 3].map((i) => at.errand(`${i}`)));
  await at.time.pass(MINUTE);
  assert.deepEqual([...at.back].sort(), ["0 at 1", "1 at 1", "2 at 1", "3 at 1"]);
  assert.deepEqual(at.relays.map(({ standing }) => standing), [{ state: "keeps-nothing" }, { state: "fine" }]);
  const before = at.keepers[0]!.handedIn.length;
  await at.time.pass(DAY - MINUTE);
  const tries = at.keepers[0]!.handedIn.length - before;
  assert.ok(tries >= 20 && tries <= 30, `tried ${tries} times in a day`);
  // It keeps things again: the rest follows by itself.
  at.keepers[0]!.refuses = () => undefined;
  await at.time.pass(2 * HOUR);
  assert.equal(at.back.length, 8);
  assert.deepEqual(at.relays[0]!.standing, { state: "fine" });
});

test("what a relay gives back has to be the very same", async () => {
  const at = office(1);
  const [keeper] = at.keepers;
  let changes: (event: NostrEvent) => NostrEvent = (event) => ({ ...event, sig: "0".repeat(128) });
  keeper!.invents = ({ ids }) => keeper!.kept.filter(({ id }) => ids?.includes(id)).map((event) => changes(event));
  at.sending.add([at.errand("a")]);
  await at.time.pass(20 * SECOND);
  changes = (event) => ({ ...event, content: `${event.content} ` });
  await at.time.pass(MINUTE);
  assert.deepEqual(at.back, []);
  changes = (event) => event;
  await at.time.pass(HOUR);
  assert.deepEqual(at.back, ["a at 0"]);
});

test("a relay may need a moment until it has what it took", async () => {
  const at = office(1);
  const [keeper] = at.keepers;
  keeper!.hides = () => at.time.now() < 3 * SECOND;
  at.sending.add([at.errand("a")]);
  await at.time.pass(10 * SECOND);
  assert.deepEqual([at.back, keeper!.handedIn.length], [["a at 0"], 1]);
});

test("a text that a relay refuses is tried again, slower and slower, and the others don't wait for it", async () => {
  const at = office(1);
  const [keeper] = at.keepers;
  const refused = new Set<string>();
  keeper!.refuses = (event) => {
    const { name } = textIn(event) as { name: string };
    if (name !== "bad") return undefined;
    refused.add(event.id);
    return "error: could not";
  };
  at.sending.add([at.errand("bad"), at.errand("good")]);
  await at.time.pass(5 * SECOND);
  assert.deepEqual(at.back, ["good at 0"]);
  await at.time.pass(DAY);
  const tries = keeper!.handedIn.length - 1;
  assert.ok(tries >= 28 && tries <= 36, `tried ${tries} times in a day`);
  // A wrap is handed in for half a day. Whoever reads looks back only so far.
  assert.ok(refused.size >= 2 && refused.size <= 3, `${refused.size} wraps`);
});

test("when the time on a wrap is wrong for a relay, the next try has a new one", async () => {
  const at = office(1);
  const [keeper] = at.keepers;
  let count = 0;
  keeper!.refuses = () => ((count += 1) === 1 ? "invalid: created_at too late" : undefined);
  at.sending.add([at.errand("a")]);
  await at.time.pass(MINUTE);
  assert.equal(new Set(idsIn(keeper!.handedIn)).size, 2);
  assert.deepEqual(at.back, ["a at 0"]);
});

test("once one relay has it, the others are tried for three days, and it's tried for ever if none has it", async () => {
  const at = office(2);
  at.keepers[0]!.isDown = true;
  at.keepers[0]!.hangUp();
  at.keepers[1]!.refuses = (event) => ((textIn(event) as { name: string }).name === "nowhere" ? "error: no" : undefined);
  at.sending.add([at.errand("somewhere"), at.errand("nowhere")]);
  await at.time.pass(3 * DAY + HOUR);
  assert.deepEqual(at.back, ["somewhere at 1"]);
  const before = at.keepers[1]!.handedIn.length;
  await at.time.pass(3 * HOUR);
  assert.ok(at.keepers[1]!.handedIn.length >= before + 2);
  at.keepers[0]!.isDown = false;
  await at.time.pass(DAY);
  assert.deepEqual(at.back, ["somewhere at 1", "nowhere at 0"]);
});

test("what another lacks goes over one relay, and over the next one only if that didn't help", async () => {
  const at = office();
  const repair = (name: string, more: Partial<Errand> = {}) => at.errand(name, { rank: REPAIR, isOnce: true, ...more });
  at.sending.add([repair("a"), repair("b"), repair("c"), repair("d")]);
  await at.time.pass(MINUTE);
  assert.equal(at.back.length, 4);
  assert.equal(at.keepers.flatMap(({ handedIn }) => handedIn).length, 4);

  at.keepers[0]!.refuses = at.keepers[1]!.refuses = () => "lie";
  at.sending.add([repair("e")]);
  await at.time.pass(MINUTE);
  assert.equal(at.back.at(-1), "e at 2");

  // The relay that had it before didn't help. Unless there's no other.
  at.sending.add([repair("f", { avoid: 2 })]);
  await at.time.pass(MINUTE);
  assert.equal(at.back.length, 5);
  for (const i of [0, 1]) {
    at.keepers[i]!.isDown = true;
    at.keepers[i]!.hangUp();
  }
  await at.time.pass(MINUTE);
  assert.equal(at.back.at(-1), "f at 2");
});

test("what's urgent goes first, then the calls, then what another lacks, then the rest", async () => {
  const at = office(1);
  await at.time.pass(100);
  at.isTimeKnown = false;
  at.sending.add([
    at.errand("later", { rank: NO_HURRY }),
    at.errand("lacking", { rank: REPAIR }),
    at.errand("urgent"),
    at.errand("too", { rank: NO_HURRY }),
  ]);
  // It has become urgent.
  at.sending.add([at.errand("too")]);
  at.sending.call("list", readers[1]!, '{"name":"list"}');
  at.sending.call("list", readers[1]!, '{"name":"newer list"}');
  await at.time.pass(30 * SECOND);
  // No time from outside, no wrap.
  assert.equal(at.keepers[0]!.handedIn.length, 0);
  // Nobody says that it's known now: that has to be looked at.
  at.isTimeKnown = true;
  await at.time.pass(MINUTE);
  const names = at.keepers[0]!.handedIn.map((event) => (textIn(event) as { name: string }).name);
  assert.deepEqual(names, ["urgent", "too", "newer list", "lacking", "later"]);
});

test("a call goes to every relay once, a little ahead of time, and not any more after a minute", async () => {
  const at = office();
  at.keepers[2]!.isDown = true;
  await at.time.pass(100);
  at.sending.call("list for 1", readers[1]!, "{}");
  await at.time.pass(MINUTE);
  at.keepers[2]!.isDown = false;
  await at.time.pass(HOUR);
  const events = at.keepers.map(({ handedIn }) => handedIn);
  assert.deepEqual(events.map(({ length }) => length), [1, 1, 0]);
  const { kind, created_at, id } = events[0]![0]!;
  assert.deepEqual([kind, created_at, events[1]![0]!.id], [PASSING, START + 300, id]);
  // Relays pass them on, and nobody asks for them.
  assert.equal(at.keepers[0]!.asked.length, 0);
});

test("a connection that breaks loses nothing, and nothing goes out twice because of it", async () => {
  const at = office(1);
  const [keeper] = at.keepers;
  at.sending.add([at.errand("a"), at.errand("b")]);
  // The first one is at the relay, and its answer is lost.
  keeper!.refuses = () => {
    if (keeper!.handedIn.length > 0) return undefined;
    keeper!.hangUp();
    return "silence";
  };
  // It goes out again with the next connection, without a pause: it wasn't refused.
  await at.time.pass(5 * SECOND, () => keeper!.handedIn.length === 3);
  assert.deepEqual([keeper!.handedIn.length, new Set(idsIn(keeper!.handedIn)).size], [3, 2]);
  // Both answers came, and then it's over before anybody could look.
  await at.time.pass(50);
  keeper!.hangUp();
  await at.time.pass(MINUTE);
  assert.deepEqual([...at.back].sort(), ["a at 0", "b at 0"]);
  assert.equal(keeper!.handedIn.length, 3);
});

test("what nobody needs any more doesn't go out", async () => {
  const at = office(1);
  at.sending.add([at.errand("a"), at.errand("b", { reader: readers[1]! }), at.errand("c", { reader: readers[1]! })]);
  at.sending.add([at.errand("gone", { text: () => undefined }), at.errand("d")]);
  at.sending.call("list", readers[1]!, "{}");
  at.sending.drop("a");
  at.sending.dropAll(readers[1]!);
  await at.time.pass(HOUR);
  assert.deepEqual(at.back, ["d at 0"]);
  assert.equal(at.keepers[0]!.handedIn.length, 1);
  at.sending.add([at.errand("e"), at.errand("f")]);
  at.sending.stop();
  await at.time.pass(HOUR);
  assert.equal(at.keepers[0]!.handedIn.length, 2);
});

test("a key that isn't one gets nothing, and nobody else has to wait for that", async () => {
  const at = office(1);
  // Any 32 bytes can stand in an item as a key. These aren't one.
  const nobody = "f".repeat(64);
  at.sending.add([at.errand("a", { reader: nobody }), at.errand("b")]);
  at.sending.call("list for nobody", nobody, "{}");
  at.sending.call("list", readers[1]!, "{}");
  await at.time.pass(MINUTE);
  assert.deepEqual(at.back, ["b at 0"]);
  assert.deepEqual(forWhom(at.keepers[0]!.handedIn), [0, 1]);
});

test("thousands of texts that can't go out: the next one that can does so at once", async () => {
  const many = 10_000;
  // One that's no point on the curve, and one that's too large for it.
  for (const nobody of [`${"0".repeat(63)}5`, "f".repeat(64)]) {
    const at = office(1);
    let asked = 0;
    const more = { reader: nobody, text: () => ((asked += 1), "{}") };
    at.sending.add(Array.from({ length: many }, (_, i) => at.errand(`for nobody ${i}`, more)));
    at.sending.add([at.errand("a")]);
    await at.time.pass(MINUTE);
    assert.deepEqual(at.back, ["a at 0"]);
    assert.equal(asked, 1, "what can't be wrapped for it once never can");
  }
  // That a text is gone, or too long, says nothing about its reader.
  const at = office(1);
  const text = (i: number) => (i % 1_000 === 0 ? "x".repeat(50_000) : undefined);
  at.sending.add(Array.from({ length: many }, (_, i) => at.errand(`gone ${i}`, { text: () => text(i) })));
  at.sending.add([at.errand("a")]);
  await at.time.pass(MINUTE);
  assert.deepEqual(at.back, ["a at 0"]);
});

test("a relay that doesn't say what it has is asked less and less often", async () => {
  const at = office(1);
  const [keeper] = at.keepers;
  keeper!.declines = () => "error: not now";
  at.sending.add([at.errand("a")]);
  await at.time.pass(DAY);
  const { length } = keeper!.asked;
  assert.ok(length >= 24 && length <= 36, `asked ${length} times in a day`);
  assert.deepEqual([at.back, keeper!.handedIn.length], [[], 1]);
  keeper!.declines = () => undefined;
  await at.time.pass(2 * HOUR);
  assert.deepEqual(at.back, ["a at 0"]);
});

test("many texts: few wraps in memory, and small ones all look the same", async () => {
  const at = office(2);
  at.keepers[1]!.isDown = true;
  at.keepers[1]!.hangUp();
  at.sending.add(Array.from({ length: 260 }, (_, i) => at.errand(`${i}`)));
  await at.time.pass(5 * MINUTE);
  assert.equal(at.back.length, 260);
  at.keepers[1]!.isDown = false;
  await at.time.pass(20 * MINUTE);
  assert.equal(at.back.length, 520);
  const [first, second] = at.keepers.map(({ handedIn }) => new Set(idsIn(handedIn)));
  // Not all of them were held so long: some got a new one.
  const held = [...second!].filter((id) => first!.has(id)).length;
  assert.ok(held > 100 && held <= 200, `${held} held`);
  assert.equal(new Set(at.keepers[0]!.handedIn.map((event) => JSON.stringify(event).length)).size, 1);
  assert.equal(at.keepers[0]!.handedIn[0]!.kind, KEPT);
});
