// Many groups with a history of their own, each played to its end by programs that run the real rules. The world that
// they live in knows what's true: nobody may be paid twice, get stuck, or read what isn't so. `RINGI_GROUPS` plays more.

import assert from "node:assert/strict";
import { test } from "node:test";

import { World, type Harshness } from "./group/world.ts";
import { Random } from "./random.ts";

const GROUPS = Number(process.env["RINGI_GROUPS"] ?? 60);

/** Plays so many groups, and says how often each thing happened in all of them together. */
function played(first: number, harshness: Harshness = {}): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (let seed = first; seed < first + GROUPS; seed++) {
    const world = new World(new Random(seed), harshness);
    assert.deepEqual(world.play(), [], `the group with the number ${seed}`);
    for (const [what, times] of world.counts) counts.set(what, (counts.get(what) ?? 0) + times);
  }
  return counts;
}

test("whatever goes wrong in a group, nobody is paid twice, nobody is stuck, and nobody reads what isn't so", () => {
  const counts = played(1);
  // A world in which nothing happens would prove nothing.
  const times = (what: string): number => counts.get(what) ?? 0;
  for (const what of ["landed through Ringi", "paid by hand", "blocks dropped", "corrected", "taken back", "a no", "a false item"]) {
    assert(times(what) >= GROUPS / 10, `${what}: ${times(what)} in ${GROUPS} groups`);
  }
});

test("nor are they if people say that a payment was by hand when it wasn't, unless they paid it again themselves", () => {
  played(1_000_001, { careless: true });
});
