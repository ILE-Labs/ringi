// What somebody lacks is found out and gets there, once, however many are online. Nobody can hide an item from some of
// the others. Whole programs, with relays that do as strfry does. Those who tell lies are in `post-lies.test.ts`.

import assert from "node:assert/strict";
import { test } from "node:test";

import { sumsOf, writeMessage } from "../src/post/sums.ts";
import { KEPT, PASSING } from "../src/post/wrap.ts";
import { readerOf } from "./post/keeper.ts";
import { tell, words } from "./post/lists.ts";
import { Group, HOUR, MINUTE, SECOND, START, writeItem, type Known, type Member } from "./post/member.ts";

const isSame = (at: Group, among = at.members) =>
  among.every(({ disk }) => [...disk.items.keys()].sort().join() === [...among[0]!.disk.items.keys()].sort().join());

/** The words that went to somebody. */
const wordsTo = (at: Group, place: number) =>
  at.mail().flatMap(({ to, about }) => (to === place && !["list", "ask"].includes(about) ? [about] : []));

test("15 online: what one lacks is sent once, and what only one has goes to each of the others once", async () => {
  const at = new Group(15);
  const [lin, kai, rui] = at.members as [Member, Member, Member];
  const [missing, rare, ...rest] = words(at, rui, 12) as [Known, Known, ...Known[]];
  for (const member of at.members) {
    member.has(...rest);
    if (member !== kai) member.has(missing);
  }
  lin.has(rare);
  for (const member of at.members) {
    member.start();
    await at.pass(at.random() * 4 * SECOND);
  }
  await at.pass(12 * MINUTE);
  assert.ok(isSame(at));
  const mail = at.mail();
  const times = (item: Known) => mail.filter(({ about }) => about === item.content.word).length;
  // Whoever's asked sends only what's lacking.
  assert.ok(mail.filter(({ about }) => about.startsWith("word")).length <= times(missing) + times(rare));
  assert.ok(times(missing) <= 3, `what one lacked was sent ${times(missing)} times`);
  assert.ok(times(rare) >= 14 && times(rare) <= 18, `what 14 lacked was sent ${times(rare)} times`);
  // And then it's quiet: nobody asks for anything any more.
  await at.pass(15 * MINUTE);
  assert.deepEqual([...new Set(at.mail().map(({ about }) => about))], ["list"]);
});

test("items that are dated a day or ten years ahead, and given to one each: everybody gets them", async () => {
  const at = new Group(4);
  const [lin, kai, rui, max] = at.members as [Member, Member, Member, Member];
  const ahead = (days: number) => writeItem({ type: "word", word: `${days} days` }, at.id, max.secret, (START + days * 86_400) * 1_000);
  lin.has(ahead(1));
  kai.has(ahead(3_650));
  for (const member of [lin, kai, rui]) member.start();
  await at.pass(15 * MINUTE);
  for (const { words } of [lin, kai, rui]) assert.deepEqual(words, ["1 days", "3650 days"]);
});

test("nothing is open: whoever starts gets what they lack, gives what only they have, and then it's quiet", async () => {
  const at = new Group(4, { isOpen: false });
  const [lin, kai, rui, max] = at.members as [Member, Member, Member, Member];
  const [missing, rare, ...rest] = words(at, lin, 8) as [Known, Known, ...Known[]];
  for (const member of at.members) member.has(...rest, ...(member === rui ? [rare] : [missing]));
  for (const member of [lin, kai, max]) member.start();
  await at.pass(HOUR);
  assert.deepEqual([...lin.post!.shown(missing.id).has].sort(), [kai.key, max.key].sort());
  rui.start();
  await at.pass(MINUTE);
  assert.ok(isSame(at));
  // Rui's question named what Rui had.
  assert.ok(lin.post!.shown(rest[0]!.id).has.includes(rui.key));
  at.mail();
  await at.pass(5 * HOUR);
  assert.deepEqual(at.mail(), []);
});

test("open for one of two: whoever has more says so, though nothing is open for them any more", async () => {
  const at = new Group(2, { isOpen: false }).start();
  const [lin, kai] = at.members as [Member, Member];
  await at.pass(MINUTE);
  const request = kai.write({ type: "request" });
  await at.pass(MINUTE);
  assert.deepEqual(lin.open, [request.id]);
  // Kai takes it back. Every relay gives that back to Kai, and loses it before Lin has read it.
  lin.isOffline = true;
  at.keepers.forEach((keeper) => keeper.hangUp());
  await at.pass(5 * SECOND);
  const end = kai.write({ type: "end", names: [request.id] });
  await at.pass(MINUTE);
  assert.deepEqual(kai.post!.shown(end.id).sent, [lin.key]);
  at.keepers.forEach((keeper) => keeper.forget());
  lin.isOffline = false;
  await at.pass(15 * MINUTE);
  assert.ok(lin.disk.items.has(end.id), "Lin still sees an open request");
  await at.pass(45 * MINUTE);
  at.mail();
  await at.pass(3 * HOUR);
  assert.deepEqual(at.mail(), []);
});

test("only what a member tells this group now is looked at, and only a few questions at once", async () => {
  const at = new Group(4, { joined: 3 });
  const [lin, kai, max, stranger] = at.members as [Member, Member, Member, Member];
  const old = words(at, lin, 5);
  lin.has(...old);
  lin.start();
  await at.pass(MINUTE);
  at.mail();
  const frame = { type: "ask", group: at.id, full: [], cut: { of: 1, at: 0 }, to: lin.key, ranges: [0], ids: [] } as const;
  const ask = (more: Partial<Parameters<typeof writeMessage>[0]>, secret = max.secret) =>
    tell(at, lin, writeMessage({ ...frame, time: at.now(), ...more } as Parameters<typeof writeMessage>[0], secret));
  for (const wrong of [{ group: "e".repeat(64) }, { to: kai.key }, { time: at.now() - 1_000 }, { time: at.now() + 1_000 }]) {
    ask(wrong);
    await at.pass(5 * SECOND);
  }
  ask({}, stranger.secret);
  await at.pass(5 * SECOND);
  assert.deepEqual([wordsTo(at, 2), wordsTo(at, 3)], [[], []]);
  // Five at once are looked at, and the sixth isn't.
  const ids = [...lin.disk.items.keys()];
  const without = (word: number) => ids.filter((id) => id !== old[word]!.id);
  for (let i = 0; i < 4; i += 1) ask({ ids });
  ask({ ids: without(4) });
  ask({});
  await at.pass(12 * SECOND);
  assert.deepEqual(wordsTo(at, 2), ["word 4"]);
  ask({ ids: without(0) });
  await at.pass(5 * SECOND);
  assert.deepEqual(wordsTo(at, 2), ["word 0"]);
});

test("what somebody has made who was put out isn't compared, and it's quiet", async () => {
  const at = new Group(4);
  const [lin, kai, rui, max] = at.members as [Member, Member, Member, Member];
  const theirs = words(at, max, 9);
  const removed = writeItem({ type: "removed", key: max.key, items: [theirs[8]!.id] }, at.id, lin.secret, (START - 5 * 86_400) * 1_000);
  lin.has(removed, ...theirs.slice(0, 4), theirs[8]!);
  kai.has(removed, ...theirs.slice(3, 8));
  rui.has(removed);
  for (const member of [lin, kai, rui]) member.start();
  await at.pass(3 * HOUR);
  // One of them still counts, and that's all that went around.
  assert.deepEqual([kai, rui].map(({ words }) => words.includes("word 8")), [true, true]);
  assert.deepEqual([...new Set(at.mail().map(({ about }) => about))].sort(), ["ask", "list", "word 8"]);
});

test("what waits at the relays is read first, and only what's still lacking then is asked for", async () => {
  const at = new Group(3);
  const [lin, , rui] = at.members as [Member, Member, Member];
  at.start();
  await at.pass(MINUTE);
  rui.isOffline = true;
  at.keepers.forEach((keeper) => keeper.hangUp());
  await at.pass(2 * HOUR);
  const words = ["a", "b", "c"].map((word) => lin.word(word));
  await at.pass(5 * MINUTE);
  at.mail();
  // Nobody tells Rui yet what there was, but lists come at once.
  for (const keeper of at.keepers) {
    keeper.declines = ({ kinds, limit }) => (kinds?.includes(KEPT) && limit === 500 ? "error: not now" : undefined);
  }
  rui.isOffline = false;
  await at.pass(11 * MINUTE, () => rui.post!.relays.some(({ standing }) => standing.state === "refuses"));
  const sums = Buffer.alloc(18, 200);
  const frame = { group: at.id, full: [], cut: { of: 1, at: 0 }, isFirst: false, sums };
  tell(at, rui, writeMessage({ type: "list", ...frame, time: at.now() }, lin.secret));
  await at.pass(20 * SECOND);
  assert.deepEqual(at.mail().filter(({ about }) => about === "ask"), []);
  for (const keeper of at.keepers) keeper.declines = () => undefined;
  await at.pass(10 * MINUTE);
  for (const { id } of words) assert.ok(rui.disk.items.has(id));
});

test("a question is never about more than fits into it, and nothing comes that's there already", async () => {
  const at = new Group(2);
  const [lin, kai] = at.members as [Member, Member];
  const all = words(at, lin, 1_000);
  lin.has(...all);
  kai.has(...all.slice(40));
  lin.start();
  kai.start();
  await at.pass(5 * MINUTE);
  assert.ok(isSame(at));
  const mail = at.mail();
  assert.ok(mail.filter(({ about }) => about === "ask").length / 3 >= 2);
  const came = mail.filter(({ to, about }) => to === 1 && about.startsWith("word")).length;
  assert.ok(came >= 40 && came <= 45, `${came} came`);
});

test("a key that has too many items is left out, everything else is still compared, and it's quiet", async () => {
  const at = new Group(4);
  at.itemsOfKey = 60;
  const [lin, kai, rui, max] = at.members as [Member, Member, Member, Member];
  // Max has made more than anybody may, and gave them out unevenly.
  const many = words(at, max, 80, "flood");
  lin.has(...many.slice(0, 60));
  kai.has(...many.slice(20));
  rui.has(...many.slice(45, 75));
  const [missing] = words(at, lin, 1) as [Known];
  kai.has(missing);
  for (const member of [lin, kai, rui]) member.start();
  await at.pass(HOUR);
  for (const member of [lin, kai, rui]) {
    assert.ok(member.disk.items.has(missing.id));
    assert.ok(member.words.length <= 61);
  }
  // Whoever had to turn one away has told the others. That's enough: they leave this key out as well.
  assert.ok([lin, kai, rui].some(({ post }) => post!.full.includes(max.key)));
  at.mail();
  await at.pass(3 * HOUR);
  const mail = at.mail().filter(({ to }) => to !== 3);
  assert.deepEqual([...new Set(mail.map(({ about }) => about))], ["list"]);
  // What anybody writes from now on is compared all the same.
  const [late] = words(at, kai, 1, "late") as [Known];
  rui.kill().has(late);
  rui.start();
  await at.pass(12 * MINUTE);
  for (const member of [lin, kai, rui]) assert.ok(member.disk.items.has(late.id));
});

test("whoever turned a key's items away compares nothing of them, and still gets all the rest", async () => {
  const at = new Group(3);
  at.itemsOfKey = 10;
  const [lin, kai, max] = at.members as [Member, Member, Member];
  const many = words(at, max, 14, "flood");
  const [missing] = words(at, kai, 1) as [Known];
  lin.has(...many.slice(0, 10));
  lin.disk.notes.set("full", [max.key]);
  kai.has(...many.slice(4), missing);
  kai.start();
  await at.pass(MINUTE);
  lin.start();
  await at.pass(25 * MINUTE);
  assert.ok(lin.disk.items.has(missing.id));
  assert.deepEqual([...new Set(at.mail().map(({ about }) => about))].sort(), ["ask", "list", "word 0"]);
});

test("a list that comes late doesn't take the place of a newer one", async () => {
  const at = new Group(3);
  const [lin, kai, max] = at.members as [Member, Member, Member];
  lin.start();
  await at.pass(MINUTE);
  at.mail();
  const cut = { of: 1, at: 0 };
  const [same, more] = [sumsOf([...lin.disk.items.keys()].sort(), cut), Buffer.alloc(18, 200)];
  const list = (from: Member, sums: Buffer, time = at.now()) =>
    tell(at, lin, writeMessage({ type: "list", time, group: at.id, full: [], cut, isFirst: false, sums }, from.secret));
  const before = at.now();
  // Lin asks Max, and waits for an answer. Then Kai tells that there's more, and a relay repeats what Kai told before.
  list(max, more);
  await at.pass(5 * SECOND);
  list(kai, more);
  await at.pass(SECOND);
  list(kai, same, before);
  await at.pass(30 * SECOND);
  assert.ok(at.mail().some(({ to, about }) => to === 1 && about === "ask"), "nobody asks Kai");
});

test("a member's list that somebody else hands on again and again: that member is still heard", async () => {
  const at = new Group(3);
  const [lin, kai] = at.members as [Member, Member];
  lin.start();
  await at.pass(MINUTE);
  at.mail();
  const cut = { of: 1, at: 0 };
  const list = (sums: Buffer) =>
    writeMessage({ type: "list", time: at.now(), group: at.id, full: [], cut, isFirst: false, sums }, kai.secret);
  // It went to everybody, so each of them can put it into a new envelope for Lin.
  const old = list(sumsOf([...lin.disk.items.keys()].sort(), cut));
  for (let i = 0; i < 20; i += 1) tell(at, lin, old);
  tell(at, lin, list(Buffer.alloc(18, 200)));
  await at.pass(20 * SECOND);
  assert.ok(at.mail().some(({ to, about }) => to === 1 && about === "ask"), "nobody asks Kai");
});

test("whoever starts twice in a row is told what they lack, though nothing is open and relays keep only items", async () => {
  const at = new Group(2, { isOpen: false });
  const [lin, kai] = at.members as [Member, Member];
  for (const keeper of at.keepers) keeper.twists = (events) => events.filter(({ kind }) => kind !== PASSING);
  lin.start();
  for (let hour = 0; hour < 6; hour += 1) {
    // Written while Kai is away, and then every relay loses it.
    const missing = lin.word(`word ${hour}`);
    await at.pass(HOUR);
    for (const keeper of at.keepers) keeper.forget();
    at.mail();
    kai.start();
    // Kai's list has just come, and Lin answers. But Kai is gone by then, and back a moment later.
    await at.pass(MINUTE, () => at.keepers.every(({ handedIn }) => handedIn.some((event) => readerOf(event) === lin.key)));
    await at.pass(60);
    kai.kill();
    await at.pass(4 * SECOND);
    assert.ok(at.mail().some(({ by, about }) => by === 0 && about === "list"), "Lin has answered");
    kai.start();
    await at.pass(2 * MINUTE);
    assert.ok(kai.disk.items.has(missing.id), `hour ${hour}: Kai doesn't know that something is lacking`);
    kai.kill();
  }
});
