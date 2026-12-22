// Thousands of damaged files, each with the answer that Sigsheet's own reader gives (damage/answers.txt, written by
// damage/answers.py, which says where that reader differs from the specification).

import assert from "node:assert/strict";
import { test } from "node:test";

import { compare } from "./damage/compare.ts";
import { damaged } from "./damage/files.ts";

test("damaged files get the answers of Sigsheet's own reader", (t) => {
  const answers = new URL("./damage/answers.txt", import.meta.url);
  const counts = compare(answers, damaged);
  const files = [...counts.values()].reduce((a, b) => a + b, 0);
  t.diagnostic(`${files} files, ${counts.size} different answers`);
  assert.ok(files >= 3000 && counts.size > 30);
});
