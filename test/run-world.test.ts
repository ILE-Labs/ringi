// Whole groups for some weeks each, by chance: `run/world.ts` says what happens there, and what has to be true.

import { after, test } from "node:test";

import { closeAll } from "./chain/servers.ts";
import { live } from "./run/world.ts";

after(closeAll);

/** Few, for slow computers. Before a change of the program is published, many should pass: RINGI_WORLDS=500 RINGI_SEED=1000. */
const WORLDS = Number(process.env["RINGI_WORLDS"] ?? 6);
const SEED = Number(process.env["RINGI_SEED"] ?? 1);

test(`${WORLDS} groups' lives with everything that can go wrong: nothing is paid twice, forgotten or said wrongly`, async (t) => {
  const count = new Map<string, number>();
  for (let seed = SEED; seed < SEED + WORLDS; seed += 1) {
    const story: string[] = [];
    try {
      await live(t, seed, { story, count });
    } catch (error) {
      t.diagnostic(`RINGI_SEED=${seed} RINGI_WORLDS=1 plays it again:\n${story.slice(-60).join("\n")}`);
      throw error;
    }
  }
  t.diagnostic([...count].toSorted().map(([what, times]) => `${times} ${what}`).join(" · "));
});
