// Several members have Ringi open, and one of them tells the chat. Each has the real part for the chat, and the chat, the
// relays and the time are the test's.

import assert from "node:assert/strict";
import { test } from "node:test";

import { waitFor } from "../src/chat/chat.ts";
import { webhookOf } from "../src/chat/discord.ts";
import { LIMITS } from "../src/chat/limits.ts";
import type { Sent } from "../src/chat/send.ts";
import { CKB, groupOf } from "./chain.ts";
import { groupContent, idOf, messageKey } from "./group/items.ts";
import { Ringi } from "./group/stage.ts";
import { seatsOf, webhook } from "./chat/heard.ts";
import { HOUR, Home, MINUTE, POSTED, Play, SECOND } from "./chat/play.ts";

const CHAIRS = { purpose: "Chairs", amount: 70n * CKB };
const SILENT: Sent = { outcome: "silent" };
const UNSURE: Sent = { outcome: "unsure" };
const GONE: Sent = { outcome: "gone" };
const REFUSED: Sent = { outcome: "refused" };

/** All that says that the chat was told something, whoever wrote it. */
const toldIn = ({ stage }: Play) => [...stage.items.values()].filter(({ type }) => type === "told");
/** Somebody puts in another chat. */
const moves = ({ stage: { ringis } }: Play, version: number, chat: string): void =>
  void ringis[0]?.writes("group", { ...groupContent(groupOf(), { seats: seatsOf() }), version, chat });

test("whoever's own item led to it tells the chat at once, and nobody tells it again", async () => {
  const play = new Play();
  const [kai, lin, sam, rui] = play.four;
  for (const home of play.homes) home.open();
  const hears = async (time: number) => {
    await play.passes(time);
    return play.hears().map(({ by, at }) => [by.ringi.seat, at]);
  };
  const wallet = rui.ringi.asks();
  assert.deepEqual(await hears(10 * MINUTE), [[3, wallet.time]]);
  assert.deepEqual(await hears(10 * MINUTE), []);
  const no = lin.ringi.refuses(wallet);
  assert.deepEqual(await hears(10 * MINUTE), [[1, no.time]]);
  const signature = sam.ringi.signs(wallet);
  assert.deepEqual(await hears(10 * MINUTE), [[2, signature.time]]);
  kai.ringi.signs(wallet);
  play.lands();
  // It landed by nobody's item. Whoever is first by the hash tells it.
  assert.equal((await hears(10 * MINUTE)).length, 1);
  assert.equal(toldIn(play).length, 4);
});

test("each waits a minute longer than the one before, and all agree on who that is", async () => {
  const play = new Play();
  const { stage, homes } = play;
  const wallet = play.four[3].ringi.asks();
  const waits: number[] = [];
  // One of them at a time has Ringi open, and nobody has told the chat yet.
  for (const home of homes) {
    home.open();
    const start = play.now;
    await play.passes(10 * MINUTE);
    const [said, ...more] = play.hears();
    assert.ok(said?.by === home && more.length === 0);
    waits.push(said.at - start);
    home.chat = null;
    const [told] = toldIn(play);
    assert.ok(told?.type === "told" && told.content.request === wallet.id);
    for (const items of [stage.items, ...stage.ringis.map(({ items }) => items)]) items.delete(told.id);
  }
  assert.equal(waits[3], 0, "it's Rui's own request");
  assert.deepEqual(waits.toSorted((a, b) => a - b), [0, MINUTE, 2 * MINUTE, 3 * MINUTE]);

  const keys = [1, 2, 3, 4].map(messageKey);
  const post = (state: number, from: string | null = null) => ({ request: idOf(1), state: `0x${state.toString(16).padStart(16, "0")}`, from }) as const;
  const first = Array.from({ length: 400 }, (_, state) => keys.findIndex((key) => waitFor(post(state), key, keys) === 0));
  const often = keys.map((_, i) => first.filter((each) => each === i).length);
  assert.ok(often.every((times) => times > 60), `it isn't always the same one: ${often}`);
  // The rest of the order stays when somebody's own item led to it.
  const order = (from: string | null) => keys.toSorted((a, b) => waitFor(post(1, from), a, keys) - waitFor(post(1, from), b, keys));
  for (const from of keys) assert.deepEqual(order(from), [from, ...order(null).filter((key) => key !== from)]);
  assert.deepEqual(order(messageKey(9)), order(null), "whoever has been taken out has no place");
});

test("in a large group the turns are shorter, so that the last one doesn't come too late", () => {
  for (const size of [1, 2, 9, 10, 50, 100]) {
    const keys = Array.from({ length: size }, (_, i) => messageKey(i + 1));
    const waits = (request: string | null) => keys.map((key) => waitFor({ request, state: "0x0011223344556677", from: null }, key, keys)).toSorted((a, b) => a - b);
    const turn = size <= 9 ? MINUTE : (8 * MINUTE) / (size - 1);
    for (const [i, wait] of waits(idOf(1)).entries()) assert.ok(Math.abs(wait - i * turn) < 1, `${size} programs, the one after ${i}`);
    // Whatever explains a payment gets one turn more to come in.
    for (const [i, wait] of waits(null).entries()) assert.ok(Math.abs(wait - (i + 1) * turn) < 1);
  }
});

test("a computer that goes off between telling and writing it down leads to a second message, and never to none", async () => {
  for (const isBack of [true, false]) {
    const play = new Play();
    const [kai, , , rui] = play.four;
    rui.open().isCrashing = true;
    kai.open();
    rui.ringi.asks();
    await play.passes(0);
    assert.deepEqual([play.hears().length, toldIn(play).length, rui.chat], [1, 0, null]);
    if (isBack) rui.open();
    await play.passes(10 * MINUTE);
    assert.deepEqual(play.hears().map(({ by }) => by), [isBack ? rui : kai]);
    assert.equal(toldIn(play).length, 1);
  }
});

test("what can't be written down is written down later, and not told again by the same one", async () => {
  const play = new Play();
  const [, , , rui] = play.four;
  rui.open().canSave = false;
  rui.ringi.asks();
  await play.passes(10 * MINUTE);
  assert.deepEqual([play.hears().length, toldIn(play).length], [1, 0]);
  rui.canSave = true;
  await play.passes(10 * MINUTE);
  assert.deepEqual([play.hears().length, toldIn(play).length], [0, 1]);
});

test("a chat that can't be reached is tried again, less and less often, and whoever can reach it does it instead", async () => {
  const play = new Play();
  const [kai, , , rui] = play.four;
  rui.open().answers.push(...Array<Sent>(9).fill(SILENT));
  rui.ringi.asks();
  const start = play.now;
  await play.passes(20 * MINUTE);
  assert.deepEqual(play.said.map(({ at }) => (at - start) / SECOND), [0, 20, 50, 110, 230, 470, 710, 950, 1190]);
  assert.deepEqual([play.hears().length, toldIn(play).length], [0, 0], "nothing says that it was told");
  assert.equal(rui.chat?.trouble()?.reason, "chat.silent");
  rui.answers.push(SILENT);
  kai.open();
  await play.passes(5 * MINUTE);
  assert.deepEqual(play.hears().map(({ by }) => by), [kai]);
  assert.equal(rui.chat?.trouble(), null, "nothing waits any more");
  // It has been reached, so the next time it's tried again soon.
  rui.ringi.asks(CHAIRS);
  rui.answers.length = 0;
  await play.passes(5 * MINUTE);
  rui.answers.push(SILENT);
  kai.chat = null;
  const third = rui.ringi.asks({ purpose: "Tables" });
  await play.passes(MINUTE);
  assert.deepEqual(play.said.slice(-2).map(({ at }) => at - third.time), [0, 20 * SECOND]);
});

test("a chat that takes everything and never answers gets each message nine times in a quarter of an hour, and no more", async () => {
  const play = new Play();
  const [, lin, sam, rui] = play.four;
  for (const home of play.homes) {
    home.open().takes = LIMITS.answer;
    home.sends = async () => UNSURE;
  }
  const wallet = rui.ringi.asks();
  await play.passes(HOUR);
  const no = lin.ringi.refuses(wallet);
  await play.passes(HOUR);
  // One of them has sent it three times then, and it counts as told. Until then the others had their turns, too.
  for (const [i, { by, item }] of [{ by: rui, item: wallet }, { by: lin, item: no }].entries()) {
    const said = play.said.slice(9 * i, 9 * i + 9);
    assert.deepEqual(said.map(({ at }) => (at - item.time) / SECOND), [0, 60, 120, 140, 180, 200, 260, 320, 760]);
    assert.deepEqual(said.flatMap((each) => (each.by === by ? [(each.at - item.time) / SECOND] : [])), [0, 140, 760]);
  }
  assert.deepEqual([play.said.length, toldIn(play).length], [18, 2]);
  // If it wasn't there after all, the chat hears of it only with whatever comes next.
  for (const home of play.homes) home.sends = async () => POSTED;
  await play.passes(HOUR);
  assert.equal(play.hears().length, 0);
  sam.ringi.signs(wallet);
  await play.passes(HOUR);
  assert.equal(play.hears().length, 1);
});

test("a moment without any relay brings no try closer: what may be in the chat, or wasn't taken, waits as long as before", async () => {
  for (const [outcome, pauses] of [["unsure", LIMITS.unsure], ["refused", [LIMITS.refused, LIMITS.refused]]] as const) {
    const play = new Play();
    const [, , , rui] = play.four;
    rui.open().sends = async () => ({ outcome });
    rui.ringi.asks();
    // For two hours and a half the relays come and go, in another rhythm than that in which Ringi looks.
    for (const end = play.now + 2.5 * HOUR; play.now < end; rui.hasRelays = !rui.hasRelays) await play.passes((rui.hasRelays ? 40 : 30) * SECOND);
    const [first = 0, second = 0, third = 0] = play.said.map(({ at }) => at);
    assert.ok(second - first >= pauses[0] && third - second >= pauses[1], `${outcome}: ${[first, second, third].map((at) => (at - first) / SECOND)}`);
    // Not much later either: the next time that a relay is there.
    assert.ok(second - first <= pauses[0] + 5 * MINUTE && third - second <= pauses[1] + 5 * MINUTE, outcome);
    assert.equal(play.said.length, 3, outcome);
  }
});

test("a chat that hangs for five minutes, and has nothing of what came meanwhile, gets the message after that, and once", async () => {
  for (const areAllOpen of [true, false]) {
    const play = new Play();
    const [, , , rui] = play.four;
    const wallet = rui.ringi.asks();
    for (const home of areAllOpen ? play.homes : [rui]) {
      home.open().takes = LIMITS.answer;
      home.sends = async () => (play.now - wallet.time < 5 * MINUTE ? UNSURE : POSTED);
    }
    await play.passes(6 * MINUTE);
    if (!areAllOpen) assert.equal(rui.chat?.trouble()?.reason, "chat.silent");
    // What comes when it works again doesn't wait for what has to be sent once more.
    const chairs = rui.ringi.asks(CHAIRS);
    await play.passes(HOUR);
    const when = play.hears().map(({ at }) => (at - wallet.time) / SECOND);
    assert.deepEqual(when, areAllOpen ? [320, (chairs.time - wallet.time) / SECOND] : [(chairs.time - wallet.time) / SECOND, 760]);
    assert.equal(toldIn(play).length, 2);
  }
});

test("nothing is sent for as long as the chat wants it", async () => {
  const play = new Play();
  const [, , , rui] = play.four;
  rui.open().answers.push({ outcome: "wait", rest: 2 * HOUR }, { outcome: "posted", rest: 90 * SECOND });
  for (const purpose of ["Chairs", "Tables", "Lamps"]) rui.ringi.asks({ purpose });
  const start = play.now;
  await play.passes(HOUR);
  assert.deepEqual(rui.chat?.trouble(), { reason: "chat.full", sentence: "Discord takes nothing more from Ringi before 11:07. Then Ringi goes on by itself." });
  await play.passes(HOUR - 30 * SECOND);
  assert.equal(rui.chat?.trouble(), null, "half a minute is no trouble");
  await play.passes(5 * MINUTE);
  assert.deepEqual(play.said.map(({ at }) => at - start), [0, 2 * HOUR, 2 * HOUR + 90 * SECOND, 2 * HOUR + 90 * SECOND]);
  assert.equal(play.hears().length, 3);
  // What takes until tomorrow says so.
  rui.answers.push({ outcome: "wait", rest: 20 * HOUR });
  rui.ringi.asks({ purpose: "Doors" });
  await play.passes(0);
  assert.match(rui.chat?.trouble()?.sentence ?? "", / before 25 Dec, \d\d:\d\d\. /);
});

test("a webhook that's gone gets nothing more, after a start neither, until the group has another one", async () => {
  for (const canSave of [true, false]) {
    const play = new Play();
    const [, , , rui] = play.four;
    rui.canSave = canSave;
    rui.open().answers.push(GONE);
    rui.ringi.asks();
    rui.ringi.asks(CHAIRS);
    await play.passes(HOUR);
    assert.equal(play.said.length, 1);
    const trouble = rui.chat?.trouble();
    assert.ok(trouble?.reason === "chat.gone" && trouble.sentence.includes("ends with “WXYZ”"));
    const { token = "" } = webhookOf(webhook()) ?? {};
    assert.ok(![trouble.sentence, `${rui.gone}`].some((text) => text.includes(token.slice(0, 5)) || text.includes(token.slice(-6))), "it's a secret");
    // Without room on the disk nobody can remember it.
    rui.open().answers.push(GONE);
    await play.passes(HOUR);
    assert.equal(play.said.length, canSave ? 1 : 2);
    moves(play, 2, webhook("another-one"));
    rui.answers.length = 0;
    await play.passes(MINUTE);
    assert.deepEqual(play.hears().map(({ webhook: { token } }) => token), ["another-one", "another-one"]);
    assert.equal(rui.chat?.trouble(), null);
  }
});

test("another chat starts anew: nobody waits for what the one before wanted, and everybody takes their turn again", async () => {
  const play = new Play();
  const [kai, lin, sam, rui] = play.four;
  rui.ringi.asks();
  for (const home of [kai, lin, sam]) home.open().answers.push({ outcome: "wait", rest: 12 * HOUR });
  await play.passes(HOUR);
  assert.equal(play.said.length, 3);
  moves(play, 2, webhook("another-one"));
  const start = play.now;
  await play.passes(HOUR);
  assert.deepEqual(play.hears().map(({ at }) => at - start), [MINUTE], "Rui comes first, and has Ringi closed");
});

test("a message that Discord doesn't take holds up no other, and is tried again after an hour", async () => {
  const play = new Play();
  const [, , , rui] = play.four;
  rui.open().answers.push(REFUSED, POSTED, REFUSED);
  rui.ringi.asks();
  rui.ringi.asks(CHAIRS);
  const start = play.now;
  await play.passes(MINUTE);
  assert.deepEqual(play.said.map(({ outcome }) => outcome), ["refused", "posted"]);
  assert.equal(rui.chat?.trouble()?.reason, "chat.refused");
  await play.passes(3 * HOUR);
  assert.deepEqual(play.said.slice(2).map(({ at }) => at - start), [HOUR, 2 * HOUR]);
  assert.deepEqual([play.hears().length, rui.chat?.trouble()], [2, null]);
});

test("nobody tells anything whose word doesn't count in the group", async () => {
  const play = new Play();
  const { stage, four: [kai, lin, , rui] } = play;
  rui.ringi.asks();
  const stranger = new Home(play, new Ringi(stage, 9, 0));
  const quiet = async (home: Home) => {
    home.open();
    for (let i = 0; i < 60; i += 1) await home.look().then(() => void (stage.now += 10 * SECOND));
    return home.posts.length === 1 && play.said.length === 0;
  };
  assert.ok(await quiet(stranger), "a key that nobody let in");
  kai.ringi.writes("removed", { key: lin.ringi.key, items: [] });
  assert.ok(await quiet(lin), "one that was taken out");
  rui.isFull = true;
  assert.ok(await quiet(rui), "one that has written as much as one can");
  rui.isFull = false;
  assert.ok(!(await quiet(rui)), "and otherwise it tells");
});

test("two looks at once tell nothing twice", async () => {
  const play = new Play();
  const [, , , rui] = play.four;
  let answer: (sent: Sent) => void = () => {};
  rui.open().answers.push(new Promise((resolve) => (answer = resolve)));
  rui.ringi.asks();
  const looks = [rui.look(), rui.look()];
  answer(POSTED);
  await Promise.all(looks);
  assert.equal(play.hears().length, 1);
});

test("whoever closes Ringi while a message is on its way waits until it's written down, and nothing else begins", async () => {
  const play = new Play();
  const [, , , rui] = play.four;
  let answer: (sent: Sent) => void = () => {};
  rui.open().answers.push(new Promise((resolve) => (answer = resolve)));
  rui.ringi.asks();
  rui.ringi.asks(CHAIRS);
  void rui.look();
  let told: number | null = null;
  const closed = rui.chat?.close().then(() => void (told = toldIn(play).length));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(told, null, "it's still open");
  answer(POSTED);
  await closed;
  assert.equal(told, 1);
  await rui.look();
  assert.equal(play.hears().length, 1);
});

test("an alarm waits, because what explains a payment may come a moment later", async () => {
  for (const isExplained of [true, false]) {
    const play = new Play();
    const { stage, homes, four: [kai, lin, , rui] } = play;
    rui.ringi.asks(CHAIRS);
    const wallet = rui.ringi.asks({}, []);
    lin.ringi.hears(wallet);
    kai.ringi.hears(wallet);
    const late = [wallet, kai.ringi.signs(wallet, [lin.ringi]), lin.ringi.signs(wallet, [])];
    kai.ringi.hears(...late);
    play.lands();
    for (const { id } of late) stage.items.delete(id);
    // Whoever is first by the hash has just opened Ringi, and the relays have only half of it yet.
    const all = homes.map((home) => new Home(play, new Ringi(stage, home.ringi.person, home.ringi.seat)));
    const keys = all.map(({ ringi }) => ringi.key);
    await all[0]?.open().look();
    const [alarm] = all[0]?.posts ?? [];
    assert.ok(alarm?.request === null, "what stands on the chain stops the chairs, and nothing explains it");
    const first = all.find(({ ringi }) => waitFor(alarm, ringi.key, keys) === LIMITS.turn);
    assert.ok(first !== undefined);
    first.open();
    const start = play.now;
    const looks = async (count: number) => {
      for (let i = 0; i < count; i += 1) await first.asksItself().then(() => void (stage.now += 10 * SECOND));
    };
    await looks(5);
    if (isExplained) for (const item of late) stage.items.set(item.id, item);
    await looks(60);
    const said = play.hears();
    const alarms = said.filter(({ content }) => content.startsWith("Ringi can't explain a payment"));
    assert.deepEqual(alarms.map(({ at }) => at - start), isExplained ? [] : [MINUTE]);
    assert.equal(said.some(({ content }) => content.includes("landed")), isExplained);
  }
});

test("after the relays were silent everybody waits for their turn anew: meanwhile somebody else may have told it", async () => {
  const play = new Play();
  const { four: [kai, lin, sam, rui] } = play;
  rui.ringi.asks();
  const [post] = await kai.open().look().then(() => kai.posts);
  assert.ok(post !== undefined);
  const keys = play.homes.map(({ ringi }) => ringi.key);
  const second = [kai, lin, sam].find(({ ringi }) => waitFor(post, ringi.key, keys) === MINUTE);
  assert.ok(second !== undefined);
  kai.chat = null;
  second.open();
  const start = play.now;
  await play.passes(50 * SECOND);
  second.hasRelays = false;
  await play.passes(80 * SECOND);
  assert.equal(play.said.length, 0);
  second.hasRelays = true;
  await play.passes(5 * MINUTE);
  assert.deepEqual(play.hears().map(({ at }) => at - start), [4 * MINUTE], "it heard from them after three minutes");
});

test("the page says what's wrong with a chat that isn't one of Discord's, and nothing where there's no chat", async () => {
  const other = { group: { chat: "https://chat.example/orchard" } };
  for (const [staging, reason] of [[{}, undefined], [other, "chat.form"], [{ hasChat: false }, undefined]] as const) {
    const play = new Play(staging);
    const [, , , rui] = play.four;
    rui.ringi.asks();
    assert.equal(rui.open().chat?.trouble(), null, "before the first look");
    await play.passes(MINUTE);
    assert.deepEqual([rui.chat?.trouble()?.reason, play.said.length], [reason, "group" in staging || "hasChat" in staging ? 0 : 1]);
  }
});
