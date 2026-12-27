// Whoever tells lies about what they have, or always wants everything, costs the others little and keeps nobody waiting.
// Whole programs, as in `post-lists.test.ts`.

import assert from "node:assert/strict";
import { test } from "node:test";

import { sumsOf, writeMessage, type Cut } from "../src/post/sums.ts";
import { KEPT, wrap } from "../src/post/wrap.ts";
import { tell, words } from "./post/lists.ts";
import { Group, HOUR, MINUTE, SECOND, type Known, type Member } from "./post/member.ts";

test("what somebody names and never gives is asked for a few times, not again and again", async () => {
  const at = new Group(2);
  const [lin, kai] = at.members as [Member, Member];
  lin.start();
  await at.pass(MINUTE);
  at.mail();
  const cut = { of: 1, at: 0 };
  const sums = sumsOf([...lin.disk.items.keys()].sort(), cut);
  const frame = () => ({ time: at.now(), group: at.id, full: [], cut });
  // Maybe it's by a key that Lin takes nothing more of. In all else they have the same.
  tell(at, lin, writeMessage({ type: "ask", ...frame(), to: lin.key, ranges: [0], ids: ["e".repeat(64)] }, kai.secret));
  for (let i = 0; i < 72; i += 1) {
    await at.pass(10 * MINUTE);
    tell(at, lin, writeMessage({ type: "list", ...frame(), isFirst: false, sums }, kai.secret));
  }
  const asked = at.mail().filter(({ to, about }) => to === 1 && about === "ask").length / 3;
  assert.ok(asked >= 1 && asked <= 3, `asked ${asked} times`);
});

test("one who has something that can't be mended doesn't keep the others waiting, nor one who sends and sends", async () => {
  const at = new Group(3);
  const [lin, kai, max] = at.members as [Member, Member, Member];
  const [missing] = words(at, kai, 1, "missing") as [Known];
  kai.has(missing);
  lin.start();
  await at.pass(MINUTE);
  const list = (of: number) => {
    const frame = { time: at.now(), group: at.id, full: [], cut: { of, at: 0 }, isFirst: false };
    tell(at, lin, writeMessage({ type: "list", ...frame, sums: Buffer.alloc(18 * of, 200) }, max.secret));
  };
  list(1);
  const endless = words(at, max, 60, "more");
  for (const [i, item] of endless.entries()) {
    await at.pass(4 * SECOND);
    if (i === 3) kai.start();
    at.keepers[0]!.hand(wrap(item.text, lin.key, at.now(), KEPT));
  }
  assert.ok(lin.disk.items.has(missing.id), "after four minutes, nobody has asked Kai");

  // Max's sums are wrong in both ranges. Lin doesn't always ask for the same one.
  at.mail();
  for (let i = 0; i < 40; i += 1) {
    list(2);
    await at.pass(10 * MINUTE);
  }
  const asked = at.mail().filter(({ to, about }) => to === 2 && about === "ask");
  assert.deepEqual([...new Set(asked.flatMap(({ ranges }) => ranges))].sort(), [0, 1]);
});

test("somebody who always sends wrong sums, and somebody who always wants everything", async () => {
  const at = new Group(3);
  const [lin, kai, max] = at.members as [Member, Member, Member];
  const old = words(at, lin, 40);
  for (const member of at.members) member.has(...old);
  lin.start();
  kai.start();
  await at.pass(MINUTE);
  at.mail();
  const frame = () => ({ time: at.now(), group: at.id, full: [], cut: { of: 1, at: 0 } as Cut });
  const perHour: Record<"list" | "ask" | "item", number>[] = [];
  for (let hour = 0; hour < 8; hour += 1) {
    for (let i = 0; i < 60; i += 1) {
      // As if they had thousands of items more, or none at all. And they'd like to have all of ours, but every other time
      // they have them.
      const sums = Buffer.alloc(18, i % 2 === 0 ? i + 1 : 0);
      const ids = i % 2 === 0 ? [] : [...lin.disk.items.keys()];
      tell(at, lin, writeMessage({ type: "list", ...frame(), isFirst: true, sums }, max.secret));
      tell(at, lin, writeMessage({ type: "ask", ...frame(), to: lin.key, ranges: [0], ids }, max.secret));
      await at.pass(MINUTE);
    }
    const counts = { list: 0, ask: 0, item: 0 };
    for (const { to, about } of at.mail()) {
      if (to === 2) counts[about === "list" || about === "ask" ? about : "item"] += 1;
    }
    perHour.push(counts);
  }
  // At each of three relays: Lin's and Kai's own rounds, and Lin's answers, one in ten minutes at most.
  for (const { list } of perHour.slice(1)) assert.ok(list <= 3 * (7 + 7 + 6), `${list} lists`);
  for (const { ask } of perHour.slice(1)) assert.ok(ask <= 3, `${ask} questions`);
  // Each item goes there once more after 1 minute, 2, 4, 8, and so on: nine times in eight hours.
  const items = perHour.reduce((sum, { item }) => sum + item, 0);
  const all = lin.disk.items.size;
  assert.ok(items >= all && items <= all * 10, `${items} times one of ${all} items`);
  // Lin and Kai aren't held up by that.
  const word = lin.word("still fine");
  await at.pass(5 * SECOND);
  assert.ok(kai.disk.items.has(word.id));
});

test("somebody whose sums are right every other time, all the time or in the best moments, doesn't get more answers", async () => {
  for (const isBusy of [() => true, (minute: number) => minute % 18 < 4]) {
    const at = new Group(2, { isOpen: false });
    const [lin, max] = at.members as [Member, Member];
    lin.start();
    await at.pass(MINUTE);
    at.mail();
    const cut = { of: 1, at: 0 };
    const [right, wrong] = [sumsOf([...lin.disk.items.keys()].sort(), cut), Buffer.alloc(18)];
    const answers: number[] = [];
    for (let hour = 0; hour < 3; hour += 1) {
      for (let i = 0; i < 180; i += 1) {
        const frame = { time: at.now(), group: at.id, full: [], cut, isFirst: true };
        const sums = i % 2 === 0 ? right : wrong;
        if (isBusy(Math.floor(i / 3))) tell(at, lin, writeMessage({ type: "list", ...frame, sums }, max.secret));
        await at.pass(20 * SECOND);
      }
      answers.push(at.mail().filter(({ to, about }) => to === 1 && about === "list").length / 3);
    }
    // After 30 seconds, 1 minute, 2, 4, 8, and then every 10. If nothing was wrong for ten minutes, that begins anew: then
    // four in 17 minutes are the most.
    assert.ok(Math.max(...answers) <= 16, `${answers.join()} in an hour`);
    // One more may be due. Then it's quiet.
    await at.pass(15 * MINUTE);
    at.mail();
    await at.pass(HOUR);
    assert.deepEqual(at.mail(), []);
  }
});
