// The CKB types as Molecule bytes (RFC 0008), for hashing, and strict reading of the one Molecule type a file carries,
// WitnessArgs. The layouts are those of ckb v0.210.0's blockchain.mol (specification, section 1.1).

import { bytesToHex, concatBytes, hexToBytes } from "@noble/hashes/utils.js";

import type {
  CellDep,
  CellInput,
  CellOutput,
  Header,
  Hex,
  OutPoint,
  RawTransaction,
  Script,
} from "./sheet.ts";

export const toBytes = (hex: Hex): Uint8Array => hexToBytes(hex.slice(2));
export const toHex = (bytes: Uint8Array): Hex => `0x${bytesToHex(bytes)}`;

/** The number of bytes a hex string stands for. */
export const sizeOf = (hex: Hex): number => (hex.length - 2) / 2;

export const HASH_TYPES = { data: 0, type: 1, data1: 2, data2: 4 } as const;
const DEP_TYPES = { code: 0, dep_group: 1 } as const;

/** A number as little-endian bytes. */
export function uint(value: Hex | number, size: number): Uint8Array {
  const digits = BigInt(value).toString(16).padStart(2 * size, "0");
  if (digits.length !== 2 * size) {
    throw new RangeError(`the number doesn't fit in ${size} bytes`);
  }
  return hexToBytes(digits).reverse();
}

/** Molecule's Bytes: the length, then the bytes. */
export const encodeBytes = (bytes: Uint8Array): Uint8Array =>
  concatBytes(uint(bytes.length, 4), bytes);

/** A vector of items of one fixed size: their number, then the items. */
const fixedVector = (items: readonly Uint8Array[]): Uint8Array =>
  concatBytes(uint(items.length, 4), ...items);

/** A table, or a vector of items of any size: the whole size, where each item starts, then the items. */
function table(items: readonly Uint8Array[]): Uint8Array {
  let end = 4 + 4 * items.length;
  const starts = items.map((item) => {
    const start = uint(end, 4);
    end += item.length;
    return start;
  });
  return concatBytes(uint(end, 4), ...starts, ...items);
}

export const encodeScript = (script: Script): Uint8Array =>
  table([
    toBytes(script.code_hash),
    Uint8Array.of(HASH_TYPES[script.hash_type]),
    encodeBytes(toBytes(script.args)),
  ]);

const encodeOutPoint = (point: OutPoint): Uint8Array =>
  concatBytes(toBytes(point.tx_hash), uint(point.index, 4));

const encodeCellDep = (dep: CellDep): Uint8Array =>
  concatBytes(
    encodeOutPoint(dep.out_point),
    Uint8Array.of(DEP_TYPES[dep.dep_type]),
  );

const encodeCellInput = (input: CellInput): Uint8Array =>
  concatBytes(uint(input.since, 8), encodeOutPoint(input.previous_output));

const encodeCellOutput = (output: CellOutput): Uint8Array =>
  table([
    uint(output.capacity, 8),
    encodeScript(output.lock),
    output.type === null ? new Uint8Array() : encodeScript(output.type),
  ]);

export const encodeRawTransaction = (tx: RawTransaction): Uint8Array =>
  table([
    uint(tx.version, 4),
    fixedVector(tx.cell_deps.map(encodeCellDep)),
    fixedVector(tx.header_deps.map(toBytes)),
    fixedVector(tx.inputs.map(encodeCellInput)),
    table(tx.outputs.map(encodeCellOutput)),
    table(tx.outputs_data.map((data) => encodeBytes(toBytes(data)))),
  ]);

export const encodeHeader = (header: Header): Uint8Array =>
  concatBytes(
    uint(header.version, 4),
    uint(header.compact_target, 4),
    uint(header.timestamp, 8),
    uint(header.number, 8),
    uint(header.epoch, 8),
    toBytes(header.parent_hash),
    toBytes(header.transactions_root),
    toBytes(header.proposals_hash),
    toBytes(header.extra_hash),
    toBytes(header.dao),
    uint(header.nonce, 16),
  );

/** The three parts of a group's first witness; null for one that's absent. */
export interface WitnessArgs {
  readonly lock: Uint8Array | null;
  readonly input_type: Uint8Array | null;
  readonly output_type: Uint8Array | null;
}

export const encodeWitnessArgs = (args: WitnessArgs): Uint8Array =>
  table(
    [args.lock, args.input_type, args.output_type].map((part) =>
      part === null ? new Uint8Array() : encodeBytes(part),
    ),
  );

/**
 * Bytes read as a WitnessArgs the way the locks read one: exactly three fields, every size and offset right, nothing
 * after the last. Null for any other bytes.
 */
export function decodeWitnessArgs(bytes: Uint8Array): WitnessArgs | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 16 || view.getUint32(0, true) !== bytes.length) {
    return null;
  }
  const starts = [4, 8, 12].map((at) => view.getUint32(at, true));
  const ends = [...starts.slice(1), bytes.length];
  if (starts[0] !== 16) return null; // as many offsets as three fields have
  const parts: (Uint8Array | null)[] = [];
  for (const [i, start] of starts.entries()) {
    const end = ends[i] ?? 0;
    if (start === end) {
      parts.push(null);
      continue;
    }
    if (end < start + 4 || view.getUint32(start, true) !== end - start - 4) {
      return null;
    }
    parts.push(bytes.subarray(start + 4, end));
  }
  const [lock = null, input_type = null, output_type = null] = parts;
  return { lock, input_type, output_type };
}
