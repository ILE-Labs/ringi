// The mock node against the real program: the same story, step by step, and every answer has to be the same.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { transactionHash } from "../src/engine/hash.ts";
import type { Transaction } from "../src/engine/sheet.ts";
import { Chain, Eyes } from "./chain/node.ts";

type Json = any;
const { payments, steps } = JSON.parse(readFileSync(new URL("chain/answers.json", import.meta.url), "utf8"));

/** How much work a payment is and when it came: Ringi asks for none of it, and the mock doesn't know. */
const UNASKED = new Set(["cycles", "fee", "min_replace_fee", "time_added_to_pool"]);

test("the mock node answers as CKB's own program does", () => {
  const eyes = new Eyes(new Chain());
  // Blocks have other hashes here: each recorded one has to stand for the same block here every time.
  const [there, here] = [new Map<string, string>(), new Map<string, string>()];
  const sameBlock = (real: string, ours: string, where: string) => {
    if (!there.has(real) && !here.has(ours)) {
      there.set(real, ours);
      here.set(ours, real);
    }
    assert.equal(there.get(real), ours, where);
  };
  const same = (real: Json, ours: Json, where: string): void => {
    if (typeof real !== "object" || real === null) return assert.equal(ours, real, where);
    assert.deepEqual(Object.keys(ours).sort(), Object.keys(real).sort(), where);
    for (const [name, value] of Object.entries(real)) {
      if (UNASKED.has(name)) continue;
      if (name === "block_hash" && value !== null) sameBlock(value as string, ours[name], where);
      else same(value, ours[name], `${where}.${name}`);
    }
  };

  let answers = 0;
  for (const [at, step] of steps.entries()) {
    if (step.do === "mine") eyes.chain.mine();
    else if (step.do === "switch") {
      eyes.chain.undo(step.above, step.blocks.map((names: string[]) => names.map((name) => payments[name] as Transaction)));
    } else if (step.ask !== undefined) {
      for (const [i, [method, ...params]] of step.ask.entries()) {
        const where = `step ${at}, ${step.scene}: ${method}`;
        const ours: Json = eyes.answer({
          method,
          params: method === "send_transaction" ? [payments[params[0]], params[1]] : params,
        });
        const real = step.answers[i];
        if (method === "get_block_hash") sameBlock(real.result, ours.result, where);
        else if (method === "get_tip_header") {
          assert.equal(ours.result.number, real.result.number, where);
          sameBlock(real.result.hash, ours.result.hash, where);
        } else same(real, ours, where);
        answers += 1;
      }
    } else assert.equal(step.do, "wait");
  }
  assert.equal(answers, 148);
  assert.equal(Object.keys(payments).length, new Set(Object.values<Transaction>(payments).map(transactionHash)).size);
});
