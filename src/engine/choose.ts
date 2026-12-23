// Which of the group's cells a payment spends. A cell can be spent once only. So two payments for one request, built by
// programs that never spoke, can't both land if they share a cell, and that's what the rules here are for.
//
//   1. The start. The first look at a new request starts with the group's oldest cell, and both nodes have to name the
//      same one. From then on the request names it, and every payment for the request spends it: that alone keeps a
//      request from being paid twice, whatever anybody has or hasn't heard, and whatever else a node gets wrong.
//   2. The rest. Then the oldest ones that both nodes list, until there's enough. A cell that only one of them lists is
//      left out, and if it's needed, the answer is to wait.
//   3. The order. The oldest cell is the one that could be spent before all others. That never changes, so whatever a
//      later look adds comes last. By a cell's own age, a miner's reward would push in front of others on the day it
//      can be spent, and two looks around that day would start with different cells.

import type { LiveCell, NodeCells } from "./cells.ts";
import { Stopped, wait, type Wait } from "./reasons.ts";
import { isSameScript, termsOf, type PaymentRequest, type Terms } from "./request.ts";
import { DEPTH, REWARD_DEPTH } from "./rules.ts";
import type { OutPoint, Script } from "./sheet.ts";
import { Budget } from "./transaction.ts";

export interface Chosen {
  readonly outcome: "chosen";
  /** The cells to spend, the oldest first: that's the one for a new request to name. */
  readonly cells: readonly LiveCell[];
}

/** The first transaction of every block but the very first pays the block's miner. */
const isReward = ({ block, place }: LiveCell): boolean =>
  place === 0 && block > 0n;

/** The number of the newest block with which this cell is old enough. */
const spendableFrom = (cell: LiveCell): bigint =>
  cell.block + (isReward(cell) ? REWARD_DEPTH : DEPTH);

/** Everything a node says of one of the group's plain cells: the same text from two nodes that agree on it. */
const textOf = ({ block, place, out_point, output }: LiveCell): string =>
  `${block} ${place} ${out_point.tx_hash} ${out_point.index} ${output.capacity}`;

const compare = <T extends bigint | number | string>(a: T, b: T): number =>
  a < b ? -1 : a > b ? 1 : 0;

const byAge = (a: LiveCell, b: LiveCell): number =>
  compare(spendableFrom(a), spendableFrom(b)) ||
  // Those that tie are of one block, or one of them is an earlier block's reward: that has the first place.
  compare(a.place, b.place) ||
  compare(Number(a.out_point.index), Number(b.out_point.index)) ||
  // Only a node that contradicts itself gets here. Any order will do, as long as it isn't the list's own.
  compare(textOf(a), textOf(b));

export const isSamePoint = (a: OutPoint, b: OutPoint): boolean =>
  a.tx_hash === b.tx_hash && a.index === b.index;

/** What a cell is, wherever it lies. */
export type Cell = Omit<LiveCell, "block" | "place">;

export const isAt = ({ out_point }: Cell, point: OutPoint): boolean =>
  isSamePoint(out_point, point);

/** Whether a cell holds the group's money and nothing else. */
export const isPlain = ({ output, data }: Cell, lock: Script): boolean =>
  isSameScript(output.lock, lock) && output.type === null && data === "0x";

/** Cells in the order in which they're spent, each out point once. */
export function inOrder(cells: readonly LiveCell[]): LiveCell[] {
  const points = new Set<string>();
  return cells.toSorted(byAge).filter(({ out_point: { tx_hash, index } }) => {
    const isNew = !points.has(tx_hash + index);
    points.add(tx_hash + index);
    return isNew;
  });
}

export const sumOf = (cells: readonly Cell[]): bigint =>
  cells.reduce((all, { output }) => all + BigInt(output.capacity), 0n);

/** The same cells with the one that a request names before all others. Without that one, none of them is of any use. */
function startingAt(first: OutPoint | null, cells: readonly LiveCell[]): readonly LiveCell[] {
  if (first === null) return cells;
  const named = cells.filter((cell) => isAt(cell, first));
  return named.length === 0 ? [] : [...named, ...cells.filter((cell) => !isAt(cell, first))];
}

/** How many cells it takes, from the first on, until the amount works. Null if it doesn't, even with all of them. */
function enough(cells: readonly LiveCell[], budget: Budget): number | null {
  let shannons = 0n;
  for (const [i, { output }] of cells.entries()) {
    shannons += BigInt(output.capacity);
    if (budget.changeFrom(i + 1, shannons) !== null) return i + 1;
  }
  return null;
}

/** One of the group's plain cells as it's handed out: a copy, which nobody can change. */
const copyOf = (
  { out_point: { tx_hash, index }, output, block, place }: LiveCell,
  lock: Script,
): LiveCell =>
  Object.freeze({
    out_point: Object.freeze({ tx_hash, index }),
    output: Object.freeze({ capacity: output.capacity, lock, type: null }),
    data: "0x",
    block,
    place,
  });

/** Why these cells aren't enough, which are all that the group can spend now, and which amounts would work. */
function shortage(
  { amount }: Terms,
  budget: Budget,
  cells: readonly LiveCell[],
): Stopped {
  const has = sumOf(cells);
  const usable = cells.slice(0, budget.mostCells);
  const amounts = { ...budget.amountsFrom(usable.length, sumOf(usable)), has };
  if (enough(cells, budget) !== null) return new Stopped("money.many-cells", amounts);
  const { exactly } = budget.amountsFrom(cells.length, has);
  const isLeftOver = exactly !== null && amount < exactly;
  return new Stopped(isLeftOver ? "money.left-over" : "money.not-enough", amounts);
}

export function chooseCells(
  request: PaymentRequest,
  nodes: readonly [NodeCells, NodeCells],
): Chosen | Wait {
  const terms = termsOf(request);
  const { lock, first } = terms;
  const lists = nodes.map(({ cells }) =>
    inOrder(cells.filter((cell) => isPlain(cell, lock))),
  );
  const [one, two] = nodes;
  const tip = one.tip < two.tip ? one.tip : two.tip;
  const isOld = (cell: LiveCell) => spendableFrom(cell) <= tip;
  const old = lists.map((list) => list.filter(isOld));

  if (first === null) {
    const [oldest, other] = old.map(([cell]) => cell);
    if ((oldest && textOf(oldest)) !== (other && textOf(other))) return wait("nodes.oldest");
  } else if (!lists.some((list) => list.some((cell) => isAt(cell, first)))) {
    throw new Stopped("request.spent");
  }

  const texts = old.map((list) => new Set(list.map(textOf)));
  const both = (old[0] ?? []).filter((cell) => texts[1]?.has(textOf(cell)));
  const usable = startingAt(first, both);
  const budget = new Budget(terms);
  const count = enough(usable.slice(0, budget.mostCells), budget);
  if (count !== null) {
    const cells = inOrder(usable.slice(0, count)).map((cell) => copyOf(cell, lock));
    return Object.freeze({ outcome: "chosen", cells: Object.freeze(cells) });
  }
  if (texts.some(({ size }) => size > both.length)) return wait("nodes.cells");
  const fresh = inOrder(lists.flat().filter((cell) => !isOld(cell)));
  const later = startingAt(first, [...both, ...fresh]).slice(0, budget.mostCells);
  const [newest] = later.slice(0, enough(later, budget) ?? 0).toSorted(byAge).toReversed();
  if (newest !== undefined) return wait("money.too-new", spendableFrom(newest));
  throw shortage(terms, budget, usable);
}
