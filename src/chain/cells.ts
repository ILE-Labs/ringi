// The plain cells that the two nodes list at one address: CKB, and nothing else in them.

import type { LiveCell, NodeCells } from "../engine/cells.ts";
import type { CellOutput, Hex, OutPoint, Script } from "../engine/sheet.ts";
import { resultOf, type Question } from "./ask.ts";
import {
  big,
  bytes,
  cellOutput,
  changed,
  hexOf,
  listOf,
  listTip,
  nonsense,
  outPoint,
  record,
  small,
  type Block,
  type Form,
} from "./form.ts";
import { NodeTrouble, type Both } from "./nodes.ts";
import { both, hashAt, type Options, type Talk } from "./talk.ts";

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

/**
 * No type and no data. A cell with either can't be spent by Ringi, and anybody can send large ones to a group: a list
 * with all of them would take long, or be more than Ringi takes. So Ringi doesn't even ask for them.
 */
const PLAIN = { script_len_range: ["0x0", "0x1"], output_data_len_range: ["0x0", "0x1"] };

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
const listedCell = record<Listed>({
  out_point: outPoint,
  output: cellOutput,
  output_data: bytes(),
  block_number: big,
  tx_index: small,
});

/** Whether a cell comes later than another one in the order of a list: by block, place in the block, and position. */
const isAfter = (a: LiveCell, b: LiveCell): boolean => {
  if (a.block !== b.block) return a.block > b.block;
  if (a.place !== b.place) return a.place > b.place;
  return Number(a.out_point.index) > Number(b.out_point.index);
};

/** The newest block that a node's lists know of. They follow the chain, up to a few blocks behind. */
export const LIST_TIP: Question = { method: "get_indexer_tip", params: [] };
/** A line of the list of all transactions that spent or made a cell with the lock. */
const happened = record({ block_number: big });

/**
 * One node's whole list for one lock, oldest cell first, from the moment when this block was its newest. When something
 * has happened at the lock since, the pages don't fit together: each starts after the last cell of the page before, and
 * when that one has just been spent, an honest node leaves the next one out (`util/indexer/src/service.rs`, `skip(1)`).
 * A new block alone is no reason to start again. One comes about every ten seconds, and a page takes up to three.
 */
export async function readCells(talk: Talk, lock: Script, tip: Block): Promise<readonly LiveCell[]> {
  const { page: size, entries } = talk.limits;
  // Asked right after each page: the newest that happened at the lock, and whether the block that the list started from
  // is still in the chain.
  const checks: Question[] = [
    { method: "get_transactions", params: [searchFor(lock), "desc", "0x1"] },
    hashAt(tip.number),
  ];
  let after: readonly Hex[] = [];
  const cells: LiveCell[] = [];
  const known = new Set<string>();
  while (cells.length < entries) {
    const params = [searchFor(lock, PLAIN), "asc", hexOf(size), ...after];
    const replies = await talk.ask([LIST_TIP, { method: "get_cells", params }, ...checks]);
    const [listed, page, news, still] = replies.map(resultOf);
    // One name can stand for several machines, some of them behind.
    if (listTip(listed).number < tip.number || still !== tip.hash) throw changed();
    if (pageOf(happened, 1)(news).objects.some(({ block_number }) => block_number > tip.number)) throw changed();
    const { objects, last_cursor } = pageOf(listedCell, size)(page);
    for (const { out_point, output, output_data: data, block_number: block, tx_index: place } of objects) {
      const cell: LiveCell = Object.freeze({ out_point, output, data, block, place });
      const last = cells.at(-1);
      if (!sameScript(output.lock, lock) || output.type !== null || data !== "0x") throw nonsense();
      if (block > tip.number) throw nonsense();
      if (last !== undefined && !isAfter(cell, last)) throw nonsense();
      if (known.has(pointKey(out_point))) throw nonsense();
      known.add(pointKey(out_point));
      cells.push(cell);
    }
    if (objects.length < size) return Object.freeze(cells);
    after = [last_cursor];
  }
  throw new NodeTrouble("too-large");
}

async function readList(talk: Talk, lock: Script): Promise<NodeCells> {
  const [newest] = await talk.ask([LIST_TIP]);
  const tip = listTip(resultOf(newest));
  return Object.freeze({ tip: tip.number, cells: await readCells(talk, lock, tip) });
}

/** The plain cells at an address, as each of the two nodes lists them. Whoever uses them compares the two lists. */
export const plainCellsAt = (lock: Script, options: Options = {}): Promise<Both<{ list: NodeCells }>> =>
  both(options, async (talk) => ({ list: await talk.settle(() => readList(talk, lock)) }));
