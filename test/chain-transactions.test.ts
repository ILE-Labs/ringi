// Whole transactions by hash: one honest node is enough, because nobody can make up a content for a hash.

import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { LIMITS } from "../src/chain/nodes.ts";
import { signedCopies, transactionsOf } from "../src/chain/transactions.ts";
import { transactionHash } from "../src/engine/hash.ts";
import type { Hex, Transaction } from "../src/engine/sheet.ts";
import { readFromChain } from "../src/neuron/chain.ts";
import { repeat, singleKey } from "./build.ts";
import { Chain, type MockNode } from "./chain/node.ts";
import { CALM, LITTLE, ROOMY, closeAll, inTime, say } from "./chain/servers.ts";
import { GROUP, USELESS, coin, money, pay, to, two } from "./chain/story.ts";
import { NEURON, SENT, paymentIn, valueIn } from "./neuron/real.ts";

afterEach(closeAll);

const limits = CALM;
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
  // 45 at a time are more than an answer may have, and so are 23. Every request also asks for the first block.
  const many = Array.from({ length: 45 }, () => money([200], GROUP, {}, repeat("ab", 1500)));
  const { one, nodes } = await two(new Chain().land(...many));
  const options = { nodes: [nodes[0], nodes[0]], limits: { ...ROOMY, bytes: limits.bytes } } as const;
  const { transactions, missing } = await transactionsOf(many.map(transactionHash), options);
  assert.deepEqual([transactions.size, missing], [45, []]);
  assert.deepEqual([...new Set(one.came.map(({ calls }) => calls.length - 1))], [45, 23, 12, 11, 22]);

  // One large one among many small ones: the others still come together.
  const some = [...Array.from({ length: 63 }, () => money([200])), money([60_000], GROUP, {}, repeat("ab", 30_000))];
  const { one: another, nodes: these } = await two(new Chain().land(...some));
  const both = { nodes: [these[0], these[0]], limits: options.limits } as const;
  assert.equal((await transactionsOf(some.map(transactionHash), both)).missing.length, 0);
  assert.ok(another.came.length <= 2 * 13, `${another.came.length} requests`);

  // As large as a node's pool takes: 512,000 bytes (`util/types/src/core/tx_pool.rs`), with the real limits.
  const large = money([600_000], GROUP, {}, repeat("ab", 511_000));
  const { nodes: real } = await two(new Chain().land(large));
  assert.equal((await transactionsOf([transactionHash(large)], { nodes: real, limits: LIMITS })).transactions.size, 1);
});

/** Answers over a line that takes 50 characters in a millisecond. */
const slowly: MockNode["how"] = (socket, right) => void setTimeout(() => say(socket, right), right.length / 50);

test("over a slow line, what doesn't come in time together comes in parts, each one as long as it takes", async () => {
  const some = Array.from({ length: 3 }, () => money([200], GROUP, {}, repeat("ab", 15_000)));
  const { one, other, nodes } = await two(new Chain().land(...some));
  one.how = other.how = slowly;
  const options = { nodes, limits: { ...ROOMY, seconds: LITTLE.seconds } };
  const start = performance.now();
  const { transactions, missing } = await transactionsOf(some.map(transactionHash), options);
  assert.deepEqual([transactions.size, missing], [3, []]);
  assert.ok(performance.now() - start > 1800, "0.6 seconds each, and only 0.4 for a question about several");
});

test("many transactions get more time than a few, and what came before the end is there", async () => {
  const many = Array.from({ length: 250 }, () => money([200]));
  const { one, other, nodes } = await two(new Chain().land(...many));
  const hashes = many.map(transactionHash);
  await inTime(async (_, times) => {
    one.how = other.how = (socket, right) => void setTimeout(() => say(socket, right), times * 200);
    const options = { nodes, limits: { ...ROOMY, secondsInAll: times * 0.3 } };
    assert.equal((await transactionsOf(hashes, options)).missing.length, 0, "3 requests of 0.2 seconds each");
  });
  await inTime(async (limits) => {
    other.how = () => {};
    let asked = 0;
    one.how = (socket, right) => (++asked === 2 ? socket.destroy() : say(socket, right));
    const some = { nodes, limits: { ...limits, bytes: ROOMY.bytes } };
    const { transactions, missing, nodes: said } = await transactionsOf(hashes, some);
    assert.deepEqual([transactions.size, missing.length], [100, 150]);
    assert.deepEqual([missing, troubles(said)], [hashes.slice(100), ["unreachable", "too-slow"]]);
  });
});

for (const [what, { trouble, make }] of Object.entries(USELESS)) {
  test(`transactions, while one node ${what}: nobody waits for it, and two of them end in time`, async () => {
    await inTime(async (limits, times) => {
      const tx = money([200]);
      const hash = transactionHash(tx);
      const { one, other, nodes } = await two(new Chain().land(tx));
      const options = { nodes, limits: { ...limits, secondsInAll: times * 0.5 } };
      make(one);
      let start = performance.now();
      assert.equal((await transactionsOf([hash], options)).transactions.size, 1);
      assert.ok(performance.now() - start < times * 500, "the honest node's answer was enough");
      make(other as MockNode);
      start = performance.now();
      const { missing, nodes: said } = await transactionsOf([hash], options);
      assert.deepEqual([missing, troubles(said)], [[hash], [trouble, trouble]]);
      assert.ok(performance.now() - start < times * 1500);
    });
  });
}

test("a payment comes back with its witnesses as each node has it: waiting, in a block, or not at all", async () => {
  const start = money([200, 210, 220]);
  const [waiting, landed, other] = [0, 1, 2].map((i) => ({ ...pay([coin(start, i)], 100), witnesses: [repeat(`a${i}`, 65)] }));
  const chain = new Chain().land(start);
  const behind = chain.copy();
  chain.land(landed!).mine(30).send(waiting!);
  behind.send(landed!);
  const { one, other: two_, nodes } = await two(chain, behind);
  for (const [tx, has] of [[waiting!, [true, false]], [landed!, [true, true]], [other!, [false, false]]] as const) {
    const said = await signedCopies(transactionHash(tx), { nodes, limits });
    const copies = said.map((each) => (each.ok ? each.transaction : each.trouble));
    assert.deepEqual(copies, has.map((isThere) => (isThere ? { ...tx, hash: transactionHash(tx) } : null)));
    assert.deepEqual(said.map(({ node }) => node), nodes);
  }
  for (const node of [one, two_]) {
    assert.deepEqual(node.came.map(({ calls }) => calls.map(({ method }) => method)), Array(3).fill(["get_block_hash", "get_transaction"]));
  }
});

test("a payment that comes back with its witnesses is an object or null, whatever a node sends", async () => {
  const tx = money([200]);
  const { one, nodes } = await two(new Chain().land(tx));
  const status = { status: "committed", block_number: "0x1", block_hash: repeat("12", 32), tx_index: "0x1" };
  for (const result of [null, 5, "0x", [], {}, ...["0x1234", 7, true, [], [tx]].map((transaction) => ({ transaction, tx_status: status }))]) {
    one.lie = to("get_transaction", () => result);
    const said = await signedCopies(transactionHash(tx), { nodes, limits });
    assert.deepEqual(troubles(said), ["nonsense", ""], JSON.stringify(result));
    assert.ok(said[1].ok && said[1].transaction !== null, "the other node is heard");
  }
  for (const transaction of [null, {}, { version: 7 }]) {
    one.lie = to("get_transaction", () => ({ transaction }));
    const [said] = await signedCopies(transactionHash(tx), { nodes, limits });
    assert.deepEqual(said.ok && said.transaction, transaction, "nothing in it is checked here");
  }
  one.lie = to("get_transaction", (answer) => ({ ...answer, transaction: { ...answer.transaction, witnesses: [repeat("ab", LITTLE.bytes / 2)] } }));
  assert.deepEqual(troubles(await signedCopies(transactionHash(tx), { nodes, limits })), ["too-large", ""]);
});

for (const [what, { trouble, make }] of Object.entries(USELESS)) {
  test(`a payment with its witnesses, while one node ${what}: ${trouble}, in time, after one question`, async () => {
    await inTime(async (limits) => {
      const tx = money([200]);
      const { one, nodes } = await two(new Chain().land(tx));
      make(one);
      const start = performance.now();
      const said = await signedCopies(transactionHash(tx), { nodes, limits });
      assert.deepEqual(troubles(said), [trouble, ""]);
      assert.ok(said[1].ok && said[1].transaction !== null);
      assert.ok(one.came.length <= 1);
      const seconds = (performance.now() - start) / 1000;
      assert.ok(seconds < 2 * limits.seconds, `it took ${seconds} seconds`);
    });
  });
}

test("the signature that Neuron only sent is found in the node's copy, and a changed one isn't", async () => {
  for (const name of SENT) {
    const payment = paymentIn(name);
    const { hash: _, ...sent } = valueIn(`${name}/sent.json`);
    const [waits, landed] = [new Chain(), new Chain().mine(3).land(sent).mine(2)];
    waits.pool.set(transactionHash(sent), { tx: sent, age: 0 });
    const { one, nodes } = await two(waits, landed);
    const read = async () =>
      (await signedCopies(payment.transactionHash, { nodes, limits })).map((said) => {
        const answer = readFromChain(said.ok ? said.transaction : said.trouble, payment);
        return answer.outcome === "nothing" ? answer.reason : answer.signatures.map(({ signer }) => signer);
      });
    assert.deepEqual(await read(), [[NEURON], [NEURON]], name);
    const lies: Record<string, (transaction: any) => unknown> = {
      "chain.wrong-signature": (tx) =>
        void (tx.witnesses[0] = tx.witnesses[0].replace(/.$/, (digit: string) => (digit === "0" ? "1" : "0"))),
      "chain.other-payment": (tx) => void (tx.outputs[0].capacity = "0x174876e800"),
      "chain.foreign": () => null,
    };
    for (const [reason, lie] of Object.entries(lies)) {
      one.lie = to("get_transaction", (answer) => {
        const transaction = structuredClone(answer.transaction);
        return { ...answer, transaction: lie(transaction) === null ? null : transaction };
      });
      assert.deepEqual(await read(), [reason, [NEURON]], `${name}: ${reason}`);
    }
  }
});
