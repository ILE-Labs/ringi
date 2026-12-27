// Whole groups for some weeks each, by chance: `run/world.ts` says what happens there, and what has to be true.

import assert from "node:assert/strict";
import { after, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { closeAll } from "./chain/servers.ts";
import { live } from "./run/world.ts";

after(closeAll);

/** Few, for slow computers. Before a change of the program is published, many should pass: RINGI_WORLDS=500 RINGI_SEED=1000. */
const WORLDS = Number(process.env["RINGI_WORLDS"] ?? 6);
const SEED = Number(process.env["RINGI_SEED"] ?? 1);
/** A life takes seconds. One that takes longer than this stands still. */
const LONG = 120_000;

test(`${WORLDS} groups' lives with everything that can go wrong: nothing is paid twice, forgotten or said wrongly`, async (t) => {
  const count = new Map<string, number>();
  const failed: string[] = [];
  for (let seed = SEED; seed < SEED + WORLDS; seed += 1) {
    const story: string[] = [];
    const over = new AbortController();
    const end = await Promise.race([
      live(t, seed, { story, count }).then(() => "", (error: unknown) => (error instanceof Error ? `${error.stack}` : `${error}`)),
      sleep(LONG, "it stands still", { signal: over.signal }).catch(() => ""),
    ]);
    over.abort();
    if (end === "") continue;
    failed.push(`${seed}: ${end.split("\n")[0]}`);
    // Told at once: what comes later may not be heard any more.
    console.log(`RINGI_SEED=${seed} RINGI_WORLDS=1 plays it again:\n${story.slice(-60).join("\n")}\n${end}`);
  }
  t.diagnostic([...count].toSorted().map(([what, times]) => `${times} ${what}`).join(" · "));
  assert.deepEqual(failed, []);
});
