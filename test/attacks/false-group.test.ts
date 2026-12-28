// A group that somebody else has set up, with the same name, the same people and the same address as the real one: all of
// that can be known from outside. Whoever pastes its line sees requests "from Lin" that Lin has never written, and what's
// signed there is good for the real money. An address can't tell the two groups apart. That there are two of them can.

import assert from "node:assert/strict";
import { after, test } from "node:test";

import { plain } from "../../src/words/group/text.ts";
import { closeAll } from "../chain/servers.ts";
import { ask, requestIn } from "../run/people.ts";
import { groupAt, isIn, lineFrom, linesIn, pastes, peopleAt, setsUp, signs, townOf } from "../setup/town.ts";

after(closeAll);

test("somebody sets up a group with the real one's address and names, and Kai takes its line for Lin's: Kai's Ringi says that there are two", { timeout: 900_000 }, async (t) => {
  const town = await townOf(t, ["Lin", "Kai", "Tom"]);
  const { Lin, Kai, Tom, start, until, ask: asks } = town;
  for (const person of [Lin, Kai, Tom]) await start(person);
  const real = await setsUp(town, Lin);
  await pastes(town, Kai, await lineFrom(town, Lin, real, 1));
  await until("Kai is in", () => isIn(Kai, real));
  assert.doesNotMatch(linesIn(await asks(Kai, "groups", {})), /same address/, "with one group there's nothing to say");

  // Tom isn't in the group. The form is the same as Lin's, and so is everything that Neuron could show.
  const false_ = await setsUp(town, Tom);
  await pastes(town, Kai, await lineFrom(town, Tom, false_, 1));
  await until("Kai is in the other one as well", () => isIn(Kai, false_));
  const request = await town.relays.during(ask(groupAt(Tom, false_).running.program, {}, "Hall for the meeting"));
  await until("it's there", () => groupAt(Kai, false_).running.items.has(request));

  // What Tom is after: Kai signs what "Lin" asks for, and the signature is good for the real group's money.
  await signs(town, Kai, false_, request);
  assert.equal(requestIn(groupAt(Kai, false_).running.program, request).signing?.signed.length, 1);
  assert.equal(groupAt(Kai, false_).known?.group.lock.args, groupAt(Kai, real).known?.group.lock.args);

  const cards = await asks(Kai, "groups", {});
  assert(cards.outcome === "groups");
  assert.equal(cards.groups.length, 2);
  for (const card of cards.groups) assert.match(linesIn(card), /same address/, "each of the two says that there's another one");
  for (const group of [real, false_]) assert.match(linesIn(await asks(Kai, "people", { group })), /same address/);
});

test("Kai is only in the false one: Neuron shows the same addresses, but Lin reads out another code, and before the first signature Ringi asks for all three", { timeout: 900_000 }, async (t) => {
  const town = await townOf(t, ["Lin", "Kai", "Tom"], { seed: 5 });
  const { Lin, Kai, Tom, start, until, ask: asks } = town;
  for (const person of [Lin, Kai, Tom]) await start(person);
  const real = await setsUp(town, Lin);
  const false_ = await setsUp(town, Tom);
  await pastes(town, Kai, await lineFrom(town, Tom, false_, 1));
  await until("Kai is in", () => isIn(Kai, false_));
  const request = await town.relays.during(ask(groupAt(Tom, false_).running.program, {}, "Hall for the meeting"));
  await until("it's there", () => groupAt(Kai, false_).running.items.has(request));

  await until("Kai can sign it", () => requestIn(groupAt(Kai, false_).running.program, request).offer?.do === "build");

  const [lins, kais] = [await peopleAt(town, Lin, real), await peopleAt(town, Kai, false_)];
  assert.equal(kais.address.text, lins.address.text, "an address can't tell the two apart");
  assert.notEqual(kais.code, lins.code);
  /** What the payment's page says isn't compared yet. */
  const missing = async (): Promise<string> => {
    const view = await town.relays.during(Kai.groups!.of(false_)!.view({ open: request }));
    assert(view.outcome === "view" && view.opened !== null);
    assert.ok(view.opened.can.sign, linesIn(view.opened));
    return plain(view.opened.unproven ?? []);
  };
  const compares = async (what: "own" | "group" | "code", address: string) => {
    const answer = await asks(Kai, "compare", { group: false_, what, address });
    assert(answer.outcome === "compared");
    return answer;
  };
  assert.match(await missing(), /^You haven't compared your own address, the group's address and the group's code yet\./);
  assert(kais.people[1]?.address);
  assert.ok((await compares("own", kais.people[1].address.text)).isSame);
  assert.ok((await compares("group", lins.address.text)).isSame, "both comparisons with Neuron pass");
  assert.match(await missing(), /^You haven't compared the group's code yet\./);
  const other = await compares("code", lins.code);
  assert.ok(!other.isSame);
  assert.match(plain(other.text), /another group that only looks like yours/);
  assert.match(await missing(), /the group's code/, "another code is as good as none");
  // As somebody types it who hears it: in capitals, in blocks, and with an O for the zero.
  const heard = kais.code.toUpperCase().replaceAll("0", "O").replace(/(.{4})/g, "$1 ");
  assert.ok((await compares("code", heard)).isSame);
  assert.equal(await missing(), "", "once is enough");
});
