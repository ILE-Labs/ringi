// Two members' programs that never spoke. For one request they have to build the same payment, or two of which only one
// can land: anything else could pay the same thing twice.

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  build,
  choose,
  type Built,
  type Cannot,
  type Chosen,
  type LiveCell,
  type NodeCells,
  type PaymentRequest,
  type RawTransaction,
  type Wait,
} from "../src/engine/index.ts";
import { inOrder, isPlain, isSamePoint } from "../src/engine/choose.ts";
import { CKB, Ledger, addRandomMoney, randomGroup, randomPayee } from "./chain.ts";
import { Random } from "./random.ts";

const TRIALS = Number(process.env["RINGI_TRIALS"] ?? 1000);

const textOf = ({ file }: Built): string => new TextDecoder().decode(file);
const rawOf = ({ file }: Built): RawTransaction => JSON.parse(new TextDecoder().decode(file)).transaction;

/** What a member's program comes to with what its two nodes list. */
function answerTo(request: PaymentRequest, nodes: readonly [NodeCells, NodeCells], ledger: Ledger): Built | Wait | Cannot {
  const chosen = choose(request, nodes);
  return chosen.outcome === "chosen" ? build(request, chosen.cells, ledger.transactions) : chosen;
}

/** How often each thing happened, most often first. */
class Counts {
  readonly #counts = new Map<string, number>();

  add(what: string): void {
    this.#counts.set(what, this.of(what) + 1);
  }

  of(what: string): number {
    return this.#counts.get(what) ?? 0;
  }

  toString(): string {
    const all = [...this.#counts].toSorted(([, a], [, b]) => b - a);
    return all.map(([what, count]) => `${what}: ${count}`).join("; ");
  }
}

/** How many transactions brought a group's money. Now and then that's more cells than one payment can spend. */
const howMany = (random: Random): number => (random.chance(0.05) ? random.int(60, 110) : random.int(1, 25));

/** Whether these are the oldest cells, the first of the two ways to choose. */
function areOldest({ cells }: Chosen, listed: NodeCells, { lock }: PaymentRequest["group"]): boolean {
  const all = inOrder(listed.cells.filter((cell) => isPlain(cell, lock)));
  return cells.every(({ out_point }, i) => isSamePoint(out_point, (all[i] as LiveCell).out_point));
}

const namesOf = ({ cells }: Chosen) => cells.map(({ out_point }) => out_point);

/** A request for a part of what the group has, or for a little more than that. With many cells, it's a large part. */
function randomRequest(random: Random, group: PaymentRequest["group"], { cells }: NodeCells): PaymentRequest {
  const has = cells.reduce((all, { output, data }) => all + (data === "0x" ? BigInt(output.capacity) : 0n), 0n);
  const share = cells.length <= 100 && random.chance(0.7) ? random.int(1, 400) : random.int(400, 1100);
  return { group, payee: randomPayee(random), amount: 61n * CKB + (has * BigInt(share)) / 1000n, first: null };
}

test("the same cells in another order: the same answer, and the same bytes", (t) => {
  const counts = new Counts();
  for (let seed = 1; seed <= TRIALS; seed++) {
    const random = new Random(seed);
    const group = randomGroup(random);
    const ledger = new Ledger();
    addRandomMoney(random, ledger, group.lock, 0, 10_000, howMany(random));
    const { tip, cells } = ledger.at(random.int(9_000, 11_000));
    const request = randomRequest(random, group, { tip, cells });
    const answer = answerTo(request, [{ tip, cells }, { tip, cells }], ledger);
    // Another member's program, where nothing comes in the same order.
    const shuffled = (): NodeCells => ({ tip, cells: random.shuffled(cells) });
    const chosen = choose(request, [shuffled(), shuffled()]);
    if (chosen.outcome !== "chosen") {
      counts.add(chosen.reason);
      assert.deepEqual(chosen, answer, `seed ${seed}`);
      continue;
    }
    counts.add(areOldest(chosen, { tip, cells }, group) ? "built" : "built from the largest cells");
    const earlier = new Map(random.shuffled([...ledger.transactions]));
    const again = build(request, random.shuffled(chosen.cells), earlier);
    assert.ok(again.outcome === "built" && answer.outcome === "built", `seed ${seed}`);
    assert.equal(textOf(again), textOf(answer), `seed ${seed}`);
  }
  t.diagnostic(`${TRIALS} lists: ${counts}`);
  assert.ok(counts.of("built") > TRIALS / 2);
  assert.ok(counts.of("built from the largest cells") > 0);
});

test("whatever comes in later: a request's payment stays the same until one of its cells is spent", (t) => {
  const counts = new Counts();
  for (let seed = 1; seed <= TRIALS; seed++) {
    const random = new Random(seed);
    const group = randomGroup(random);
    const ledger = new Ledger();
    const head = random.int(8_000, 12_000);
    addRandomMoney(random, ledger, group.lock, 0, head, howMany(random));
    const node = ledger.at(head);
    const request = randomRequest(random, group, node);
    const chosen = choose(request, [node, node]);
    if (chosen.outcome !== "chosen") continue;
    // Rewards that lay there already can be spent one day, and new money comes in.
    const later = head + random.pick([1, random.int(1, 30), random.int(1, 8_000)]);
    addRandomMoney(random, ledger, group.lock, head + 1, later + 1, random.int(0, 10));
    const [one, two] = [ledger.at(later), ledger.at(random.int(head, later))];
    const again = choose(request, [one, two]);
    if (areOldest(chosen, node, group)) {
      counts.add("the same payment");
      assert.deepEqual(again, chosen, `seed ${seed}`);
    } else {
      // Then it can be another one, with new cells that are larger. But it still begins with the same cell.
      assert.ok(again.outcome === "chosen", `seed ${seed}`);
      assert.deepEqual(again.cells[0], chosen.cells[0], `seed ${seed}`);
      const isSame = JSON.stringify(namesOf(again)) === JSON.stringify(namesOf(chosen));
      counts.add(isSame ? "the same from the largest cells" : "another one from larger cells");
    }
  }
  t.diagnostic(`${TRIALS} requests: ${counts}`);
  assert.ok(counts.of("the same payment") > TRIALS / 2);
  assert.ok(counts.of("another one from larger cells") > 0);
});

/** One node: some blocks behind, and if it's faulty, without some of the cells. */
function nodeAt(random: Random, ledger: Ledger, head: number, isFaulty: boolean): NodeCells {
  const lag = random.pick([0, 0, 0, 1, 2, random.int(0, 40)]);
  const { tip, cells } = ledger.at(Math.max(0, head - lag));
  const missing = isFaulty ? random.pick([0.05, 0.3, 0.7]) : 0;
  return { tip, cells: cells.filter(() => !random.chance(missing)) };
}

/** What a member's two nodes list. One of them can be faulty, or both. */
function nodesAt(random: Random, ledger: Ledger, head: number, faulty: number): [NodeCells, NodeCells] {
  const which = random.shuffled([faulty > 0, faulty > 1]);
  return [nodeAt(random, ledger, head, which[0] === true), nodeAt(random, ledger, head, which[1] === true)];
}

interface Pair {
  readonly ledger: Ledger;
  readonly head: number;
  readonly request: PaymentRequest;
  readonly one: Built | Wait | Cannot;
  readonly two: Built | Wait | Cannot;
}

/** Two members' answers to one request, some blocks apart. In between money comes in, and other payments land. */
function pairOf(random: Random, faulty: () => number, isNamed: boolean): Pair {
  const group = randomGroup(random);
  const ledger = new Ledger();
  let head = random.int(8_000, 12_000);
  addRandomMoney(random, ledger, group.lock, 0, head, howMany(random));
  const asked = randomRequest(random, group, ledger.at(head));
  const seen = choose(asked, [ledger.at(head), ledger.at(head)]);
  const first = isNamed && seen.outcome === "chosen" ? (seen.cells[0] as LiveCell).out_point : null;
  const request = { ...asked, first };
  const one = answerTo(request, nodesAt(random, ledger, head, faulty()), ledger);

  const later = head + random.pick([0, random.int(0, 5), random.int(0, 60), random.int(0, 8_000)]);
  addRandomMoney(random, ledger, group.lock, head + 1, later + 1, random.int(0, 4));
  for (let i = random.pick([0, 0, 1, 2]); i > 0 && later > head; i--) {
    head = random.int(head + 1, later);
    const node = ledger.at(head);
    const other = answerTo(randomRequest(random, group, node), [node, node], ledger);
    if (other.outcome === "built") ledger.land(rawOf(other), BigInt(head), 10 + i);
  }
  head = later;
  return { ledger, head, request, one, two: answerTo(request, nodesAt(random, ledger, head, faulty()), ledger) };
}

/** What two answers to one request come to. The ledger itself says whether both could land. */
function compare({ ledger, head, one, two }: Pair): string {
  if (one.outcome !== "built" || two.outcome !== "built") {
    return [one, two].some(({ outcome }) => outcome === "wait") ? "one waits" : "there isn't enough money";
  }
  if (textOf(one) === textOf(two)) return "the same payment";
  const spent = (built: Built) => rawOf(built).inputs.map(({ previous_output: { tx_hash, index } }) => tx_hash + index);
  const shares = spent(one).some((point) => spent(two).includes(point));
  const landed = [one, two].filter((built, i) => ledger.land(rawOf(built), BigInt(head + 1), 20 + i));
  if (landed.length === 2) return "BOTH LAND";
  return shares ? "two that share a cell" : "the first can't land any more";
}

/** Compares many pairs, of which each program has at most so many nodes that miss cells. */
function comparePairs(faulty: number, isNamed: boolean): Counts {
  const counts = new Counts();
  for (let seed = 1; seed <= TRIALS; seed++) {
    const random = new Random(seed);
    counts.add(compare(pairOf(random, () => random.int(0, faulty), isNamed)));
  }
  return counts;
}

test("two programs whose nodes are some blocks apart: never two payments that both land", (t) => {
  const counts = comparePairs(0, false);
  t.diagnostic(`${TRIALS} pairs: ${counts}`);
  assert.equal(counts.of("BOTH LAND"), 0);
  assert.ok(counts.of("the same payment") > TRIALS / 3);
  assert.ok(counts.of("two that share a cell") > TRIALS / 50);
  assert.ok(counts.of("the first can't land any more") > TRIALS / 50);
});

test("one node of each program can miss cells: never two payments that both land", (t) => {
  const counts = comparePairs(1, false);
  t.diagnostic(`${TRIALS} pairs: ${counts}`);
  assert.equal(counts.of("BOTH LAND"), 0);
  assert.ok(counts.of("the same payment") > TRIALS / 5);
  assert.ok(counts.of("two that share a cell") > TRIALS / 20);
});

test("both nodes of a program miss the same cell: both can land, unless the request names its first cell", (t) => {
  const without = comparePairs(2, false);
  const named = comparePairs(2, true);
  t.diagnostic(`${TRIALS} pairs without the name: ${without}`);
  t.diagnostic(`${TRIALS} pairs with it: ${named}`);
  assert.ok(without.of("BOTH LAND") > 0);
  assert.equal(named.of("BOTH LAND"), 0);
  assert.ok(named.of("the same payment") > TRIALS / 10);
});
