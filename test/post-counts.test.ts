// What it costs: the events that go to the relays for a payment, from the request to the last signature, and on a day on
// which nothing is asked for. Everybody is online all the time, which is the dearest there is.

import assert from "node:assert/strict";
import { test } from "node:test";

import { DAY, Group, HOUR, MINUTE, SECOND, type Known } from "./post/member.ts";

const RELAYS = 3;

for (const [members, signers] of [
  [3, 2],
  [15, 8],
] as const) {
  test(`${members} members, ${signers} have to sign: a payment, an open request, and a quiet day`, async (t) => {
    const at = new Group(members, { isOpen: false }).start();
    const others = members - 1;
    await at.pass(HOUR);
    const start = at.mail();
    const questions = () => at.keepers.reduce((sum, { asked }) => sum + asked.splice(0).length, 0);

    // Nothing is open: whoever is there already has nothing to tell.
    await at.pass(DAY);
    const quiet = at.mail();
    questions();

    // The request, and then one signature after the other, a quarter of a minute after the one before has come everywhere.
    const written: Known[] = [];
    const isEverywhere = () => at.members.every(({ items }) => written.every(({ id }) => items.has(id)));
    let slowest = 0;
    for (let i = 0; i <= signers; i += 1) {
      const type = i === 0 ? "request" : "word";
      written.push(at.members[i % members]!.write({ type, word: `payment ${i}` }));
      const before = at.time.now();
      await at.pass(MINUTE, isEverywhere);
      assert.ok(isEverywhere(), `number ${i} came everywhere`);
      slowest = Math.max(slowest, at.time.now() - before);
      await at.pass(15 * SECOND);
    }
    const mail = at.mail();
    const asked = questions();
    const items = mail.filter(({ about }) => about.startsWith("payment"));
    // Each goes to each of the others at each relay, and never twice.
    assert.equal(items.length, written.length * others * RELAYS);
    assert.ok(mail.every(({ about }) => about.startsWith("payment") || about === "list"));

    // As long as the request is open, everybody tells the others every ten minutes what they hold.
    await at.pass(30 * MINUTE);
    const open = at.mail();
    assert.deepEqual([...new Set(open.map(({ about }) => about))], ["list"]);
    const each = open.length / (members * others * RELAYS);
    assert.ok(each >= 2 && each <= 4, `${each} times in half an hour`);
    assert.equal(quiet.length, 0);

    t.diagnostic(`all start at once: ${start.length} lists`);
    t.diagnostic(`a day with nothing open: ${quiet.length} events`);
    t.diagnostic(
      `a payment: ${items.length} wraps for ${written.length} items at ${RELAYS} relays, ${mail.length - items.length} lists, ` +
        `${asked} questions to the relays; the slowest item was everywhere after ${(slowest / SECOND).toFixed(1)} s`,
    );
    t.diagnostic(`half an hour with an open request: ${open.length} lists, so ${open.length * 48} a day`);
  });
}
