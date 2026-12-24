// The whole delivery part, from an item on one member's disk to all the others' disks: what's taken, what waits, what's
// turned away, and what the screen can say about it. Relays that do as strfry does, and some that don't.

import assert from "node:assert/strict";
import { test } from "node:test";

import { sign, type NostrEvent } from "../src/nostr/event.ts";
import { ASIDE } from "../src/post/limits.ts";
import { KEPT, wrap } from "../src/post/wrap.ts";
import { DAY, Group, HOUR, MINUTE, SECOND, START, writeItem, type Known, type Member } from "./post/member.ts";

const letter = (at: Group, item: Known, to: Member, time = at.now()): NostrEvent => wrap(item.text, to.key, time, KEPT, at.random);
/** One whose own date is exactly this. */
const dated = (item: Known, to: Member, time: number): NostrEvent => wrap(item.text, to.key, time, KEPT, () => 0);
const holds = (member: Member, item: Known) => member.disk.items.has(item.id);

test("an item reaches everybody, and it's shown who has it and how each relay is doing", async () => {
  const at = new Group(4).start();
  const [lin, kai, rui, max] = at.members as [Member, Member, Member, Member];
  assert.deepEqual(lin.post!.relays.map(({ standing }) => standing.state), ["starting", "starting", "starting"]);
  await at.pass(5 * SECOND);
  assert.ok(lin.post!.relays.every(({ standing }) => standing.state === "fine"));
  const changes = lin.changes;
  const request = lin.word("request");
  await at.pass(5 * SECOND);
  for (const member of at.members) assert.ok(holds(member, request));
  assert.deepEqual([...lin.post!.shown(request.id).sent].sort(), [kai.key, rui.key, max.key].sort());
  assert.deepEqual(lin.post!.shown(request.id).has, []);
  // Whoever signs a request has it.
  kai.write({ type: "word", word: "yes", names: [request.id] });
  await at.pass(5 * SECOND);
  assert.deepEqual(lin.post!.shown(request.id).has, [kai.key]);
  assert.ok(lin.changes > changes);
  // And with the next lists, everybody has shown it.
  await at.pass(12 * MINUTE);
  assert.deepEqual([...lin.post!.shown(request.id).has].sort(), [kai.key, rui.key, max.key].sort());

  const [first, second, third] = at.keepers;
  first!.refuses = () => "rate-limited: too much";
  second!.declines = () => "auth-required: who are you?";
  second!.hangUp();
  third!.isDown = true;
  third!.hangUp();
  lin.word("another");
  await at.pass(5 * MINUTE);
  const standings = lin.post!.relays.map(({ standing }) => standing);
  assert.deepEqual(standings, [{ state: "refuses", reason: "rate-limited" }, { state: "wants-login" }, { state: "unreachable" }]);
});

test("what comes before its sender is in waits for that, and what there's no room for is read again", async () => {
  // Little room, so that little is enough to fill it.
  ASIDE.items = 20;
  const at = new Group(3, { joined: 2, relays: 1 });
  const [lin, kai, rui] = at.members as [Member, Member, Member];
  const [keeper] = at.keepers;
  const words = Array.from({ length: ASIDE.items + 10 }, (_, i) =>
    writeItem({ type: "word", word: `word ${i}` }, at.id, rui.secret, (START - 3_600 + i) * 1_000),
  );
  keeper!.put(...words.map((item, i) => letter(at, item, kai, START - 100_000 + i)));
  kai.start();
  await at.pass(MINUTE);
  assert.deepEqual(kai.words, []);
  assert.equal(lin.start().post!.relays.length, 1);
  lin.write({ type: "joined", key: rui.key });
  await at.pass(MINUTE);
  assert.equal(kai.words.length, ASIDE.items + 10);

  // What still waits when it's closed is asked for again at the next start.
  const stranger = new Uint8Array(32).fill(99);
  const early = writeItem({ type: "word", word: "early" }, at.id, stranger, at.now() * 1_000);
  keeper!.hand(dated(early, kai, at.now() - 6 * 86_400));
  await at.pass(2 * MINUTE);
  await kai.close();
  const readUpTo = () => kai.disk.notes.get(`read ${keeper!.address}`) as number;
  assert.ok(readUpTo() < at.now() - 5 * 86_400, "it won't be asked for again");
  kai.start();
  await at.pass(MINUTE);
  await kai.close();
  assert.ok(readUpTo() < at.now() - 5 * 86_400, "it won't be asked for again after the second start");
});

test("nobody waits for ever for a key that isn't in", async () => {
  const at = new Group(2, { relays: 1 });
  const [, kai] = at.members as [Member, Member];
  const [keeper] = at.keepers;
  const stranger = new Uint8Array(32).fill(99);
  const early = writeItem({ type: "word", word: "early" }, at.id, stranger, START * 1_000);
  // Nine days old in three hours from now.
  keeper!.put(dated(early, kai, START - 9 * 86_400 + 3 * 3_600));
  kai.start();
  const readUpTo = () => kai.disk.notes.get(`read ${keeper!.address}`) as number;
  await at.pass(2 * HOUR);
  assert.ok(readUpTo() < at.now() - 5 * 86_400, "it won't be asked for again");
  await at.pass(3 * HOUR);
  assert.ok(readUpTo() > at.now() - 4 * 86_400, "it's still waited for");
});

test("rubbish under a real wrap's id doesn't keep the real one out", async () => {
  const at = new Group(2, { relays: 2 });
  const [lin, kai] = at.members as [Member, Member];
  const item = writeItem({ type: "word", word: "real" }, at.id, lin.secret, (START - 60) * 1_000);
  const real = letter(at, item, kai);
  const [bad, good] = at.keepers;
  bad!.invents = ({ kinds }) => (kinds?.includes(KEPT) ? [{ ...real, content: `${real.content.slice(0, -4)}AAA=` }] : []);
  kai.start();
  await at.pass(MINUTE);
  assert.deepEqual(kai.words, []);
  good!.hand(real);
  await at.pass(SECOND);
  assert.deepEqual(kai.words, ["real"]);
});

test("a full disk: nobody is told of what isn't on it, and nothing is lost", async () => {
  const at = new Group(2).start();
  const [lin, kai] = at.members as [Member, Member];
  await at.pass(5 * SECOND);
  kai.disk.isFull = true;
  const items = [lin.word("a"), lin.word("b")];
  await at.pass(3 * HOUR);
  assert.deepEqual([kai.words, kai.items.size], [[], at.first.length]);
  // It isn't read from the relays without a pause.
  const asked = at.keepers[0]!.asked.length;
  assert.ok(asked < 200, `asked ${asked} times`);
  kai.disk.isFull = false;
  await at.pass(11 * MINUTE);
  for (const item of items) assert.ok(holds(kai, item) && kai.items.has(item.id));

  // The program is killed while it's being written.
  kai.disk.takes = 5 * SECOND;
  const last = lin.word("c");
  await at.pass(3 * SECOND);
  kai.kill();
  kai.disk.items.delete(last.id);
  kai.disk.takes = 2;
  kai.start();
  await at.pass(5 * SECOND);
  assert.ok(holds(kai, last));
});

test("a member who makes too much: no more than the limit is taken, and the others' items still arrive", async () => {
  const at = new Group(3);
  at.itemsOfKey = 30;
  const [lin, kai, max] = at.members as [Member, Member, Member];
  for (let i = 0; i < 60; i += 1) max.has(writeItem({ type: "word", word: `flood ${i}` }, at.id, max.secret, (START - 600 + i) * 1_000));
  at.start();
  await at.pass(MINUTE);
  const word = lin.word("from Lin");
  await at.pass(10 * SECOND);
  assert.ok(holds(kai, word));
  await at.pass(HOUR);
  assert.equal(kai.words.length, 31);
  assert.deepEqual(kai.post!.full, [max.key]);
  // Also after a new start.
  kai.kill().start();
  assert.deepEqual(kai.post!.full, [max.key]);
  await at.pass(HOUR);
  assert.equal(kai.words.length, 31);
});

test("a key that was let in gets everything, and one that was taken out nothing more", async () => {
  const at = new Group(3, { joined: 2 });
  const [lin, kai, rui] = at.members as [Member, Member, Member];
  const words = Array.from({ length: 12 }, (_, i) => writeItem({ type: "word", word: `word ${i}` }, at.id, (i % 2 ? lin : kai).secret, (START - 9 * 86_400 + i) * 1_000));
  for (const member of [lin, kai]) member.has(...words);
  // Somebody who joins knows the group's id, and has nothing yet.
  at.start();
  await at.pass(MINUTE);
  lin.write({ type: "joined", key: rui.key });
  lin.post!.sendAll(rui.key);
  await at.pass(MINUTE);
  assert.equal(rui.words.length, 12);
  assert.ok(rui.keys().includes(rui.key));
  const [early] = [rui.word("early")];
  await at.pass(5 * SECOND);
  assert.ok(holds(lin, early) && holds(kai, early));

  lin.write({ type: "removed", key: rui.key, items: [early.id] });
  await at.pass(MINUTE);
  at.mail();
  rui.word("too late");
  const secret = lin.word("not for Rui");
  await at.pass(HOUR);
  assert.deepEqual([lin, kai].map(({ words }) => words.includes("too late")), [false, false]);
  assert.equal(holds(rui, secret), false);
  assert.deepEqual(at.mail().filter(({ to }) => to === 2), []);
});

test("a text that's no item goes to one key, also one that doesn't count, until it's called off", async () => {
  const at = new Group(3, { joined: 2 }).start();
  const [lin, , rui] = at.members as [Member, Member, Member];
  let sent = 0;
  rui.post!.tell(lin.key, "let me in", () => (sent += 1));
  await at.pass(10 * SECOND);
  assert.deepEqual([sent, lin.others], [1, ["let me in"]]);
  for (const keeper of at.keepers) keeper.refuses = () => "blocked: no";
  const stop = rui.post!.tell(lin.key, "once more", () => (sent += 1));
  await at.pass(HOUR);
  stop();
  for (const keeper of at.keepers) keeper.refuses = () => undefined;
  await at.pass(DAY);
  assert.deepEqual([sent, lin.others], [1, ["let me in"]]);
});

test("the next start reads only what's new, whatever date a computer has", async () => {
  const at = new Group(2, { relays: 1, isOpen: false });
  const [lin, kai] = at.members as [Member, Member];
  const [keeper] = at.keepers;
  lin.start();
  for (const isOff of [0, 400 * 86_400, -2 * 86_400]) {
    kai.isOff = isOff;
    kai.start();
    for (let day = 0; day < 6; day += 1) {
      lin.word(`${isOff} ${day}`);
      await at.pass(DAY);
    }
    await kai.close();
    const missed = lin.word(`${isOff} missed`);
    await at.pass(DAY);
    const before = keeper!.handedOut;
    kai.start();
    await at.pass(MINUTE);
    assert.ok(holds(kai, missed));
    const read = keeper!.handedOut - before;
    assert.ok(read <= (isOff < 0 ? 14 : 10), `${read} events with a date that's off by ${isOff} seconds`);
    await kai.close();
  }
});

test("somebody else's wraps, broken ones and lists that are old change nothing", async () => {
  const at = new Group(3).start();
  const [lin, kai, max] = at.members as [Member, Member, Member];
  await at.pass(5 * SECOND);
  // Lin would take the one that's for Lin, and tell Kai.
  await Promise.all([lin.close(), max.close()]);
  const item = writeItem({ type: "word", word: "x" }, at.id, max.secret, at.now() * 1_000);
  const good = letter(at, item, kai);
  const stranger = new Uint8Array(32).fill(77);
  const strange: readonly NostrEvent[] = [
    letter(at, item, lin),
    { ...good, sig: "0".repeat(128) },
    sign({ created_at: START, kind: KEPT, tags: [["p", kai.key]], content: "rubbish" }, stranger),
    sign({ created_at: START, kind: 1, tags: [["p", kai.key]], content: item.text }, max.secret),
    wrap("not even JSON", kai.key, at.now(), KEPT),
    wrap(item.text.replace("word", "w0rd"), kai.key, at.now(), KEPT),
  ];
  at.keepers[0]!.invents = ({ kinds, limit }) => (limit !== 1 && kinds?.includes(KEPT) ? strange : []);
  at.keepers[0]!.hangUp();
  await at.pass(HOUR);
  assert.deepEqual([kai.words, kai.others], [[], ["not even JSON", item.text.replace("word", "w0rd")]]);
  assert.equal(kai.post!.relays.length, 3);
});
