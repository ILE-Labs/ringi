// The door alone, with everything around it counted: what strangers send costs next to nothing, and somebody who has read a
// line can't make much work of it either.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import type { Item } from "../src/group/index.ts";
import { membersOf } from "../src/group/members.ts";
import { sign } from "../src/nostr/event.ts";
import { Door } from "../src/setup/door.ts";
import { readLetter, writeAnswer, writeKnock } from "../src/setup/letters.ts";
import { allMade, madeNote, nameOf } from "../src/setup/notes.ts";
import type { Json, Note } from "../src/store/index.ts";
import { groupOf } from "./chain.ts";
import { AT, groupContent, messageKey, secretOf, written } from "./group/items.ts";
import { Random } from "./random.ts";
import { strangerOf } from "./setup/town.ts";

const LINS = 1;
const SEAT = 1;
const SECRET = "5e".repeat(16);
const later = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/** Lin's door, with one line for Kai. `disk`: what comes of writing. */
function doorOf(disk: () => Promise<boolean> = async () => true) {
  const items: Item[] = [written({ type: "group", group: null, content: groupContent(groupOf()) }, LINS, AT).item];
  const group = items[0]!.id;
  const join = (seat: number, key: string): Item => written({ type: "joined", group, content: { seat, key } }, LINS, AT).item;
  items.push(join(0, messageKey(LINS)));
  const notes = new Map<string, Json>();
  const keep = (all: readonly Note[]): void => all.forEach(({ name, value }) => notes.set(name, value));
  keep([madeNote(nameOf(SECRET), { seat: SEAT, nth: 1, at: AT, by: null })]);
  const did = { notes: 0, joined: [] as string[], told: [] as string[], failed: [] as unknown[] };
  const door = new Door({
    group,
    secret: () => secretOf(LINS),
    me: messageKey(LINS),
    notes,
    note: async (all) => {
      did.notes += 1;
      const isKept = await disk();
      if (isKept) keep(all);
      return isKept;
    },
    known: () => membersOf(items, group),
    letIn: async (seat, key, all) => {
      const isKept = await disk();
      if (!isKept) return false;
      keep(all);
      items.push(join(seat, key));
      did.joined.push(key);
      return true;
    },
    takeOut: async () => assert.fail("nobody is out"),
    text: () => undefined,
    tell: (key) => {
      did.told.push(key);
      return () => {};
    },
    sendAll: () => {},
    now: () => AT,
    passed: () => 0,
    failed: (error) => void did.failed.push(error),
  });
  return { did, door, group, notes };
}

test("10,000 messages with guessed secrets: none is checked, kept or answered, and the real one gets in", async () => {
  const { did, door, group } = doorOf();
  const random = new Random(1);
  const real = writeKnock({ group, seat: SEAT, secret: SECRET }, secretOf(7), AT);
  // All of it is right but the secret and the signature. Only the signature's check shows that, and it's what costs.
  const { pubkey, created_at, kind, tags, sig } = JSON.parse(writeKnock({ group, seat: SEAT, secret: "0".repeat(32) }, secretOf(8), AT));
  const guesses = Array.from({ length: 10_000 }, () => {
    const secret = Array.from({ length: 32 }, () => random.int(0, 15).toString(16)).join("");
    const content = JSON.stringify({ group, seat: SEAT, secret });
    const id = createHash("sha256").update(JSON.stringify([0, pubkey, created_at, kind, tags, content])).digest("hex");
    return JSON.stringify({ id, pubkey, created_at, kind, tags, content, sig });
  });
  /** Milliseconds for each of these. */
  const cost = (texts: readonly string[], work: (text: string) => void): number => {
    const start = performance.now();
    texts.forEach(work);
    return (performance.now() - start) / texts.length;
  };
  const checks = guesses.slice(0, 200);
  const before = cost(checks, (guess) => assert.equal(readLetter(guess)?.isReal(), false));
  const its = cost(guesses, (guess) => assert.equal(door.hears(guess), false));
  const after = cost(checks, (guess) => assert.equal(readLetter(guess)?.isReal(), false));
  await later();
  assert.deepEqual([did.notes, did.joined, did.told], [0, [], []]);
  assert.ok(its < Math.min(before, after) / 3, `${its} ms for one, and ${before} or ${after} with its signature`);
  assert.equal(door.hears(real), true);
  await later();
  assert.deepEqual(did.joined, [messageKey(7)]);
  assert.deepEqual(did.failed, []);
});

test("a message that's too long isn't read, whoever has signed it, and nothing odd brings the door to a stop", async () => {
  const { did, door, group } = doorOf();
  const content = JSON.stringify({ group, seat: SEAT, secret: SECRET });
  const long = JSON.stringify(sign({ kind: 3_717, created_at: 1, tags: [["x", "y".repeat(1_000)]], content }, secretOf(7)));
  assert.equal(readLetter(long), null);
  assert.equal(door.hears(long), false);
  const ODD: readonly unknown[] = [null, 7, "", [], {}, { group }, { group, seat: "1", secret: SECRET }, { group, seat: SEAT, secret: "x" }, { group, line: SECRET, turned: "used" }, { group, line: group, turned: "gone" }, { group: "ab", seat: SEAT, secret: SECRET }, { group, seat: 1.5, secret: SECRET }, { group: "cd".repeat(32), seat: SEAT, secret: SECRET }, { group, seat: SEAT + 1, secret: SECRET }];
  for (const each of ODD) assert.equal(door.hears(JSON.stringify(sign({ kind: 3_717, created_at: 1, tags: [], content: JSON.stringify(each) }, secretOf(7)))), false, JSON.stringify(each));
  for (const text of ["", "{", "[]", "null", "{}", '{"kind":3717}', JSON.stringify(sign({ kind: 3_716, created_at: 1, tags: [], content }, secretOf(7))), JSON.stringify(sign({ kind: 3_717, created_at: 1, tags: [], content: "{" }, secretOf(7)))]) assert.equal(door.hears(text), false, text);
  // The right words with somebody else's name under them.
  const real = writeKnock({ group, seat: SEAT, secret: SECRET }, secretOf(7), AT);
  assert.equal(door.hears(real.replace(messageKey(7), messageKey(8))), false);
  // An answer means nothing to whoever has made the line.
  assert.equal(door.hears(writeAnswer({ group, line: nameOf(SECRET), turned: "used" }, secretOf(LINS), AT)), false);
  await later();
  assert.deepEqual([did.notes, did.joined, did.told, did.failed], [0, [], [], []]);
});

test("a thousand keys bring the same line, and one of them fifty times: one gets in, ten hear why not, and each of them once", async () => {
  const { did, door, group, notes } = doorOf();
  const [first, second] = [writeKnock({ group, seat: SEAT, secret: SECRET }, strangerOf(1), AT), writeKnock({ group, seat: SEAT, secret: SECRET }, strangerOf(2), AT)];
  for (const knock of [first, ...Array.from({ length: 50 }, () => second)]) {
    assert.equal(door.hears(knock), true);
    await later();
  }
  assert.equal(did.told.length, 1, "somebody who knocks fifty times hears it once");
  for (let round = 0; round < 2; round += 1) {
    for (let key = 10; key < 1_010; key += 1) {
      assert.equal(door.hears(writeKnock({ group, seat: SEAT, secret: SECRET }, strangerOf(key), AT)), true);
      if (key % 50 === 0) await later();
    }
  }
  await later();
  assert.equal(did.joined.length, 1);
  assert.equal(did.told.length, 10);
  assert.equal(new Set(did.told).size, 10);
  assert.equal(allMade(notes).get(nameOf(SECRET))?.by, did.joined[0]);
});

test("a thousand keys while the disk doesn't answer: a hundred of them wait at most, and then one gets in", async () => {
  let goOn: () => void = () => {};
  const waits = new Promise<void>((resolve) => (goOn = resolve));
  const { did, door, group } = doorOf(() => waits.then(() => true));
  const heard = Array.from({ length: 1_000 }, (_, i) => door.hears(writeKnock({ group, seat: SEAT, secret: SECRET }, strangerOf(i), AT)));
  assert.equal(heard.filter(Boolean).length, 100);
  goOn();
  for (let i = 0; i < 20; i += 1) await later();
  assert.equal(did.joined.length, 1);
});
