// Strict reading of a transaction in the form that Neuron's files have (models/chain/transaction.ts and those beside
// it). A value is taken only if it's written as Neuron writes it, or as this program does.

import { HASH_TYPES } from "../engine/molecule.ts";
import type { CellDep, Hex, OutPoint, RawTransaction, Script } from "../engine/sheet.ts";
import { Stop } from "./reasons.ts";

export type Fields = Readonly<Record<string, unknown>>;

export const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const isBytes = (value: unknown, size?: number): value is Hex =>
  typeof value === "string" &&
  value.length % 2 === 0 &&
  (size === undefined || value.length === 2 + 2 * size) &&
  /^0x[0-9a-f]*$/.test(value);

function need(ok: boolean): asserts ok {
  if (!ok) throw new Stop("file.foreign");
}

function fields(value: unknown): Fields {
  need(isFields(value));
  return value;
}

function list(value: unknown): readonly unknown[] {
  need(Array.isArray(value));
  return value;
}

function bytes(value: unknown, size?: number): Hex {
  need(isBytes(value, size));
  return value;
}

/** Neuron writes "11" where this program writes "0xb". The digits are counted before anything is computed from them. */
function number(value: unknown, bits: 32 | 64): Hex {
  need(typeof value === "string" && /^(?:0|[1-9]\d{0,19}|0x(?:0|[1-9a-f][0-9a-f]{0,15}))$/.test(value));
  const read = BigInt(value);
  need(read < 1n << BigInt(bits));
  return `0x${read.toString(16)}`;
}

function hashType(value: unknown): Script["hash_type"] {
  need(typeof value === "string" && Object.hasOwn(HASH_TYPES, value));
  return value as Script["hash_type"];
}

function depType(value: unknown): CellDep["dep_type"] {
  need(value === "code" || value === "depGroup");
  return value === "code" ? "code" : "dep_group";
}

function outPoint(value: unknown): OutPoint {
  const { txHash, index } = fields(value);
  return { tx_hash: bytes(txHash, 32), index: number(index, 32) };
}

function script(value: unknown): Script {
  const { codeHash, hashType: type, args } = fields(value);
  return { code_hash: bytes(codeHash, 32), hash_type: hashType(type), args: bytes(args) };
}

/** Everything that the transaction's hash covers, and nothing of the rest. Throws `Stop` for any other form. */
export function transactionIn(value: unknown): RawTransaction {
  const tx = fields(value);
  return {
    version: number(tx.version, 32),
    cell_deps: list(tx.cellDeps).map((each) => {
      const dep = fields(each);
      return { out_point: outPoint(dep.outPoint), dep_type: depType(dep.depType) };
    }),
    header_deps: list(tx.headerDeps).map((hash) => bytes(hash, 32)),
    inputs: list(tx.inputs).map((each) => {
      const input = fields(each);
      return { since: number(input.since, 64), previous_output: outPoint(input.previousOutput) };
    }),
    outputs: list(tx.outputs).map((each) => {
      const { capacity, lock, type } = fields(each);
      return {
        capacity: number(capacity, 64),
        lock: script(lock),
        // Neuron leaves the field out of payments that it made itself.
        type: type === null || type === undefined ? null : script(type),
      };
    }),
    outputs_data: list(tx.outputsData).map((data) => bytes(data)),
  };
}
