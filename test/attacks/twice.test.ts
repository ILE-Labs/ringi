// One invoice, asked for twice. Nobody can tell from outside whether that's a mistake or a trick, and each request gets
// a payment of its own as soon as enough have signed. So whoever signs has to read on their page that there's another one.

import assert from "node:assert/strict";
import { after, test } from "node:test";

import { transactionHash } from "../../src/engine/hash.ts";
import { singleKey } from "../build.ts";
import { PAYEE, addressOf } from "../chain.ts";
import { closeAll } from "../chain/servers.ts";
import { requestContent } from "../group/items.ts";
import { ask, itemBy, requestIn, signByFile, type Person } from "../run/people.ts";
import { crowd, lands, openedBy, paidTo, signsUnless, warnings, writes, type Crowd } from "./stage.ts";

after(closeAll);

/** What a page says of another request for the same address, or with the same link. */
const ANOTHER = /in another request/;
type Three = readonly [Person, Person, Person];

/** A cell of the group's first money: the first one is the oldest. */
const cell = ({ chain, settings }: Crowd, index: number) => {
  const first = chain.blocks.flatMap(({ txs }) => txs).find(({ outputs }) => outputs[0]?.lock.args === settings.lock.args);
  assert(first !== undefined);
  return { tx_hash: transactionHash(first), index: `0x${index}` as const };
};

/** The page of whoever reads the first request warns of the second one, by its title, and only once. */
async function isWarned(here: Crowd, person: Person, id: string, other: string): Promise<void> {
  const lines = warnings((await openedBy(here, person, id)).says).filter((line) => ANOTHER.test(line));
  assert.equal(lines.length, 1, `${person.name}'s page has one line about it`);
  assert.ok(lines[0]?.includes(other), lines[0]);
}

test("a member asks twice for one invoice, from two cells: whoever reads their page doesn't sign both", async (t) => {
  const here = await crowd(t, [1000, 700]);
  const [ada, ben, cleo] = here.people as unknown as Three;
  // Cleo cheats: their Ringi writes the first request. The second one starts from another cell, so that one payment
  // can't be for both, and it has another title.
  const one = await ask(cleo.running!.program);
  const content = requestContent({ purpose: "Room on 12 December", first: cell(here, 1) });
  const two = await writes(cleo, { type: "request", group: here.group, content });
  await here.look(2);
  assert.deepEqual(requestIn(ada.running!.program, one).sameAs, [], "for the rules they aren't the same");

  const signed = [];
  for (const id of [one, two]) for (const person of [ada, ben]) signed.push(await signsUnless(here, person, id, ANOTHER));
  await lands(here);
  assert.equal(paidTo(here).length, 0, `the payee got ${paidTo(here).join(" and ")} shannons`);
  assert.deepEqual(signed, [false, false, false, false], "nobody signs before it's cleared up which one is meant");
  await isWarned(here, ada, one, "Room on 12 December");
  await isWarned(here, ben, two, "Hall for the meeting");
});

test("two honest members ask for the same, one of them without a network: the signers hear of both", async (t) => {
  let isAlone = true;
  const here = await crowd(t, [1000, 700], {
    change: ({ name }, outside) => ({ ...outside, others: { ...outside.others, ask: async () => (isAlone && name === "Ben" ? null : outside.others.ask()) } }),
  });
  const [ada, ben, cleo] = here.people as unknown as Three;
  const other = await ask(ada.running!.program, { payee: addressOf(singleKey(201)), amount: 300_00000000n }, "Something else");
  await here.look();
  const one = await ask(cleo.running!.program);
  await here.look();
  // A payment lands: what's asked for from now on starts from the other cell.
  for (const person of [ada, cleo]) await signByFile(person, other);
  await lands(here);
  const can = ben.running!.program.before({ payee: addressOf(PAYEE), amount: 100_00000000n, link: null, corrects: null });
  assert.ok(can.outcome === "can ask" && can.same.length === 0 && can.askedBefore.length === 0, "Ben's Ringi knows of no other request");
  const two = await ask(ben.running!.program, {}, "Room on 12 December");
  isAlone = false;
  await here.look(2);
  assert.deepEqual(requestIn(ada.running!.program, one).sameAs, []);

  for (const id of [one, two]) for (const person of [ada, cleo]) await signsUnless(here, person, id, ANOTHER);
  await lands(here);
  assert.equal(paidTo(here).length, 0, `the payee got ${paidTo(here).join(" and ")} shannons`);
  await isWarned(here, ada, one, "Room on 12 December");
});

test("what was paid already is asked for once more, with the same link and another address: the signers hear of the first one", async (t) => {
  const here = await crowd(t, [1000, 700]);
  const [ada, ben, cleo] = here.people as unknown as Three;
  const link = "https://forum.example/lantern/2";
  const first = requestContent({ link, first: cell(here, 0) });
  const one = await writes(cleo, { type: "request", group: here.group, content: first });
  await here.look(2);
  for (const person of [ada, ben]) assert.ok(await signsUnless(here, person, one, ANOTHER));
  await lands(here);
  assert.equal(paidTo(here).length, 1);

  const again = requestContent({ link, purpose: "Lantern, part 2", payee: addressOf(singleKey(202)), first: cell(here, 1) });
  const two = await writes(cleo, { type: "request", group: here.group, content: again });
  await here.look(2);
  for (const person of [ada, ben]) assert.equal(await signsUnless(here, person, two, ANOTHER), false);
  await isWarned(here, ada, two, "Hall for the meeting");
});

test("whoever has signed one of them already hears of the other, and so does the last signer, whose file lies there for Neuron", async (t) => {
  const here = await crowd(t, [1000, 700]);
  const [ada, ben, cleo] = here.people as unknown as Three;
  const one = await ask(cleo.running!.program);
  await here.look(2);
  await signByFile(ada, one);
  await here.look(2);
  const { payment } = await openedBy(here, ben, one);
  assert.equal((await here.desk(ben).sign({ request: one, shown: payment!.shown })).outcome, "done");

  const content = requestContent({ purpose: "Room on 12 December", first: cell(here, 1) });
  const two = await writes(cleo, { type: "request", group: here.group, content });
  await here.look(2);
  await isWarned(here, ada, one, "Room on 12 December");
  await isWarned(here, ada, two, "Hall for the meeting");
  assert.equal((await openedBy(here, ben, one)).neuron?.isLast, true);
  await isWarned(here, ben, one, "Room on 12 December");
});

test("a member asks for the same address 240 times: what the others have asked for is still on the first page, and still named", async (t) => {
  const here = await crowd(t, [1000, 700]);
  const [ada, ben, cleo] = here.people as unknown as Three;
  const { program } = ada.running!;
  const like = (note: string, first: number, more = 0) => requestContent({ purpose: `Room ${note}`, note, first: cell(here, first), amount: 100_00000000n + BigInt(more) });
  // Among those with as many signatures the lower id comes first, and whoever writes a request can try until it's low.
  const drafts = Array.from({ length: 8 }, (_, i) => program.write("request", { ...like(`${i}`, 0), purpose: "Hall for the meeting" }));
  const honest = drafts.flatMap((draft) => (draft.outcome === "written" ? [draft] : [])).sort((a, b) => (a.item.id < b.item.id ? 1 : -1))[0]!;
  assert.equal((await program.add(honest)).outcome, "kept");
  // So many that each part of the page has more than it shows, whoever's turn it is. Each asks for another amount: none is for the same as another.
  const flood: string[] = [];
  for (let i = 1; flood.length < 240; i += 1) {
    const text = itemBy(cleo, { type: "request", group: here.group, content: like(`${i}`, 1, i) });
    if (JSON.parse(text).id < honest.item.id) flood.push(text);
  }
  await cleo.running!.take(flood);
  await here.look(2);

  const { blocks } = await here.page(ben);
  const cards = blocks.flatMap((block) => block.cards.map(({ request }) => request));
  assert.ok(cards.length < 240, "the page doesn't show them all");
  assert.ok(cards.includes(honest.item.id), "Ada's request is on the first page");
  const [fromFlood, fromAda] = [JSON.parse(flood[0]!).id as string, honest.item.id];
  for (const id of [fromFlood, fromAda]) {
    const lines = warnings((await openedBy(here, ben, id)).says);
    assert.equal(lines.filter((line) => ANOTHER.test(line)).length, 5);
    assert.ok(lines.includes("And 235 more with the same address or link."), lines.join("\n"));
    if (id === fromFlood) assert.ok(lines.some((line) => line.includes("Hall for the meeting")), "Ada's request is among those that are named");
  }
});
