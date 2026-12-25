// What has happened at an address, as two nodes tell it: the whole of it, from one moment, proved as far as it can be,
// and the second time only what's new. `right` in `chain/life.ts` says what they have to say.

import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import type { Both, Trouble } from "../src/chain/nodes.ts";
import { LIMITS } from "../src/chain/nodes.ts";
import { historyAt, type History } from "../src/chain/past.ts";
import { headerHash } from "../src/engine/hash.ts";
import type { CellOutput, Hex, Transaction } from "../src/engine/sheet.ts";
import { UNKNOWN_LOCK, repeat, singleKey } from "./build.ts";
import { TOKEN, historyIn, right } from "./chain/life.ts";
import { Chain, hex, idOf, type MockNode } from "./chain/node.ts";
import { CALM, closeAll, inTime, say, type Call } from "./chain/servers.ts";
import { GROUP, USELESS, coin, money, pay, to, two } from "./chain/story.ts";

afterEach(closeAll);

type Json = any;
const limits = CALM;
const troubles = (said: Both<History>) => said.map((each) => (each.ok ? "" : each.trouble));

/** What Ringi asked a node since the last time. */
function asked(node: MockNode): Call[][] {
  return node.came.splice(0).map(({ calls }) => calls.slice(1));
}
const methods = (requests: Call[][]) => requests.map((calls) => calls.map(({ method }) => method));
const LIST = ["get_indexer_tip", "get_transactions", "get_block_hash", "get_indexer_tip"];
const QUICK = [LIST];

/** How many requests a first look at this chain takes. */
async function requestsFor(chain: Chain): Promise<number> {
  const { one, nodes } = await two(chain);
  assert.deepEqual(troubles(await historyAt(GROUP, undefined, { nodes, limits })), ["", ""]);
  return one.came.length;
}

/** Something happens each time as soon as a node's answer is out. */
function whenever(node: MockNode, happens: (nth: number) => unknown): void {
  let nth = 0;
  node.how = (socket, answer) => {
    say(socket, answer);
    happens(++nth);
  };
}

/** The same payment with other outputs. */
const giving = (payment: Transaction, ...outputs: CellOutput[]): Transaction => ({
  ...{ ...payment, outputs },
  outputs_data: outputs.map((): Hex => "0x"),
});

/**
 * A group's life: money comes in, plain, with a token and with data, and four payments go out. The first gives change
 * back. The second takes the token and the first one's change, in the block where that came. The third spends what has
 * data, and gives nothing back. The last is in the newest block.
 */
function life() {
  const [plain, token, data] = [money([200, 210]), money([300], GROUP, TOKEN), money([400], GROUP, {}, "0x1234")];
  const strangers = [money([500], UNKNOWN_LOCK), money([600], { ...GROUP, args: `${GROUP.args}00` })];
  const first = pay([coin(plain, 0)], 100);
  const second = pay([coin(first, 1), coin(token, 0)], 50);
  const third = giving(pay([coin(data, 0)], 100), { capacity: hex(39_900_000_000), lock: singleKey(3), type: null });
  const last = pay([coin(second, 1), coin(plain, 1)], 70);
  const chain = new Chain().land(strangers[0]!, plain).mine().land(token, strangers[1]!, data).mine(3);
  chain.land(first, second).mine().land(pay([coin(strangers[0]!, 0)], 10), third).mine(24).land(money([220])).land(last);
  return { chain, plain, token, data, first, second, third, last, strangers };
}

test("both nodes tell all of it: the cells that are there, and every payment, oldest first, with its block and time", async () => {
  const { chain, first, second, third, last } = life();
  const { one, other, nodes } = await two(chain);
  const said = await historyAt(GROUP, undefined, { nodes, limits });
  const wanted = right(chain);
  assert.deepEqual(said.map(historyIn), [wanted, wanted]);
  assert.deepEqual(said.map(({ node }) => node), nodes);
  const { tip, cells, there, past } = historyIn(said[0]);
  assert.deepEqual(past.map(({ hash }) => hash), [first, second, third, last].map(idOf));
  assert.deepEqual([tip, cells.length, there.length, past.at(-1)!.block.number], [35n, 2, 2, 35n]);
  const { witnesses, ...transaction } = second;
  const { hash, header } = chain.blocks[7]!;
  assert.deepEqual(past[1], { hash: idOf(second), transaction, block: { number: 7n, hash, time: Number(header.timestamp) }, place: 2 });
  assert.equal(new Date(past[1]!.block.time).toISOString().slice(0, 16), "2026-12-01T00:00");
  assert.ok([said[0], past, past[1], past[1]!.block, past[1]!.transaction, there, cells].slice(1).every(Object.isFrozen));

  // 8 transactions touch the address: 2 pages of 4, and one with nothing on it. Then the cells, the 4 payments, and 3
  // headers with 2 earlier transactions: the second payment and the last are proved by what they spend of the others.
  const payments = [...Array(4).fill("get_transaction"), "get_block_hash"];
  const proofs = [...Array(3).fill("get_header"), ...Array(2).fill("get_transaction"), "get_block_hash"];
  const wantedMethods = [LIST, LIST, LIST, ["get_indexer_tip", "get_cells", "get_transactions", "get_block_hash"], payments, proofs];
  assert.deepEqual([methods(asked(one)), methods(asked(other))], [wantedMethods, wantedMethods]);

  for (const lock of [UNKNOWN_LOCK, singleKey(3), singleKey(9), { ...GROUP, args: "0x" as const }]) {
    const others = await historyAt(lock, undefined, { nodes, limits });
    assert.deepEqual(others.map(historyIn), [right(chain, 35, lock), right(chain, 35, lock)]);
  }
});

test("the second look asks for what's new only, and nothing whole twice", async () => {
  const { chain, last } = life();
  const { one, other, nodes } = await two(chain);
  const options = { nodes, limits: { ...limits, page: 20, looks: 100 } };
  let said = await historyAt(GROUP, undefined, options);
  const whole = new Map<string, number>();
  const count = (requests: Call[][]) => {
    for (const { method, params } of requests.flat()) {
      if (method === "get_header" || (method === "get_transaction" && params[1] !== "0x1")) {
        whole.set(`${params[0]}`, (whole.get(`${params[0]}`) ?? 0) + 1);
      }
    }
    return methods(requests);
  };
  count(asked(one));
  const look = async () => {
    said = await historyAt(GROUP, said, options);
    assert.deepEqual(said.map(historyIn), [right(chain), right(chain)]);
    return count(asked(one));
  };
  assert.deepEqual(await look(), QUICK, "nothing new, not even a block");
  chain.mine(30).land(money([500], UNKNOWN_LOCK));
  assert.deepEqual(await look(), QUICK, "31 blocks, and nothing in them is about this address");
  const CELLS = ["get_indexer_tip", "get_cells", "get_transactions", "get_block_hash"];
  const deposit = money([230]);
  chain.land(deposit);
  assert.deepEqual(await look(), [...QUICK, CELLS], "money came in");
  const [next, after] = [pay([coin(last, 1)], 20), pay([coin(deposit, 0)], 30)];
  chain.land(next);
  const [PAYMENT, PROOF] = [["get_transaction", "get_block_hash"], ["get_header", "get_block_hash"]];
  assert.deepEqual(await look(), [...QUICK, CELLS, PAYMENT, PROOF], "a payment, from the change of an earlier one");
  chain.mine(2).land(after, money([240]));
  assert.deepEqual(await look(), [...QUICK, CELLS, PAYMENT, ["get_header", "get_transaction", "get_block_hash"]], "a payment from new money");
  // Both in one block: its header comes once.
  chain.land(pay([coin(next, 1)], 20), pay([coin(after, 1)], 20));
  assert.deepEqual(await look(), [...QUICK, CELLS, ["get_transaction", ...PAYMENT], PROOF]);
  for (let i = 0; i < 50; i++) assert.deepEqual(await look(), QUICK);
  assert.ok([...whole.values()].every((times) => times === 1), `asked for more than once: ${[...whole.values()]}`);
  assert.ok(other.came.length > 0);
});

/** What the first of two nodes says when it does this. The second one is honest, and has to be heard. */
async function saidBy(chain: Chain, make: (node: MockNode) => void, earlier?: Both<History>): Promise<Trouble | History> {
  const { one, nodes } = await two(chain);
  make(one);
  const said = await historyAt(GROUP, earlier, { nodes, limits: { ...limits, page: 20 } });
  assert.deepEqual(historyIn(said[1]), right(chain));
  return said[0].ok ? historyIn(said[0]) : said[0].trouble;
}

test("blocks that are undone between two looks: at every depth, the second look is right", async () => {
  // The payment lies at height 30, and 24 blocks are on top of it: it's the one to go on from.
  for (const depth of [1, 2, 23, 24, 25, 26, 40]) {
    for (const what of ["comes back later", "comes back at the same height", "is gone", "is another one"] as const) {
      const [start, more] = [money([200, 210]), money([220])];
      const [old, payment] = [pay([coin(start, 0)], 100), pay([coin(start, 1)], 50)];
      const chain = new Chain().land(start).mine(12).land(old).mine(15).land(payment).mine(23).land(more);
      assert.equal(chain.height, 54);
      const { one, nodes } = await two(chain, chain.copy());
      const said = await historyAt(GROUP, undefined, { nodes, limits });
      assert.deepEqual(said.map(historyIn), [right(chain), right(chain)]);
      asked(one);
      const blocks: Transaction[][] = Array.from({ length: depth + 1 }, () => []);
      const undone = 54 - depth < 30;
      const at = 30 - (54 - depth) - 1;
      if (undone && what === "comes back later") blocks[at + 1]!.push(payment);
      if (undone && what === "comes back at the same height") blocks[at]!.push(money([500], UNKNOWN_LOCK), payment);
      if (undone && what === "is another one") blocks[at]!.push(pay([coin(start, 1)], 51));
      chain.undo(54 - depth, blocks);
      const again = await historyAt(GROUP, said, { nodes, limits });
      const where = `${depth} blocks undone, and the payment ${what}`;
      assert.deepEqual(historyIn(again[0]), right(chain), where);
      assert.equal(historyIn(again[1]).past.length, 2, where);
      const requests = asked(one);
      const from = requests.slice(0, 3).map(([, list]) => (list?.params[0] as Json).filter?.block_range?.[0]);
      // The first question is about the newest block of the first look. That one is gone now.
      assert.deepEqual(from.slice(0, 2), ["0x37", "0x1f"], where);
      const isWhole = (call: Call) => call.method === "get_transaction" && call.params[1] === "0x2";
      if (undone) assert.equal(from[2], "0x0", where);
      assert.equal(requests.flat().filter(isWhole).length, undone && what === "is another one" ? 1 : 0, where);
    }
  }
});

test("a payment in the very block that's the newest, and one that lands while Ringi asks", async () => {
  for (const nth of [0, 1, 2, 3, 4, 5]) {
    const [start, more] = [money([200, 210]), money([220])];
    const chain = new Chain().land(start).mine().land(pay([coin(start, 0)], 100));
    const { one, nodes } = await two(chain, chain.copy());
    const before = right(chain);
    const payment = pay([coin(start, 1), coin(more, 0)], 60);
    whenever(one, (request) => request === nth && chain.land(more, payment));
    const [first] = await historyAt(GROUP, undefined, { nodes, limits: { ...limits, page: 20 } });
    // After the cells have come, what lands later is for the next look.
    assert.deepEqual(historyIn(first), nth === 1 ? right(chain) : before, `after request ${nth}`);
    assert.equal(one.came.length, nth === 1 ? 2 + 4 : 4, `after request ${nth}`);
  }
});

test("a look during which something changes is started again, and given up when it never ends", async () => {
  const start = () => {
    const from = money([200, 210, 220, 230, 240]);
    const chain = new Chain().land(from).mine(3);
    for (let i = 0; i < 4; i++) chain.land(pay([coin(from, i)], 100));
    return chain.mine(3);
  };
  const happens: Record<string, (chain: Chain, one: MockNode) => void> = {
    "the last block is undone": (chain) => chain.undo(chain.height - 1, [[], []]),
    "blocks with payments are undone, and they come back": (chain) =>
      chain.undo(chain.height - 5, [[], [], ...chain.blocks.slice(-5).map(({ txs }) => txs)]),
    "blocks with payments are undone, and the chain is shorter": (chain) => chain.undo(chain.height - 5, [[], []]),
    "another machine answers, and its chain is behind": (_, one) => void (one.eyes.behind += 1),
  };
  for (const [what, happen] of Object.entries(happens)) {
    // 5 transactions, so 2 pages. Then 2 pages of cells, the payments, and what proves them.
    for (const nth of [1, 2, 3, 4, 5]) {
      const chain = start();
      const { one, nodes } = await two(chain, chain.copy());
      whenever(one, (request) => request === nth && happen(chain, one));
      const [first, second] = await historyAt(GROUP, undefined, { nodes, limits });
      assert.deepEqual(historyIn(first), right(chain, chain.height - one.eyes.behind), `${what}, after request ${nth}`);
      assert.equal(historyIn(second).past.length, 4);
      // At the next question it shows, and then it's all over again.
      assert.equal(one.came.length, nth + 1 + (await requestsFor(chain)), `${what}, after request ${nth}`);
    }
    const chain = start().mine(20);
    const { one, nodes } = await two(chain, chain.copy());
    whenever(one, () => happen(chain, one));
    const [first, second] = await historyAt(GROUP, undefined, { nodes, limits });
    assert.equal(first.ok ? "" : first.trouble, "unsettled", `${what}, again and again`);
    assert.equal(historyIn(second).past.length, 4);
    assert.equal(one.came.length, 2 * limits.starts);
  }
});

/** Money comes in twice, and three payments go out. The second takes what the first gave back, in a later block. */
function story() {
  const [start, more] = [money([200, 210]), money([220])];
  const first = pay([coin(start, 0)], 100);
  const second = pay([coin(first, 1), coin(more, 0)], 50);
  const third = pay([coin(start, 1)], 70);
  const [theirs, other] = [money([500], UNKNOWN_LOCK), money([600], UNKNOWN_LOCK)];
  const foreign = pay([coin(theirs, 0)], 100);
  // Whoever got the first payment spends it, together with other money of theirs.
  const next = pay([coin(other, 0), coin(first, 0)], 200);
  const chain = new Chain().land(start).land(more, theirs, other).mine().land(first).land(foreign, next).land(second, third).mine(5);
  return { chain, start, more, first, second, third, theirs, other, foreign, next };
}
type Story = ReturnType<typeof story>;

/** Changes the lines of the list of transactions, all of them on one page. */
const lines = (edit: (lines: Json[], story: Story) => Json[]) => (node: MockNode, story: Story) => {
  node.lie = (call, answer) => {
    if ((call.params[0] as Json)?.group_by_transaction !== true) return answer;
    return { result: { ...answer.result, objects: edit(structuredClone(answer.result.objects), story) } };
  };
};
/** Changes one line only. */
const line = (which: "start" | "more" | "first" | "second" | "third", edit: (line: Json, story: Story) => Json) =>
  lines((all, story) => all.map((each) => (each.tx_hash === idOf(story[which]) ? edit(each, story) : each)));
/** Changes what the node says of one transaction, when it's asked for that alone. */
const about = (which: keyof Omit<Story, "chain">, edit: (answer: Json, story: Story) => Json) => (node: MockNode, story: Story) =>
  void (node.lie = to("get_transaction", (answer, { params }) =>
    params[0] === idOf(story[which]) ? edit(structuredClone(answer), story) : answer));
const header = (edit: (header: Json) => Json) => (node: MockNode) => void (node.lie = to("get_header", (it) => edit({ ...it })));
/** Several lies at once. */
const all = (...lies: ((node: MockNode, story: Story) => void)[]) => (node: MockNode, story: Story) => {
  const each = lies.map((lie) => (lie(node, story), node.lie));
  node.lie = (call, answer) => each.reduce((so, lie) => lie(call, so), answer);
};
const placeIn = (block: number, place: number, story: Story) => (answer: Json) => ({
  ...answer,
  tx_status: { ...answer.tx_status, block_number: hex(block), tx_index: hex(place), block_hash: story.chain.blocks[block]!.hash },
});

const IMPOSSIBLE: Record<string, readonly [Trouble, (node: MockNode, story: Story) => void]> = {
  "a payment is missing that a later one builds on": ["nonsense", lines(([a, b, , ...rest]) => [a, b, ...rest])],
  "money is missing that a payment spends": ["nonsense", lines(([a, , ...rest]) => [a, ...rest])],
  "a line twice in a row": ["nonsense", lines(([a, ...rest]) => [a, a, ...rest])],
  "money that came in twice": ["nonsense", lines((all) => [...all, { ...all[1], block_number: "0x8" }])],
  "a payment twice": [
    "nonsense",
    (node, story) => {
      lines((all) => [...all, { ...all[2], block_number: "0x8" }])(node, story);
      const [listed, seen] = [node.lie, new Set<unknown>()];
      node.lie = (call, answer) => {
        // The second time that it's asked for this one, in the same request, it says the other block.
        if (call.method !== "get_transaction" || call.params[0] !== idOf(story.first)) return listed(call, answer);
        const isAgain = seen.size > 0;
        seen.add(call.id);
        return isAgain ? { result: placeIn(8, 1, story)(answer.result) } : answer;
      };
    },
  ],
  "newest first": ["nonsense", lines((all) => all.reverse())],
  "a payment before the one that it builds on": [
    "nonsense",
    (node, story) =>
      all(
        lines((list) => list.map((each) => (each.tx_hash === idOf(story.first) ? { ...each, block_number: "0x7", tx_index: "0x1" } : each))
          .sort((a, b) => Number(a.block_number) - Number(b.block_number))),
        about("first", placeIn(7, 1, story)),
      )(node, story),
  ],
  "a payment in another block than the node's own chain has it": ["unsettled", line("first", (it) => ({ ...it, block_number: "0x5" }))],
  "a payment at another place in its block": ["unsettled", line("first", (it) => ({ ...it, tx_index: "0x2" }))],
  "a payment that isn't in a block": ["unsettled", about("first", (it) => ({ ...it, tx_status: { ...it.tx_status, status: "pending" } }))],
  "a payment that it doesn't know": ["unsettled", about("first", (it) => ({ ...it, tx_status: { ...it.tx_status, status: "unknown" } }))],
  "another block's hash": [
    "nonsense",
    about("first", (it, { chain }) => ({ ...it, tx_status: { ...it.tx_status, block_hash: chain.blocks[5]!.hash } })),
  ],
  "a block that nobody has": ["unsettled", about("first", (it) => ({ ...it, tx_status: { ...it.tx_status, block_hash: repeat("12", 32) } }))],
  "no block's hash": ["nonsense", about("first", (it) => ({ ...it, tx_status: { ...it.tx_status, block_hash: null } }))],
  "a payment whose content it doesn't have": ["nonsense", about("first", (it) => ({ ...it, transaction: null }))],
  "a payment with another amount": [
    "nonsense",
    about("first", (it) => (void (it.transaction.outputs[0].capacity = "0x1"), it)),
  ],
  "somebody else's payment": [
    "nonsense",
    lines((all, { foreign }) => [...all.slice(0, 3), { ...all[2], tx_hash: idOf(foreign), block_number: "0x5" }, ...all.slice(3)]),
  ],
  "somebody else's payment, with the money that it spends": [
    "nonsense",
    lines((all, { foreign, theirs }) => [
      ...all.slice(0, 2),
      { ...all[1], tx_hash: idOf(theirs), tx_index: "0x2" },
      all[2],
      { ...all[2], tx_hash: idOf(foreign), block_number: "0x5" },
      ...all.slice(3),
    ]),
  ],
  "the next payment of whoever was paid, on a node that doesn't have what would show whose money it was": [
    "nonsense",
    all(
      lines((list, { other, next }) => [
        ...list.slice(0, 2),
        { tx_hash: idOf(other), block_number: "0x2", tx_index: "0x3", cells: [["output", "0x0"]] },
        list[2],
        { tx_hash: idOf(next), block_number: "0x5", tx_index: "0x2", cells: [["input", "0x0"]] },
        ...list.slice(3),
      ]),
      about("other", (it) => ({ ...it, transaction: null })),
    ),
  ],
  "two payments at one place": [
    "nonsense",
    all(line("third", (it) => ({ ...it, tx_index: "0x1" })), about("third", (it, its) => placeIn(6, 1, its)(it))),
  ],
  "the list of another address": [
    "nonsense",
    (node) => {
      node.lie = (call, answer) => {
        const search = call.params[0] as Json;
        if (search?.group_by_transaction !== true) return answer;
        return node.eyes.answer({ ...call, params: [{ ...search, script: UNKNOWN_LOCK }, ...call.params.slice(1)] });
      };
    },
  ],
  "the lists of another address": [
    "nonsense",
    (node) => {
      node.lie = (call, answer) => {
        const search = call.params[0] as Json;
        if (search?.script === undefined) return answer;
        return node.eyes.answer({ ...call, params: [{ ...search, script: UNKNOWN_LOCK }, ...call.params.slice(1)] });
      };
    },
  ],
  "change that isn't named": ["nonsense", line("first", (it) => ({ ...it, cells: it.cells.slice(0, 1) }))],
  "the payee's cell called the group's": ["nonsense", line("first", (it) => ({ ...it, cells: [["output", "0x0"], ...it.cells] }))],
  "a cell that it spends isn't named": ["nonsense", line("second", (it) => ({ ...it, cells: it.cells.filter(([, at]: Json) => at !== "0x1") }))],
  "an input that it doesn't have": ["nonsense", line("first", (it) => ({ ...it, cells: [...it.cells, ["input", "0x5"]] }))],
  "an earlier transaction that it doesn't have": ["nonsense", about("start", (it) => ({ ...it, transaction: null }))],
  "an earlier transaction with another lock": [
    "nonsense",
    about("start", (it) => (void (it.transaction.outputs[0].lock = GROUP), void (it.transaction.version = "0x1"), it)),
  ],
  "a cell that its other list doesn't know": [
    "nonsense",
    (node) =>
      void (node.lie = to("get_cells", (page) => ({
        ...page,
        objects: [...page.objects, { ...page.objects[0], block_number: "0x9", out_point: { tx_hash: repeat("09", 32), index: "0x0" } }],
      }))),
  ],
  "a line from a block that isn't there yet": ["unsettled", lines((all) => [...all, { ...all[1], tx_hash: repeat("01", 32), block_number: "0x63" }])],
  "more lines than Ringi asked for": [
    "nonsense",
    lines((all) => [...all, ...Array.from({ length: 30 }, (_, i) => ({ ...all[1], tx_hash: repeat(`${10 + i}`, 32), block_number: "0x8", tx_index: hex(i + 1) }))]),
  ],
  "a time that was changed": ["nonsense", header((it) => ({ ...it, timestamp: hex(Number(it.timestamp) + 60_000) }))],
  "no header": ["unsettled", header(() => null)],
  "a header with a field less": ["nonsense", header(({ dao, ...rest }) => rest)],
  "a header without a time": ["nonsense", header((it) => ({ ...it, timestamp: null }))],
  "cells that are text": ["nonsense", line("first", (it) => ({ ...it, cells: "input" }))],
  "a cell with three parts": ["nonsense", line("first", (it) => ({ ...it, cells: [["input", "0x0", "0x0"], ...it.cells.slice(1)] }))],
  "a cell that's neither in nor out": ["nonsense", line("more", (it) => ({ ...it, cells: [["both", "0x0"]] }))],
  "a position that's a number": ["nonsense", line("more", (it) => ({ ...it, cells: [["output", 0]] }))],
  "a line without a hash": ["nonsense", line("more", ({ tx_hash, ...it }) => it)],
  "a line without a place": ["nonsense", line("more", ({ tx_index, ...it }) => it)],
  "no list": ["nonsense", (node) => void (node.lie = to("get_transactions", () => ({ last_cursor: "0x" })))],
};

for (const [what, [trouble, make]] of Object.entries(IMPOSSIBLE)) {
  test(`what can't be isn't believed, and the other node is heard all the same: ${what}`, async () => {
    const its = story();
    const { one, nodes } = await two(its.chain);
    make(one, its);
    const said = await historyAt(GROUP, undefined, { nodes, limits: { ...limits, page: 20 } });
    assert.deepEqual(troubles(said), [trouble, ""]);
    assert.deepEqual(historyIn(said[1]), right(its.chain));
  });
}

/** Makes the node name, for one payment, a block that it has made up. The hash fits, so the header alone can't show it. */
function inventBlock(node: MockNode, payment: Transaction, change: (header: Json) => Json): Hex {
  const { block } = node.eyes.chain.cells().seen.get(idOf(payment))!;
  const { hash: _, ...real } = (node.eyes.answer({ method: "get_header", params: [node.eyes.chain.blocks[block]!.hash] }) as Json).result;
  const made = { ...real, ...change(real) };
  const its = headerHash(made);
  const before = node.lie;
  node.lie = (call, answer) => {
    if (call.method === "get_transaction" && call.params[0] === idOf(payment)) {
      return { result: { ...answer.result, tx_status: { ...answer.result.tx_status, block_hash: its } } };
    }
    return call.method === "get_header" && call.params[0] === its ? { result: { ...made, hash: its } } : before(call, answer);
  };
  return its;
}

test("a block's time is taken only when it's a time", async () => {
  for (const [timestamp, trouble] of [["0x1eb208c2dc0000", ""], ["0x1eb208c2dc0001", "nonsense"], ["0xffffffffffffffff", "nonsense"]] as const) {
    const { chain, first } = story();
    const { one, nodes } = await two(chain);
    inventBlock(one, first, () => ({ timestamp }));
    const said = await historyAt(GROUP, undefined, { nodes, limits });
    assert.deepEqual(troubles(said), [trouble, ""], timestamp);
    if (said[0].ok) {
      assert.equal(new Date(said[0].past[0]!.block.time).getUTCFullYear(), 275760);
      assert.notEqual(said[0].past[0]!.block.hash, historyIn(said[1]).past[0]!.block.hash, "the two nodes don't name the same block");
    }
  }
});

test("payments of one height are in one block, and a block has the height that the list says", async () => {
  const { chain, second, third } = story();
  const { one, nodes } = await two(chain);
  const its = inventBlock(one, third, () => ({ nonce: "0x99" }));
  assert.deepEqual(troubles(await historyAt(GROUP, undefined, { nodes, limits })), ["nonsense", ""], "the second and the third share a block");
  const { one: other, nodes: these } = await two(chain);
  for (const payment of [second, third]) assert.equal(inventBlock(other, payment, () => ({ nonce: "0x99" })), its);
  const [said] = await historyAt(GROUP, undefined, { nodes: these, limits });
  assert.deepEqual(historyIn(said).past.map(({ block: { hash } }) => hash === its), [false, true, true], "one node alone can invent a block");
  const { one: last, nodes: those } = await two(chain);
  inventBlock(last, third, ({ number }) => ({ number: hex(Number(number) + 1) }));
  assert.deepEqual(troubles(await historyAt(GROUP, undefined, { nodes: those, limits })), ["nonsense", ""]);
});

test("a payment that was undone and comes back two looks later isn't fetched again", async () => {
  const { chain, second, third } = story();
  const { one, nodes } = await two(chain);
  const options = { nodes, limits: { ...limits, page: 20, looks: 100 } };
  let said = await historyAt(GROUP, undefined, options);
  asked(one);
  chain.undo(5, [[], [], []]);
  chain.pool.clear();
  said = await historyAt(GROUP, said, options);
  assert.equal(historyIn(said[0]).past.length, 1);
  chain.land(third, second);
  said = await historyAt(GROUP, said, options);
  assert.deepEqual(said.map(historyIn), [right(chain), right(chain)]);
  assert.equal(historyIn(said[0]).past.length, 3);
  const fetched = asked(one).flat().filter(({ method, params }) => method === "get_transaction" && params[1] !== "0x1");
  assert.deepEqual(fetched, []);
});

test("nobody can change what Ringi remembers, also when there's nothing", async () => {
  const { nodes } = await two(new Chain().mine(3));
  const [none] = await historyAt(GROUP, undefined, { nodes, limits });
  assert.deepEqual(historyIn(none), { tip: 3n, cells: [], there: [], past: [] });
  for (const part of Object.values(historyIn(none)).slice(1)) assert.ok(Object.isFrozen(part));
});

test("a lie that can't be proved shows, because the other node says something else", async () => {
  const its = story();
  const { chain, start, more, first, third } = its;
  const honest = right(chain);
  const names = ({ past }: History) => past.map(({ hash }) => hash);

  // The newest payment is hidden, and so is the money that it spent: this list is what an older one was.
  const hidden = await saidBy(chain, (node) => lines((all) => all.slice(0, -1))(node, its));
  assert.equal(hidden, "nonsense", "its list of cells still has the change");
  const older = await saidBy(chain, (node) => {
    lines((all) => all.slice(0, -1))(node, its);
    const lie = node.lie;
    node.lie = (call, answer) =>
      to("get_cells", (page) => ({ ...page, objects: page.objects.slice(0, -1) }))(call, lie(call, answer));
  });
  assert.ok(typeof older === "object");
  assert.deepEqual(names(older), names(honest).slice(0, -1));
  assert.deepEqual([older.there.length, honest.there.length], [2, 2]);
  assert.deepEqual(older.there.at(0), { tx_hash: idOf(start), index: "0x1" }, "what the hidden payment spent");

  // Money that came in twice: Ringi fetches such a transaction only when a payment is proved by it.
  const richer = await saidBy(chain, (node) => line("more", (it) => ({ ...it, cells: [...it.cells, ["output", "0x1"]] }))(node, its));
  assert.ok(typeof richer === "object");
  assert.deepEqual(richer.there.filter(({ tx_hash }) => tx_hash === idOf(more)), [{ tx_hash: idOf(more), index: "0x1" }]);

  // A payment that never was, from the group's real money, and one that's in another block: each node has a chain.
  const invented = pay([coin(third, 1)], 33);
  const [with33, elsewhere] = [chain.copy().land(invented), chain.copy()];
  elsewhere.undo(3, [[], [first], ...chain.blocks.slice(5).map(({ txs }) => txs)]);
  for (const [own, what] of [[with33, "a payment that never was"], [elsewhere, "a payment in another block"]] as const) {
    const { nodes } = await two(own, chain);
    const said = await historyAt(GROUP, undefined, { nodes, limits });
    assert.deepEqual(said.map(historyIn), [right(own), honest], what);
    const [one, other] = said.map((each) => historyIn(each).past.map(({ hash, block }) => `${hash} ${block.hash}`));
    assert.notDeepEqual(one, other, what);
  }
});

test("a waiting payment spends the group's first cell for 30 blocks: the cell is there, whatever the node's setting", async () => {
  const [start, more] = [money([200]), money([210])];
  const chain = new Chain().land(start).land(more).mine(3);
  const { one, other, nodes } = await two(chain);
  one.eyes.hidesWaiting = other.eyes.hidesWaiting = true;
  const options = { nodes, limits: { ...limits, looks: 100 } };
  let said = await historyAt(GROUP, undefined, options);
  const payment = pay([coin(start, 0)], 100);
  assert.deepEqual(chain.send(payment), { result: idOf(payment) });
  const [first, second] = [coin(start, 0), coin(more, 0)].map(({ out_point }) => out_point);
  for (let block = 0; block < 30; block++) {
    // Nobody takes it into a block. Now and then something else comes in, so that both lists are read again.
    chain.land(...(block % 10 === 9 ? [money([220 + block])] : []));
    said = await historyAt(GROUP, said, options);
    for (const afresh of [said, await historyAt(GROUP, undefined, options)]) {
      for (const each of afresh) {
        const { tip, cells, there, past } = historyIn(each);
        assert.deepEqual([tip, there.slice(0, 2), past], [BigInt(chain.height), [first, second], []]);
        const isListed = cells.some(({ out_point }) => out_point.tx_hash === first!.tx_hash);
        assert.equal(isListed, afresh === said && block < 9, "the list of cells leaves it out as soon as it's read");
      }
    }
  }
  chain.mine(3);
  said = await historyAt(GROUP, said, options);
  assert.deepEqual(said.map(historyIn), [right(chain), right(chain)]);
  assert.deepEqual(historyIn(said[0]).past.map(({ hash }) => hash), [idOf(payment)]);
  assert.ok(!historyIn(said[0]).there.some(({ tx_hash }) => tx_hash === first!.tx_hash));
});

test("a cell that a node left out of its list is back at the next look, though nothing else has changed", async () => {
  const start = money([200, 300]);
  const chain = new Chain().land(start).mine(3);
  const { one, nodes } = await two(chain);
  const options = { nodes, limits };
  const count = (said: Awaited<ReturnType<typeof historyAt>>): (number | string)[] => said.map((each) => (each.ok ? each.cells.length : each.trouble));

  // A payment waits for it and is dropped later. This node is set to hide what a waiting payment spends.
  one.eyes.hidesWaiting = true;
  chain.send(pay([coin(start, 0)], 100));
  let said = await historyAt(GROUP, undefined, options);
  assert.deepEqual(count(said), [1, 2]);
  said = await historyAt(GROUP, said, options);
  assert.deepEqual(count(said), [1, 2]);
  chain.pool.clear();
  said = await historyAt(GROUP, said, options);
  assert.deepEqual(count(said), [2, 2]);

  // A node that names another cell instead isn't believed.
  one.lie = to("get_cells", (page) => ({ ...page, objects: page.objects.slice(1) }));
  chain.land(money([400]));
  said = await historyAt(GROUP, said, options);
  assert.deepEqual(count(said), [2, 3]);
  one.lie = to("get_cells", (page) => ({ ...page, objects: page.objects.map((each: any) => ({ ...each, out_point: { ...each.out_point, index: "0x7" } })).slice(0, 1) }));
  said = await historyAt(GROUP, said, options);
  assert.deepEqual(count(said), ["nonsense", 3]);
});

test("an earlier answer counts only for the same address and the same node", async () => {
  const { chain, third: payment } = story();
  const { one, other, nodes } = await two(chain);
  const { one: third, nodes: [url] } = await two(chain.copy());
  const options = { nodes, limits: { ...limits, page: 20 } };
  const first = await historyAt(GROUP, undefined, options);
  const isQuick = (node: MockNode) => asked(node).length === 1;
  assert.deepEqual([isQuick(one), isQuick(other)], [false, false]);

  const theirs = await historyAt(UNKNOWN_LOCK, first, options);
  assert.deepEqual(theirs.map(historyIn), [right(chain, chain.height, UNKNOWN_LOCK), right(chain, chain.height, UNKNOWN_LOCK)]);
  assert.deepEqual([isQuick(one), isQuick(other)], [false, false], "another address");
  const back = await historyAt(GROUP, theirs, options);
  assert.deepEqual([...back.map(historyIn), isQuick(one), isQuick(other)], [right(chain), right(chain), false, false]);

  const swapped = await historyAt(GROUP, first, { ...options, nodes: [nodes[1], nodes[0]] });
  assert.deepEqual([...swapped.map(historyIn), isQuick(one), isQuick(other)], [right(chain), right(chain), true, true]);
  // A node that wasn't asked before, with a chain of its own since the third block.
  third.eyes.chain.undo(3, [[], [pay([coin(chain.blocks[1]!.txs[0]!, 1)], 5)]]);
  const changed = await historyAt(GROUP, first, { ...options, nodes: [url, nodes[1]] });
  assert.deepEqual(changed.map(historyIn), [right(third.eyes.chain), right(chain)]);
  assert.deepEqual([isQuick(third), isQuick(other)], [false, true]);

  const copied = await historyAt(GROUP, structuredClone(first) as Both<History>, options);
  assert.deepEqual([...copied.map(historyIn), isQuick(one), isQuick(other)], [right(chain), right(chain), false, false]);
  // The first answer once more, much later: whatever came since is new.
  chain.land(money([230])).mine(50).land(pay([coin(payment, 1)], 5)).mine(2);
  const late = await historyAt(GROUP, first, options);
  assert.deepEqual(late.map(historyIn), [right(chain), right(chain)]);
});

test("a node that's silent for a while goes on where it was, and so does a first look that breaks off", async () => {
  const { chain } = story();
  const { one, nodes } = await two(chain);
  const options = { nodes, limits: { ...limits, page: 20 } };
  let said = await historyAt(GROUP, undefined, options);
  one.how = (socket) => void socket.destroy();
  for (let i = 0; i < 3; i++) {
    said = await historyAt(GROUP, said, options);
    assert.deepEqual(troubles(said), ["unreachable", ""]);
  }
  one.how = null;
  asked(one);
  chain.mine();
  said = await historyAt(GROUP, said, options);
  assert.deepEqual([said.map(historyIn), methods(asked(one))], [[right(chain), right(chain)], QUICK]);

  // 250 payments come in three parts. After the second the node breaks off.
  const start = money(Array.from({ length: 250 }, () => 200));
  const long = new Chain().land(start);
  for (let i = 0; i < 250; i++) long.land(pay([coin(start, i)], 100));
  const { one: weak, nodes: these } = await two(long);
  const roomy = { nodes: these, limits: { ...LIMITS, seconds: 30 } };
  let parts = 0;
  weak.how = (socket, answer) => (answer.includes("tx_status") && ++parts === 3 ? socket.destroy() : say(socket, answer));
  const broken = await historyAt(GROUP, undefined, roomy);
  assert.deepEqual(troubles(broken), ["unreachable", ""]);
  asked(weak);
  const whole = await historyAt(GROUP, broken, roomy);
  assert.deepEqual(whole.map(historyIn), [right(long), right(long)]);
  const fetched = asked(weak).flat().filter(({ method, params }) => method === "get_transaction" && params[1] === "0x2");
  assert.equal(fetched.length, 50, "only what's still missing comes whole");
});

test("a look that finds nothing new is one question, and still from one moment", async () => {
  const { chain, start, third } = story();
  const { one, nodes } = await two(chain, chain.copy());
  const options = { nodes, limits: { ...limits, page: 20 } };
  const first = await historyAt(GROUP, undefined, options);
  asked(one);
  chain.mine(2).land(pay([coin(third, 1)], 10));
  // The list ends with that payment. Then its block and the two before are undone, and only then the list is read.
  let isUndone = false;
  one.lie = (call, answer) => {
    if (call.method === "get_indexer_tip" && !isUndone) chain.undo(chain.height - 3, [[]]);
    isUndone ||= call.method === "get_indexer_tip";
    return answer;
  };
  const [again] = await historyAt(GROUP, first, options);
  assert.deepEqual(historyIn(again), right(chain));
  assert.equal(historyIn(again).past.length, 3);
  assert.ok(again.ok && again.there.length > 0 && start.outputs.length === 2);
});

test("a list that has fallen behind since the last look: the answer is what that list knows", async () => {
  // Behind one name there can be several machines. All have the same blocks, and one has read fewer of them.
  const its = story();
  const { chain } = its;
  const { one, nodes } = await two(chain);
  const options = { nodes, limits: { ...limits, page: 20 } };
  const first = await historyAt(GROUP, undefined, options);
  const heights = [chain.height - 1, 6, 5, 4, 3, 1];
  for (const height of heights) {
    one.eyes.listBehind = chain.height - height;
    const said = await historyAt(GROUP, first, options);
    assert.deepEqual(said.map(historyIn), [right(chain, height), right(chain)], `the list ends at block ${height}`);
  }
});

test("what can't have come in since the last look isn't believed either", async () => {
  const its = story();
  const { chain, start, more } = its;
  const { one, nodes } = await two(chain);
  const options = { nodes, limits: { ...limits, page: 20 } };
  const first = await historyAt(GROUP, undefined, options);
  const [, , , , last] = (one.eyes.answer({
    method: "get_transactions",
    params: [{ script: GROUP, script_type: "lock", script_search_mode: "exact", group_by_transaction: true }, "asc", "0x14"],
  }) as Json).result.objects;
  const money = { ...last, tx_hash: repeat("01", 32), cells: [["output", "0x0"]] };
  const lies: Record<string, readonly [Trouble, Json[]]> = {
    "a line that Ringi has already": ["nonsense", [last]],
    "money in the very block where the last look ended": ["nonsense", [{ ...money, block_number: hex(chain.height) }]],
    "money in a block of long ago": ["nonsense", [{ ...money, block_number: "0x1" }]],
    "money in a block that isn't there yet": ["unsettled", [{ ...money, block_number: hex(chain.height + 1) }]],
  };
  for (const [what, [trouble, objects]] of Object.entries(lies)) {
    one.lie = to("get_transactions", (page, { params }) =>
      (params[0] as Json).group_by_transaction === true ? { last_cursor: "0x00", objects } : page);
    assert.deepEqual(troubles(await historyAt(GROUP, first, options)), [trouble, ""], what);
  }
  assert.equal(start.outputs.length + more.outputs.length, 3);
});

test("the marks inside a line may come in any order: another kind of list has none", async () => {
  const its = story();
  const { one, nodes } = await two(its.chain);
  lines((all) => all.map((each) => ({ ...each, cells: each.cells.reverse() })))(one, its);
  const said = await historyAt(GROUP, undefined, { nodes, limits: { ...limits, page: 20 } });
  assert.deepEqual(said.map(historyIn), [right(its.chain), right(its.chain)]);
});

test("a node that once named a lot of junk isn't refused for it later", async () => {
  const its = story();
  const { chain, theirs } = its;
  // Somebody else's payments, 15 of them with 5,000 bytes each. They're real, but none has to do with this address.
  const junk = Array.from({ length: 15 }, (_, i) => ({
    ...pay([coin(theirs, 0)], 100 + i),
    outputs_data: [repeat("cd", 5_000), "0x"] as Hex[],
  }));
  const { one, nodes } = await two(chain);
  // Each 5 of them take 50,000 bytes, and Ringi keeps 64 times 1,024 for an address.
  const options = { nodes, limits: { ...limits, page: 20 } };
  let said = await historyAt(GROUP, undefined, options);
  for (const part of [junk.slice(0, 5), junk.slice(5, 10), junk.slice(10)]) {
    chain.land(money([210]));
    lines((all) => [
      ...all,
      ...part.map((tx, i) => ({ tx_hash: idOf(tx), block_number: hex(chain.height), tx_index: hex(7 + i), cells: [["input", "0x0"]] })),
    ])(one, its);
    const listed = one.lie;
    one.lie = (call, answer) => {
      const i = part.findIndex((tx) => call.method === "get_transaction" && call.params[0] === idOf(tx));
      if (i < 0) return listed(call, answer);
      const { witnesses, ...transaction } = part[i]!;
      const status = { status: "committed", block_number: hex(chain.height), block_hash: chain.blocks[chain.height]!.hash };
      return { result: { transaction: { ...transaction, witnesses: [] }, tx_status: { ...status, tx_index: hex(7 + i) } } };
    };
    said = await historyAt(GROUP, said, options);
    assert.deepEqual(troubles(said), ["nonsense", ""]);
  }
  one.lie = (_, answer) => answer;
  said = await historyAt(GROUP, said, options);
  assert.deepEqual(said.map(historyIn), [right(chain), right(chain)]);
});

test("a wrong answer doesn't stay for ever", async () => {
  const { chain } = story();
  const { one, nodes } = await two(chain);
  const options = { nodes, limits: { ...limits, page: 20 } };
  // For one look, the first node's lists lack the last payments, and it doesn't say that they're behind.
  const newest = { block_number: hex(chain.height), block_hash: chain.blocks[chain.height]!.hash };
  one.eyes.listBehind = 6;
  one.lie = to("get_indexer_tip", () => newest);
  let said = await historyAt(GROUP, undefined, options);
  assert.deepEqual([historyIn(said[0]).past.length, historyIn(said[1]).past.length], [1, 3]);
  one.eyes.listBehind = 0;
  one.lie = (_, answer) => answer;
  const seen: number[] = [];
  for (let i = 0; i < 6; i++) {
    said = await historyAt(GROUP, said, options);
    seen.push(historyIn(said[0]).past.length);
  }
  assert.deepEqual(seen, [1, 1, 1, 1, 3, 3], "after 4 looks that build on it, one starts from scratch");
  assert.deepEqual(said.map(historyIn), [right(chain), right(chain)]);
});

/** For one look a node lies, and it's believed. Then it's honest, and what comes next doesn't fit the lie. */
const ONCE: Record<string, readonly [Trouble, (node: MockNode, hidden: Hex) => void]> = {
  "hid money that's spent later": ["nonsense", (node, hidden) => {
    const others = (nameOf: (it: Json) => Hex) => (result: Json) => ({ ...result, objects: result.objects.filter((it: Json) => nameOf(it) !== hidden) });
    const lies = [to("get_transactions", others(({ tx_hash }) => tx_hash)), to("get_cells", others(({ out_point }) => out_point.tx_hash))];
    node.lie = (call, answer) => lies.reduce((so, lie) => lie(call, so), answer);
  }],
  "made up so many payments to the address that the next ones are too many": ["too-large", (node) => {
    const madeUp = Array.from({ length: 35 }, (_, i) =>
      ({ tx_hash: hex(i + 1).replace("0x", "0x".padEnd(66 - hex(i + 1).length + 2, "0")), block_number: "0x5", tx_index: hex(i + 1), cells: [["output", "0x0"]] }));
    node.lie = (call, answer) =>
      (call.params[0] as Json)?.group_by_transaction === true ? { result: { ...answer.result, objects: [...answer.result.objects, ...madeUp] } } : answer;
  }],
};
for (const [what, [trouble, lie]] of Object.entries(ONCE)) {
  test(`a node that once ${what} is refused once, and then believed again`, async () => {
    const hidden = money([300]);
    const chain = new Chain().land(money([200])).land(hidden).mine(3);
    const { one, nodes } = await two(chain);
    lie(one, idOf(hidden));
    let said = await historyAt(GROUP, undefined, { nodes, limits: { ...limits, page: 50 } });
    assert.deepEqual(troubles(said), ["", ""]);
    assert.notDeepEqual(historyIn(said[0]).there, right(chain).there);
    one.lie = (_, answer) => answer;
    chain.land(pay([coin(hidden, 0)], 100), money([210]), money([220]), money([230]));
    const options = { nodes, limits: { ...limits, looks: 100 } };
    said = await historyAt(GROUP, said, options);
    assert.deepEqual(troubles(said), [trouble, ""]);
    for (let i = 0; i < 2; i++) {
      said = await historyAt(GROUP, said, options);
      assert.deepEqual(said.map(historyIn), [right(chain), right(chain)]);
    }
  });
}

test("at the limits: many lines, many cells in one line, and many bytes", async () => {
  // 39 lines are 10 pages, and the last one isn't full.
  const chain = new Chain();
  for (let i = 0; i < 39; i++) chain.land(money([200]));
  const options = { limits };
  const { nodes } = await two(chain);
  const most = await historyAt(GROUP, undefined, { ...options, nodes });
  assert.deepEqual(most.map(historyIn), [right(chain), right(chain)]);
  chain.land(money([200], GROUP, TOKEN));
  assert.deepEqual(troubles(await historyAt(GROUP, undefined, { ...options, nodes })), ["too-large", "too-large"]);
  assert.deepEqual(troubles(await historyAt(GROUP, most, { ...options, nodes })), ["", ""], "39 and a page that isn't full");
  chain.land(money([200])).land(money([200])).land(money([200])).land(money([200]));
  assert.deepEqual(troubles(await historyAt(GROUP, most, { ...options, nodes })), ["too-large", "too-large"]);

  // 10 cells for each line, on average: 400.
  for (const [cells, trouble] of [[400, ""], [401, "too-large"]] as const) {
    const tokens = new Chain().land(money(Array.from({ length: cells }, () => 200), GROUP, TOKEN));
    const { nodes: these } = await two(tokens);
    assert.deepEqual(troubles(await historyAt(GROUP, undefined, { ...options, nodes: these })), [trouble, trouble]);
  }

  // Payments of 10,000 bytes and more: together they're more than Ringi keeps. Anybody could make them up.
  const start = money(Array.from({ length: 30 }, () => 40_000));
  const large = new Chain().land(start);
  const heavy = (i: number): Transaction => ({ ...pay([coin(start, i)], 100), outputs_data: [repeat("ab", 5_000), "0x"] });
  for (let i = 0; i < 6; i++) large.land(heavy(i));
  const { one, nodes: these } = await two(large);
  const few = await historyAt(GROUP, undefined, { ...options, nodes: these });
  assert.deepEqual(few.map(historyIn), [right(large), right(large)]);
  for (let i = 6; i < 30; i++) large.land(heavy(i));
  asked(one);
  const many = await historyAt(GROUP, few, { nodes: these, limits: { ...limits, page: 20 } });
  assert.deepEqual(troubles(many), ["too-large", "too-large"]);
  // The limit counts what earlier looks have brought, too.
  assert.deepEqual(troubles(await historyAt(GROUP, many, { nodes: these, limits: { ...limits, page: 20 } })), ["too-large", "too-large"]);
});

for (const [what, { trouble, make }] of Object.entries(USELESS)) {
  test(`past payments, while one node ${what}: ${trouble}, in time, and the other node is heard`, async () => {
    await inTime(async (limits) => {
      const { chain } = story();
      const { one, nodes } = await two(chain);
      make(one);
      const start = performance.now();
      const said = await historyAt(GROUP, undefined, { nodes, limits });
      assert.deepEqual(troubles(said), [trouble, ""]);
      assert.deepEqual(historyIn(said[1]), right(chain));
      const seconds = (performance.now() - start) / 1000;
      assert.ok(seconds < limits.secondsInAll, `it took ${seconds} seconds`);
    });
  });
}
