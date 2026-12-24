// What the chain says of a payment. People act on "landed" and on "can never land": the tests here try to get one of
// these words out of Ringi when it isn't true.

import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { Worker } from "node:worker_threads";

import { judge, look, lookAtCells, watch, type Look, type Now, type View } from "../src/chain/look.ts";
import type { Both, Said } from "../src/chain/nodes.ts";
import { transactionHash } from "../src/engine/hash.ts";
import type { Hex, OutPoint, Transaction } from "../src/engine/sheet.ts";
import { repeat } from "./build.ts";
import { Chain, type MockNode } from "./chain/node.ts";
import { CALM, ROOMY, closeAll, inTime, say } from "./chain/servers.ts";
import { USELESS, coin, money, pay, to, two } from "./chain/story.ts";

afterEach(closeAll);

type Json = any;
const limits = CALM;

/** A group with three cells that are old enough, a payment that spends the first, and one that spends it too. */
function story() {
  const start = money([200, 210, 220]);
  const chain = new Chain().land(start).mine(24);
  const payment = pay([coin(start, 0)], 100);
  const rival = pay([coin(start, 1), coin(start, 0)], 300);
  return { start, chain, payment, rival, id: transactionHash(payment), by: transactionHash(rival) };
}
const what = ({ nodes, ...now }: Look): Now => now;
const views = ({ nodes }: Look) => nodes.map((said) => (said.ok ? said.state : said.trouble));
const at = (chain: Chain, number: number) => ({ number: BigInt(number), hash: chain.blocks[number]!.hash });

test("a payment's way: not seen, waiting, landed, and settled when 24 blocks have come after its own", async () => {
  const { chain, payment } = story();
  const { nodes } = await two(chain);
  const now = async () => what(await look(payment, { nodes, limits }));
  assert.deepEqual(await now(), { state: "free" });
  chain.send(payment);
  assert.deepEqual(await now(), { state: "waiting" });
  chain.mine(2);
  assert.deepEqual(await now(), { state: "waiting" });
  chain.mine();
  const block = at(chain, 28);
  assert.deepEqual(await now(), { state: "landed", block, depth: 0n, settled: false });
  chain.mine(23);
  assert.deepEqual(await now(), { state: "landed", block, depth: 23n, settled: false });
  chain.mine();
  assert.deepEqual(await now(), { state: "landed", block, depth: 24n, settled: true });
});

test("a payment whose money another one spends: that one waits, then lands, and this one never can", async () => {
  const { chain, payment, rival, by } = story();
  const { nodes } = await two(chain);
  const now = async () => what(await look(payment, { nodes, limits }));
  chain.send(rival);
  assert.deepEqual(await now(), { state: "taken" });
  chain.mine(3);
  const block = at(chain, 28);
  assert.deepEqual(await now(), { state: "spent", by, block, depth: 0n, settled: false });
  chain.mine(24);
  assert.deepEqual(await now(), { state: "spent", by, block, depth: 24n, settled: true });
});

test("a block is undone: what had landed waits again, lands somewhere else, or never can", async () => {
  const { chain, payment, rival, by } = story();
  const { nodes } = await two(chain);
  const now = async () => what(await look(payment, { nodes, limits }));
  chain.land(payment);
  const block = at(chain, 26);
  assert.deepEqual(await now(), { state: "landed", block, depth: 0n, settled: false });
  chain.undo(25, [[], []]);
  assert.deepEqual(await now(), { state: "waiting" });
  chain.mine(3);
  assert.deepEqual(await now(), { state: "landed", block: at(chain, 30), depth: 0n, settled: false });
  chain.undo(25, [[rival], [], [], [], [], []]);
  assert.deepEqual(await now(), { state: "spent", by, block: at(chain, 26), depth: 5n, settled: false });
  chain.undo(25, [[payment], [], [], [], [], [], []]);
  assert.deepEqual(await now(), { state: "landed", block: at(chain, 26), depth: 6n, settled: false });
  assert.notEqual(chain.blocks[26]!.hash, block.hash, "the same number, and another block");
});

/** Everything that a node can say, for one story: two blocks with the number 7, and the chain's end at 40. */
const [A, B] = [{ number: 7n, hash: repeat("aa", 32) }, { number: 7n, hash: repeat("bb", 32) }];
const [X, Y] = [repeat("01", 32), repeat("02", 32)];
const WORDS = {
  landedA: { state: "landed", block: A, tip: 40n },
  landedB: { state: "landed", block: B, tip: 40n },
  waiting: { state: "waiting" },
  free: { state: "free" },
  taken: { state: "taken" },
  spentXA: { state: "spent", by: X, block: A, tip: 40n },
  spentXB: { state: "spent", by: X, block: B, tip: 40n },
  spentYA: { state: "spent", by: Y, block: A, tip: 40n },
  gone: { state: "gone" },
} as const satisfies Record<string, View>;
type Word = keyof typeof WORDS | "silent";

test("what follows from every pair of things that two nodes can say", () => {
  const words = [...Object.keys(WORDS), "silent"] as Word[];
  // One line and one column for each word: l landed, w waiting, f free, t taken, s spent, g gone, d disagree, n no answer.
  const TABLE: Record<Word, string> = {
    landedA: "ldwdddddd" + "n",
    landedB: "dlwdddddd" + "n",
    waiting: "wwwwtdddd" + "w",
    free: "ddwftdddd" + "n",
    taken: "ddtttdddd" + "t",
    spentXA: "dddddsggg" + "n",
    spentXB: "dddddgsgg" + "n",
    spentYA: "dddddggsg" + "n",
    gone: "dddddgggg" + "n",
    silent: "nnwntnnnn" + "n",
  };
  const said = (word: Word): Said<View> =>
    word === "silent" ? { ok: false, node: "", trouble: "too-slow" } : { ok: true, node: "", ...WORDS[word] };
  for (const [i, one] of words.entries()) {
    for (const [j, other] of words.entries()) {
      const { state } = judge([said(one), said(other)]);
      assert.equal(state[0], TABLE[one][j], `${one} and ${other}: ${state}`);
      assert.equal(TABLE[one][j], TABLE[other][i], "the order of the nodes doesn't count");
    }
  }
});

test("a node that lies can't make a block look deeper than it is", () => {
  const say = (view: View): Said<View> => ({ ok: true, node: "", ...view });
  const honest = { block: { number: 100n, hash: A.hash }, tip: 101n };
  for (const word of [{ state: "landed" }, { state: "spent", by: X }] as const) {
    const depthWith = (lie: object) => {
      const pair: Both<View> = [say({ ...word, ...honest }), say({ ...word, ...honest, ...lie })];
      return [judge(pair), judge([pair[1], pair[0]])].map((now) => ("depth" in now ? now.depth : now.state));
    };
    assert.deepEqual(depthWith({}), [1n, 1n]);
    assert.deepEqual(depthWith({ tip: 1_000_000n }), [1n, 1n], "a longer chain than the honest node's");
    const lower = word.state === "landed" ? "disagree" : "gone";
    assert.deepEqual(depthWith({ block: { ...honest.block, number: 1n } }), [lower, lower], "the same block, further down");
  }
});

/** A node that says of the payment, whenever it's asked where that is, that it's in the newest block. */
const landedAlone = (node: MockNode, id: Hex) =>
  void (node.lie = to("get_transaction", (result, { params }) => {
    const block = at(node.eyes.chain, node.eyes.chain.height);
    const tx_status = { block_hash: block.hash, block_number: `0x${block.number.toString(16)}`, status: "committed" };
    return params[0] === id ? { ...result, tx_status: { ...result.tx_status, ...tx_status } } : result;
  }));

test("one node alone can't make a payment landed", async () => {
  const { chain, payment, id } = story();
  const { one, other, nodes } = await two(chain);
  const now = async () => {
    const seen = await look(payment, { nodes, limits });
    return [seen.state, ...views(seen)];
  };
  landedAlone(one, id);
  assert.deepEqual(await now(), ["disagree", "landed", "free"]);
  chain.send(payment);
  assert.deepEqual(await now(), ["waiting", "landed", "waiting"]);
  other.how = (socket) => void socket.destroy();
  assert.deepEqual(await now(), ["no-answer", "landed", "unreachable"]);
});

test("one node alone can't end a payment, even with a history of its own", async () => {
  const { chain, payment, rival } = story();
  const invented = chain.copy().land(rival).mine(100);
  const { other, nodes } = await two(invented, chain);
  const now = async () => {
    const seen = await look(payment, { nodes, limits });
    return [seen.state, ...views(seen)];
  };
  assert.deepEqual(await now(), ["disagree", "spent", "free"]);
  chain.send(payment);
  assert.deepEqual(await now(), ["disagree", "spent", "waiting"]);
  chain.land(payment);
  assert.deepEqual(await now(), ["disagree", "spent", "landed"]);
  other.how = (socket) => void socket.destroy();
  assert.deepEqual(await now(), ["no-answer", "spent", "unreachable"]);
});

test("two histories in which the same happened in two blocks: nothing is certain yet", async () => {
  const { chain, payment, rival } = story();
  const other = chain.copy();
  const { nodes } = await two(chain, other);
  chain.land(payment).mine(30);
  other.land(payment).mine(30);
  assert.deepEqual(what(await look(payment, { nodes, limits })), { state: "disagree" });
  chain.undo(25, [[rival], ...Array(40).fill([])]);
  other.undo(25, [[rival], ...Array(40).fill([])]);
  assert.deepEqual(what(await look(payment, { nodes, limits })), { state: "gone" });
});

test("who spent a cell isn't believed: it's read from that transaction, whose hash Ringi works out", async () => {
  const { start, chain, payment, rival, by } = story();
  const stranger = pay([coin(start, 2)], 100);
  chain.land(rival).land(stranger).mine(30);
  const { one, other, nodes } = await two(chain);
  // Both tell the same lie, so nothing but Ringi's own check can notice it.
  const now = async (lie: MockNode["lie"]) => {
    one.lie = other.lie = lie;
    const seen = await look(payment, { nodes, limits });
    return [seen.state, ...views(seen)];
  };
  assert.deepEqual(await now((_, answer) => answer), ["spent", "spent", "spent"]);
  const wrong = transactionHash(stranger);
  const named = to("get_transactions", (page) => ({
    ...page,
    objects: page.objects.map((each: Json) => ({ ...each, tx_hash: each.tx_hash === by ? wrong : each.tx_hash })),
  }));
  assert.deepEqual(await now(named), ["gone", "gone", "gone"], "a transaction that spent something else");
  const swapped = to("get_transaction", (result, { params }) =>
    params[0] === by && result.transaction !== null
      ? { ...result, transaction: { ...result.transaction, inputs: payment.inputs, outputs: [] } }
      : result);
  assert.deepEqual(await now(swapped), ["no-answer", "nonsense", "nonsense"], "contents that aren't the transaction's");
  const hidden = to("get_transactions", () => ({ objects: [], last_cursor: "0x" }));
  const before = one.came.length;
  assert.deepEqual(await now(hidden), ["gone", "gone", "gone"], "no word on who it was");
  assert.equal(one.came.length - before, 4, "the payment, its cell, who made that, and one page of the list");
  const undone = to("get_transaction", (result, { params }) =>
    params[0] === by ? { ...result, tx_status: { ...result.tx_status, status: "unknown" } } : result);
  assert.deepEqual(await now(undone), ["no-answer", "unsettled", "unsettled"], "it's in the list, and in no block");
});

test("a payment that has landed is never ended by itself", async () => {
  const { chain, payment, id } = story();
  chain.land(payment).mine(30);
  const { one, other, nodes } = await two(chain);
  // Names behind which several machines answer: some don't know the payment, and all of them know that its money is spent.
  const forgets = (isForgotten: (nth: number) => boolean) => {
    let asked = 0;
    return to("get_transaction", (result, { params }) =>
      params[0] === id && params[1] === "0x1" && isForgotten(++asked)
        ? { ...result, tx_status: { ...result.tx_status, status: "unknown", block_hash: null, block_number: null } }
        : result);
  };
  const now = async (isForgotten: (nth: number) => boolean) => {
    [one.lie, other.lie] = [forgets(isForgotten), forgets(isForgotten)];
    const seen = await look(payment, { nodes, limits });
    return [seen.state, ...views(seen)];
  };
  assert.deepEqual(await now(() => true), ["no-answer", "unsettled", "unsettled"]);
  // The third question about it would be who spent the money, and in which block: the payment itself, in this one.
  assert.deepEqual(await now((nth) => nth < 3), ["landed", "landed", "landed"]);
});

test("the lists follow the chain: until they name who spent the money, it's only gone", async () => {
  const { chain, payment, rival } = story();
  chain.land(rival);
  const { one, other, nodes } = await two(chain);
  const now = async () => {
    const seen = await look(payment, { nodes, limits });
    return [seen.state, ...views(seen)];
  };
  one.eyes.listBehind = other.eyes.listBehind = 1;
  assert.deepEqual(await now(), ["gone", "gone", "gone"]);
  one.eyes.listBehind = 0;
  assert.deepEqual(await now(), ["gone", "spent", "gone"]);
  other.eyes.listBehind = 0;
  assert.deepEqual(await now(), ["spent", "spent", "spent"]);
  other.eyes.behind = 1;
  assert.deepEqual(await now(), ["disagree", "spent", "taken"], "a whole chain that's behind");
});

test("a payment that comes in during the look isn't taken for its own rival", async () => {
  const { chain, payment, id } = story();
  const { one, nodes } = await two(chain, chain.copy());
  let asked = 0;
  one.lie = (call, answer) => {
    // The first question has been answered: "unknown". Then the payment arrives, and its cell is taken by it.
    if (call.method === "get_transaction" && ++asked === 1) chain.send(payment);
    return answer;
  };
  const seen = await look(payment, { nodes, limits });
  assert.deepEqual([seen.state, ...views(seen)], ["waiting", "waiting", "free"]);
  assert.equal(asked, 3, `${id} is looked for again`);
});

test("a block that comes during the look: Ringi looks again, and gives up when one comes every time", async () => {
  const { chain, payment } = story();
  chain.land(payment);
  const { one, nodes } = await two(chain, chain.copy());
  let tips = 0;
  let blocks = 1;
  one.lie = (call, answer) => {
    // The block comes between the first question for the newest one and the second.
    if (call.method === "get_tip_header" && ++tips % 2 === 1 && blocks-- > 0) chain.mine();
    return answer;
  };
  const seen = await look(payment, { nodes, limits });
  assert.deepEqual([seen.state, ...views(seen), one.came.length], ["landed", "landed", "landed", 2]);
  blocks = Infinity;
  assert.deepEqual(views(await look(payment, { nodes, limits })), ["unsettled", "landed"]);
  assert.equal(one.came.length, 2 + limits.starts);
});

test("a payment with hundreds of cells is looked at in parts", async () => {
  const start = money(Array.from({ length: 250 }, () => 100));
  const coins = start.outputs.map((_, i) => coin(start, i));
  const chain = new Chain().land(start).mine(24);
  const payment = pay(coins, 100);
  const { one, nodes } = await two(chain);
  const now = async () => what(await look(payment, { nodes, limits: ROOMY }));
  assert.deepEqual(await now(), { state: "free" });
  assert.ok(one.came.every(({ calls }) => calls.length <= 202));
  const rival = pay([coin(start, 249)], 50 - 39);
  chain.send(rival);
  assert.deepEqual(await now(), { state: "taken" });
  chain.mine(3);
  const block = at(chain, 28);
  assert.deepEqual(await now(), { state: "spent", by: transactionHash(rival), block, depth: 0n, settled: false });
});

test("a payment with many cells gets more time than one with a few", async () => {
  const start = money(Array.from({ length: 150 }, () => 100));
  const chain = new Chain().land(start).mine(24);
  const payment = pay(start.outputs.map((_, i) => coin(start, i)), 100);
  const { one, nodes } = await two(chain, chain.copy());
  await inTime(async (_, times) => {
    one.how = (socket, right) => void setTimeout(() => say(socket, right), times * 1000);
    const seen = await look(payment, { nodes, limits: { ...ROOMY, seconds: times * 10, secondsInAll: times * 1.05 } });
    assert.deepEqual(views(seen), ["free", "free"], "3 questions of a second each");
  });
});

test("whoever spent the money is found behind strangers' small cells, up to the limit", async () => {
  const { chain, payment, rival } = story();
  const { nodes } = await two(chain);
  chain.land(rival);
  for (let i = 0; i < 30; i++) chain.land(money([61]));
  assert.equal((await look(payment, { nodes, limits })).state, "spent");
  for (let i = 0; i < 10; i++) chain.land(money([61]));
  assert.equal((await look(payment, { nodes, limits })).state, "gone", `more than ${limits.entries} entries later`);
});

test("a node that names a hundred large transactions can't fill the memory", async () => {
  const { chain, payment, rival } = story();
  chain.land(rival);
  const { one, nodes } = await two(chain, chain.copy());
  // Nothing is wrong with them, except that they spend other money: 40 million characters in all.
  const large = (n: number): Transaction => ({
    ...pay([coin(money([200]), 0)], 100),
    inputs: [{ since: "0x0", previous_output: { tx_hash: repeat("dd", 32), index: `0x${n.toString(16)}` } }],
    outputs_data: ["0x", repeat("ab", 200_000)],
  });
  const made = new Map(Array.from({ length: 100 }, (_, n) => [transactionHash(large(n)), n]));
  let fetched = 0;
  one.lie = (call, answer) => {
    const objects = [...made.keys()].map((tx_hash) => ({ tx_hash, io_type: "input" }));
    if (call.method === "get_transactions") return { result: { last_cursor: "0x", objects } };
    const n = call.method === "get_transaction" ? made.get(call.params[0] as Hex) : undefined;
    if (n === undefined) return answer;
    fetched += 1;
    return { result: { ...answer.result, transaction: large(n) } };
  };
  const options = { nodes, limits: { ...ROOMY, secondsInAll: 120, page: 100, entries: 100 } };
  const thread = new Worker(new URL("chain/small-heap.ts", import.meta.url), {
    workerData: { payment, options },
    resourceLimits: { maxOldGenerationSizeMb: 32 },
  });
  const seen = await new Promise((resolve, reject) => {
    thread.on("message", resolve);
    thread.on("error", reject);
  });
  assert.deepEqual(seen, ["gone", "spent"]);
  assert.ok(fetched >= 100, "it read them all");
});

test("cells alone: whether a payment could spend them, and if not, who did", async () => {
  const { start, chain, rival, by } = story();
  const { nodes } = await two(chain);
  const cells = (...indexes: number[]) => indexes.map((i) => coin(start, i).out_point);
  const now = async (points: readonly OutPoint[]) => what(await lookAtCells(points, { nodes, limits }));
  assert.deepEqual(await now(cells(0, 1, 2)), { state: "free" });
  chain.send(rival);
  assert.deepEqual(await now(cells(2)), { state: "free" });
  assert.deepEqual(await now(cells(2, 0)), { state: "taken" });
  chain.mine(4);
  const block = at(chain, 28);
  assert.deepEqual(await now(cells(2, 0)), { state: "spent", by, block, depth: 1n, settled: false });
  assert.deepEqual(await now([{ tx_hash: repeat("ee", 32), index: "0x0" }]), { state: "gone" }, "there never was one");
  assert.deepEqual(await now([{ tx_hash: transactionHash(start), index: "0x9" }]), { state: "gone" });
});

test("answers about a payment or a cell that can't be are refused", async () => {
  const { start, chain, payment, rival, id } = story();
  const place = (change: object) => to("get_transaction", (result) => ({ ...result, tx_status: { ...result.tx_status, ...change } }));
  const [hash, high] = [repeat("aa", 32), "0xffff"];
  const impossible: Record<string, MockNode["lie"]> = {
    "a word that CKB doesn't have": place({ status: "confirmed" }),
    "landed in no block": place({ status: "committed" }),
    "landed in a block without a number": place({ status: "committed", block_hash: hash }),
    "landed in a block without a hash": place({ status: "committed", block_number: "0x1" }),
    "landed in a block that isn't there yet": place({ status: "committed", block_hash: hash, block_number: high }),
    "no status": to("get_transaction", () => ({ transaction: null })),
    "a cell in a state that CKB doesn't have": to("get_live_cell", () => ({ status: "fresh" })),
    "a cell without a state": to("get_live_cell", () => ({ cell: null })),
    "a newest block without a hash": to("get_tip_header", ({ number }) => ({ number })),
  };
  const { one, nodes } = await two(chain);
  for (const [name, lie] of Object.entries(impossible)) {
    one.lie = lie;
    assert.deepEqual(views(await look(payment, { nodes, limits })), ["nonsense", "free"], name);
  }
  chain.land(rival);
  const spender: Record<string, MockNode["lie"]> = {
    "a line that's neither in nor out": to("get_transactions", (page) => ({ ...page, objects: page.objects.map((each: Json) => ({ ...each, io_type: "both" })) })),
    "a line without a transaction": to("get_transactions", (page) => ({ ...page, objects: page.objects.map(() => ({ io_type: "input" })) })),
    "a longer page than Ringi asked for": to("get_transactions", (page) => ({ ...page, objects: [...page.objects, ...page.objects] })),
    "other contents for the transaction that made the cell": to("get_transaction", (result, { params }) =>
      params[0] === transactionHash(start) ? { ...result, transaction: { ...result.transaction, version: "0x1" } } : result),
  };
  for (const [name, lie] of Object.entries(spender)) {
    one.lie = lie;
    assert.deepEqual(views(await look(payment, { nodes, limits })), ["nonsense", "spent"], name);
  }
  assert.equal(id, transactionHash(payment));
});

for (const [name, { trouble, make }] of Object.entries(USELESS)) {
  test(`a look, while one node ${name}: in time, and it's as far as the other node's word goes`, async () => {
    await inTime(async (limits) => {
      const { chain, payment } = story();
      const { one, nodes } = await two(chain);
      make(one);
      const start = performance.now();
      chain.send(payment);
      let seen = await look(payment, { nodes, limits });
      assert.deepEqual([seen.state, ...views(seen)], ["waiting", trouble, "waiting"]);
      chain.mine(3);
      seen = await look(payment, { nodes, limits });
      assert.deepEqual([seen.state, ...views(seen)], ["no-answer", trouble, "landed"]);
      const seconds = (performance.now() - start) / 1000;
      assert.ok(seconds < 3.5 * limits.seconds, `two looks took ${seconds} seconds`);
    });
  });
}

test("a watch ends when the payment has settled, and not before", async () => {
  const { chain, payment } = story();
  const { nodes } = await two(chain);
  const words: string[] = [];
  let looks = 0;
  for await (const now of watch(payment, { nodes, limits, pause: 0 })) {
    const word = "depth" in now ? `${now.state} ${now.depth}` : now.state;
    if (words.at(-1) !== word) words.push(word);
    if (++looks === 2) chain.send(payment);
    if (looks === 5) chain.land(payment).mine(1);
    if (looks === 7) chain.undo(25, [[], [], []]);
    if (looks === 9) chain.mine(3).mine(23);
    if (looks === 11) chain.mine();
    assert.ok(looks < 20);
  }
  assert.deepEqual(words, ["free", "waiting", "landed 1", "waiting", "landed 23", "landed 24"]);
});

test("a watch waits longer while nobody answers, and stops when it's told to", async () => {
  const { chain, payment } = story();
  const { one, other, nodes } = await two(chain);
  one.how = other.how = (socket) => void socket.destroy();
  await inTime(async (_, times) => {
    const looks: number[] = [];
    const stop = new AbortController();
    for await (const { state } of watch(payment, { nodes, limits, pause: times * 0.02, signal: stop.signal })) {
      assert.equal(state, "no-answer");
      looks.push(performance.now());
      if (looks.length === 6) setTimeout(() => stop.abort(), 50);
    }
    const end = performance.now() - looks.at(-1)!;
    const gaps = looks.slice(1).map((look, i) => Math.round(look - looks[i]!));
    const pauses = [40, 80, 160, 320, 320].map((pause) => times * pause);
    assert.ok(gaps.every((gap, i) => gap >= pauses[i]! - 5 && gap < pauses[i]! + times * 300), `pauses: ${gaps}`);
    assert.ok(end < times * 320, `it stopped after ${end} ms, in the middle of a pause of ${times * 320}`);
  });

  one.how = other.how = () => {};
  const soon = new AbortController();
  setTimeout(() => soon.abort(), 50);
  const start = performance.now();
  for await (const now of watch(payment, { nodes, limits, signal: soon.signal })) assert.fail(now.state);
  assert.ok(performance.now() - start < limits.seconds * 1000, "in the middle of a look");
  for await (const now of watch(payment, { nodes, limits, signal: soon.signal })) assert.fail(now.state);
});
