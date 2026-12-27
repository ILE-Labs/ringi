// The lists that two Ringis compare: what differs is found, whoever tries to hide something in them, and nothing that
// anybody sends as a list stops the program.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import { publicKeyOf, sign } from "../src/nostr/event.ts";
import { ASK, MOST_TEXT, WITHIN } from "../src/post/limits.ts";
import {
  LIST_KIND,
  MOST_FULL,
  compare,
  cutFor,
  isIn,
  rangeOf,
  readMessage,
  split,
  sumsOf,
  writeMessage,
  type Cut,
  type Message,
} from "../src/post/sums.ts";
import { chance } from "./post/member.ts";

const secret = new Uint8Array(32).fill(1);
const me = publicKeyOf(secret);
const GROUP = "a".repeat(64);
const TIME = 1_800_000_000;

/** So many ids, as an item's hash would give them. */
const ids = (count: number, name = "item"): string[] =>
  Array.from({ length: count }, (_, i) => createHash("sha256").update(`${name} ${i}`).digest("hex")).sort();

test("about 64 ids in a range, and every id in one", () => {
  const counts = [0, 1, 64, 65, 300, 8_000, 65_536, 100_000];
  assert.deepEqual(counts.map((count) => cutFor(count, 0).of), [1, 1, 1, 2, 8, 128, 1_024, 1_024]);
  const all = ids(8_000);
  for (const chosen of [0, 0.37, 0.999999]) {
    const cut = cutFor(all.length, chosen);
    const ranges = split(all, cut);
    assert.equal(ranges.length, 128);
    assert.deepEqual(ranges.flat().sort(), all);
    assert.ok(ranges.every(({ length }) => length > 20 && length < 120));
  }
  const [lowest, highest] = ["0".repeat(64), "f".repeat(64)];
  for (const count of [1, 2, 1_024]) {
    assert.deepEqual([lowest, highest].map((id) => rangeOf(id, { of: count, at: 60 })), [0, count - 1]);
  }
});

test("what differs is found: one item more, one less, another one, and nothing else", () => {
  const all = ids(2_000);
  const [extra] = ids(1, "extra") as [string];
  const missing = all[1_234]!;
  const theirs = [...all.filter((id) => id !== missing), extra].sort();
  const cut = cutFor(all.length, 0.5);
  const { same, different } = compare(all, { cut, sums: sumsOf(theirs, cut) });
  const [without, more] = [rangeOf(missing, cut), rangeOf(extra, cut)];
  assert.notEqual(without, more);
  assert.deepEqual(different.map(({ range, mine, theirs }) => [range, theirs - mine]).sort(), [[without, -1], [more, 1]].sort());
  // Whatever is called the same is held by both.
  assert.ok(same.every((id) => theirs.includes(id)));
  assert.ok(same.length > 1_750);
  assert.deepEqual(compare(all, { cut, sums: sumsOf(all, cut) }), { same: split(all, cut).flat(), different: [] });

  // The same number of items, and one of them is another one.
  const other = compare([missing], { cut: { of: 1, at: 0 }, sums: sumsOf([extra], { of: 1, at: 0 }) });
  assert.deepEqual(other, { same: [], different: [{ range: 0, mine: 1, theirs: 1 }] });
});

test("nobody can make items that always fall into one range", () => {
  // Whoever makes 1,000 tries for each item gets them all into one of 1,024 ranges, wherever the digits are taken from.
  const alike = ids(1_500).map((id) => `beef${id.slice(4)}`);
  const all = [...ids(500, "honest"), ...alike].sort();
  const random = chance(1);
  const longest = Array.from({ length: 300 }, () => {
    const cut = cutFor(all.length, random());
    return Math.max(...split(all, cut).map(({ length }) => length));
  });
  // A question has room for so many ids: whatever is lacking can nearly always be asked for.
  const tooLong = longest.filter((length) => length > ASK.ids).length;
  assert.ok(tooLong > 0 && tooLong < 30, `${tooLong} of 300`);
});

test("only what's dated close to a list's time isn't in it, however far ahead somebody dates an item", () => {
  const item = (seconds: number) => ({ id: "", key: "", time: (TIME + seconds) * 1_000 });
  for (const seconds of [0, 1, -1, WITHIN, -WITHIN]) assert.equal(isIn(item(seconds), TIME), false);
  for (const seconds of [WITHIN + 1, -WITHIN - 1, 86_400, 10 * 365 * 86_400, -TIME]) assert.equal(isIn(item(seconds), TIME), true);
});

const cut: Cut = { of: 4, at: 7 };
const full = [publicKeyOf(new Uint8Array(32).fill(2))];
const LIST = { type: "list", time: TIME, group: GROUP, full, cut, isFirst: true, sums: sumsOf(ids(200), cut) } as const;
const ASKED = { type: "ask", time: TIME, group: GROUP, full, cut, to: full[0]!, ranges: [0, 3], ids: ids(50) } as const;

test("a list and a question are read as they were written, from whoever signed them", () => {
  for (const message of [LIST, ASKED]) {
    const text = writeMessage(message, secret);
    const asked: string[] = [];
    const isWanted = ({ id, from, type }: Message) => asked.push(`${type} ${id} ${from}`) > 0;
    const { id } = JSON.parse(text) as { id: string };
    assert.deepEqual(readMessage(text, isWanted), { id, from: me, ...message });
    assert.deepEqual(asked, [`${message.type} ${id} ${me}`]);
    assert.equal(readMessage(text, () => false), undefined);
    // Any change, and nobody has signed it.
    const event = JSON.parse(text) as { content: string; pubkey: string };
    for (const changed of [{ content: event.content.replace("a", "b") }, { pubkey: full[0] }, { created_at: TIME + 1 }]) {
      assert.equal(readMessage(JSON.stringify({ ...event, ...changed }), () => true), undefined);
    }
  }
});

test("the largest list and the largest question fit into a wrap", () => {
  const keys = ids(MOST_FULL);
  const large: Cut = { of: 1_024, at: 60 };
  const all = ids(5_000);
  const list = writeMessage({ ...LIST, full: keys, cut: large, sums: sumsOf(all, large) }, secret);
  // As many ranges as items are asked for at once.
  const ranges = Array.from({ length: ASK.items }, (_, i) => 1_023 - i);
  const ask = writeMessage({ ...ASKED, full: keys, cut: large, ranges, ids: all.slice(0, ASK.ids) }, secret);
  for (const text of [list, ask]) {
    assert.ok(Buffer.byteLength(text) <= MOST_TEXT, `${Buffer.byteLength(text)} bytes`);
    assert.notEqual(readMessage(text, () => true), undefined);
  }
});

test("whatever a member signs as a list or a question, reading it comes to an answer", () => {
  const signed = (content: unknown, kind = LIST_KIND) =>
    JSON.stringify(sign({ created_at: TIME, kind, tags: [], content: JSON.stringify(content) }, secret));
  const list = { type: "list", group: GROUP, full: [], at: 3, first: false, sums: sumsOf(ids(9), cut).toString("base64") };
  const ask = { type: "ask", group: GROUP, full: [], at: 3, to: full[0], of: 4, ranges: [1], ids: "" };
  const read = (text: string) => readMessage(text, () => true);
  for (const good of [list, ask]) assert.notEqual(read(signed(good)), undefined);

  const bytes = (count: number) => Buffer.alloc(count).toString("base64");
  const strange: readonly unknown[] = [null, [], {}, 1, "x", { type: "list" }, { ...list, type: "other" }, { ...ask, type: "toString" }];
  const wrong: readonly unknown[] = [undefined, null, -1, 1.5, "x", {}, [1], ["x"], Number.MAX_VALUE];
  const rubbish = [
    ...strange,
    ...["group", "full", "at"].flatMap((field) => wrong.map((value) => ({ ...list, [field]: value }))),
    ...["group", "full", "at", "to", "of", "ranges"].flatMap((field) => wrong.map((value) => ({ ...ask, [field]: value }))),
    { ...list, at: 61 },
    { ...list, full: ids(MOST_FULL + 1) },
    ...[0, 17, 19, 3 * 18, 2_048 * 18].map((count) => ({ ...list, sums: bytes(count) })),
    { ...ask, of: 3 },
    { ...ask, of: 2_048 },
    { ...ask, ranges: [4] },
    { ...ask, ranges: [0, 1, 2, 3, 3] },
    { ...ask, ids: bytes(31) },
    { ...ask, ids: bytes(32 * (ASK.ids + 1)) },
  ].filter((content) => JSON.stringify(content) !== JSON.stringify({ ...ask, ranges: [1] }));
  for (const content of rubbish) assert.equal(read(signed(content)), undefined, JSON.stringify(content)?.slice(0, 200));
  for (const text of ["", "{", "null", "[]", signed(list, 1), JSON.stringify({ kind: LIST_KIND })]) assert.equal(read(text), undefined);
});
