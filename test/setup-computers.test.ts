// More than one computer for one person, and more than one group on one computer.

import assert from "node:assert/strict";
import { after, test } from "node:test";

import { closeAll } from "./chain/servers.ts";
import { ask as askFor, requestIn } from "./run/people.ts";
import { MINUTE } from "./run/relays.ts";
import { formFor, groupAt, isIn, isSame, lineFrom, linesIn, pastes, peopleAt, setsUp, textsOf, townOf, type Neighbor } from "./setup/town.ts";

after(closeAll);

const [LIN, KAI] = [0, 1] as const;
const isAlike = (all: readonly Neighbor[], group: string) => (): boolean => all.every((person) => isIn(person, group)) && new Set(all.map((person) => JSON.stringify(textsOf(person, group)))).size === 1;

test("Kai has two computers and Lin has two: each is one person in the group, one of Kai's is taken out, and Lin's second one can let nobody in", async (t) => {
  const town = await townOf(t, ["Lin", "Kai", "Desk", "Laptop"], { seed: 21 });
  const { Lin, Kai, Desk, Laptop, all, ask, relays, start, until } = town;
  for (const person of all) await start(person);
  const group = await setsUp(town, Lin);
  await pastes(town, Kai, await lineFrom(town, Lin, group, KAI));
  await until("Kai is in", () => isIn(Kai, group));
  assert.equal(linesIn((await peopleAt(town, Lin, group)).people[KAI]?.invite), "Make a line for another computer of Kai's");
  // Kai's desk computer, and Lin's laptop. Both lines are out at the same time.
  const [kais, lins] = [await lineFrom(town, Lin, group, KAI), await lineFrom(town, Lin, group, LIN)];
  await pastes(town, Laptop, lins);
  await pastes(town, Desk, kais);
  await until("all are in", isAlike(all, group));
  isSame(all, group, [2, 2, 0]);
  await relays.pass(2 * MINUTE);

  const [desk, laptop] = [await peopleAt(town, Desk, group), await peopleAt(town, Laptop, group)];
  assert.deepEqual([linesIn(desk.me), linesIn(laptop.me)], ["You are Kai", "You are Lin"]);
  assert.equal(desk.people[KAI]?.computers.filter(({ text }) => text.startsWith("This computer, joined ")).length, 1);
  assert.equal(laptop.change, null);
  assert.match(linesIn(laptop), /Only the computer on which you've set the group up can let people in and take them out\./);
  assert.match(linesIn(await ask(Laptop, "invite", { group, seat: KAI })), /^Only the Ringi that set the group up can do this/);

  // What's asked for on one of Kai's computers is there on the other, and it's Kai's own.
  const request = await relays.during(askFor(groupAt(Desk, group).running.program, {}, "From the desk"));
  await until("all have it", isAlike(all, group));
  const seatOf = (person: Neighbor) => requestIn(groupAt(person, group).running.program, request).seat;
  for (const person of all) assert.equal(seatOf(person), KAI, person.name);

  assert.equal((await ask(Lin, "takeOut", { group, key: groupAt(Desk, group).me })).outcome, "done");
  await until("all know it", () => all.every((person) => groupAt(person, group).known?.removed.length === 1));
  await until("all have the same", () => new Set(all.map((person) => JSON.stringify(textsOf(person, group)))).size === 1);
  isSame(all, group, [2, 1, 0]);
  const again = await relays.during(askFor(groupAt(Kai, group).running.program, {}, "From the other one"));
  await until("the other one goes on", () => [Lin, Laptop].every((person) => groupAt(person, group).running.items.has(again)));
  assert.match(linesIn(await ask(Desk, "people", { group })), /You were Kai/);
});

test("three lines, pasted in every order while Lin's Ringi is closed: all three are in soon after it's there again, and hold the same", async (t) => {
  for (const [i, order] of [[1, 2, 3], [1, 3, 2], [2, 1, 3], [2, 3, 1], [3, 1, 2], [3, 2, 1]].entries()) {
    const town = await townOf(t, ["Lin", "Kai", "Rui", "Sam"], { seed: 30 + i });
    const { Lin, all, close, start, until } = town;
    for (const person of all) await start(person);
    const group = await setsUp(town, Lin, { people: [...formFor(town.relays).people, { name: "Sam", address: null, chat: "" }] });
    const lines = [];
    for (const seat of [1, 2, 3]) lines.push(await lineFrom(town, Lin, group, seat));
    // The first of them comes just in time, now and then.
    if (i % 2 === 0) await close(Lin);
    await pastes(town, all[order[0]!]!, lines[order[0]! - 1]!);
    if (i % 2 === 1) await close(Lin);
    for (const seat of order.slice(1)) await pastes(town, all[seat]!, lines[seat - 1]!);
    await town.relays.pass(MINUTE);
    await start(Lin);
    await until(order.join(), isAlike(all, group));
    isSame(all, group, [1, 1, 1, 1]);
    for (const person of all) await close(person);
  }
});

test("two groups on one computer: one that Kai has joined and one that Kai has set up, and each has its own people, lines and requests", async (t) => {
  const town = await townOf(t, ["Lin", "Kai"], { seed: 22 });
  const { Lin, Kai, all, ask, close, relays, start, until } = town;
  for (const person of all) await start(person);
  const treasury = await setsUp(town, Lin);
  const garden = await setsUp(town, Kai, { name: "Garden club", me: KAI });
  assert.notEqual(treasury, garden);
  // Both at the same time, in both directions.
  const [toKai, toLin] = [await lineFrom(town, Lin, treasury, KAI), await lineFrom(town, Kai, garden, LIN)];
  await pastes(town, Kai, toKai);
  assert.match(linesIn(Kai.groups?.cards()), /Garden club/);
  await pastes(town, Lin, toLin);
  for (const group of [treasury, garden]) await until("both are in both", isAlike(all, group));
  assert.deepEqual([...linesIn(Kai.groups?.cards()).split("\n")].sort(), ["Garden club", "Treasury", "You are Kai", "You are Kai"]);
  assert.notEqual(groupAt(Kai, treasury).me, groupAt(Kai, garden).me, "a key of its own for each group");
  await relays.pass(2 * MINUTE);

  const requests = [];
  for (const group of [treasury, garden]) requests.push(await relays.during(askFor(groupAt(Kai, group).running.program, {}, group === treasury ? "For the treasury" : "For the garden")));
  for (const group of [treasury, garden]) await until("both have it", isAlike(all, group));
  for (const person of all) {
    assert.ok(groupAt(person, treasury).running.items.has(requests[0]!) && !groupAt(person, treasury).running.items.has(requests[1]!));
    assert.ok(groupAt(person, garden).running.items.has(requests[1]!) && !groupAt(person, garden).running.items.has(requests[0]!));
  }
  // Only Lin can take somebody out of one, and only Kai out of the other.
  assert.match(linesIn(await ask(Kai, "takeOut", { group: treasury, key: groupAt(Lin, treasury).me })), /^Only the Ringi that set the group up/);
  assert.equal((await ask(Kai, "takeOut", { group: garden, key: groupAt(Lin, garden).me })).outcome, "done");
  await until("Lin has read it", () => groupAt(Lin, garden).known?.removed.length === 1);
  assert.equal(groupAt(Lin, treasury).known?.removed.length, 0);
  await close(Kai);
  await start(Kai);
  await until("both are read", () => isIn(Kai, treasury) && isIn(Kai, garden));
  assert.equal(groupAt(Kai, garden).known?.removed.length, 1);
});
