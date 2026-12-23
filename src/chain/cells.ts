// The plain cells that the two nodes list at one address: CKB, and nothing else in them.

import type { LiveCell, NodeCells } from "../engine/cells.ts";
import type { CellOutput, Hex, OutPoint, Script } from "../engine/sheet.ts";
import { big, bytes, cellOutput, listOf, nonsense, outPoint, record, small, type Block, type Form } from "./form.ts";
import { NodeTrouble, type Both } from "./nodes.ts";
import { LISTS, both, sameBlock, type Options, type Talk } from "./talk.ts";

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
const listed = record<Listed>({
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

/**
 * One node's whole list for one lock, oldest cell first, or null when the chain moved on meanwhile. Every page has to
 * be from the same newest block. A page starts after the last cell of the page before, and when that cell has just been
 * spent, an honest node leaves the next one out (`util/indexer/src/service.rs`, `skip(1)`).
 */
async function readList(talk: Talk, lock: Script): Promise<NodeCells | null> {
  const { page: size, entries } = talk.limits;
  let start: Block | null = null;
  let after: readonly Hex[] = [];
  const cells: LiveCell[] = [];
  const known = new Set<string>();
  while (cells.length < entries) {
    const params = [searchFor(lock, PLAIN), "asc", `0x${size.toString(16)}`, ...after];
    const page = await talk.askAtOnce(LISTS, [{ method: "get_cells", params }]);
    if (page === null || !sameBlock(page.tip, (start ??= page.tip))) return null;
    const { objects, last_cursor } = pageOf(listed, size)(page.results[0]);
    for (const { out_point, output, output_data: data, block_number: block, tx_index: place } of objects) {
      const cell: LiveCell = Object.freeze({ out_point, output, data, block, place });
      const last = cells.at(-1);
      if (!sameScript(output.lock, lock) || output.type !== null || data !== "0x") throw nonsense();
      if (block > start.number) throw nonsense();
      if (last !== undefined && !isAfter(cell, last)) throw nonsense();
      if (known.has(pointKey(out_point))) throw nonsense();
      known.add(pointKey(out_point));
      cells.push(cell);
    }
    if (objects.length < size) return Object.freeze({ tip: start.number, cells: Object.freeze(cells) });
    after = [last_cursor];
  }
  throw new NodeTrouble("too-large");
}

/** The plain cells at an address, as each of the two nodes lists them. Whoever uses them compares the two lists. */
export const plainCellsAt = (lock: Script, options: Options = {}): Promise<Both<{ list: NodeCells }>> =>
  both(options, async (talk) => ({ list: await talk.settle(() => readList(talk, lock)) }));
