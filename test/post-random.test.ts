// Random stories, see `post/story.ts`. Each comes from a number, so one that ends badly can be told again:
// STORIES=1 FROM=<its number> node --test test/post-random.test.ts

import { test } from "node:test";

import { apart, together, type Told } from "./post/story.ts";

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
