// Which messages the group's chat should hear: each state once, whoever tells it, and nothing that's over or not settled.

import assert from "node:assert/strict";
import { test } from "node:test";

import { LIMITS } from "../src/chat/limits.ts";
import type { Known } from "../src/chat/posts.ts";
import { canBeSigned } from "../src/chat/standing.ts";
import { REASONS as ENGINE } from "../src/engine/reasons.ts";
import { REASONS as RULES } from "../src/group/reasons.ts";
import { Heard, seatsOf, shown, webhook } from "./chat/heard.ts";
import { CKB, PAYEE, groupOf } from "./chain.ts";
import { groupContent, messageKey } from "./group/items.ts";
import { Ringi } from "./group/stage.ts";
import { request, waiting } from "./screens/answers.ts";

const [MINUTE, HOUR, DAY] = [60_000, 3_600_000, 86_400_000];
const OTHER = { purpose: "Chairs", amount: 70n * CKB };

test("each reason why nobody can sign either passes by itself, or the chat hears that nobody can", () => {
  const all = [...Object.keys(RULES), ...Object.keys(ENGINE)].filter((reason) => /^(wait|money|nodes)\./.test(reason)).concat("me.full");
  const kinds = (block: bigint | null) => {
    const by = Map.groupBy(all, (reason) => canBeSigned(request(1, { offer: waiting(reason, { block }) })));
    return { can: by.get(true), cannot: by.get(false), isOpen: by.get(null)?.length ?? 0 };
  };
  const can = ["wait.on-its-way", "money.too-new"];
  const cannot = ["wait.elsewhere", "wait.version-removed", "money.not-enough", "money.left-over", "money.many-cells", "money.large-file"];
  assert.deepEqual(kinds(null), { can, cannot, isOpen: all.length - 8 });
  assert.deepEqual(kinds(23_500_024n), { can, cannot: undefined, isOpen: all.length - 2 });
  assert.equal(all.length, 21);
  // Of a reason that's new here, Ringi's page says more than the chat could.
  assert.equal(canBeSigned(request(1, { offer: waiting("wait.unheard-of") })), false);
  assert.equal(canBeSigned(request(1, { offer: null })), true, "somebody who has signed has nothing left to do");
});

test("what was told once is never told again, also when the chain takes something back", () => {
  const heard = new Heard();
  const { stage, people: [kai, lin, sam] } = heard;
  const wallet = heard.asks();
  const chairs = heard.asks(OTHER, [2, 1, 0]);
  kai.signs(wallet);
  heard.tells();
  sam.signs(chairs);
  lin.signs(chairs);
  heard.lands(3);
  heard.tells();
  assert.match(heard.lines.at(-1) ?? "", /has to be signed again/);
  const { length } = heard.lines;
  const back = stage.chain.undo(4);
  assert.deepEqual([kai.of(wallet).cameFirst, kai.of(wallet).missing], [null, 1], "everything is as it was before");
  assert.deepEqual(heard.tells(), []);
  stage.pool.push(...back);
  stage.land(5);
  assert.deepEqual(heard.tells(), []);
  stage.chain.mine(20);
  heard.tells();
  assert.deepEqual(heard.lines.slice(length).map((line) => line.slice(6)), ["landed. Nothing left to do."]);
});

test("as long as nobody can say what's so, or it's settled in a few minutes, the chat hears nothing", () => {
  const heard = new Heard();
  const { stage, people: [kai, lin] } = heard;
  const wallet = heard.asks();
  for (const ringi of stage.ringis) ringi.nodes = () => [null, null];
  assert.deepEqual(heard.tells(), [], "neither of the nodes answers");
  // One of them is enough to say whose turn it is, and not enough to say that something has landed.
  for (const ringi of stage.ringis) ringi.nodes = () => [stage.says(), null];
  assert.equal(heard.tells().length, 1);
  kai.signs(wallet);
  lin.signs(wallet);
  heard.lands();
  assert.deepEqual(heard.tells(), []);
  for (const ringi of stage.ringis) ringi.nodes = () => [stage.says(), stage.says(stage.chain.tip - 1n)];
  assert.deepEqual(heard.tells(), [], "by one of them, 23 blocks lie on top");
  stage.chain.mine(1);
  assert.equal(heard.tells().length, 1);
});

test("while only one node has the newest payment, the chat hears of no other request that it can't be signed", () => {
  const heard = new Heard();
  const { stage, people: [kai, lin, , rui] } = heard;
  const wallet = heard.asks();
  const chairs = rui.asks(OTHER);
  for (const ringi of [kai, lin]) ringi.signs(wallet);
  heard.lands(0);
  for (const ringi of stage.ringis) ringi.nodes = () => [stage.says(), stage.says(stage.chain.tip - 1n)];
  assert.equal(kai.of(chairs).offer?.do, "wait");
  assert.deepEqual(heard.tells(), []);
  stage.chain.mine(1);
  assert.equal(heard.tells().length, 1);
});

test("nobody says anything before their Ringi knows what the others and the nodes do, or while it can't tell them", () => {
  const heard = new Heard();
  const { stage, people: [kai, , , rui] } = heard;
  const wallet = heard.asks();
  const [first] = stage.cells;
  assert.ok(first !== undefined);
  // One message about a request, and one that nothing explains a payment.
  stage.paysByHand([first], { lock: PAYEE, shannons: 200n * CKB }, { lock: stage.settings.lock, shannons: 300n * CKB });
  stage.land();
  const count = (known: Partial<Known>) => heard.postsOf(kai, known).length;
  assert.deepEqual([count({}), count({ heard: stage.now - 10 * MINUTE }), count({ heard: stage.now + DAY })], [2, 2, 2], "a clock can be set back");
  assert.deepEqual([count({ heard: null }), count({ heard: stage.now - 10 * MINUTE - 1 })], [0, 0]);
  assert.equal(count({ troubles: [{ about: "relays", reason: "relays.silent", sentence: "" }] }), 0);
  assert.equal(count({ answer: null }), 0);
  assert.equal(count({ answer: { outcome: "can't", reason: "group.absent", sentence: "" } }), 0);
  assert.equal(count({ onlyHere: new Set([wallet.id]) }), 1, "nobody would find it in their own Ringi");
  assert.equal(count({ onlyHere: new Set(["another one"]) }), 2);
  kai.nodes = () => [null, null];
  assert.equal(count({}), 0);
  kai.nodes = () => [stage.says(), stage.says()];
  // A clock that's known to be wrong is good enough to say what's so.
  assert.equal(count({ troubles: [{ about: "clock", reason: "clock.off", sentence: "" }] }), 2);
  // This much is known without any node. But nobody knows what else is so.
  rui.refuses(wallet);
  assert.equal(count({}), 1);
  kai.nodes = () => [null, null];
  assert.deepEqual([kai.of(wallet).state, count({})], ["taken back", 0]);
});

test("whatever any seat of the group has told counts, and nothing that comes from outside", () => {
  const heard = new Heard();
  const { stage, people: [kai, lin] } = heard;
  const wallet = heard.asks();
  const [{ state = "0x" } = {}] = heard.postsOf(kai);
  const told = { request: wallet.id, state, reminder: 0 };
  const isToldBy = (person: number, content = told): boolean => {
    const { id } = stage.tools.write({ type: "told", group: stage.id, content }, person, stage.now);
    kai.hears(stage.tools.write({ type: "told", group: stage.id, content }, person, stage.now));
    const posts = heard.postsOf(kai);
    kai.items.delete(id);
    return posts.length === 0;
  };
  assert.deepEqual([1, 2, 3, 4, 9].map((person) => isToldBy(person)), [true, true, true, true, false]);
  assert.equal(isToldBy(1, { ...told, state: "0x0011223344556677" }), false, "it counts only for its own state");
  // Of a program that was taken out counts what the group's rules let count.
  for (const isCounted of [true, false]) {
    const by = lin.writes("told", told);
    const removed = kai.writes("removed", { key: lin.key, items: isCounted ? [by.id] : [] });
    assert.equal(heard.postsOf(kai).length === 0, isCounted);
    for (const ringi of stage.ringis) for (const { id } of [by, removed]) ringi.items.delete(id);
  }
});

test("a chat that comes later hears of everything that's open, and of nothing that had ended before", () => {
  const versions = (heard: Heard, chat: string, version: number) => {
    const [kai] = heard.people;
    kai.writes("group", { ...groupContent(groupOf(), { seats: seatsOf() }), version, chat });
  };
  for (const [first, isNews] of [[webhook(), true], ["https://chat.example/orchard", false]] as const) {
    const heard = new Heard({ group: { chat: first } });
    const { stage, people: [kai, lin, , rui] } = heard;
    const old = heard.asks(OTHER);
    for (const ringi of [kai, lin]) ringi.signs(old);
    heard.lands();
    const refused = heard.asks({ purpose: "Refused long ago" });
    for (const ringi of [kai, lin]) ringi.refuses(refused, "No");
    rui.refuses(heard.asks({ purpose: "Taken back long ago" }), "No");
    heard.asks({ purpose: "Still open" });
    stage.now += 3 * DAY;
    versions(heard, webhook("another-one"), 2);
    // Somebody's clock is a day behind, and the one of whoever put the chat in was a day ahead.
    stage.now -= 2 * DAY - HOUR;
    const [soon] = [heard.asks({ purpose: "Taken back at once" })];
    rui.refuses(soon, "No");
    const names = heard.tells().map(({ words }) => shown(words).replace(/^\w+, “([\w ]+)”:.*/, "$1"));
    const all = ["Chairs", "Refused long ago", "Taken back long ago", "Still open", "Taken back at once"];
    assert.deepEqual(names, isNews ? all : all.slice(3), first);
  }
  // What the chat has heard of comes to an end there, however long it takes.
  const heard = new Heard({ group: { chat: "https://chat.example/orchard" } });
  const { stage, people: [kai, lin] } = heard;
  const wallet = heard.asks();
  stage.now += 30 * DAY;
  versions(heard, webhook(), 2);
  assert.equal(heard.tells().length, 1);
  stage.now += 30 * DAY;
  versions(heard, webhook("another-one"), 3);
  for (const ringi of [kai, lin]) ringi.signs(wallet);
  heard.lands();
  assert.deepEqual(heard.tells().map(({ words }) => shown(words).slice(6)), ["landed. Nothing left to do."]);
});

test("nobody is reminded at night, and every computer goes by its own clock on the wall", () => {
  const heard = new Heard();
  heard.asks();
  heard.tells();
  const start = heard.stage.now;
  const hours = (zone: string) => {
    heard.zone = zone;
    return Array.from({ length: 24 }, (_, hour) => {
      heard.stage.now = Math.floor(start / DAY) * DAY + 4 * DAY + hour * HOUR + HOUR / 2;
      return heard.postsOf(heard.people[0]).length;
    }).join("");
  };
  assert.equal(hours("UTC"), "000000001111111111111100");
  assert.equal(hours("Asia/Tokyo"), "111111111111100000000001");
});

test("a computer whose clock is wrong, and that knows it, reminds nobody", () => {
  const heard = new Heard();
  heard.asks();
  heard.tells();
  heard.stage.now += 3 * DAY;
  const [kai] = heard.people;
  assert.equal(heard.postsOf(kai, { troubles: [{ about: "clock", reason: "clock.off", sentence: "" }] }).length, 0);
  assert.equal(heard.postsOf(kai, { troubles: [{ about: "nodes", reason: "nodes.behind", sentence: "" }, { about: "files", reason: "files.items", sentence: "" }] }).length, 1);
});

test("a clock that's wrong brings one reminder at the wrong time, and never a row of them", () => {
  const heard = new Heard();
  const { stage, people: [kai, lin] } = heard;
  const wallet = heard.asks();
  const [post] = heard.postsOf(kai);
  assert.ok(post?.request != null);
  const { now } = stage;
  const told = (by: Ringi, time: number, reminder: number) => {
    stage.now = time;
    by.writes("told", { request: wallet.id, state: post.state, reminder });
  };
  const reminders = (days: number): readonly number[] => {
    stage.now = now + days * DAY + HOUR;
    return heard.postsOf(kai).map(({ reminder }) => reminder);
  };
  // Whoever told it first lives a week behind, and a month ahead is whoever told the first reminder.
  told(lin, now - 7 * DAY, 0);
  assert.deepEqual([reminders(0), reminders(2), reminders(3)], [[], [], [1]]);
  told(lin, now + 30 * DAY, 1);
  assert.deepEqual([reminders(0), reminders(2), reminders(3), reminders(31)], [[], [], [2], []]);
  // With a clock that's a year behind, nobody can say how long it has been quiet.
  assert.deepEqual(reminders(-365), []);
});

test("a reminder that somebody only says they gave puts off the next one, and not for ever", () => {
  const heard = new Heard();
  const { stage, people: [kai, , sam] } = heard;
  const wallet = heard.asks();
  const [post] = heard.tells();
  assert.ok(post !== undefined);
  sam.writes("told", { request: wallet.id, state: post.state, reminder: LIMITS.reminders });
  assert.deepEqual(heard.postsOf(kai), []);
  stage.now += 7 * DAY;
  assert.deepEqual(heard.postsOf(kai).map(({ reminder }) => reminder), [LIMITS.reminders]);
  kai.writes("told", { request: wallet.id, state: post.state, reminder: LIMITS.reminders });
  assert.deepEqual(heard.postsOf(kai), []);
});

test("nobody is reminded of what they can't do, nor once it has ended", () => {
  const heard = new Heard();
  const { stage, people: [kai, lin, , rui] } = heard;
  const wallet = heard.asks();
  const chairs = heard.asks(OTHER);
  const lamps = heard.asks({ purpose: "Lamps", amount: 900n * CKB });
  for (const ringi of [kai, lin]) ringi.signs(wallet);
  heard.tells();
  // The money was enough for each of them, and after the first one it isn't for the lamps.
  heard.lands();
  assert.deepEqual(heard.tells().map(({ request }) => request), [wallet.id], "whoever knows of the lamps finds out in Ringi");
  rui.refuses(chairs);
  heard.tells();
  stage.now += 5 * DAY;
  assert.deepEqual([kai.of(lamps).offer?.do, heard.postsOf(kai).length], ["wait", 0]);
  stage.fund(1_000);
  assert.deepEqual(heard.postsOf(kai).map(({ request, reminder }) => [request, reminder]), [[lamps.id, 1]]);
});

test("everybody knows whose Ringi is surely open: the one whose own item led to it", () => {
  const heard = new Heard();
  const { stage, people: [kai, lin, sam, rui] } = heard;
  const from = () => heard.tells(sam).map((post) => stage.ringis.find(({ key }) => key === post.from)?.seat ?? null);
  const wallet = heard.asks();
  assert.deepEqual(from(), [rui.seat]);
  kai.signs(wallet);
  assert.deepEqual(from(), [kai.seat]);
  lin.refuses(wallet, "No");
  assert.deepEqual(from(), [lin.seat]);
  const again = heard.asks({ corrects: wallet, amount: 90n * CKB });
  assert.deepEqual(from(), [rui.seat]);
  const chairs = heard.asks(OTHER, [2, 1, 0], lin);
  assert.deepEqual(from(), [lin.seat]);
  kai.signs(again);
  assert.deepEqual(from(), [kai.seat]);
  for (const ringi of [sam, lin]) ringi.signs(chairs);
  heard.lands();
  assert.deepEqual(from(), [null, null], "it landed, and so the other one has to be signed again");
  for (const ringi of [sam, lin]) ringi.refuses(again);
  assert.deepEqual(from(), [lin.seat]);
  // Somebody has a second computer, and takes it back there.
  const other = new Ringi(stage, 9, rui.seat);
  stage.ringis.push(other);
  kai.writes("joined", { seat: rui.seat, key: other.key });
  stage.tellAll();
  other.refuses(again);
  assert.deepEqual(heard.tells().map((post) => post.from), [messageKey(9)]);
});

test("a payment that nothing explains is told only when both nodes have had it for 24 blocks", () => {
  const heard = new Heard();
  const { stage, people: [kai, lin] } = heard;
  heard.asks();
  heard.tells();
  const [first] = stage.cells;
  assert.ok(first !== undefined);
  const payment = stage.paysByHand([first], { lock: PAYEE, shannons: 200n * CKB }, { lock: stage.settings.lock, shannons: 300n * CKB });
  stage.land(23);
  assert.deepEqual(heard.postsOf(kai), []);
  stage.chain.mine(1);
  kai.nodes = () => [stage.says(), null];
  assert.deepEqual(heard.postsOf(kai), []);
  // Whoever knows what it was has nothing to tell the others of.
  lin.byHand.push(payment);
  assert.deepEqual(heard.postsOf(lin), []);
  kai.nodes = () => [stage.says(), stage.says()];
  assert.deepEqual(heard.postsOf(kai).map(({ request, reminder, from }) => [request, reminder, from]), [[null, 0, null]]);
  // One relay alone may have lost what explains it. It's the same as with the button "That was by hand".
  assert.deepEqual(heard.postsOf(kai, { isAllHere: false }), []);
});

test("whoever has lost items on their disk tells nothing before most relays have given back all they have: the chat may know it", () => {
  const heard = new Heard();
  const [kai] = heard.people;
  heard.asks();
  const lost = [{ about: "files", reason: "files.items", sentence: "" }] as const;
  const count = (known: Partial<Known>) => heard.postsOf(kai, known).length;
  assert.deepEqual([count({}), count({ isAllHere: false })], [1, 1]);
  assert.deepEqual([count({ troubles: lost, isAllHere: false }), count({ troubles: lost })], [0, 1]);
  // Notes that are lost say nothing about the chat.
  assert.equal(count({ troubles: [{ about: "files", reason: "files.notes", sentence: "" }], isAllHere: false }), 1);
});
