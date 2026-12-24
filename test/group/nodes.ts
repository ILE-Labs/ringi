// Nodes that say what isn't so, made from what an honest one says.

import type { Hex, OutPoint, RawTransaction, Script } from "../../src/engine/index.ts";
import { isSameScript } from "../../src/engine/request.ts";
import { nameOf, type NodeSays } from "../../src/group/path.ts";
import { hexOf } from "../chain.ts";

/** It leaves some cells out of everything, as if they had never been. */
export const hidingCells = (says: NodeSays, isHidden: (point: OutPoint) => boolean): NodeSays => ({
  ...says,
  there: says.there.filter((point) => !isHidden(point)),
  cells: says.cells.filter(({ out_point }) => !isHidden(out_point)),
});

/** It leaves some cells out of its list of cells only: a waiting payment spends them. */
export const notListing = (says: NodeSays, isHidden: (point: OutPoint) => boolean): NodeSays => ({
  ...says,
  cells: says.cells.filter(({ out_point }) => !isHidden(out_point)),
});

/** It has one of the payments in another block, of the same height. */
export const inOtherBlock = (says: NodeSays, payment: Hex): NodeSays => ({
  ...says,
  past: says.past.map((past) =>
    past.hash === payment ? { ...past, block: { ...past.block, hash: `0xfb${past.block.hash.slice(4)}` } } : past,
  ),
});

/** Whichever of the two is asked first. */
export const eitherWay = (one: NodeSays, two: NodeSays): readonly (readonly [NodeSays, NodeSays])[] => [[one, two], [two, one]];

/** It shows a payment, in this block, that the chain has never seen. */
export function withPayment(says: NodeSays, lock: Script, hash: Hex, transaction: RawTransaction, block: bigint): NodeSays {
  // Somebody may have really made it since.
  if (says.past.some((past) => past.hash === hash)) return says;
  const spent = new Set(transaction.inputs.map(({ previous_output }) => nameOf(previous_output)));
  const made = transaction.outputs.flatMap((output, i) =>
    isSameScript(output.lock, lock) ? [{ output, data: transaction.outputs_data[i] as Hex, out_point: { tx_hash: hash, index: hexOf(i) } }] : [],
  );
  const rest = hidingCells(says, (point) => spent.has(nameOf(point)));
  const plain = made.filter(({ output, data }) => output.type === null && data === "0x");
  return {
    tip: says.tip,
    there: [...rest.there, ...made.map(({ out_point }) => out_point)],
    cells: [...rest.cells, ...plain.map((each) => ({ ...each, block, place: 1 }))],
    past: [...says.past, { hash, transaction, block: { number: block, hash: `0xfa${hash.slice(4)}`, time: 0 }, place: 1 }],
  };
}
