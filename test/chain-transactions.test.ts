// Whole transactions by hash: one honest node is enough, because nobody can make up a content for a hash.

import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { LIMITS } from "../src/chain/nodes.ts";
import { transactionsOf } from "../src/chain/transactions.ts";
import { transactionHash } from "../src/engine/hash.ts";
import type { Hex, Transaction } from "../src/engine/sheet.ts";
import { repeat, singleKey } from "./build.ts";
import { Chain, type MockNode } from "./chain/node.ts";
import { LITTLE, closeAll, say } from "./chain/servers.ts";
import { GROUP, USELESS, coin, money, pay, to, two } from "./chain/story.ts";

afterEach(closeAll);

const limits = LITTLE;
const troubles = (nodes: readonly ({ ok: true } | { ok: false; trouble: string })[]) =>
  nodes.map((node) => (node.ok ? "" : node.trouble));

/** A transaction as it comes back: without the signatures and what else the hash doesn't cover. */
const raw = ({ witnesses, ...tx }: Transaction) => tx;

test("whole transactions come back under their hashes, without the witnesses, which no hash covers", async () => {
  const start = money([200, 210]);
  const payment = pay([coin(start, 0)], 100);
  const waiting = pay([coin(start, 1)], 100);
  const chain = new Chain().land(start).land(payment);
  chain.send(waiting);
  const { one, nodes } = await two(chain);
  const hashes = [start, payment, waiting].map(transactionHash);
  const { transactions, missing, nodes: said } = await transactionsOf([...hashes, hashes[0]!], { nodes, limits });
  assert.deepEqual([...transactions], [start, payment, waiting].map((tx) => [transactionHash(tx), raw(tx)]));
  assert.deepEqual([missing, troubles(said)], [[], ["", ""]]);
  assert.equal(one.came[0]!.calls.length, 4, "the first block, and each transaction once");

  const nothing = await transactionsOf([], { nodes, limits });
  assert.deepEqual([nothing.transactions.size, nothing.missing, one.came.length], [0, [], 1], "nobody is asked for nothing");
});

test("what only one node has is found, and what neither has is missing", async () => {
  const [a, b, c] = [money([200]), money([210]), money([220])];
  const { nodes } = await two(new Chain().land(a), new Chain().land(b));
  const [ha, hb, hc] = [a, b, c].map(transactionHash) as [Hex, Hex, Hex];
  const { transactions, missing, nodes: said } = await transactionsOf([ha, hb, hc], { nodes, limits });
  assert.deepEqual([...transactions.keys()].sort(), [ha, hb].sort());
  assert.deepEqual([missing, troubles(said)], [[hc], ["", ""]]);
});

test("a content that was changed anywhere is refused, and the honest node's is taken", async () => {
  const tx = money([200, 210], GROUP, {}, "0x1234");
  const hash = transactionHash(tx);
  const chain = new Chain().land(tx);
  const lies: Record<string, (tx: any) => unknown> = {
    "a higher amount": (tx) => void (tx.outputs[0].capacity = "0x174876e8000"),
    "another owner": (tx) => void (tx.outputs[0].lock = singleKey(9)),
    "other data": (tx) => void (tx.outputs_data[0] = "0x1235"),
    "one cell more": (tx) => void (tx.outputs.push(tx.outputs[0]), tx.outputs_data.push("0x")),
    "another transaction": () => money([200]),
    "a hash of its own": (tx) => void ((tx.version = "0x1"), (tx.hash = hash)),
    "nothing but the hash": () => ({ hash }),
    "a version with a zero in front": (tx) => void (tx.version = "0x00"),
    "an amount that's no number": (tx) => void (tx.outputs[0].capacity = 1),
  };
  for (const [what, change] of Object.entries(lies)) {
    const { one, other, nodes } = await two(chain);
    const lie = to("get_transaction", (result) => {
      const copy = structuredClone(result.transaction);
      return { ...result, transaction: change(copy) ?? copy };
    });
    one.lie = lie;
    const some = await transactionsOf([hash], { nodes, limits });
    assert.deepEqual([...some.transactions.values()], [raw(tx)], what);
    other.lie = lie;
    const none = await transactionsOf([hash], { nodes, limits });
    assert.deepEqual([none.transactions.size, none.missing, troubles(none.nodes)], [0, [hash], ["nonsense", "nonsense"]], what);
  }
});

test("many transactions, and large ones, still come", async () => {
  const many = Array.from({ length: 45 }, () => money([200], GROUP, {}, repeat("ab", 1500)));
  const { one, nodes } = await two(new Chain().land(...many));
  const hashes = many.map(transactionHash);
  const { transactions, missing } = await transactionsOf(hashes, { nodes: [nodes[0], nodes[0]], limits });
  assert.deepEqual([transactions.size, missing], [45, []]);
  assert.ok(one.came.every(({ calls }) => calls.length === 21 || calls.length === 6 || calls.length === 2));

  // As large as a node's pool takes: 512,000 bytes (`util/types/src/core/tx_pool.rs`), with the real limits.
  const large = money([600_000], GROUP, {}, repeat("ab", 511_000));
  const { nodes: real } = await two(new Chain().land(large));
  assert.equal((await transactionsOf([transactionHash(large)], { nodes: real, limits: LIMITS })).transactions.size, 1);
});

test("over a slow line, what doesn't come in time together comes one by one", async () => {
  const some = Array.from({ length: 4 }, () => money([200], GROUP, {}, repeat("ab", 5000)));
  const { one, other, nodes } = await two(new Chain().land(...some));
  // 50 characters in a millisecond: about 0.2 seconds for one of them, and 0.8 for all four.
  one.how = other.how = (socket, right) => void setTimeout(() => say(socket, right), right.length / 50);
  const { transactions, missing } = await transactionsOf(some.map(transactionHash), { nodes, limits });
  assert.deepEqual([transactions.size, missing], [4, []]);
});

for (const [what, { trouble, make }] of Object.entries(USELESS)) {
  test(`transactions, while one node ${what}: nobody waits for it, and two of them end in time`, async () => {
    const tx = money([200]);
    const hash = transactionHash(tx);
    const { one, other, nodes } = await two(new Chain().land(tx));
    make(one);
    let start = performance.now();
    assert.equal((await transactionsOf([hash], { nodes, limits })).transactions.size, 1);
    assert.ok(performance.now() - start < 0.75 * limits.seconds * 1000, "the honest node's answer was enough");
    make(other as MockNode);
    start = performance.now();
    const { missing, nodes: said } = await transactionsOf([hash], { nodes, limits });
    assert.deepEqual([missing, troubles(said)], [[hash], [trouble, trouble]]);
    assert.ok(performance.now() - start < limits.seconds * 1000 + 500);
  });
}
