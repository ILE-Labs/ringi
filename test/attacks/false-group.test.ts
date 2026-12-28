// A group that somebody else has set up, with the same name, the same people and the same address as the real one: all of
// that can be known from outside. Whoever pastes its line sees requests "from Lin" that Lin has never written, and what's
// signed there is good for the real money. An address can't tell the two groups apart. That there are two of them can.

import assert from "node:assert/strict";
import { after, test } from "node:test";

import { closeAll } from "../chain/servers.ts";
import { ask, requestIn } from "../run/people.ts";
import { groupAt, isIn, lineFrom, linesIn, pastes, setsUp, signs, townOf } from "../setup/town.ts";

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
