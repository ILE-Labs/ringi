// Random worlds with a program in them that follows the three rules of `chain/world.ts`. `play` throws when the program
// believes something that isn't so, when the payment is lost, and when nobody lies and it still concludes nothing.

import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { closeAll } from "./chain/servers.ts";
import { LIES, play, type Ending, type Kind } from "./chain/world.ts";

afterEach(closeAll);

const endings: Ending[] = [];
/** The first worlds of a liar each have one lie that it keeps to. In the others it has a new one for each look. */
const playAll = async (worlds: number, kind: Kind, ...more: readonly number[]) => {
  const seeds = [...Array(worlds).keys(), ...more];
  for (const seed of seeds) endings.push(await play(seed, kind, LIES[seed % 20]));
};

// In the last two a rival wins, and its block is undone: the payment lands after all, though both nodes had refused it.
test("two honest nodes: Ringi learns how each payment ends", () => playAll(8, "honest", 80, 81));
test("one node is behind: Ringi learns how each payment ends", () => playAll(8, "behind"));
test("one node is silent now and then: Ringi learns how each payment ends", () => playAll(4, "silent now and then"));
test("one node is in a world of its own: Ringi believes nothing false", () => playAll(10, "in a world of its own"));
test("one node lies: Ringi believes nothing false, and the payment isn't lost", () => playAll(30, "a liar"));

test("in these worlds everything happens that can", () => {
  const words = new Set(endings.flatMap(({ words }) => [...words]));
  assert.deepEqual([...words].sort(), ["disagree", "free", "gone", "landed", "no-answer", "spent", "taken", "waiting"]);
  const ends = new Set(endings.map(({ truth, concluded }) => `${truth}, Ringi says ${concluded}`));
  assert.deepEqual([...ends].sort(), [
    "dead, Ringi says dead",
    "dead, Ringi says null",
    "landed, Ringi says landed",
    "landed, Ringi says null",
  ]);
});
