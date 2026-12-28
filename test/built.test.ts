// What others say about the files that are built here: Sigsheet's own reader, the words that a signer gets to read, and
// CCC, which counts a transaction with its own code.

import assert from "node:assert/strict";
import { test } from "node:test";

import { JsonRpcTransformers } from "@ckb-ccc/core/advanced";

import { finish, join, read, rebuild, show, type Hex, type RawTransaction } from "../src/engine/index.ts";
import { wordsFor } from "../src/words/index.ts";
import { ckb } from "../src/words/numbers.ts";
import { QUANTUM_FROM, builtFile } from "./built/files.ts";
import { compare } from "./damage/compare.ts";
import { Random } from "./random.ts";
import { textFrom, type Loose } from "./vectors.ts";
import { NOW } from "./words/text.ts";

const FILES = Array.from({ length: 540 }, (_, i) => builtFile(i + 1));

test("Sigsheet's own reader finds the same in every file that's built here", () => {
  const counts = compare(new URL("./built/answers.txt", import.meta.url), (seed) => FILES[seed - 1] ?? builtFile(seed));
  assert.deepEqual([...counts], [["accepted", FILES.length]]);
});

test("the signers' copies join to the file with all of their signatures, in whichever order they come", () => {
  let count = 0;
  for (const [i, { bytes, built, copies }] of FILES.entries()) {
    const [first = built.file, ...others] = new Random(i).shuffled(copies);
    const joined = join([first, ...others]);
    assert.ok(joined.outcome === "joined", `file ${i + 1}`);
    assert.deepEqual(joined.file, bytes, `file ${i + 1}`);
    count += Number(i + 1 >= QUANTUM_FROM && others.length > 0);
  }
  assert.ok(count > 10, `${count}`);
});

test("the names of its cells give the same file again, and in another order nothing else changes", () => {
  for (const [i, { built, request }] of FILES.entries()) {
    const random = new Random(i);
    const file = JSON.parse(new TextDecoder().decode(built.file));
    const earlier = new Map(Object.entries(file.context) as [Hex, RawTransaction][]);
    const { inputs } = file.transaction;
    for (const order of [inputs, random.shuffled(inputs)]) {
      const names = order.map(({ previous_output }: Loose) => previous_output);
      const again = rebuild({ ...request, first: random.pick(names) }, names, earlier);
      assert.ok(again.outcome === "built", `file ${i + 1}`);
      const wanted = textFrom({ ...file, transaction: { ...file.transaction, inputs: order } });
      assert.equal(new TextDecoder().decode(again.file), wanted, `file ${i + 1}`);
    }
  }
});

test("one calm sentence says all of a payment: who gets how much", () => {
  const notes = new Map<string, number>();
  for (const [i, { bytes, request }] of FILES.entries()) {
    const words = wordsFor(bytes, NOW);
    assert.ok(words.outcome === "shown");
    const about = `file ${i + 1}: ${words.title}`;
    const amount = ckb(request.amount);
    const [payee, ...others] = words.payees;
    assert.deepEqual([payee?.title, payee?.addresses.map(({ text }) => text)], [`${amount} to this address`, [request.payee]], about);
    assert.equal(others.length, 0, about);
    assert.equal(words.own.length, 1, about);
    for (const { id } of words.lines) notes.set(id, (notes.get(id) ?? 0) + 1);
    if (words.lines.length === 0) assert.equal(words.title, `This pays ${amount} to one address, from the group's money.`);
  }
  // A group of more than ten with the oldest lock gets a note, whatever its payment is, and with it the same sentence.
  const large = FILES.filter(({ built: { payment } }) => show(payment).warnings.length > 0);
  assert.deepEqual([...notes], [["pays", large.length], ["genesis-node-check", large.length]]);
  assert.ok(large.length < 25, `${large.length}`);
});

/** The transaction with its signatures, if there are enough of them. */
function finishedOf(bytes: Uint8Array) {
  const result = read(bytes);
  assert.ok(result.outcome === "accepted");
  const finished = finish(result.payment);
  return finished.outcome === "finished" ? (finished.transaction as Parameters<typeof JsonRpcTransformers.transactionTo>[0]) : null;
}

test("CCC computes the same transaction, and the fee is exactly its bytes in shannons", (t) => {
  let [count, quantum, smaller] = [0, 0, 0];
  for (const [i, { bytes, built }] of FILES.entries()) {
    const about = `file ${i + 1}`;
    const { transaction } = JSON.parse(new TextDecoder().decode(built.file));
    assert.equal(JsonRpcTransformers.transactionTo(transaction).hash(), built.payment.transactionHash, about);
    const { fee, inputs, outputs } = show(built.payment);
    const sum = (cells: readonly { readonly capacity: string }[]) => cells.reduce((all, { capacity }) => all + BigInt(capacity), 0n);
    assert.equal(sum(inputs) - sum(outputs), BigInt(fee.shannons ?? -1), about);
    const finished = finishedOf(bytes);
    if (finished === null) continue;
    const final = JsonRpcTransformers.transactionTo(finished);
    assert.equal(final.hash(), built.payment.transactionHash, about);
    // With the 4 bytes of its place in a block, as a node counts it. At 1,000 shannons for 1,000 bytes that's the fee.
    const size = final.toBytes().length + 4;
    const { least, most } = built.payment.size ?? assert.fail(about);
    assert.equal(BigInt(most), BigInt(fee.shannons ?? -1), about);
    assert.equal(final.estimateFee(1000n), BigInt(size), about);
    count += 1;
    if (i + 1 < QUANTUM_FROM) {
      assert.deepEqual([size, size], [least, most], about);
      continue;
    }
    // Here the fee is for the largest signatures that the group could have come with.
    assert.ok(least <= size && size <= most, about);
    quantum += 1;
    smaller += Number(size < most);
  }
  t.diagnostic(`${count} finished transactions, ${quantum} of them with the quantum-resistant lock, ${smaller} smaller than paid for`);
  assert.ok(count > 150 && quantum > 10 && smaller > 0 && quantum > smaller);
});
