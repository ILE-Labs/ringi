// The same payment again, from its request and the names of its cells. A signature brings no more than that along. So
// every member's program makes the payment itself, maybe hours later, when no node lists these cells any more.

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  build,
  choose,
  rebuild,
  show,
  type Built,
  type Cannot,
  type Hex,
  type LiveCell,
  type OutPoint,
  type PaymentRequest,
  type RawTransaction,
  type Script,
} from "../src/engine/index.ts";
import { repeat, singleKey } from "./build.ts";
import { builtFile } from "./built/files.ts";
import { CKB, Ledger, PAYEE, groupOf, requestOf, type Output } from "./chain.ts";
import { Random } from "./random.ts";
import type { Loose } from "./vectors.ts";

const LIES = Number(process.env["RINGI_LIES"] ?? 30);

const { lock } = groupOf();
const money = (ckb: number): Output => ({ lock, shannons: BigInt(ckb) * CKB });
const namesOf = (cells: readonly LiveCell[]): OutPoint[] => cells.map(({ out_point }) => out_point);

/** The payment's file, or the reason why there's none. */
const answerOf = (result: Built | Cannot): string =>
  result.outcome === "built" ? new TextDecoder().decode(result.file) : result.reason;

/** For the largest files: what's different between two of them would take more memory to say than there is. */
function assertSame(one: Built | Cannot, two: Built | Cannot): void {
  assert.equal(one.outcome, two.outcome);
  if (one.outcome !== "built" || two.outcome !== "built") return assert.deepEqual(one, two);
  assert.equal(one.payment.unsignedId, two.payment.unsignedId);
  assert.ok(Buffer.compare(one.file, two.file) === 0, "the files aren't the same");
}

test("the same payment, long after its cells were spent", () => {
  const ledger = new Ledger();
  for (const block of [100, 200, 300]) ledger.add(block, 1, money(100));
  const asked = requestOf({ amount: 200n * CKB });
  const chosen = choose(asked, [ledger.at(1000), ledger.at(1000)]);
  assert.ok(chosen.outcome === "chosen");
  const names = namesOf(chosen.cells);
  assert.equal(names.length, 3);
  const request = { ...asked, first: names[0] ?? null };
  const built = build(request, chosen.cells, ledger.transactions);
  assert.ok(built.outcome === "built");

  assert.ok(ledger.land(JSON.parse(answerOf(built)).transaction, 1001n));
  const later = choose(request, [ledger.at(9000), ledger.at(9000)]);
  assert.ok(later.outcome === "can't" && later.reason === "request.spent");
  const again = rebuild(request, names, ledger.transactions);
  assert.ok(again.outcome === "built");
  assert.deepEqual(again, built);
  assert.deepEqual(show(again.payment), show(built.payment));
});

test("lists that aren't a payment for the request", () => {
  const token: Script = { code_hash: repeat("50", 32), hash_type: "data1", args: "0x" };
  const ledger = new Ledger();
  const [one, two] = namesOf(ledger.add(100, 1, money(150), money(150))) as [OutPoint, OutPoint];
  const [foreign, withToken, withData] = namesOf(
    ledger.add(200, 1, { ...money(1000), lock: singleKey(12) }, { ...money(1000), type: token }, { ...money(1000), data: "0x00" }),
  ) as [OutPoint, OutPoint, OutPoint];
  const attempt = (names: readonly OutPoint[], changes: Partial<PaymentRequest> = {}) =>
    rebuild(requestOf({ amount: 80n * CKB, first: one, ...changes }), names, ledger.transactions);

  for (const names of [[one], [one, two], [two, one]]) {
    const built = attempt(names);
    assert.ok(built.outcome === "built");
    const { inputs, outputs } = JSON.parse(answerOf(built)).transaction;
    assert.deepEqual(inputs.map(({ previous_output }: Loose) => previous_output), names);
    // Whatever isn't needed comes back.
    const left = 150n * BigInt(names.length) * CKB - 80n * CKB - BigInt(show(built.payment).fee.shannons ?? 0);
    assert.deepEqual(outputs.map(({ capacity }: Loose) => BigInt(capacity)), [80n * CKB, left]);
  }
  const wrong: [string, readonly OutPoint[], Partial<PaymentRequest>?][] = [
    ["none", []],
    ["for a request that names no cell", [one], { first: null }],
    ["without the cell that the request names", [two]],
    ["the same cell twice", [one, two, two]],
    ["the named cell twice", [one, one]],
    ["somebody else's cell", [one, foreign]],
    ["a cell with a token", [one, withToken]],
    ["a cell with data", [one, withData]],
    ["an output that isn't there", [one, { ...one, index: "0x2" }]],
    ["an output that no transaction has", [one, { ...one, index: "0xffffffff" }]],
    ["too little money", [one], { amount: 150n * CKB }],
    ["too little left for a cell", [one], { amount: 100n * CKB }],
  ];
  for (const [what, names, changes] of wrong) assert.equal(answerOf(attempt(names, changes)), "cells.wrong", what);
  // What's wrong with the request itself comes first, as everywhere.
  assert.equal(answerOf(attempt([], { amount: 0n })), "amount.zero");
});

test("a cell's name written in another way", () => {
  // It would pass for another cell, and its money would count twice.
  const ledger = new Ledger();
  const [one] = namesOf(ledger.add(100, 1, money(150))) as [OutPoint];
  const { tx_hash, index } = one;
  const others: Loose[] = [
    ...["0x00", "0X0", "0", "", " 0x0", "0x0\n", "-0", "0b0", "0x0.0", 0, null, [], false].map((other) => ({ tx_hash, index: other })),
    ...[tx_hash.toUpperCase(), `0x${tx_hash.slice(2).toUpperCase()}`, tx_hash.slice(2), `0x00${tx_hash.slice(2)}`].map((other) => ({ tx_hash: other, index })),
    ...[{ index }, { tx_hash }, {}, null, `${tx_hash}${index}`, [tx_hash, index]],
  ];
  for (const other of others) {
    // The node's answer is kept under the name that was asked for.
    const earlier = new Map(ledger.transactions);
    const [tx] = earlier.values();
    if (typeof other?.tx_hash === "string" && tx) earlier.set(other.tx_hash as Hex, tx);
    for (const [names, first] of [[[one, other], one], [[other, one], other], [[other], other]] as [OutPoint[], OutPoint][]) {
      const result = rebuild(requestOf({ amount: 61n * CKB, first }), names, earlier);
      assert.equal(result.outcome, "can't", JSON.stringify(other));
    }
  }
  assert.equal(rebuild(requestOf({ amount: 61n * CKB, first: one }), [one], ledger.transactions).outcome, "built");
});

test("a miner's reward, though its age isn't known here", () => {
  const ledger = new Ledger();
  const cells = ledger.add(100, 0, money(1000));
  const request = requestOf({ first: namesOf(cells)[0] ?? null });
  const again = rebuild(request, namesOf(cells), ledger.transactions);
  assert.equal(again.outcome, "built");
  assert.deepEqual(again, build(request, cells, ledger.transactions));
});

test("as many cells as a node takes, and one more", () => {
  const ledger = new Ledger();
  // See test/choose.test.ts for the number.
  const cells = ledger.add(100, 1, ...Array.from({ length: 9836 }, () => money(61)));
  const names = namesOf(cells);
  const request = requestOf({ amount: 61n * 9833n * CKB, first: names[0] ?? null });
  const most = rebuild(request, names.slice(0, 9835), ledger.transactions);
  assert.equal(most.outcome, "built");
  assertSame(most, build(request, cells.slice(0, 9835), ledger.transactions));
  // The list comes from outside. If it's too long, that's all that anybody looks at.
  let asked = 0;
  class Watched extends Map<Hex, RawTransaction> {
    override get(hash: Hex) {
      asked += 1;
      return super.get(hash);
    }
  }
  const result = rebuild(request, names, new Watched(ledger.transactions));
  assert.deepEqual([answerOf(result), asked], ["cells.wrong", 0]);
});

test("a file that would be too large to read", () => {
  // Four such cells fit, and five don't: see test/build.test.ts.
  const ledger = new Ledger();
  const other = { lock: PAYEE, shannons: 1000n * CKB, data: repeat("00", 500_000) };
  for (const block of [100, 200, 300, 400, 500]) ledger.add(block, 1, money(1000), other);
  const cells = ledger.at(1000).cells.filter(({ data }) => data === "0x");
  const names = namesOf(cells);
  const request = requestOf({ amount: 2500n * CKB, first: names[0] ?? null });
  for (const count of [4, 5]) {
    const again = rebuild(request, names.slice(0, count), ledger.transactions);
    assertSame(again, build(request, cells.slice(0, count), ledger.transactions));
    assert.equal(again.outcome === "built" ? "built" : again.reason, count === 4 ? "built" : "money.large-file");
  }
});

/** A transaction as a node could send it that lies, or that's broken. Null if it sends none. */
function untrue(random: Random, tx: RawTransaction, others: readonly RawTransaction[]): RawTransaction | null {
  const text = JSON.stringify(tx);
  /** The same with another amount for one output, written in any way. */
  const paying = (change: (amount: string) => string): RawTransaction => {
    const changed = JSON.parse(text);
    const output = random.pick<Loose>(changed.outputs);
    output.capacity = change(output.capacity);
    return changed;
  };
  const kind = random.int(0, 5);
  if (kind === 0) return random.pick([null, ...others]);
  if (kind === 1) return paying((amount) => `0x${(BigInt(amount) + BigInt(random.pick([-1, 1, 256]))).toString(16)}`);
  if (kind === 2) return paying((amount) => `0x0${amount.slice(2)}`);
  // One more than its text says to what works the hash out, which only knows small letters: see test/build.test.ts.
  if (kind === 3) {
    return paying((amount) => {
      const [, start, high = "", low = ""] = /^(.*)([0-9a-f])([a-f])$/.exec(amount) ?? [];
      return start === undefined ? `${amount}0` : `${start}${((parseInt(high, 16) + 2) % 16).toString(16)}${low.toUpperCase()}`;
    });
  }
  for (;;) {
    // One character is another one, and it's still JSON.
    const at = random.int(0, text.length - 1);
    const changed = text.slice(0, at) + random.pick([..."0123456789abcdefABCDEF\"[]{},:nx "]) + text.slice(at + 1);
    try {
      return JSON.parse(changed);
    } catch {
      continue;
    }
  }
}

test("a node that lies can keep a payment from being made, and nothing more", (t) => {
  const counts = new Map<string, number>();
  for (let seed = 1; seed <= LIES; seed++) {
    const random = new Random(seed);
    const { request: asked, built } = builtFile(seed);
    const { context, transaction } = JSON.parse(answerOf(built));
    const earlier = new Map(Object.entries(context) as [Hex, RawTransaction][]);
    const names: OutPoint[] = transaction.inputs.map(({ previous_output }: Loose) => previous_output);
    const request = { ...asked, first: random.pick(names) };
    const [any] = names as [OutPoint];
    // Lists that are right, too short, too long, or name an output that may be somebody else's, or isn't there.
    const lists = [names, random.shuffled(names), names.slice(1), [...names, any], [...names, { ...any, index: `0x${random.int(0, 9)}` as Hex }]];
    for (const list of lists) {
      const truth = answerOf(rebuild(request, list, earlier));
      for (let i = 0; i < 12; i++) {
        const hash = random.pick([...earlier.keys()]);
        const { [hash]: tx, ...others } = context;
        const lie = untrue(random, tx, Object.values(others));
        const told = new Map(earlier);
        if (lie === null) told.delete(hash);
        else told.set(hash, lie);
        const answer = answerOf(rebuild(request, list, told));
        const what = answer === "earlier.missing" ? answer : answer.startsWith("{") ? "built" : answer;
        if (what !== "earlier.missing") assert.equal(answer, truth, `${seed}: ${JSON.stringify(lie)}`);
        counts.set(what, (counts.get(what) ?? 0) + 1);
      }
      // The whole of a node's answer is more than a file takes, and does no harm.
      const more = [...earlier].map(([hash, tx]) => [hash, { ...tx, hash, witnesses: ["0x"] }] as const);
      assert.equal(answerOf(rebuild(request, list, new Map(more))), truth);
    }
  }
  t.diagnostic([...counts].map(([what, count]) => `${what}: ${count}`).join(", "));
  assert.ok((counts.get("earlier.missing") ?? 0) > 30 * LIES);
});
