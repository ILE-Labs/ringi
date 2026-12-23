// What a node says of the money at one address. The engine never asks for it: the program does, and hands it in.

import type { CellOutput, Hex, OutPoint } from "./sheet.ts";

/** A cell that nobody has spent yet, as a node's list has it. */
export interface LiveCell {
  readonly out_point: OutPoint;
  readonly output: CellOutput;
  readonly data: Hex;
  /** Where the chain has the transaction that made it: the block's number, and the place in that block. */
  readonly block: bigint;
  readonly place: number;
}

/** Everything that one node lists at an address, at one moment. */
export interface NodeCells {
  /** The number of the newest block that the list takes into account. */
  readonly tip: bigint;
  readonly cells: readonly LiveCell[];
}
