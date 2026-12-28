// The CKB types as Molecule bytes (RFC 0008), for hashing, and strict reading of the one Molecule type a file carries,
// WitnessArgs. The layouts are those of ckb v0.210.0's blockchain.mol (specification, section 1.1).
//
// A file can hold most of a million tiny items, so everything is written once, into one buffer, and no call takes a
// list's items as its arguments: too many of them would overflow the stack.

import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";

import type {
  CellDep,
  CellInput,
  CellOutput,
  Header,
  Hex,
  OutPoint,
  RawTransaction,
  Script,
  Transaction,
} from "./sheet.ts";

export const toBytes = (hex: Hex): Uint8Array => hexToBytes(hex.slice(2));
export const toHex = (bytes: Uint8Array): Hex => `0x${bytesToHex(bytes)}`;

/** The number of bytes a hex string stands for. */
export const sizeOf = (hex: Hex): number => (hex.length - 2) / 2;

export const HASH_TYPES = { data: 0, type: 1, data1: 2, data2: 4 } as const;
const DEP_TYPES = { code: 0, dep_group: 1 } as const;

/** The value of a lowercase hex digit, from its character code. */
const digit = (code: number): number => (code < 58 ? code - 48 : code - 87);

/** Bytes written one after another. What it's given has been read by `sheet.ts`, so hex is known to be hex. */
export class Writer {
  #buffer = new Uint8Array(512);
  #length = 0;

  /** Makes room for `size` more bytes, all zero, and returns where they start. */
  #take(size: number): number {
    const start = this.#length;
    this.#length += size;
    if (this.#length > this.#buffer.length) {
      const larger = new Uint8Array(2 * this.#length);
      larger.set(this.#buffer.subarray(0, start));
      this.#buffer = larger;
    }
    return start;
  }

  #put(at: number, value: number, size: number): void {
    let rest = value;
    for (let i = 0; i < size; i++) {
      this.#buffer[at + i] = rest % 256;
      rest = Math.floor(rest / 256);
    }
  }

  /** What has been written. Not a copy: take it when nothing more is to come. */
  get written(): Uint8Array {
    return this.#buffer.subarray(0, this.#length);
  }

  /** A number of items or bytes, little-endian. */
  count(value: number, size: 1 | 4 | 8): void {
    this.#put(this.#take(size), value, size);
  }

  /** An integer of the file, little-endian. */
  integer(value: Hex, size: number): void {
    const start = this.#take(size);
    let end = value.length;
    for (let i = 0; i < size && end > 2; i++, end -= 2) {
      const low = digit(value.charCodeAt(end - 1));
      const high = end > 3 ? digit(value.charCodeAt(end - 2)) : 0;
      this.#buffer[start + i] = 16 * high + low;
    }
    if (end > 2) throw new RangeError(`the number needs over ${size} bytes`);
  }

  /** The bytes themselves. */
  bytes(hex: Hex): void {
    const size = sizeOf(hex);
    const start = this.#take(size);
    for (let i = 0; i < size; i++) {
      const high = digit(hex.charCodeAt(2 + 2 * i));
      this.#buffer[start + i] = 16 * high + digit(hex.charCodeAt(3 + 2 * i));
    }
  }

  /** Bytes that are written already. */
  copy(bytes: Uint8Array): void {
    const start = this.#take(bytes.length);
    this.#buffer.set(bytes, start);
  }

  /** Molecule's Bytes: how many, then the bytes. */
  sized(hex: Hex): void {
    this.count(sizeOf(hex), 4);
    this.bytes(hex);
  }

  /** A vector of items of one fixed size: how many, then the items. */
  vector<T>(items: readonly T[], write: (item: T) => void): void {
    this.count(items.length, 4);
    items.forEach((item) => write(item));
  }

  /** A vector of items of any size: the whole size, where each item starts, then the items. */
  table<T>(items: readonly T[], write: (item: T) => void): void {
    const start = this.#take(4 + 4 * items.length);
    items.forEach((item, i) => {
      this.#put(start + 4 + 4 * i, this.#length - start, 4);
      write(item);
    });
    this.#put(start, this.#length - start, 4);
  }

  /** A table, which has the same layout, from what writes each of its fields. */
  fields(...fields: (() => void)[]): void {
    this.table(fields, (write) => write());
  }
}

export function writeScript(to: Writer, script: Script): void {
  to.fields(
    () => to.bytes(script.code_hash),
    () => to.count(HASH_TYPES[script.hash_type], 1),
    () => to.sized(script.args),
  );
}

function writeOutPoint(to: Writer, point: OutPoint): void {
  to.bytes(point.tx_hash);
  to.integer(point.index, 4);
}

function writeCellDep(to: Writer, dep: CellDep): void {
  writeOutPoint(to, dep.out_point);
  to.count(DEP_TYPES[dep.dep_type], 1);
}

function writeCellInput(to: Writer, input: CellInput): void {
  to.integer(input.since, 8);
  writeOutPoint(to, input.previous_output);
}

export function writeCellOutput(to: Writer, output: CellOutput): void {
  to.fields(
    () => to.integer(output.capacity, 8),
    () => writeScript(to, output.lock),
    () => {
      if (output.type !== null) writeScript(to, output.type);
    },
  );
}

export function writeRawTransaction(to: Writer, tx: RawTransaction): void {
  to.fields(
    () => to.integer(tx.version, 4),
    () => to.vector(tx.cell_deps, (dep) => writeCellDep(to, dep)),
    () => to.vector(tx.header_deps, (hash) => to.bytes(hash)),
    () => to.vector(tx.inputs, (input) => writeCellInput(to, input)),
    () => to.table(tx.outputs, (output) => writeCellOutput(to, output)),
    () => to.table(tx.outputs_data, (data) => to.sized(data)),
  );
}

export function writeTransaction(to: Writer, tx: Transaction): void {
  to.fields(
    () => writeRawTransaction(to, tx),
    () => to.table(tx.witnesses, (witness) => to.sized(witness)),
  );
}

/** Witnesses as the unsigned id and the locks hash them: each after its length as a u64 (sections 4 and 6.2). */
export function writeWitnesses(to: Writer, witnesses: readonly Hex[]): void {
  for (const witness of witnesses) {
    to.count(sizeOf(witness), 8);
    to.bytes(witness);
  }
}

export function writeHeader(to: Writer, header: Header): void {
  to.integer(header.version, 4);
  to.integer(header.compact_target, 4);
  to.integer(header.timestamp, 8);
  to.integer(header.number, 8);
  to.integer(header.epoch, 8);
  to.bytes(header.parent_hash);
  to.bytes(header.transactions_root);
  to.bytes(header.proposals_hash);
  to.bytes(header.extra_hash);
  to.bytes(header.dao);
  to.integer(header.nonce, 16);
}

/** The three parts of a group's first witness; null for one that's absent. */
export interface WitnessArgs {
  readonly lock: Hex | null;
  readonly input_type: Hex | null;
  readonly output_type: Hex | null;
}

export function encodeWitnessArgs(args: WitnessArgs): Hex {
  const to = new Writer();
  to.table([args.lock, args.input_type, args.output_type], (part) => {
    if (part !== null) to.sized(part);
  });
  return toHex(to.written);
}

/**
 * Bytes read as a WitnessArgs the way the locks read one: exactly three fields, every size and offset right, nothing
 * after the last. So what's read is written back as the same bytes. Null for any other bytes.
 */
export function decodeWitnessArgs(witness: Hex): WitnessArgs | null {
  const bytes = toBytes(witness);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const number = (at: number): number => view.getUint32(at, true);
  if (bytes.length < 16 || number(0) !== bytes.length) return null;
  const starts = [number(4), number(8), number(12)] as const;
  if (starts[0] !== 16) return null; // as many offsets as three fields have
  const ends = [starts[1], starts[2], bytes.length] as const;
  const parts: (Hex | null)[] = [];
  for (const i of [0, 1, 2] as const) {
    const [start, end] = [starts[i], ends[i]];
    if (start === end) {
      parts.push(null);
      continue;
    }
    if (start + 4 > end || end > bytes.length) return null;
    if (number(start) !== end - start - 4) return null;
    parts.push(toHex(bytes.subarray(start + 4, end)));
  }
  const [lock = null, input_type = null, output_type = null] = parts;
  return { lock, input_type, output_type };
}
