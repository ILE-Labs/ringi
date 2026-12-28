// The one transaction that pays a request from given cells: the payee first, then the change, and a fee that's known
// before anybody signs.

import { sizeOnceSigned } from "./finish.ts";
import { depOf } from "./networks.ts";
import type { Amounts } from "./reasons.ts";
import { NETWORK, type Terms } from "./request.ts";
import { MOST_CELLS, TRANSACTION_BYTES, feeFor, leastFor } from "./rules.ts";
import type { CellOutput, Hex, OutPoint, Script, Transaction } from "./sheet.ts";

const hexOf = (value: bigint): Hex => `0x${value.toString(16)}`;

const holding = (shannons: bigint, lock: Script): CellOutput => ({
  capacity: hexOf(shannons),
  lock,
  type: null,
});

/** The transaction as a file has it: nothing is signed yet. Without change, nothing comes back to the group. */
export function transactionFor(
  { kind, lock, payee, amount }: Terms,
  cells: readonly OutPoint[],
  change: bigint,
): Transaction {
  const outputs = [holding(amount, payee)];
  if (change > 0n) outputs.push(holding(change, lock));
  return {
    version: "0x0",
    cell_deps: [depOf(kind, NETWORK)],
    header_deps: [],
    inputs: cells.map(({ tx_hash, index }) => ({
      since: "0x0",
      previous_output: { tx_hash, index },
    })),
    outputs,
    outputs_data: outputs.map(() => "0x"),
    // One for each input: the wallets sign as many, and what they sign covers their number.
    witnesses: cells.map(() => "0x"),
  };
}

const NO_POINT: OutPoint = { tx_hash: `0x${"00".repeat(32)}`, index: "0x0" };
const NO_TEMPLATE = { lock: null, input_type: null, output_type: null };

/** What works with how many cells, and what doesn't. */
export class Budget {
  readonly #terms: Terms;
  /** The least that the group's own cell, the change, has to hold. */
  readonly #leastChange: bigint;
  /** The bytes with one input, by whether there's change; and what each further input adds. */
  readonly #first: readonly [without: number, with_: number];
  readonly #further: number;

  constructor(terms: Terms) {
    // An amount takes 8 bytes, whatever it is, so any will do. The one that's asked for could be too large for a cell.
    const sample = { ...terms, amount: 0n };
    const measure = (inputs: number, change: bigint): number =>
      sizeOnceSigned(
        transactionFor(sample, Array<OutPoint>(inputs).fill(NO_POINT), change),
        [{ first: 0, rule: terms.rule, template: NO_TEMPLATE }],
      );
    this.#terms = terms;
    this.#leastChange = leastFor(terms.lock);
    this.#first = [measure(1, 0n), measure(1, 1n)];
    this.#further = measure(2, 0n) - measure(1, 0n);
  }

  /** The fee is for the finished transaction. Who will sign isn't known yet, so it covers the largest signatures. */
  #fee(cells: number, withChange: boolean): bigint {
    const first = this.#first[withChange ? 1 : 0];
    return feeFor(first + (cells - 1) * this.#further);
  }

  /** How many cells a payment spends at most. If the payee has a very long lock, a node takes fewer, or none. */
  get mostCells(): number {
    const taken = 1 + Math.floor((TRANSACTION_BYTES - this.#first[1]) / this.#further);
    return Math.max(0, Math.min(MOST_CELLS, taken));
  }

  /** What comes back to the group from cells that hold so much together. Null if the amount doesn't work with them. */
  changeFrom(cells: number, shannons: bigint): bigint | null {
    const rest = shannons - this.#terms.amount;
    const change = rest - this.#fee(cells, true);
    if (change >= this.#leastChange) return change;
    return rest === this.#fee(cells, false) ? 0n : null;
  }

  /**
   * The amounts that work with these cells. Any amount up to `most` does: at the latest with all of them, enough is
   * left for the change's cell.
   */
  amountsFrom(cells: number, shannons: bigint): Required<Amounts> {
    const least = leastFor(this.#terms.payee);
    const orNull = (amount: bigint) =>
      cells > 0 && amount >= least ? amount : null;
    return {
      least,
      has: shannons,
      most: orNull(shannons - this.#fee(cells, true) - this.#leastChange),
      exactly: orNull(shannons - this.#fee(cells, false)),
    };
  }
}
