// Random stories, see `post/story.ts`. Each comes from a number, so one that ends badly can be told again:
// STORIES=1 FROM=<its number> node --test test/post-random.test.ts
// Four take about a quarter of a minute. Before a release: STORIES=200 HOURS=6.

import assert from "node:assert/strict";
import { test } from "node:test";

import { apart, bothered, together, type Hour, type Told } from "./post/story.ts";

const count = Number(process.env["STORIES"] ?? 4);
const from = Number(process.env["FROM"] ?? 1);

test("whatever happens, everybody has the same at the end", async (t) => {
  const all: Told[] = [];
  for (let seed = from; seed < from + count; seed += 1) {
    try {
      all.push(await (seed % 4 === 0 ? apart(seed) : together(seed)));
    } catch (error) {
      throw new Error(`story ${seed}`, { cause: error });
    }
  }
  const sum = (what: (told: Told) => number) => all.reduce((so, told) => so + what(told), 0);
  const longest = Math.max(...all.filter((_, i) => (from + i) % 4 !== 0).map(({ took }) => took));
  t.diagnostic(
    `${all.length} stories, ${sum(({ items }) => items)} items, ${sum(({ kills }) => kills)} kills, ` +
      `${sum(({ wraps }) => wraps)} wraps; the longest end took ${(longest / 60_000).toFixed(1)} minutes`,
  );
});

test("one who only talks: the others get the same all the same, and what they say has a bound", async (t) => {
  const hours = Number(process.env["HOURS"] ?? 1);
  const { items, among, without } = await bothered(from, hours);
  const most = (all: readonly Hour[], what: keyof Hour) => Math.max(...all.map((hour) => hour[what]));
  t.diagnostic(`${items} items; an hour, at three relays: ${JSON.stringify(among)}, and without that one ${JSON.stringify(without)}`);
  // Each of the three tells three others at three relays, seven times in any hour at most. The one who only talks gets
  // sixteen answers at the most, whatever they do, and two questions.
  assert.ok(most(among, "calls") <= 3 * 3 * (7 * 3 + 16 + 2), `${most(among, "calls")} lists and questions in an hour`);
  // It always wants every item. After some hours each goes there once in an hour at most, tried three times at each relay.
  assert.ok(among.at(-1)!.items <= 3 * items * 3 * 3, `${among.at(-1)!.items} items in an hour`);
  // And then there are two others, and nothing for the one who's out.
  assert.ok(most(without, "calls") <= 3 * 3 * 7 * 2, `${most(without, "calls")} lists and questions in an hour`);
  assert.equal(most(without, "items"), 0);
});
