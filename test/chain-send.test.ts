// Sending a finished payment: both nodes get it, nothing they answer means "it failed", and no node of another network
// ever sees it.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, test } from "node:test";

import { look, send, type Refusal, type Sent } from "../src/chain/index.ts";
import { transactionHash } from "../src/engine/hash.ts";
import type { Transaction } from "../src/engine/sheet.ts";
import { repeat } from "./build.ts";
import { Chain } from "./chain/node.ts";
import { CALM, ROOMY, closeAll, inTime, say } from "./chain/servers.ts";
import { USELESS, coin, money, pay, two } from "./chain/story.ts";

afterEach(closeAll);

const limits = CALM;
const { refusals } = JSON.parse(readFileSync(new URL("chain/answers.json", import.meta.url), "utf8"));

/** A group's money on two chains that are the same so far: what waits in one node's pool isn't in the other's. */
function story() {
  const start = money([200, 210, 220]);
  const chain = new Chain().land(start).mine(24);
  return { start, chain, other: chain.copy(), payment: pay([coin(start, 0)], 100) };
}
/** Each node's word: that it has the payment, why not, or its trouble. */
const words = ({ nodes }: Sent) => nodes.map((said) => (!said.ok ? said.trouble : said.has ? "has it" : said.why));

test("both nodes get the payment, and sending it again does no harm: not while it waits, not once it has landed", async () => {
  const { chain, other, payment } = story();
  const { one, nodes } = await two(chain, other);
  const now = async (tx = payment) => {
    const sent = await send(tx, { nodes, limits });
    return [sent.state, ...words(sent)];
  };
  const codes: (number | null)[] = [];
  one.lie = (call, answer) => {
    if (call.method === "send_transaction") codes.push(answer.error?.code ?? null);
    return answer;
  };
  assert.deepEqual(await now(), ["sent", "has it", "has it"]);
  assert.deepEqual([chain, other].map(({ pool }) => [...pool.keys()]), Array(2).fill([transactionHash(payment)]));
  assert.deepEqual(await now(), ["sent", "has it", "has it"]);
  assert.deepEqual(await now({ ...payment, witnesses: ["0x"] }), ["sent", "has it", "has it"], "a copy without signatures");
  for (const each of [chain, other]) each.mine(3);
  assert.deepEqual(await now(), ["sent", "has it", "has it"]);
  assert.deepEqual(codes, [null, -1107, -1107, -301], "the last is also what a node says when the money is gone");
});

test("a payment with hundreds of cells gets more time than one with a few", async () => {
  const start = money(Array.from({ length: 250 }, () => 100));
  const chain = new Chain().land(start).mine(24);
  const payment = pay(start.outputs.map((_, i) => coin(start, i)), 100, 1n);
  const { one, other, nodes } = await two(chain);
  await inTime(async (_, times) => {
    one.how = other.how = (socket, right) => void setTimeout(() => say(socket, right), times * 150);
    const sent = await send(payment, { nodes, limits: { ...ROOMY, secondsInAll: times * 0.35 } });
    assert.deepEqual(words(sent), ["fee", "fee"], "6 questions of 0.15 seconds each, to know that its money is there");
  });
});

test("every refusal that CKB gave becomes one of a few plain words", async () => {
  const { chain, payment } = story();
  const { nodes } = await two(chain);
  const EXPECTED: Record<string, Refusal> = {
    "somebody else's signature": "signatures",
    "one member signed twice": "signatures",
    "no signature": "signatures",
    "no witness": "signatures",
    "before its time": "other",
    "a cell too small to be": "other",
    "it pays more than it has": "other",
    "a program that nobody knows": "other",
    "a block that nobody knows": "other",
    "no program for its lock": "other",
    "a version that nobody knows": "other",
    "not a transaction": "other",
  };
  assert.deepEqual(Object.keys(EXPECTED).sort(), Object.keys(refusals).sort());
  const more = {
    "a full pool": { code: -1106, message: "PoolIsFull: Transaction is replaced cause the pool is full" },
    "a type's program says no": {
      code: -302,
      message: refusals["no signature"].message.replace("Inputs[0].Lock", "Outputs[0].Type"),
    },
    "a code that nobody knows": { code: 7, message: "source: Inputs[0].Lock, cause: ValidationFailure" },
  };
  for (const [what, refusal] of Object.entries<{ code: number; message: string }>({ ...refusals, ...more })) {
    chain.verify = () => refusal;
    const { state, nodes: _, ...rest } = await send(payment, { nodes, limits });
    assert.deepEqual({ state, ...rest }, { state: "refused", why: EXPECTED[what] ?? "other" }, what);
  }
});

test("the fee, and money that's taken or gone", async () => {
  const why = async (tx: Transaction, chain: Chain) => {
    const sent = await send(tx, { nodes: (await two(chain, chain.copy())).nodes, limits });
    return sent.state === "refused" ? sent.why : sent.state;
  };
  const { start, chain, payment } = story();
  assert.equal(await why(pay([coin(start, 0)], 100, 100n), chain), "fee");
  assert.equal(await why(payment, new Chain().mine(24)), "money-gone", "or not there yet");

  const rival = pay([coin(start, 1), coin(start, 0)], 300);
  chain.send(rival);
  for (const replaces of [true, false]) {
    chain.replaces = replaces;
    // A copy forgets this setting, so both are the same chain here.
    const sent = await send(payment, { nodes: (await two(chain)).nodes, limits });
    assert.deepEqual([sent.state, ...words(sent)], ["refused", "money-taken", "money-taken"]);
  }
  chain.land(rival);
  assert.equal(await why(payment, chain), "money-gone");
});

test("a refused payment can come back by itself, and land", async () => {
  const { start, chain, payment } = story();
  const { nodes } = await two(chain);
  chain.send(pay([coin(start, 1), coin(start, 0)], 300));
  assert.equal((await send(payment, { nodes, limits })).state, "refused");
  // Somebody replaces the rival with a payment that leaves the first cell alone. Nobody sends ours again.
  chain.send(pay([coin(start, 1)], 100, 50_000n));
  assert.equal((await look(payment, { nodes, limits })).state, "waiting");
  chain.mine(3);
  assert.equal((await look(payment, { nodes, limits })).state, "landed");
});

test("when two nodes give two reasons, the one that says more counts, and each one's own is there", async () => {
  const { start, chain, other, payment } = story();
  const { nodes } = await two(chain, other);
  chain.land(pay([coin(start, 0)], 50));
  const cheap = pay([coin(start, 0)], 100, 100n);
  const sent = await send(cheap, { nodes, limits });
  assert.deepEqual([sent.state, ...words(sent)], ["refused", "money-gone", "fee"]);
  assert.equal(sent.state === "refused" && sent.why, "money-gone");
  const again = await send(cheap, { nodes: [nodes[1], nodes[0]], limits });
  assert.equal(again.state === "refused" && again.why, "money-gone");
  const taken = await send(payment, { nodes, limits });
  assert.deepEqual([taken.state, ...words(taken)], ["sent", "money-gone", "has it"], "one that has it is enough");
});

test("a node of another network never sees the payment", async () => {
  const { chain, payment } = story();
  const { one, nodes } = await two(chain, chain.copy());
  USELESS["belongs to the main network"]!.make(one);
  const sent = await send(payment, { nodes, limits });
  assert.deepEqual([sent.state, ...words(sent)], ["sent", "other-network", "has it"]);
  assert.deepEqual(one.came.flatMap(({ calls }) => calls.map(({ method }) => method)), ["get_block_hash"]);
});

test("a node that says nothing may have it all the same", async () => {
  const { chain, payment } = story();
  const { one, other, nodes } = await two(chain);
  for (const node of [one, other]) {
    let asked = 0;
    // It answers the first question, takes the payment, and falls silent.
    node.how = (socket, right) => (++asked === 1 ? say(socket, right) : undefined);
  }
  const sent = await send(payment, { nodes, limits });
  assert.deepEqual([sent.state, ...words(sent)], ["no-answer", "too-slow", "too-slow"]);
  one.how = other.how = null;
  assert.equal((await look(payment, { nodes, limits })).state, "waiting");
});

test("two machines behind one name: what one of them has counts, though the other hasn't heard of it", async () => {
  const { chain, other: second, payment } = story();
  const { one, nodes } = await two(second, second.copy());
  chain.send(payment);
  // The second request, with the payment, reaches the machine that has it already. All others reach the second one.
  let requests = 1;
  one.how = (socket, right) => {
    one.eyes.chain = ++requests === 2 ? chain : second;
    say(socket, right);
  };
  assert.deepEqual(words(await send(payment, { nodes, limits })), ["has it", "has it"]);
  assert.equal(one.came.length, 2);
  assert.equal(second.pool.size, 0);
});

test("an answer about another payment isn't one, and nothing that a node wrote gets any further", async () => {
  const { chain, payment } = story();
  const { one, nodes } = await two(chain, chain.copy());
  for (const result of [repeat("ab", 32), "0x", null, true, { hash: transactionHash(payment) }]) {
    one.lie = (call, answer) => (call.method === "send_transaction" ? { result } : answer);
    assert.deepEqual(words(await send(payment, { nodes, limits })), ["nonsense", "has it"], JSON.stringify(result));
  }
  const text = "Your money is gone. Pay again at once: ckt1evil";
  one.lie = (call, answer) => (call.method === "send_transaction" ? { error: { code: -301, message: text } } : answer);
  const sent = await send(pay([coin(money([200]), 0)], 100), { nodes, limits });
  assert.deepEqual([sent.state, ...words(sent)], ["refused", "money-gone", "money-gone"]);
  assert.ok(!JSON.stringify(sent).includes("ckt1evil"));
});

for (const [what, { trouble, make }] of Object.entries(USELESS)) {
  test(`sending, while one node ${what}: the other one gets the payment, in time`, async () => {
    await inTime(async (limits) => {
      const { chain, payment } = story();
      const { one, other, nodes } = await two(chain, chain.copy());
      make(one);
      const start = performance.now();
      const sent = await send(payment, { nodes, limits });
      assert.deepEqual([sent.state, ...words(sent)], ["sent", trouble, "has it"]);
      make(other);
      const none = await send(payment, { nodes, limits });
      assert.deepEqual([none.state, ...words(none)], ["no-answer", trouble, trouble]);
      const seconds = (performance.now() - start) / 1000;
      assert.ok(seconds < 3.2 * limits.seconds, `sending twice took ${seconds} seconds`);
    });
  });
}
