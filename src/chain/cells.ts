// Everything that the two nodes list at one address: the group's money, and whatever strangers sent there.

import type { LiveCell, NodeCells } from "../engine/cells.ts";
import type { CellOutput, Hex, OutPoint, Script } from "../engine/sheet.ts";
import { ask, both, resultOf, type Question } from "./ask.ts";
import { big, bytes, cellOutput, listOf, listTip, nonsense, outPoint, record, small, type Form, type Tip } from "./form.ts";
import { LIMITS, NODES, NodeTrouble, type Both, type Limits, type Nodes } from "./nodes.ts";

export interface Options {
  readonly nodes?: Nodes;
  readonly limits?: Limits;
}

/** What a cell is known by: its transaction and its position there, whatever way the position is written. */
export const pointKey = ({ tx_hash, index }: OutPoint): string => `${tx_hash}:${BigInt(index)}`;

export const sameScript = (a: Script, b: Script): boolean =>
  a.code_hash === b.code_hash && a.hash_type === b.hash_type && a.args === b.args;

/** A list's question for one lock. Without "exact", a node also lists locks whose args only start the same way. */
export const searchFor = ({ code_hash, hash_type, args }: Script, filter?: object) => ({
  script: { code_hash, hash_type, args },
  script_type: "lock",
  script_search_mode: "exact",
  ...(filter === undefined ? {} : { filter }),
});

/** One page of a list, from `get_cells` or `get_transactions`. The cursor names its last entry. */
export interface Page<T> {
  readonly objects: readonly T[];
  readonly last_cursor: Hex;
}
export const pageOf = <T>(item: Form<T>, most: number): Form<Page<T>> =>
  record({ objects: listOf(item, most), last_cursor: bytes() });

interface Listed {
  readonly out_point: OutPoint;
  readonly output: CellOutput;
  readonly output_data: Hex;
  readonly block_number: bigint;
  readonly tx_index: number;
}
const listed = record<Listed>({
  out_point: outPoint,
  output: cellOutput,
  output_data: bytes(),
  block_number: big,
  tx_index: small,
});

const LIST_TIP: Question = { method: "get_indexer_tip", params: [] };

/** Whether a cell comes later than another one in the order of a list: by block, place in the block, and position. */
const isAfter = (a: LiveCell, b: LiveCell): boolean => {
  if (a.block !== b.block) return a.block > b.block;
  if (a.place !== b.place) return a.place > b.place;
  return Number(a.out_point.index) > Number(b.out_point.index);
};

const sameTip = (a: Tip, b: Tip): boolean => a.number === b.number && a.hash === b.hash;

/**
 * One node's whole list for one lock, oldest cell first, or null when the chain moved on meanwhile. Every page has to
 * be from the same newest block. A page starts after the last cell of the page before, and when that cell has just been
 * spent, an honest node leaves the next one out (`util/indexer/src/service.rs`, `skip(1)`).
 */
async function readList(node: string, lock: Script, limits: Limits, until: number): Promise<NodeCells | null> {
  let start: Tip | null = null;
  let after: readonly Hex[] = [];
  const cells: LiveCell[] = [];
  const known = new Set<string>();
  while (cells.length < limits.entries) {
    const seconds = Math.max(0, Math.min(limits.seconds, (until - performance.now()) / 1000));
    const params = [searchFor(lock), "asc", `0x${limits.page.toString(16)}`, ...after];
    const questions = [LIST_TIP, { method: "get_cells", params }, LIST_TIP];
    const [before, page, then] = await ask(node, questions, { seconds, bytes: limits.bytes });
    const tip = listTip(resultOf(before));
    const { objects, last_cursor } = pageOf(listed, limits.page)(resultOf(page));
    if (!sameTip(tip, listTip(resultOf(then))) || !sameTip(tip, (start ??= tip))) return null;
    for (const { out_point, output, output_data: data, block_number: block, tx_index: place } of objects) {
      const cell: LiveCell = Object.freeze({ out_point, output, data, block, place });
      const last = cells.at(-1);
      if (!sameScript(output.lock, lock) || block > tip.number) throw nonsense();
      if (last !== undefined && !isAfter(cell, last)) throw nonsense();
      if (known.has(pointKey(out_point))) throw nonsense();
      known.add(pointKey(out_point));
      cells.push(cell);
    }
    if (objects.length < limits.page) return Object.freeze({ tip: tip.number, cells: Object.freeze(cells) });
    after = [last_cursor];
  }
  throw new NodeTrouble("too-large");
}

async function listOfNode(node: string, lock: Script, limits: Limits): Promise<NodeCells> {
  const until = performance.now() + limits.secondsInAll * 1000;
  for (let start = 0; start < limits.starts; start++) {
    const list = await readList(node, lock, limits, until);
    if (list !== null) return list;
  }
  throw new NodeTrouble("unsettled");
}

/** The cells at an address, as each of the two nodes lists them. Whoever uses them compares the two lists. */
export const cellsAt = (lock: Script, { nodes = NODES, limits = LIMITS }: Options = {}): Promise<Both<{ list: NodeCells }>> =>
  both(nodes, async (node) => ({ list: await listOfNode(node, lock, limits) }));
