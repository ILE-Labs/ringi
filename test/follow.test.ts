// A second payment for one request: only if it can't land beside any earlier one.

import assert from "node:assert/strict";
import { test } from "node:test";

import { build, mayFollow, type Earlier, type LiveCell, type Payment } from "../src/engine/index.ts";
import { CKB, Ledger, groupOf, requestOf } from "./chain.ts";

const { lock } = groupOf();
const ledger = new Ledger();
for (const block of [100, 200, 300, 400]) ledger.add(block, 1, { lock, shannons: 1000n * CKB }, { lock, shannons: 1000n * CKB });
const CELLS = ledger.at(1000).cells;

/** A payment that spends these of the group's eight cells. */
function spending(...cells: number[]): Payment {
  const given = cells.map((i) => CELLS[i] as LiveCell);
  const built = build(requestOf(), given, ledger.transactions);
  assert.ok(built.outcome === "built");
  return built.payment;
}

const answer = (payment: Payment, ...earlier: (readonly [Payment, Earlier["fate"]])[]) => {
  const result = mayFollow(payment, earlier.map(([each, fate]) => ({ payment: each, fate })));
  return result.outcome === "can't" ? result.reason : result.outcome;
};

test("the first payment for a request", () => {
  assert.equal(answer(spending(0)), "allowed");
});

test("it has to share a cell with every earlier one that can still land", () => {
  const [a, ab, bc, c, d] = [spending(0), spending(0, 1), spending(1, 2), spending(2), spending(3)];
  assert.equal(answer(ab, [a, "open"]), "allowed");
  assert.equal(answer(bc, [ab, "open"]), "allowed");
  assert.equal(answer(d, [a, "open"]), "request.open");
  // `bc` can't land beside `ab`, but it can beside `a`.
  assert.equal(answer(bc, [ab, "open"], [a, "open"]), "request.open");
  assert.equal(answer(bc, [a, "open"], [ab, "open"]), "request.open");
  assert.equal(answer(spending(0, 1, 2), [ab, "open"], [a, "open"], [c, "open"]), "allowed");
  // The same payment again is no second one.
  assert.equal(answer(a, [a, "open"]), "allowed");
});

test("two outputs of one transaction are two cells", () => {
  // Cells 0 and 1 have one transaction hash, and cells 0 and 2 one index.
  assert.equal(answer(spending(1), [spending(0), "open"]), "request.open");
  assert.equal(answer(spending(2), [spending(0), "open"]), "request.open");
});

test("a payment that can never land stands in nobody's way, and one that landed in everybody's", () => {
  const [a, b, c] = [spending(0), spending(1), spending(2)];
  assert.equal(answer(b, [a, "dead"]), "allowed");
  assert.equal(answer(b, [a, "dead"], [c, "open"]), "request.open");
  assert.equal(answer(b, [a, "landed"]), "request.paid");
  assert.equal(answer(a, [a, "landed"]), "request.paid");
  assert.equal(answer(spending(0, 1), [b, "open"], [a, "landed"]), "request.paid");
});

test("anything that isn't a payment of the engine's own is no reason to allow one", () => {
  const [a, b] = [spending(0), spending(1)];
  assert.equal(answer({ ...a }, [b, "open"]), "builder.failed");
  assert.equal(answer(a, [{ ...a }, "open"]), "builder.failed");
  assert.equal(answer(a, [b, "nonsense" as Earlier["fate"]]), "request.open");
});
