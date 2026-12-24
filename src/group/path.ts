// Where a request's path is. It starts at the cell that the request names. Whatever spent that cell gave something back
// to the group, or nothing: the first plain cell of it is where the path goes on. Every payment for the request spends
// the cell where its path stands. A cell can be spent once only, so whoever builds the next payment has every earlier
// one before them, and sees whether the request was paid.

import type { NodeCells } from "../engine/cells.ts";
import { isPlain } from "../engine/choose.ts";
import type { Hex, OutPoint, RawTransaction, Script } from "../engine/sheet.ts";
import { DEPTH } from "../engine/rules.ts";

export interface Block {
  readonly number: bigint;
  readonly hash: Hex;
  /** In milliseconds, as the block itself says. */
  readonly time: number;
}

/** A payment that spent at least one of the group's cells, and where the chain has it. */
export interface Past {
  readonly hash: Hex;
  readonly transaction: RawTransaction;
  readonly block: Block;
  /** Its place in the block. */
  readonly place: number;
}

/** What one node says of the group's lock, all of it from one moment. */
export interface NodeSays extends NodeCells {
  /**
   * Every cell with this lock that was made and hasn't been spent. Only this says whether a cell is there: a node can be
   * set to leave out of `cells` whatever a waiting payment spends, and that payment may never land.
   */
  readonly there: readonly OutPoint[];
  /** Every payment that ever spent one of the group's cells. */
  readonly past: readonly Past[];
}

/** One text for each cell. */
export const nameOf = ({ tx_hash, index }: OutPoint): string => `${tx_hash}:${index}`;

/** The same, made ready for looking things up. */
export interface View {
  readonly tip: bigint;
  readonly there: ReadonlySet<string>;
  /** The plain cells that a new payment may spend. */
  readonly listed: ReadonlySet<string>;
  readonly spentBy: ReadonlyMap<string, Past>;
  readonly byHash: ReadonlyMap<Hex, Past>;
  readonly says: NodeSays;
}

export const byAge = (a: Past, b: Past): number =>
  Number(a.block.number - b.block.number) || a.place - b.place || (a.hash < b.hash ? -1 : a.hash > b.hash ? 1 : 0);

export function viewOf(says: NodeSays): View {
  const spentBy = new Map<string, Past>();
  const byHash = new Map<Hex, Past>();
  for (const past of says.past.toSorted(byAge)) {
    // Each payment lands once, and each cell is spent once. For a node that contradicts itself, the first one stays.
    if (byHash.has(past.hash)) continue;
    byHash.set(past.hash, past);
    for (const { previous_output } of past.transaction.inputs) {
      const name = nameOf(previous_output);
      if (!spentBy.has(name)) spentBy.set(name, past);
    }
  }
  const there = new Set(says.there.map(nameOf));
  const listed = new Set(says.cells.map(({ out_point }) => nameOf(out_point)));
  return { tip: says.tip, there, listed, spentBy, byHash, says };
}

export interface Path {
  /** The payments on it, the first one first. */
  readonly payments: readonly Past[];
  /** The cell where it stands. Null if the last payment gave nothing back that it could go on with. */
  readonly at: OutPoint | null;
  /** Whether that cell is there. If not, and nothing spent it, its block may have been undone. */
  readonly isThere: boolean;
}

/** The first plain cell that a payment gave back to the group. */
export function backFrom({ hash, transaction: { outputs, outputs_data } }: Past, lock: Script): OutPoint | null {
  for (const [i, output] of outputs.entries()) {
    const out_point: OutPoint = { tx_hash: hash, index: `0x${i.toString(16)}` };
    const data = outputs_data[i];
    if (data !== undefined && isPlain({ out_point, output, data }, lock)) return out_point;
  }
  return null;
}

export function pathFrom(first: OutPoint, view: View, lock: Script): Path {
  const payments: Past[] = [];
  const seen = new Set<Hex>();
  let at: OutPoint | null = first;
  while (at !== null) {
    const next = view.spentBy.get(nameOf(at));
    if (next === undefined) return { payments, at, isThere: view.there.has(nameOf(at)) };
    // A hash can't be in a payment that comes before its own, unless somebody made the hashes up.
    if (seen.has(next.hash)) break;
    seen.add(next.hash);
    payments.push(next);
    at = backFrom(next, lock);
  }
  return { payments, at: null, isThere: false };
}

/** Whether two nodes have a path at the same place. */
export const isSamePlace = (a: Path, b: Path): boolean =>
  a.at === null || b.at === null
    ? a.at === b.at && a.payments.at(-1)?.hash === b.payments.at(-1)?.hash
    : nameOf(a.at) === nameOf(b.at) && a.isThere === b.isThere;

/** What's known of a payment that at least one node has in a block. */
export interface Sighting {
  readonly past: Past;
  readonly block: Block;
  /** How many blocks lie on top of its own, by the node that's further behind. */
  readonly depth: bigint;
  /** Whether both nodes have it in the same block. */
  readonly byBoth: boolean;
  /** Both do, and the block is so deep that it stays. */
  readonly isSettled: boolean;
}

/** The two nodes' views, without one that's silent. */
export interface Chain {
  readonly views: readonly View[];
  /** The number of the newest block, by the node that's further behind. */
  readonly tip: bigint;
}

export function chainOf(nodes: readonly (NodeSays | null)[]): Chain {
  const views = nodes.flatMap((says) => (says === null ? [] : [viewOf(says)]));
  const tips = views.map(({ tip }) => tip);
  return { views, tip: tips.reduce((a, b) => (a < b ? a : b), tips[0] ?? 0n) };
}

/** The later block first. Nothing here may depend on which of the nodes was asked first, whatever a wrong one says. */
const byLateness = (a: Past, b: Past): number =>
  Number(b.block.number - a.block.number) ||
  (a.block.hash < b.block.hash ? -1 : a.block.hash > b.block.hash ? 1 : b.place - a.place || b.block.time - a.block.time);

/** Where the chain has a payment. Null if no node knows of it. */
export function sightingOf(hash: Hex, { views, tip }: Chain): Sighting | null {
  const seen = views.flatMap(({ byHash }) => byHash.get(hash) ?? []);
  // Two nodes with different blocks: the later one, so that nothing looks deeper than it may be.
  const [last] = seen.toSorted(byLateness);
  if (last === undefined) return null;
  const { block } = last;
  const byBoth = seen.length === 2 && seen.every((each) => each.block.hash === block.hash);
  const depth = tip > block.number ? tip - block.number : 0n;
  return { past: last, block, depth, byBoth, isSettled: byBoth && depth >= DEPTH };
}
