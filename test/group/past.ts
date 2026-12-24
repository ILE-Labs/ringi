// A group's past as a node tells it, made by hand for the tests: the hashes are the test's own.

import type { Hex, LiveCell, OutPoint, RawTransaction, Script } from "../../src/engine/index.ts";
import type { NodeSays, Past } from "../../src/group/path.ts";
import { groupOf, hexOf, type Output } from "../chain.ts";
import { AT } from "./items.ts";

export const OWN: Script = groupOf().lock;

/** The hash that a number stands for. */
export const hashOf = (number: number): Hex => `0x${number.toString(16).padStart(64, "0")}`;
/** An output of the payment with this number. */
export const cellOf = (number: number, index = 0): OutPoint => ({ tx_hash: hashOf(number), index: hexOf(index) });

export const outputs = (all: readonly Output[]): Pick<RawTransaction, "outputs" | "outputs_data"> => ({
  outputs: all.map(({ shannons, lock, type = null }) => ({ capacity: hexOf(shannons), lock, type })),
  outputs_data: all.map(({ data = "0x" }) => data),
});

/** Ten seconds to a block. */
export const timeOf = (block: number): number => AT + 10_000 * block;

export function past(number: number, block: number, spends: readonly OutPoint[], gives: readonly Output[], place = 1): Past {
  return {
    hash: hashOf(number),
    transaction: {
      version: "0x0",
      cell_deps: [],
      header_deps: [],
      inputs: spends.map((previous_output) => ({ since: "0x0", previous_output })),
      ...outputs(gives),
    },
    block: { number: BigInt(block), hash: hashOf(0xb10c0000 + block), time: timeOf(block) },
    place,
  };
}

/** A node at this block. `there` and `cells` are the names of cells; those in `cells` hold 1,000 CKB each. */
export function nodeSays(
  tip: number,
  changes: { readonly there?: readonly OutPoint[]; readonly cells?: readonly OutPoint[]; readonly past?: readonly Past[] } = {},
): NodeSays {
  const { there = [], cells = there, past = [] } = changes;
  const lives = cells.map((out_point): LiveCell => ({
    out_point,
    output: { capacity: hexOf(1_000_00000000n), lock: OWN, type: null },
    data: "0x",
    block: 1n,
    place: 1,
  }));
  return { tip: BigInt(tip), there, cells: lives, past };
}
