// Which cells a payment spends, rule by rule. The numbers in here are worked out by hand, not by the engine.

import assert from "node:assert/strict";
import { test } from "node:test";

import { choose, type LiveCell, type NodeCells, type OutPoint, type PaymentRequest, type Script } from "../src/engine/index.ts";
import { UNKNOWN_LOCK, repeat, singleKey } from "./build.ts";
import { CKB, Ledger, PAYEE, addressOf, groupOf, requestOf, type Output } from "./chain.ts";

const GROUP = groupOf();
const { lock } = GROUP;

/**
 * The fee of a payment by 2 of 3 members to an address with one key, in shannons: its bytes. A real one with one cell
 * and change has 593:
 * https://testnet.explorer.nervos.org/transaction/0x220a4dbaf9efd346994067e58bec88698fd60a6d5829c82d09d8e204e1713cf7
 * Another cell adds 44 bytes of input and 8 of an empty witness. Without change there's an output of 101 bytes less,
 * and 8 of its empty data.
 */
const feeOf = (cells: number, withChange = true): bigint =>
  BigInt(593 + 52 * (cells - 1) - (withChange ? 0 : 109));

const money = (ckb: number | bigint, extra = 0n): Output => ({ lock, shannons: BigInt(ckb) * CKB + extra });

/** A chain with these cells of the group: [block, place, CKB]. */
function ledgerWith(...cells: (readonly [block: number, place: number, ckb: number])[]): Ledger {
  const ledger = new Ledger();
  for (const [block, place, ckb] of cells) ledger.add(block, place, money(ckb));
  return ledger;
}

const pay = (amount: bigint, one: NodeCells, two = one, changes: Partial<PaymentRequest> = {}) =>
  choose(requestOf({ amount, ...changes }), [one, two]);

/** The blocks of the cells that were chosen, or the reason why none were. */
function outcomeOf(result: ReturnType<typeof choose>): readonly number[] | string {
  return result.outcome === "chosen" ? result.cells.map(({ block }) => Number(block)) : result.reason;
}

const without = ({ tip, cells }: NodeCells, ...blocks: number[]): NodeCells => ({
  tip,
  cells: cells.filter(({ block }) => !blocks.includes(Number(block))),
});

const changing = ({ tip, cells }: NodeCells, block: number, changes: Partial<LiveCell>): NodeCells => ({
  tip,
  cells: cells.map((cell) => (Number(cell.block) === block ? { ...cell, ...changes } : cell)),
});

test("the oldest cells first, until there's enough", () => {
  const node = ledgerWith([300, 1, 100], [100, 5, 100], [200, 1, 100], [400, 1, 1000]).at(1000);
  assert.deepEqual(outcomeOf(pay(61n * CKB, node)), [100, 200]);
  // 100 CKB less the fee and the 61 CKB that the change has to hold aren't enough for more than 38 CKB and a bit.
  const ledger = ledgerWith([100, 5, 200], [200, 1, 100], [300, 1, 100], [400, 1, 1000]);
  const at = (amount: bigint) => outcomeOf(pay(amount, ledger.at(1000)));
  assert.deepEqual(at(139n * CKB - feeOf(1)), [100]);
  assert.deepEqual(at(139n * CKB - feeOf(1) + 1n), [100, 200]);
  assert.deepEqual(at(239n * CKB - feeOf(2)), [100, 200]);
  assert.deepEqual(at(239n * CKB - feeOf(2) + 1n), [100, 200, 300]);
  assert.deepEqual(at(900n * CKB), [100, 200, 300, 400]);
});

test("in one block, the earlier transaction first, and in one transaction the earlier output", () => {
  const ledger = new Ledger();
  ledger.add(100, 10, money(101), { lock: PAYEE, shannons: 500n * CKB }, money(102));
  ledger.add(100, 9, money(103));
  ledger.add(100, 2, ...Array.from({ length: 20 }, (_, i) => money(200 + i)));
  const { tip, cells } = ledger.at(1000);
  // Output 16 comes after output 2, though "0x10" comes before "0x2" as text.
  const first = Array.from({ length: 20 }, (_, i) => [2, i, 200 + i]);
  for (const listed of [cells, cells.toReversed()]) {
    const result = pay(4400n * CKB, { tip, cells: listed });
    assert.ok(result.outcome === "chosen");
    const found = result.cells.map(({ place, output, out_point }) => [place, Number(out_point.index), Number(BigInt(output.capacity) / CKB)]);
    assert.deepEqual(found, [...first, [9, 0, 103], [10, 0, 101], [10, 2, 102]]);
  }
});

test("a cell needs 24 blocks on top of its own, at both nodes", () => {
  const ledger = ledgerWith([100, 1, 1000]);
  const at = (one: number, two: number) => outcomeOf(pay(100n * CKB, ledger.at(one), ledger.at(two)));
  assert.deepEqual(at(124, 124), [100]);
  assert.deepEqual(at(124, 5000), [100]);
  for (const [one, two] of [[123, 123], [123, 5000], [5000, 123], [100, 124]] as const) {
    assert.equal(at(one, two), "money.too-new", `${one} and ${two}`);
  }
});

test("a miner's reward waits for 7,200 blocks, and then takes its place behind what could be spent before", () => {
  // Block 100 pays the group 500 CKB for mining it. Block 7000 brings 300 CKB, block 7300 200 CKB.
  const ledger = ledgerWith([100, 0, 500], [7000, 1, 300], [7300, 1, 200]);
  const at = (tip: number, amount: bigint) => outcomeOf(pay(amount * CKB, ledger.at(tip)));
  assert.deepEqual(at(7299, 200n), [7000]);
  assert.equal(at(7299, 300n), "money.too-new");
  // Now it's the cell with the lowest block, but whoever looked before took block 7000's first.
  assert.deepEqual(at(7300, 200n), [7000]);
  assert.deepEqual(at(7300, 300n), [7000, 100]);
  assert.deepEqual(at(7324, 800n), [7000, 100, 7300]);
  // The very first block has no miner to pay: its first transaction is like any other.
  const genesis = ledgerWith([0, 0, 500]);
  assert.deepEqual(outcomeOf(pay(100n * CKB, genesis.at(24))), [0]);
});

test("four epochs never take more than 7,200 blocks", () => {
  // From place i of an epoch with `first` blocks to the same place in the fourth epoch after it, which has `last`. The
  // three between are as long as an epoch can be.
  let most = 0;
  for (let first = 300; first <= 1800; first += 1) {
    for (const last of [300, 1000, 1799, 1800]) {
      for (let i = 0; i < first; i += 1) most = Math.max(most, first - i + 3 * 1800 + Math.ceil((i * last) / first));
    }
  }
  assert.equal(most, 7200);
});

test("only cells with exactly the group's lock, and with nothing but money", () => {
  const ledger = new Ledger();
  const token: Script = { code_hash: repeat("50", 32), hash_type: "data1", args: "0x" };
  ledger.add(1, 1, { lock: singleKey(11), shannons: 1000n * CKB });
  ledger.add(2, 1, { lock: { ...lock, args: `${lock.args}0000000000000000` }, shannons: 1000n * CKB });
  ledger.add(3, 1, { lock: groupOf("multisig-genesis").lock, shannons: 1000n * CKB });
  ledger.add(4, 1, { ...money(1000), type: token });
  ledger.add(5, 1, { ...money(1000), data: "0x00" });
  ledger.add(6, 1, { ...money(1000), type: token, data: repeat("01", 16) });
  ledger.add(7, 1, { lock: { ...lock, hash_type: "type" }, shannons: 1000n * CKB });
  assert.equal(outcomeOf(pay(100n * CKB, ledger.at(1000))), "money.not-enough");
  ledger.add(8, 1, money(1000));
  assert.deepEqual(outcomeOf(pay(100n * CKB, ledger.at(1000))), [8]);
  // Nor do the others count as something that only one node lists.
  const other = { ...ledger.at(1000), cells: ledger.at(1000).cells.slice(-1) };
  assert.deepEqual(outcomeOf(pay(100n * CKB, ledger.at(1000), other)), [8]);
  assert.equal(outcomeOf(pay(2000n * CKB, ledger.at(1000), other)), "money.not-enough");
});

test("two nodes that name different oldest cells: wait", () => {
  const node = ledgerWith([100, 1, 1000], [200, 1, 1000], [300, 1, 1000]).at(1000);
  const [cell] = node.cells as [LiveCell];
  const { output } = cell;
  const others: [string, NodeCells][] = [
    ["hides it", without(node, 100)],
    ["lists nothing", { tip: 1000n, cells: [] }],
    ["gives it another amount", changing(node, 100, { output: { ...output, capacity: "0x174876e801" } })],
    ["has it in another block", changing(node, 100, { block: 99n })],
    ["has it in another place", changing(node, 100, { place: 2 })],
    ["has another cell there", changing(node, 100, { out_point: { ...cell.out_point, index: "0x1" } })],
    ["has it in another transaction", changing(node, 100, { out_point: { ...cell.out_point, tx_hash: repeat("12", 32) } })],
    ["knows an older one", { tip: 1000n, cells: [...node.cells, { ...cell, block: 50n, out_point: { tx_hash: repeat("13", 32), index: "0x0" } }] }],
    ["has a type on it", changing(node, 100, { output: { ...output, type: UNKNOWN_LOCK } })],
  ];
  for (const [what, other] of others) {
    for (const [one, two] of [[node, other], [other, node]] as const) {
      const result = pay(100n * CKB, one, two);
      assert.equal(result.outcome, "wait", what);
      assert.equal(outcomeOf(result), "nodes.oldest", what);
    }
  }
});

test("a later cell that only one node lists is left out, and missed only if it's needed", () => {
  const node = ledgerWith([100, 1, 200], [200, 1, 200], [300, 1, 200], [400, 1, 200]).at(1000);
  for (const other of [without(node, 200), changing(node, 200, { block: 201n }), changing(node, 200, { place: 7 })]) {
    for (const [one, two] of [[node, other], [other, node]] as const) {
      assert.deepEqual(outcomeOf(pay(100n * CKB, one, two)), [100]);
      assert.deepEqual(outcomeOf(pay(300n * CKB, one, two)), [100, 300]);
      assert.deepEqual(outcomeOf(pay(500n * CKB, one, two)), [100, 300, 400]);
      const missed = pay(600n * CKB, one, two);
      assert.deepEqual([missed.outcome, outcomeOf(missed)], ["wait", "nodes.cells"]);
    }
  }
  // Each hides another one.
  assert.deepEqual(outcomeOf(pay(300n * CKB, without(node, 200), without(node, 300))), [100, 400]);
  assert.equal(outcomeOf(pay(500n * CKB, without(node, 200), without(node, 300))), "nodes.cells");
});

test("a node that's behind changes nothing, or makes the answer wait", () => {
  const ledger = ledgerWith([100, 1, 200], [200, 1, 200], [300, 1, 200]);
  // Another payment of the group spends block 100's cell in block 400.
  const [spent] = ledger.at(100).cells as [LiveCell];
  ledger.land({ version: "0x0", cell_deps: [], header_deps: [], inputs: [{ since: "0x0", previous_output: spent.out_point }], outputs: [], outputs_data: [] }, 400n);
  assert.deepEqual(outcomeOf(pay(100n * CKB, ledger.at(399), ledger.at(399))), [100]);
  assert.equal(outcomeOf(pay(100n * CKB, ledger.at(399), ledger.at(400))), "nodes.oldest");
  assert.deepEqual(outcomeOf(pay(100n * CKB, ledger.at(400), ledger.at(400))), [200]);
  // The lower of the two tips counts, for both lists: with block 323, the last cell isn't old enough.
  const [at323, at324] = [323, 324].map((tip) => pay(500n * CKB, ledger.at(399), ledger.at(tip)));
  assert.deepEqual([at323?.outcome === "wait" && at323.block, at324 && outcomeOf(at324)], [324n, [100, 200, 300]]);
});

test("a node that lists a cell twice, or in two places, changes nothing", () => {
  const node = ledgerWith([100, 1, 100], [200, 1, 100], [300, 1, 100]).at(1000);
  const [first, second] = node.cells as [LiveCell, LiveCell];
  const twice = { tip: 1000n, cells: [...node.cells, first, { ...first, block: 150n }, { ...second, place: 9 }] };
  for (const [one, two] of [[node, twice], [twice, node], [twice, twice]] as const) {
    assert.deepEqual(outcomeOf(pay(200n * CKB, one, two)), [100, 200, 300]);
    const result = pay(300n * CKB, one, two);
    assert.ok(result.outcome === "can't" && result.amounts?.has === 300n * CKB);
  }
});

test("two transactions in one place, which can't be: still the same choice from any list", () => {
  const node = ledgerWith([100, 1, 100], [200, 1, 101], [300, 1, 102]).at(1000);
  const { tip } = node;
  const cells = node.cells.map((cell) => ({ ...cell, block: 100n }));
  const choices = [cells, cells.toReversed()].map((listed) => {
    const result = pay(100n * CKB, { tip, cells: listed });
    assert.ok(result.outcome === "chosen" && result.cells.length === 2);
    return result.cells;
  });
  assert.deepEqual(choices[0], choices[1]);
});

test("a miner's reward and money that came in 7,176 blocks later, at the same age", () => {
  const cells = ledgerWith([7276, 1, 200], [100, 0, 200]).at(8000).cells;
  for (const listed of [cells, cells.toReversed()]) {
    assert.deepEqual(outcomeOf(pay(100n * CKB, { tip: 8000n, cells: listed })), [100]);
  }
});

test("all of it to the payee, without change: only to the shannon", () => {
  const node = ledgerWith([100, 1, 200], [200, 1, 200]).at(1000);
  const exact = 200n * CKB - feeOf(1, false);
  assert.deepEqual(outcomeOf(pay(exact, node)), [100]);
  for (const amount of [exact - 1n, exact + 1n]) assert.deepEqual(outcomeOf(pay(amount, node)), [100, 200]);
  assert.deepEqual(outcomeOf(pay(400n * CKB - feeOf(2, false), node)), [100, 200]);
  // The oldest and the largest hold just that much. With all three, too little would be left for a cell.
  const three = ledgerWith([100, 1, 100], [200, 1, 61], [300, 1, 300]).at(1000);
  assert.deepEqual(outcomeOf(pay(400n * CKB - feeOf(2, false), three)), [100, 300]);
});

test("what's left is too little for a cell, and there's no other one: the amounts that work", () => {
  const node = ledgerWith([100, 1, 200], [200, 1, 200]).at(1000);
  const amounts = { least: 61n * CKB, has: 400n * CKB, most: 339n * CKB - feeOf(2), exactly: 400n * CKB - feeOf(2, false) };
  for (const amount of [amounts.most + 1n, 350n * CKB, amounts.exactly - 1n]) {
    const result = pay(amount, node);
    assert.ok(result.outcome === "can't");
    assert.equal(result.reason, "money.left-over");
    assert.deepEqual(result.amounts, amounts);
  }
  for (const amount of [amounts.exactly + 1n, 400n * CKB, 400n * CKB + 1n, 10n ** 30n]) {
    const result = pay(amount, node);
    assert.ok(result.outcome === "can't");
    assert.equal(result.reason, "money.not-enough", `${amount}`);
    assert.deepEqual(result.amounts, amounts);
  }
  for (const amount of [amounts.least, amounts.most, amounts.exactly]) assert.equal(pay(amount, node).outcome, "chosen");
});

test("a group with too little for anything", () => {
  const poor = (...cells: (readonly [number, number, number])[]) => {
    const result = pay(100n * CKB, ledgerWith(...cells).at(1000));
    assert.ok(result.outcome === "can't" && result.reason === "money.not-enough");
    return result.amounts;
  };
  const least = 61n * CKB;
  assert.deepEqual(poor(), { least, has: 0n, most: null, exactly: null });
  assert.deepEqual(poor([100, 1, 61]), { least, has: 61n * CKB, most: null, exactly: null });
  // 62 CKB can go to somebody, but only all of it.
  assert.deepEqual(poor([100, 1, 62]), { least, has: 62n * CKB, most: null, exactly: 62n * CKB - feeOf(1, false) });
});

test("money that's too new: the block with which it's enough", () => {
  const ledger = ledgerWith([100, 1, 100], [900, 1, 100], [950, 0, 100], [990, 1, 100]);
  const at = (amount: bigint, one: number, two = one) => {
    const result = pay(amount, ledger.at(one), ledger.at(two));
    return result.outcome === "wait" ? [result.reason, result.block] : outcomeOf(result);
  };
  assert.deepEqual(at(61n * CKB, 910), ["money.too-new", 924n]);
  assert.deepEqual(at(61n * CKB, 923), ["money.too-new", 924n]);
  assert.deepEqual(at(61n * CKB, 924), [100, 900]);
  assert.deepEqual(at(200n * CKB, 1000), ["money.too-new", 1014n]);
  assert.deepEqual(at(200n * CKB, 1014), [100, 900, 990]);
  // The reward of block 950 can be spent last.
  assert.deepEqual(at(300n * CKB, 1014), ["money.too-new", 8150n]);
  assert.deepEqual(at(300n * CKB, 8150), [100, 900, 990, 950]);
  assert.deepEqual(at(400n * CKB, 1014), "money.not-enough");
  // One node has seen a block that the other hasn't yet.
  assert.deepEqual(at(200n * CKB, 989, 1013), ["money.too-new", 1014n]);
});

test("a request names its first cell: every payment for it spends that cell", () => {
  const ledger = ledgerWith([100, 1, 200], [200, 1, 200], [300, 1, 200]);
  const node = ledger.at(1000);
  const [oldest, second, third] = node.cells.map(({ out_point }) => out_point);
  assert.ok(oldest && second && third);
  const asking = (ckb: bigint, first: PaymentRequest["first"], one = node, two = one) => pay(ckb * CKB, one, two, { first });
  assert.deepEqual(outcomeOf(asking(100n, oldest)), [100]);
  assert.deepEqual(outcomeOf(asking(300n, oldest)), [100, 200]);
  // An older cell that nobody listed when this was asked for: it's the last resort of this request, not its start.
  assert.deepEqual(outcomeOf(asking(100n, second)), [200]);
  assert.deepEqual(outcomeOf(asking(300n, third)), [100, 300]);
  assert.deepEqual(outcomeOf(asking(500n, second)), [100, 200, 300]);
  // Once it's spent, by this request's payment or by another one, nothing is taken in its place.
  for (const gone of [without(node, 100), { tip: 1000n, cells: [] }]) {
    assert.equal(outcomeOf(asking(100n, oldest, gone)), "request.spent");
    // At one of the nodes only: it may be behind, or ahead of the other.
    for (const result of [asking(100n, oldest, node, gone), asking(100n, oldest, gone, node)]) {
      assert.deepEqual([result.outcome, outcomeOf(result)], ["wait", "nodes.cells"]);
    }
  }
  assert.equal(outcomeOf(asking(100n, { ...oldest, index: "0x1" })), "request.spent");
  // Two nodes that don't agree on the oldest cell do no harm: it isn't the one that has to be the same.
  assert.deepEqual(outcomeOf(asking(100n, second, node, without(node, 100))), [200]);
  assert.deepEqual(outcomeOf(asking(300n, second, node, without(node, 100))), [200, 300]);
});

test("the cell that a request names is too new for these nodes", () => {
  const ledger = ledgerWith([100, 1, 200], [900, 1, 200], [950, 1, 200]);
  const [, named] = ledger.at(1000).cells.map(({ out_point }) => out_point);
  assert.ok(named);
  const at = (ckb: bigint, one: number, two = one) => {
    const result = pay(ckb * CKB, ledger.at(one), ledger.at(two), { first: named });
    return result.outcome === "wait" ? [result.reason, result.block] : outcomeOf(result);
  };
  assert.deepEqual(at(100n, 923), ["money.too-new", 924n]);
  assert.deepEqual(at(100n, 924), [900]);
  assert.deepEqual(at(300n, 923), ["money.too-new", 924n]);
  assert.deepEqual(at(500n, 960), ["money.too-new", 974n]);
  // One node hasn't seen it at all yet.
  assert.deepEqual(at(100n, 960, 899), ["money.too-new", 924n]);
  assert.equal(at(5000n, 923), "money.not-enough");
});

test("what a node says later doesn't change what was chosen", () => {
  const node = ledgerWith([100, 1, 200]).at(1000);
  const cells = structuredClone(node.cells) as LiveCell[];
  const result = pay(100n * CKB, { tip: 1000n, cells });
  assert.ok(result.outcome === "chosen");
  const before = JSON.stringify(result.cells.map(({ out_point, output }) => [out_point, output]));
  for (const cell of cells) Object.assign(cell.output, { capacity: "0x1" });
  for (const cell of cells) Object.assign(cell.out_point, { index: "0x7" });
  assert.equal(JSON.stringify(result.cells.map(({ out_point, output }) => [out_point, output])), before);
});

test("more small cells than one payment spends", () => {
  const most = 100;
  const ledger = new Ledger();
  ledger.add(100, 1, ...Array.from({ length: most + 100 }, () => money(100)));
  const node = ledger.at(1000);
  const all = 100n * CKB * BigInt(most);
  const amounts = {
    least: 61n * CKB,
    has: all + 10_000n * CKB,
    most: all - 61n * CKB - feeOf(most),
    exactly: all - feeOf(most, false),
  };
  for (const amount of [amounts.most, amounts.exactly]) {
    const result = pay(amount, node);
    assert.ok(result.outcome === "chosen" && result.cells.length === most);
  }
  for (const amount of [amounts.most + 1n, amounts.exactly + 1n, all]) {
    const result = pay(amount, node);
    assert.ok(result.outcome === "can't");
    assert.equal(result.reason, "money.many-cells");
    assert.match(result.sentence, new RegExp(` ${most} `));
    assert.deepEqual(result.amounts, amounts);
  }
  // Not while one of the nodes misses some: with an older and larger one it could be enough.
  assert.equal(outcomeOf(pay(all, node, { ...node, cells: node.cells.slice(0, -1) })), "nodes.cells");
  const tooMuch = pay(all + 20_000n * CKB, node);
  assert.ok(tooMuch.outcome === "can't" && tooMuch.reason === "money.not-enough");
  assert.deepEqual(tooMuch.amounts, amounts);
  // The cell that a request names always has its place among them, here the newest of all.
  const [first] = node.cells.slice(-1).map(({ out_point }) => out_point) as [OutPoint];
  const named = pay(amounts.most, node, node, { first });
  assert.ok(named.outcome === "chosen" && named.cells.length === most);
  assert.deepEqual(named.cells.at(-1)?.out_point, first);
});

/** So many cells of 100 CKB, in blocks of their own from 101 on. */
const small = (count: number) => Array.from({ length: count }, (_, i) => [101 + i, 1, 100] as const);
const blocksOf = (cells: ReturnType<typeof small>) => cells.map(([block]) => block);

test("many small cells and a large one: once the oldest hundred aren't enough, the start and the largest", () => {
  const node = ledgerWith(...small(150), [900, 1, 1_000_000]).at(1000);
  const at = (amount: bigint) => outcomeOf(pay(amount, node));
  // The oldest hundred hold 10,000 CKB, and as long as that's enough, they pay.
  assert.deepEqual(at(9_939n * CKB - feeOf(100)), blocksOf(small(100)));
  assert.deepEqual(at(9_939n * CKB - feeOf(100) + 1n), [101, 900]);
  assert.deepEqual(at(50_000n * CKB), [101, 900]);
  assert.deepEqual(at(1_000_039n * CKB - feeOf(2)), [101, 900]);
  assert.deepEqual(at(1_000_039n * CKB - feeOf(2) + 1n), [101, 102, 900]);
  // The large one and 99 small ones hold 1,009,900 CKB. No other hundred hold more.
  const amounts = {
    least: 61n * CKB,
    has: 1_015_000n * CKB,
    most: 1_009_839n * CKB - feeOf(100),
    exactly: 1_009_900n * CKB - feeOf(100, false),
  };
  for (const amount of [amounts.most, amounts.exactly]) assert.deepEqual(at(amount), [...blocksOf(small(99)), 900]);
  const reasonFor = (amount: bigint) => {
    const result = pay(amount, node);
    assert.ok(result.outcome === "can't");
    assert.deepEqual(result.amounts, amounts);
    return result.reason;
  };
  for (const amount of [amounts.most + 1n, amounts.exactly + 1n, 1_014_939n * CKB - feeOf(151)]) {
    assert.equal(reasonFor(amount), "money.many-cells");
  }
  // For these, all 151 cells together wouldn't be enough.
  assert.equal(reasonFor(1_014_939n * CKB - feeOf(151) + 1n), "money.left-over");
  assert.equal(reasonFor(1_015_000n * CKB), "money.not-enough");
});

test("the largest first, of equal ones the oldest first, and all of them in the order of age", () => {
  const cells = [...small(101), [300, 1, 5_000], [400, 1, 7_000], [500, 1, 5_000]] as const;
  const { tip, cells: listed } = ledgerWith(...cells).at(1000);
  const named = (block: number) => listed.find((cell) => Number(cell.block) === block)?.out_point ?? null;
  for (const node of [{ tip, cells: listed }, { tip, cells: listed.toReversed() }]) {
    const at = (ckb: bigint, first: PaymentRequest["first"] = null) => outcomeOf(pay(ckb * CKB, node, node, { first }));
    assert.deepEqual(at(9_000n), blocksOf(small(91)));
    assert.deepEqual(at(12_000n), [101, 300, 400]);
    assert.deepEqual(at(17_000n), [101, 300, 400, 500]);
    assert.deepEqual(at(17_100n), [101, 102, 300, 400, 500]);
    // Whichever cell the request names, it's the start, and it's there only once.
    assert.deepEqual(at(12_000n, named(150)), [150, 300, 400]);
    assert.deepEqual(at(17_100n, named(150)), [101, 150, 300, 400, 500]);
    assert.deepEqual(at(16_000n, named(400)), [...blocksOf(small(91)), 400]);
    assert.deepEqual(at(16_900n, named(400)), [300, 400, 500]);
    assert.deepEqual(at(17_000n, named(500)), [101, 300, 400, 500]);
  }
  // The largest one is left out if only one of the nodes lists it. If it's needed, the answer is to wait.
  const node = { tip, cells: listed };
  for (const [one, two] of [[node, without(node, 400)], [without(node, 400), node]] as const) {
    assert.deepEqual(outcomeOf(pay(10_000n * CKB, one, two)), [101, 300, 500]);
    assert.equal(outcomeOf(pay(20_000n * CKB, one, two)), "nodes.cells");
  }
});

test("new money among many small cells: the first block with which it's enough, in either way", () => {
  const answerTo = (ledger: Ledger, amount: bigint, tip: number, first: PaymentRequest["first"] = null) => {
    const result = pay(amount, ledger.at(tip), ledger.at(tip), { first });
    return result.outcome === "wait" ? [result.reason, result.block] : outcomeOf(result);
  };
  const many = ledgerWith(...small(150), [980, 1, 30_000], [985, 0, 40_000], [986, 1, 40_000], [986, 2, 100], [990, 1, 50_000]);
  const cases = [
    // The start, 98 other small ones and block 980's hold 39,900 CKB.
    [39_800n, 1004, 100],
    [39_850n, 1010, 2],
    [70_000n, 1010, 3],
    [100_000n, 1014, 4],
    // Block 985's is a miner's reward. The four large ones, the start and 95 other small ones hold 169,600.
    [150_000n, 8185, 5],
    [169_500n, 8185, 100],
  ] as const;
  for (const [ckb, block, count] of cases) {
    for (const tip of [990, 1003, block - 1]) {
      if (tip < block) assert.deepEqual(answerTo(many, ckb * CKB, tip), ["money.too-new", BigInt(block)], `${ckb} at ${tip}`);
    }
    assert.equal(answerTo(many, ckb * CKB, block).length, count, `${ckb}`);
  }
  // All of its cells together hold 175,100 CKB, but no hundred of them do.
  assert.equal(answerTo(many, 169_600n * CKB, 1003), "money.not-enough");
  assert.equal(answerTo(many, 169_600n * CKB, 8185), "money.many-cells");
  // The cell that the request names is new itself.
  const [first] = many.at(1000).cells.filter(({ block }) => block === 986n).map(({ out_point }) => out_point) as [OutPoint];
  assert.deepEqual(answerTo(many, 39_800n * CKB, 1003, first), ["money.too-new", 1010n]);
  // Ninety cells and twenty new ones, all small: the fifth is enough, long before a large one comes.
  const fresh = Array.from({ length: 20 }, (_, i) => [980 + i, 1, 100] as const);
  const few = ledgerWith(...small(90), ...fresh, [999, 2, 50_000]);
  assert.deepEqual(answerTo(few, 9_400n * CKB, 999), ["money.too-new", 1008n]);
  assert.deepEqual(answerTo(few, 9_900n * CKB, 999), ["money.too-new", 1013n]);
  assert.deepEqual(answerTo(few, 9_940n * CKB, 999), ["money.too-new", 1023n]);
});

test("nobody waits for new money that would be a cell too many", () => {
  const outcomeWith = (old: number, fresh: Output) => {
    const ledger = ledgerWith(...small(old));
    ledger.add(990, 1, fresh);
    return outcomeOf(pay(BigInt(old) * 100n * CKB, ledger.at(1000)));
  };
  assert.equal(outcomeWith(99, money(100)), "money.too-new");
  assert.equal(outcomeWith(100, money(100)), "money.not-enough");
  // It has to hold so much more than one of the others that a hundred with it are enough.
  assert.equal(outcomeWith(100, money(161, feeOf(100))), "money.too-new");
  assert.equal(outcomeWith(100, money(161, feeOf(100) - 1n)), "money.not-enough");
});

test("the fee and the change's least amount follow the group and the payee", () => {
  // 3 of 5 have 40 bytes more of members and 65 of a signature; an address with 100 more bytes of args as many.
  const group = groupOf("multisig-2024", 1, 3, [1, 2, 3, 4, 5]);
  const payee = addressOf({ ...UNKNOWN_LOCK, args: repeat("01", 120) });
  const ledger = new Ledger();
  ledger.add(100, 1, { lock: group.lock, shannons: 1000n * CKB });
  const node = ledger.at(1000);
  const most = 939n * CKB - feeOf(1) - 105n - 100n;
  const result = pay(5000n * CKB, node, node, { group, payee });
  assert.ok(result.outcome === "can't");
  assert.deepEqual(result.amounts, { least: 161n * CKB, has: 1000n * CKB, most, exactly: 1000n * CKB - feeOf(1, false) - 205n });
});
