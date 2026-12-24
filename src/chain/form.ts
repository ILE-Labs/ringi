// Reads what a node sent, field by field. Nothing of an answer is used before it has passed here: each form gives the
// value back typed, or throws. Fields that nobody asked for are left out.

import type { CellDep, CellInput, CellOutput, Hex, OutPoint, RawTransaction, Script } from "../engine/sheet.ts";
import { NodeTrouble } from "./nodes.ts";

export type Form<T> = (value: unknown) => T;

export const nonsense = (): NodeTrouble => new NodeTrouble("nonsense");
/** Something changed while Ringi asked, so that the answers don't fit together: start again (`settle` in `talk.ts`). */
export const changed = (): NodeTrouble => new NodeTrouble("unsettled");

/** A whole number as CKB takes it. */
export const hexOf = (n: bigint | number): Hex => `0x${n.toString(16)}`;

/** Bytes as CKB writes them: 0x and two small hexadecimal digits for each. */
export const bytes =
  (size?: number): Form<Hex> =>
  (value) => {
    if (
      typeof value !== "string" ||
      !value.startsWith("0x") ||
      value.length % 2 !== 0 ||
      (size !== undefined && value.length !== 2 + 2 * size) ||
      /[^0-9a-f]/.test(value.slice(2))
    ) {
      throw nonsense();
    }
    return value as Hex;
  };

/** A whole number as CKB writes it: 0x and no zero in front, so each number has one form only. */
export const uint =
  (bits: number): Form<Hex> =>
  (value) => {
    if (typeof value !== "string" || value.length > 2 + bits / 4 || !/^0x(?:0|[1-9a-f][0-9a-f]*)$/.test(value)) {
      throw nonsense();
    }
    return value as Hex;
  };

export const hash = bytes(32);
export const big: Form<bigint> = (value) => BigInt(uint(64)(value));
/** A position: in a block, or among a transaction's outputs. */
export const small: Form<number> = (value) => Number(uint(32)(value));

export const oneOf =
  <T extends string>(...names: readonly T[]): Form<T> =>
  (value) => {
    const name = names.find((name) => name === value);
    if (name === undefined) throw nonsense();
    return name;
  };

export const orNull =
  <T>(form: Form<T>): Form<T | null> =>
  (value) =>
    value === null ? null : form(value);

export const listOf =
  <T>(item: Form<T>, most = Infinity): Form<readonly T[]> =>
  (value) => {
    if (!Array.isArray(value) || value.length > most) throw nonsense();
    return Object.freeze(value.map((each: unknown) => item(each)));
  };

/** An object with at least these fields. What isn't an object has none of them, and no form takes a missing value. */
export const record =
  <T extends object>(fields: { readonly [K in keyof T]: Form<T[K]> }): Form<T> =>
  (value) => {
    const from = Object(value) as Readonly<Record<string, unknown>>;
    const read: Partial<T> = {};
    for (const name of Object.keys(fields) as (keyof T & string)[]) read[name] = fields[name](from[name]);
    return Object.freeze(read) as T;
  };

/** The hash types that the network's rules allow today (`util/constant/src/consensus.rs`). */
export const script = record<Script>({
  code_hash: hash,
  hash_type: oneOf("data", "type", "data1", "data2"),
  args: bytes(),
});
export const outPoint = record<OutPoint>({ tx_hash: hash, index: uint(32) });
export const cellOutput = record<CellOutput>({ capacity: uint(64), lock: script, type: orNull(script) });

export const rawTransaction = record<RawTransaction>({
  version: uint(32),
  cell_deps: listOf(record<CellDep>({ out_point: outPoint, dep_type: oneOf("code", "dep_group") })),
  header_deps: listOf(hash),
  inputs: listOf(record<CellInput>({ since: uint(64), previous_output: outPoint })),
  outputs: listOf(cellOutput),
  outputs_data: listOf(bytes()),
});

/** Which block. The number alone doesn't say it: when a block is undone, another one gets its number. */
export interface Block {
  readonly number: bigint;
  readonly hash: Hex;
}
/** The newest block of a node's chain, from `get_tip_header`. */
export const tipHeader = record<Block>({ number: big, hash });
const indexerTip = record({ block_number: big, block_hash: hash });
/** The newest block of a node's lists, from `get_indexer_tip`. */
export const listTip: Form<Block> = (value) => {
  const { block_number, block_hash } = indexerTip(value);
  return { number: block_number, hash: block_hash };
};
