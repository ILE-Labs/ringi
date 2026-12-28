// The whole delivery part, from an item on one member's disk to all the others' disks: what's taken, what waits, what's
// turned away, and what the screen can say about it. Relays that do as strfry does, and some that don't.

import assert from "node:assert/strict";
import { test } from "node:test";

import { sign, type NostrEvent } from "../src/nostr/event.ts";
import { ASIDE, MOST_TEXT, REMEMBERED, TICK } from "../src/post/limits.ts";
import { writeMessage } from "../src/post/sums.ts";
import { KEPT, PASSING, wrap } from "../src/post/wrap.ts";
import { readerOf, type Keeper } from "./post/keeper.ts";
import { DAY, Group, HOUR, MINUTE, SECOND, START, writeItem, type Known, type Member } from "./post/member.ts";

const letter = (at: Group, item: Known, to: Member, time = at.now()): NostrEvent => wrap(item.text, to.key, time, KEPT, at.random);
/** One whose own date is exactly this. */
const dated = (item: Known, to: Member, time: number): NostrEvent => wrap(item.text, to.key, time, KEPT, () => 0);
const holds = (member: Member, item: Known) => member.disk.items.has(item.id);

test("an item reaches everybody, and it's shown who has it and how each relay is doing", async () => {
  const at = new Group(4).start();
  const [lin, kai, rui, max] = at.members as [Member, Member, Member, Member];
  assert.deepEqual(lin.post!.relays.map(({ standing, isRead }) => [standing.state, isRead]), [["starting", false], ["starting", false], ["starting", false]]);
  await at.pass(5 * SECOND);
  assert.ok(lin.post!.relays.every(({ standing, isRead }) => standing.state === "fine" && isRead));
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
  // The first one doesn't take anything, but it gave all it had.
  assert.deepEqual(lin.post!.relays.map(({ isRead }) => isRead), [true, false, false]);
});

test("what comes before its sender is in waits for that, and what there's no room for is read again", async () => {
  const usual = { ...ASIDE };
  // Little room, so that little is enough to fill it: for twenty items, or for about ten of these.
  for (const room of [{ items: 20 }, { characters: 6_000 }]) {
    Object.assign(ASIDE, usual, room);
    const at = new Group(3, { joined: 2, relays: 1 });
    const [lin, kai, rui] = at.members as [Member, Member, Member];
    const [keeper] = at.keepers;
    const words = Array.from({ length: 30 }, (_, i) =>
      writeItem({ type: "word", word: `word ${i}` }, at.id, rui.secret, (START - 3_600 + i) * 1_000),
    );
    keeper!.put(...words.map((item, i) => letter(at, item, kai, START - 100_000 + i)));
    kai.start();
    await at.pass(MINUTE);
    assert.deepEqual(kai.words, []);
    const pages = () => keeper!.asked.filter((filter) => filter["#p"]?.[0] === kai.key && filter.kinds?.[0] === KEPT && filter.limit !== 1).length;
    const before = pages();
    assert.equal(lin.start().post!.relays.length, 1);
    lin.write({ type: "joined", key: rui.key });
    await at.pass(MINUTE);
    assert.equal(kai.words.length, 30);
    assert.ok(pages() > before, "all of them were kept here meanwhile");
  }
  Object.assign(ASIDE, usual);
});

test("an item that came twice before its key was in is written once, and if that fails, each of its wraps brings it again", async () => {
  for (const lost of ["none", "newer", "older"]) {
    const at = new Group(3, { joined: 2, relays: 1 });
    const [lin, kai, rui] = at.members as [Member, Member, Member];
    const [keeper] = at.keepers;
    const early = writeItem({ type: "word", word: "early" }, at.id, rui.secret, (START - 7 * 86_400) * 1_000);
    const [newer, older] = [dated(early, kai, START - 5 * 86_400), dated(early, kai, START - 6 * 86_400)];
    keeper!.put(newer, older);
    kai.start();
    await at.pass(MINUTE);
    const { size } = kai.items;
    lin.start().write({ type: "joined", key: rui.key });
    // At this very moment both are looked at once more.
    await at.pass(MINUTE, () => kai.items.size > size);
    if (lost !== "none") {
      kai.disk.isFull = true;
      await at.pass(SECOND);
      kai.disk.isFull = false;
      keeper!.forget();
      keeper!.put(lost === "newer" ? older : newer);
    }
    assert.deepEqual(kai.words, []);
    await at.pass(5 * MINUTE);
    assert.deepEqual(kai.words, ["early"], `lost: ${lost}`);
  }
});

test("what still waits when it's closed is asked for again at the next start", async () => {
  const at = new Group(2, { relays: 1 });
  const [, kai] = at.members as [Member, Member];
  const [keeper] = at.keepers;
  const stranger = new Uint8Array(32).fill(99);
  const early = writeItem({ type: "word", word: "early" }, at.id, stranger, at.now() * 1_000);
  keeper!.put(dated(early, kai, at.now() - 6 * 86_400));
  const readUpTo = () => kai.disk.notes.get(`read ${keeper!.address}`) as number;
  for (const start of ["first", "second"]) {
    kai.start();
    await at.pass(MINUTE);
    await kai.close();
    assert.ok(readUpTo() < at.now() - 5 * 86_400, `it won't be asked for again after the ${start} start`);
  }
});

test("closed before something old is on the disk: it's asked for again at the next start", async () => {
  // Closed while it's being written, or just after that has failed.
  for (const until of [5 * SECOND, 15 * SECOND]) {
    const at = new Group(2, { relays: 1, isOpen: false });
    const [lin, kai] = at.members as [Member, Member];
    const old = writeItem({ type: "word", word: "old" }, at.id, lin.secret, (START - 20 * 86_400) * 1_000);
    // Whoever begins to listen gets the newest wrap in any case: that's another one.
    const young = writeItem({ type: "word", word: "young" }, at.id, lin.secret, (START - 3_600) * 1_000);
    at.keepers[0]!.put(dated(old, kai, START - 20 * 86_400), dated(young, kai, START - 3_600));
    kai.disk.takes = 10 * SECOND;
    kai.start();
    // The disk is full just when it should have been written.
    at.time.after(8 * SECOND, () => (kai.disk.isFull = true));
    at.time.after(12 * SECOND, () => (kai.disk.isFull = false));
    await at.pass(until);
    await kai.close();
    assert.equal(holds(kai, old), false);
    assert.equal(typeof kai.disk.notes.get(`read ${at.keepers[0]!.address}`), "number");
    kai.disk.takes = 2;
    kai.start();
    await at.pass(MINUTE);
    assert.ok(holds(kai, old), `closed after ${until / SECOND} seconds`);
  }
});

test("once it's closed, nobody is told of anything any more", async () => {
  const at = new Group(2, { relays: 1 });
  const [lin, kai] = at.members as [Member, Member];
  kai.start();
  await at.pass(5 * SECOND);
  kai.disk.takes = 10 * SECOND;
  const item = writeItem({ type: "word", word: "last" }, at.id, lin.secret, START * 1_000);
  at.keepers[0]!.hand(letter(at, item, kai));
  await at.pass(SECOND);
  const { changes } = kai;
  await kai.close();
  await at.pass(HOUR);
  assert.ok(holds(kai, item));
  assert.deepEqual([kai.items.has(item.id), kai.changes], [false, changes]);
});

test("the same item in many envelopes is written once", async () => {
  const at = new Group(2, { relays: 1 });
  const [lin, kai] = at.members as [Member, Member];
  kai.start();
  await at.pass(5 * SECOND);
  const item = writeItem({ type: "word", word: "again" }, at.id, lin.secret, START * 1_000);
  for (let i = 0; i < 10; i += 1) {
    at.keepers[0]!.hand(letter(at, item, kai));
    if (i % 2 === 0) await at.pass(SECOND);
  }
  assert.ok(holds(kai, item));
  assert.equal(kai.disk.added, 1);
});

test("a stranger who floods: nothing of it is kept or answered, and what the group writes arrives meanwhile", async () => {
  const at = new Group(2, { relays: 2 }).start();
  const [lin, kai] = at.members as [Member, Member];
  await at.pass(5 * SECOND);
  at.mail();
  const { size } = kai.disk.items;
  const stranger = new Uint8Array(32).fill(99);
  const words: Known[] = [];
  for (let i = 0; i < 60; i += 1) {
    const frame = { time: at.now(), group: at.id, full: [], cut: { of: 1, at: 0 } };
    const strange = [
      wrap(`rubbish ${i}`, kai.key, at.now(), KEPT),
      wrap(writeItem({ type: "word", word: `strange ${i}` }, at.id, stranger, at.now() * 1_000).text, kai.key, at.now(), KEPT),
      wrap(writeMessage({ type: "ask", ...frame, to: kai.key, ranges: [0], ids: [] }, stranger), kai.key, at.now() + 300, PASSING),
    ];
    for (const event of strange) at.keepers.forEach((keeper) => keeper.hand(event));
    if (i % 20 === 10) words.push(lin.word(`word ${i}`));
    await at.pass(SECOND / 10);
  }
  await at.pass(MINUTE);
  assert.ok(words.every((word) => holds(kai, word)));
  assert.equal(kai.disk.items.size, size + words.length);
  // Nobody writes to a stranger.
  await at.pass(12 * MINUTE);
  const readers = new Set(at.keepers.flatMap(({ handedIn }) => handedIn.map(readerOf)));
  assert.deepEqual([...readers].sort(), [lin.key, kai.key].sort());
});

test("what was opened once isn't opened again, and only so many are remembered", async () => {
  const at = new Group(2, { relays: 1 });
  const [, kai] = at.members as [Member, Member];
  const [keeper] = at.keepers;
  kai.start();
  await at.pass(5 * SECOND);
  const texts = Array.from({ length: 12 }, (_, i) => `no item ${i}`);
  const wraps = texts.map((text) => wrap(text, kai.key, at.now(), KEPT));
  const hand = async (...all: readonly NostrEvent[]) => {
    for (const event of all) keeper!.hand(event);
    await at.pass(SECOND);
    return kai.others.splice(0);
  };
  assert.deepEqual(await hand(...wraps), texts);
  // The relay gives everything twice more.
  for (let i = 0; i < 2; i += 1) {
    keeper!.forget();
    assert.deepEqual(await hand(...wraps), []);
  }
  // With room for ten, the oldest one is forgotten when the next one comes.
  const usual = REMEMBERED.wraps;
  REMEMBERED.wraps = 10;
  assert.deepEqual(await hand(wrap("one more", kai.key, at.now(), KEPT)), ["one more"]);
  keeper!.forget();
  assert.deepEqual(await hand(wraps[0]!), [texts[0]]);
  REMEMBERED.wraps = usual;
});

test("the largest item there can be arrives, also when it's asked for later, and a larger one holds up nobody", async () => {
  const at = new Group(3);
  const [lin, kai, rui] = at.members as [Member, Member, Member];
  const ofSize = (bytes: number) => {
    const word = (word: string) => writeItem({ type: "word", word }, at.id, lin.secret, START * 1_000);
    return word("x".repeat(bytes - Buffer.byteLength(word("").text)));
  };
  const [larger, largest] = [ofSize(MOST_TEXT + 1), ofSize(MOST_TEXT)];
  lin.start();
  kai.start();
  await at.pass(5 * SECOND);
  lin.add(larger);
  lin.add(largest);
  const small = lin.word("small");
  await at.pass(10 * SECOND);
  assert.deepEqual([larger, largest, small].map((item) => holds(kai, item)), [false, true, true]);
  // Rui comes later, when no relay has it any more.
  await at.pass(5 * MINUTE);
  at.keepers.forEach((keeper) => keeper.forget());
  rui.start();
  await at.pass(2 * MINUTE);
  assert.deepEqual([larger, largest, small].map((item) => holds(rui, item)), [false, true, true]);
});

test("five relays at most, however many are named", async () => {
  const at = new Group(2, { relays: 7 }).start();
  const [lin, kai] = at.members as [Member, Member];
  const item = lin.word("over five");
  await at.pass(MINUTE);
  assert.ok(holds(kai, item));
  assert.deepEqual([lin, kai].map(({ post }) => post!.relays.length), [5, 5]);
  assert.deepEqual(at.keepers.map(({ asked }) => asked.length > 0), [true, true, true, true, true, false, false]);
});

test("lists begin once it's known what the relays have: a slow one has half a minute, and one that's out none", async () => {
  /** When Kai's first list goes out, in seconds, and whether Kai had by then what only the second relay has. */
  const firstList = async (second: (keeper: Keeper) => void) => {
    const at = new Group(2, { relays: 2 });
    const [lin, kai] = at.members as [Member, Member];
    const item = writeItem({ type: "word", word: "only there" }, at.id, lin.secret, (START - 7_200) * 1_000);
    const { handedIn } = at.keepers[0]!;
    at.keepers[1]!.put(letter(at, item, kai, START - 7_200));
    second(at.keepers[1]!);
    kai.start();
    await at.pass(5 * MINUTE, () => handedIn.length > 0);
    return { after: at.time.now() / SECOND, isThere: holds(kai, item) };
  };
  const quick = await firstList(() => {});
  assert.ok(quick.after < 3 && quick.isThere, JSON.stringify(quick));
  const slow = await firstList((keeper) => void (keeper.delay = () => 2 * SECOND));
  assert.ok(slow.after > 10 && slow.after < 25 && slow.isThere, JSON.stringify(slow));
  const slower = await firstList((keeper) => void (keeper.delay = () => 6 * SECOND));
  assert.ok(slower.after > 29 && slower.after < 35, JSON.stringify(slower));
  const out = await firstList((keeper) => void (keeper.isDown = true));
  assert.ok(out.after < 10, JSON.stringify(out));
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

test("a relay that keeps from one member what's theirs, and shows the writers that it has all of it", async () => {
  const at = new Group(3, { relays: 2 });
  const [lin, kai, rui] = at.members as [Member, Member, Member];
  const [bad, good] = at.keepers;
  const isTheirs = (event: NostrEvent) => readerOf(event) === kai.key;
  // Only whoever has written something asks for it by its id.
  bad!.twists = (events, { ids }) => (ids === undefined ? events.filter((event) => !isTheirs(event)) : events);
  bad!.holdsBack = (event) => (isTheirs(event) ? Infinity : 0);
  good!.isDown = true;
  at.start();
  const word = lin.word("nobody else is there");
  await at.pass(10 * SECOND);
  assert.deepEqual([...lin.post!.shown(word.id).sent].sort(), [kai.key, rui.key].sort());
  assert.deepEqual([holds(rui, word), holds(kai, word)], [true, false]);
  // Being at one relay isn't enough. The other one gets it too as soon as it's there, and nobody had to ask.
  good!.isDown = false;
  await at.pass(MINUTE);
  assert.ok(holds(kai, word));
  assert.ok(!at.mail().some(({ about }) => about === "ask"));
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

test("somebody was let in while they were away, and every relay lost what came for them: they still get everything", async () => {
  const at = new Group(3, { joined: 2, isOpen: false });
  const [lin, kai, rui] = at.members as [Member, Member, Member];
  const words = [lin.start().word("from Lin"), kai.start().word("from Kai")];
  lin.write({ type: "joined", key: rui.key });
  lin.post!.sendAll(rui.key);
  // All of it has gone out, and nobody sends it once more by themselves.
  await at.pass(HOUR);
  for (const keeper of at.keepers) keeper.forget();
  // They know the group's id, and the key of the one who let them in.
  assert.deepEqual(rui.start().keys(), [lin.key]);
  await at.pass(5 * MINUTE);
  assert.deepEqual(words.map((word) => holds(rui, word)), [true, true]);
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
  // Four weeks pass: it needn't look around every ten seconds.
  TICK.then = 5 * MINUTE;
  lin.start();
  // This computer's date is right, far ahead or two days behind, or it's the node that is far ahead.
  for (const [isOff, isNodeOff] of [[0, 0], [400, 0], [-2, 0], [0, 400]] as const) {
    kai.isOff = isOff * 86_400;
    kai.isNodeOff = isNodeOff * 86_400;
    kai.start();
    for (let day = 0; day < 6; day += 1) {
      lin.word(`${isOff} ${isNodeOff} ${day}`);
      await at.pass(DAY);
    }
    await kai.close();
    // Whoever begins to listen gets the newest one in any case, so there are three.
    const missed = [1, 2, 3].map((i) => lin.word(`${isOff} ${isNodeOff} missed ${i}`));
    await at.pass(DAY);
    const before = keeper!.handedOut;
    kai.start();
    await at.pass(MINUTE);
    const lacking = missed.filter((item) => !holds(kai, item));
    assert.equal(lacking.length, 0, `with a computer that's off by ${isOff} days and a node that's off by ${isNodeOff}`);
    const read = keeper!.handedOut - before;
    assert.ok(read <= (isOff < 0 ? 16 : 12), `${read} events with a date that's off by ${isOff} days`);
    await kai.close();
  }
});

test("after a damage on the disk, all that the relays have is read once more", async () => {
  const at = new Group(2, { relays: 1, isOpen: false }).start();
  const [lin, kai] = at.members as [Member, Member];
  const old = lin.word("old");
  await at.pass(4 * DAY);
  // Whoever begins to listen gets the newest one in any case: that's another one.
  lin.word("young");
  await at.pass(4 * DAY);
  // From here on only the relay can help.
  await lin.close();
  await kai.close();
  const start = async (isDamaged: boolean, isOffline = false) => {
    Object.assign(kai, { isDamaged, isOffline });
    kai.start();
    await at.pass(MINUTE);
    await kai.close();
    return holds(kai, old);
  };
  kai.disk.items.delete(old.id);
  assert.equal(await start(false), false, "as always, only what's new is read");
  assert.equal(await start(true), true);
  // If there's no network just then, the next start still knows it.
  kai.disk.items.delete(old.id);
  assert.equal(await start(true, true), false);
  assert.equal(await start(false), true);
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
