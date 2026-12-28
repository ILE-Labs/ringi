// Thousands of damaged files, each with the answer that Sigsheet's own reader gives (damage/answers.txt, written by
// damage/answers.py, which says where that reader differs from the specification).

import assert from "node:assert/strict";
import { test } from "node:test";

import { read } from "../src/engine/index.ts";
import { recordOf } from "../src/engine/payment.ts";
import { compare } from "./damage/compare.ts";
import { damaged } from "./damage/files.ts";
import { damagedGroup } from "./damage/quantum.ts";
import { encoded } from "./vectors.ts";

test("damaged files get the answers of Sigsheet's own reader", (t) => {
  const answers = new URL("./damage/answers.txt", import.meta.url);
  const counts = compare(answers, damaged);
  const files = [...counts.values()].reduce((a, b) => a + b, 0);
  t.diagnostic(`${files} files, ${counts.size} different answers`);
  assert.ok(files >= 3000 && counts.size > 30);
});

/** The signatures that count in a file: what they're over, whose they are, and their bytes. */
function countedIn(file: Uint8Array): string[] {
  const result = read(file);
  if (result.outcome === "refused") return [];
  const { file: checked, signatures } = recordOf(result.payment);
  return [...signatures.verified].flatMap(([group, entries]) =>
    [...entries].map(([signer, signature]) => `${checked.messages.get(group)} ${signer} ${signature}`),
  );
}

test("so do damaged groups of the quantum-resistant lock, and nothing counts that didn't count before", (t) => {
  const answers = new URL("./damage/quantum.txt", import.meta.url);
  let counted = 0;
  const counts = compare(answers, (seed) => {
    const made = damagedGroup(seed);
    const before = new Set(countedIn(encoded(made.before)));
    const now = countedIn(made.bytes);
    for (const each of now) assert.ok(before.has(each), `${seed}: ${made.story}`);
    counted += now.length;
    return made;
  });
  const files = [...counts.values()].reduce((a, b) => a + b, 0);
  t.diagnostic(`${files} files, ${counts.size} different answers, ${counted} signatures that still count`);
  t.diagnostic([...counts].map(([answer, count]) => `${answer} ${count}`).join(", "));
  assert.ok(files >= 1000 && counted > 100);
});
