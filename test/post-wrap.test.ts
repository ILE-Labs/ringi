// A wrap for one reader: what's seen from outside, and what comes out of a wrong one.

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";

import { canRead, isGenuine, isKey, publicKeyOf, readEvent, sign, type NostrEvent } from "../src/nostr/event.ts";
import { AS_OLD_AS, MOST_TEXT } from "../src/post/limits.ts";
import { KEPT, PASSING, open, wrap } from "../src/post/wrap.ts";

const NOW = 1_800_000_000;
const SECRET = randomBytes(32);
const ME = publicKeyOf(SECRET);
/** What goes over the wire, with the frame that Nostr puts around an event. */
const onTheWire = (event: NostrEvent) => Buffer.byteLength(JSON.stringify(["EVENT", event]));

test("a text comes out as it went in, for its reader only", () => {
  const text = JSON.stringify({ why: "Grüße, 你好, two  spaces", n: 1 });
  for (const kind of [KEPT, PASSING] as const) {
    const event = wrap(text, ME, NOW, kind);
    assert.ok(isGenuine(event));
    assert.deepEqual(readEvent(JSON.parse(JSON.stringify(event))), event);
    assert.deepEqual(open(event, SECRET, ME), { text });

    const other = randomBytes(32);
    assert.deepEqual(open(event, other, publicKeyOf(other)), { trouble: "not-mine" });
    assert.deepEqual(open(event, other, ME), { trouble: "unreadable" });
  }
});

test("what's no point on the curve is nobody's key, and nothing can be wrapped for it", () => {
  const small = Array.from({ length: 24 }, (_, i) => i.toString(16).padStart(64, "0"));
  const canWrap = (key: string): boolean => {
    try {
      return isGenuine(wrap("{}", key, NOW, KEPT));
    } catch {
      return false;
    }
  };
  for (const key of [...small, "f".repeat(64), ME]) {
    assert.ok(isKey(key), "it has the form of one all the same");
    assert.equal(canRead(key), canWrap(key), key);
  }
  assert.deepEqual([small[1]!, small[5]!, ME].map(canRead), [true, false, true]);
});

test("a relay sees neither who sent a wrap, nor when, nor how long a small text is", () => {
  const texts = ['{"a":1}', JSON.stringify({ why: "x".repeat(4_000) })];
  const wraps = texts.flatMap((text) => Array.from({ length: 20 }, () => wrap(text, ME, NOW, KEPT)));
  assert.equal(new Set(wraps.map((event) => event.pubkey)).size, wraps.length);
  assert.deepEqual([...new Set(wraps.map(onTheWire))], [5_979]);
  assert.deepEqual(new Set(wraps.map((event) => JSON.stringify(event.tags))), new Set([`[["p","${ME}"]]`]));

  const ages = wraps.map((event) => NOW - event.created_at);
  assert.ok(ages.every((age) => age >= 0 && age < AS_OLD_AS));
  // All of 40 within half a day: about once in 4^40 runs.
  assert.ok(Math.max(...ages) - Math.min(...ages) > AS_OLD_AS / 4);
  assert.equal(wrap("{}", ME, NOW, PASSING).created_at, NOW);
});

test("the largest item fits into what relays take, one byte more doesn't go out", () => {
  const largest = `"${"x".repeat(MOST_TEXT - 2)}"`;
  const event = wrap(largest, ME, NOW, KEPT);
  // The largest message that relays took on 8 December. strfry's limit is 65,536 for the event.
  assert.equal(onTheWire(event), 55_131);
  assert.deepEqual(open(event, SECRET, ME), { text: largest });
  assert.throws(() => wrap(`${largest} `, ME, NOW, KEPT), RangeError);
});

test("a wrap counts only as the one who made it signed it", () => {
  const real = wrap('{"a":1}', ME, NOW, KEPT);
  const other = wrap('{"a":2}', ME, NOW, KEPT);
  const changed: readonly (readonly [string, NostrEvent])[] = [
    ["rubbish under a real wrap's id", { ...real, content: other.content }],
    ["another event under its id", { ...other, id: real.id }],
    ["another time", { ...real, created_at: real.created_at + 1 }],
    ["another signature", { ...real, sig: other.sig }],
    ["a signature that can't be one", { ...real, sig: "ff".repeat(64) }],
    ["another key", { ...real, pubkey: other.pubkey }],
    ["a key that can't be one", { ...real, pubkey: "00".repeat(32) }],
    ["a second reader", { ...real, tags: [...real.tags, ["p", other.pubkey]] }],
  ];
  for (const [what, event] of changed) assert.deepEqual(open(event, SECRET, ME), { trouble: "forged" }, what);
  for (const [what, event] of [
    ["for somebody else", { ...real, tags: [["p", other.pubkey]] }],
    ["for nobody", { ...real, tags: [["e", ME], ["p"], []] }],
    ["no wrap at all", { ...real, kind: 1 }],
  ] as const) {
    assert.deepEqual(open(event, SECRET, ME), { trouble: "not-mine" }, what);
  }
});

test("a real signature over rubbish opens to nothing", () => {
  const once = randomBytes(32);
  const tags = [["p", ME]];
  const opened = (content: string) => open(sign({ kind: KEPT, created_at: NOW, tags, content }, once), SECRET, ME);
  for (const content of ["", "rubbish", `Ag${"A".repeat(2_002)}`, "ä".repeat(200), "\u0000"]) {
    assert.deepEqual(opened(content), { trouble: "unreadable" }, content.slice(0, 10));
  }
  for (const content of ["#3", "A".repeat(200)]) assert.deepEqual(opened(content), { trouble: "unknown-version" });
});

test("a text full of spaces doesn't hold anything up", () => {
  const text = `"${" ".repeat(MOST_TEXT - 3)}."`.slice(0, MOST_TEXT);
  // The processor's time, not the clock's: on a busy computer everything has to wait.
  const before = process.cpuUsage();
  assert.deepEqual(open(wrap(text, ME, NOW, KEPT), SECRET, ME), { text });
  assert.ok(process.cpuUsage(before).user < 1_000_000);
});

test("only the exact form of an event is read", () => {
  const event = wrap("{}", ME, NOW, KEPT);
  const wrong: readonly unknown[] = [
    undefined,
    null,
    7,
    "event",
    [],
    {},
    { ...event, id: event.id.toUpperCase().replace(/^\d*$/, "A") },
    { ...event, id: event.id.slice(2) },
    { ...event, id: `${event.id}00` },
    { ...event, pubkey: "x".repeat(64) },
    { ...event, pubkey: [event.pubkey] },
    { ...event, created_at: -1 },
    { ...event, created_at: 1.5 },
    { ...event, created_at: 1e300 },
    { ...event, created_at: "1" },
    { ...event, kind: 65_536 },
    { ...event, kind: null },
    { ...event, tags: {} },
    { ...event, tags: ["p"] },
    { ...event, tags: [["p", 1]] },
    { ...event, content: null },
    { ...event, sig: event.sig.slice(1) },
    { ...event, sig: `${event.sig.slice(1)}\n` },
  ];
  for (const value of wrong) assert.equal(readEvent(value), undefined, JSON.stringify(value)?.slice(0, 200));
  // What a relay adds is left out.
  assert.deepEqual(readEvent({ ...event, seen_on: "somewhere", __proto__: { kind: 1 } }), event);
});
