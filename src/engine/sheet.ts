// The file's shape: exactly seven fields, and in each of them exactly the CKB RPC's JSON forms (specification, sections
// 1.1 and 2). What comes out has the file's own names and hex strings, and nothing in it can be changed.

import { Refused, type CheckId } from "./checks.ts";
import {
  canonicalText,
  readCanonical,
  type JsonObject,
  type JsonValue,
} from "./json.ts";
import { sizeOf } from "./molecule.ts";
import { isKeyHash, signatureSizeOf } from "./signers.ts";

/** Bytes, or an integer: "0x" and lowercase hex digits. Two digits per byte; an integer has no leading zero. */
export type Hex = `0x${string}`;

export type Script = {
  readonly code_hash: Hex;
  readonly hash_type: "data" | "type" | "data1" | "data2";
  readonly args: Hex;
};

export type OutPoint = {
  readonly tx_hash: Hex;
  readonly index: Hex;
};

export type CellInput = {
  readonly since: Hex;
  readonly previous_output: OutPoint;
};

export type CellOutput = {
  readonly capacity: Hex;
  readonly lock: Script;
  readonly type: Script | null;
};

export type CellDep = {
  readonly out_point: OutPoint;
  readonly dep_type: "code" | "dep_group";
};

export type RawTransaction = {
  readonly version: Hex;
  readonly cell_deps: readonly CellDep[];
  readonly header_deps: readonly Hex[];
  readonly inputs: readonly CellInput[];
  readonly outputs: readonly CellOutput[];
  readonly outputs_data: readonly Hex[];
};

export type Transaction = RawTransaction & {
  readonly witnesses: readonly Hex[];
};

export type Header = {
  readonly compact_target: Hex;
  readonly dao: Hex;
  readonly epoch: Hex;
  readonly extra_hash: Hex;
  readonly nonce: Hex;
  readonly number: Hex;
  readonly parent_hash: Hex;
  readonly proposals_hash: Hex;
  readonly timestamp: Hex;
  readonly transactions_root: Hex;
  readonly version: Hex;
};

export type TransactionProof = {
  readonly block_hash: Hex;
  readonly proof: {
    readonly indices: readonly Hex[];
    readonly lemmas: readonly Hex[];
  };
  readonly witnesses_root: Hex;
};

/** A group's settings: its members, how many of the first ones have to sign in any case, and how many have to sign. */
export type MultisigConfig = {
  readonly public_key_hashes: readonly Hex[];
  readonly require_first_n: number;
  readonly threshold: number;
};

/** The same for a group on the quantum-resistant lock. Each public key has its parameter byte before it. */
export type QuantumConfig = {
  readonly public_keys: readonly Hex[];
  readonly require_first_n: number;
  readonly threshold: number;
};

export type GroupConfig = MultisigConfig | QuantumConfig;

/** The members in their order, each as a signer is named. */
export const membersOf = (config: GroupConfig): readonly Hex[] =>
  "public_keys" in config ? config.public_keys : config.public_key_hashes;

/** A file of the right shape. Nothing else about it is checked yet, so it must stay inside the engine. */
export type Sheet = {
  readonly version: "0x1";
  readonly transaction: Transaction;
  readonly context: ReadonlyMap<Hex, RawTransaction>;
  readonly headers: ReadonlyMap<Hex, Header>;
  readonly inclusion_proofs: ReadonlyMap<Hex, TransactionProof>;
  readonly multisig_configs: ReadonlyMap<Hex, GroupConfig>;
  readonly signatures: ReadonlyMap<Hex, ReadonlyMap<Hex, Hex>>;
};

/** Reads one form: gives the value back typed, or refuses the file with the check it's reading for. */
type Form<T> = (value: JsonValue, check: CheckId) => T;

/** Bytes of one of these sizes, or of any. */
const bytes =
  (...sizes: readonly number[]): Form<Hex> =>
  (value, check) => {
    if (
      typeof value !== "string" ||
      !value.startsWith("0x") ||
      value.length % 2 !== 0 ||
      (sizes.length > 0 && !sizes.includes(sizeOf(value as Hex))) ||
      /[^0-9a-f]/.test(value.slice(2))
    ) {
      throw new Refused(check);
    }
    return value as Hex;
  };

const uint =
  (bits: number): Form<Hex> =>
  (value, check) => {
    // Without a leading zero, the number of digits says whether it fits.
    if (
      typeof value !== "string" ||
      value.length > 2 + bits / 4 ||
      !/^0x(?:0|[1-9a-f][0-9a-f]*)$/.test(value)
    ) {
      throw new Refused(check);
    }
    return value as Hex;
  };

/** One byte as a JSON integer. */
const byte: Form<number> = (value, check) => {
  if (typeof value !== "number" || value < 0 || value > 255) {
    throw new Refused(check);
  }
  return value;
};

const oneOf =
  <T extends string>(...names: readonly T[]): Form<T> =>
  (value, check) => {
    const name = names.find((name) => name === value);
    if (name === undefined) throw new Refused(check);
    return name;
  };

const orNull =
  <T>(form: Form<T>): Form<T | null> =>
  (value, check) =>
    value === null ? null : form(value, check);

const listOf =
  <T>(item: Form<T>): Form<readonly T[]> =>
  (value, check) => {
    if (!Array.isArray(value)) throw new Refused(check);
    return Object.freeze(value.map((each: JsonValue) => item(each, check)));
  };

const isObject = (value: JsonValue): value is JsonObject =>
  value instanceof Map;

/** An object with exactly these fields. */
const record =
  <T extends object>(fields: {
    readonly [K in keyof T]: Form<T[K]>;
  }): Form<T> =>
  (value, check) => {
    const names = Object.keys(fields) as (keyof T & string)[];
    if (!isObject(value) || value.size !== names.length) {
      throw new Refused(check);
    }
    const read: Partial<T> = {};
    for (const name of names) {
      const field = value.get(name);
      if (field === undefined) throw new Refused(check);
      read[name] = fields[name](field, check);
    }
    return Object.freeze(read) as T;
  };

/** An object whose keys are data, and where each key says which form its item has. */
const mapBy =
  <T>(key: Form<Hex>, itemOf: (key: Hex) => Form<T>): Form<ReadonlyMap<Hex, T>> =>
  (value, check) => {
    if (!isObject(value)) throw new Refused(check);
    const read = new Map<Hex, T>();
    for (const [name, each] of value) {
      const its = key(name, check);
      read.set(its, itemOf(its)(each, check));
    }
    return read;
  };

/** An object whose keys are data. */
const mapOf = <T>(key: Form<Hex>, item: Form<T>) => mapBy(key, () => item);

const notEmpty =
  <T>(map: Form<ReadonlyMap<Hex, T>>): Form<ReadonlyMap<Hex, T>> =>
  (value, check) => {
    const read = map(value, check);
    if (read.size === 0) throw new Refused(check);
    return read;
  };

const hash = bytes(32);
const keyHash = bytes(20);

const script = record<Script>({
  code_hash: hash,
  hash_type: oneOf("data", "type", "data1", "data2"),
  args: bytes(),
});
const outPoint = record<OutPoint>({ tx_hash: hash, index: uint(32) });
const rawTransactionFields = {
  version: uint(32),
  cell_deps: listOf(
    record<CellDep>({
      out_point: outPoint,
      dep_type: oneOf("code", "dep_group"),
    }),
  ),
  header_deps: listOf(hash),
  inputs: listOf(
    record<CellInput>({ since: uint(64), previous_output: outPoint }),
  ),
  outputs: listOf(
    record<CellOutput>({
      capacity: uint(64),
      lock: script,
      type: orNull(script),
    }),
  ),
  outputs_data: listOf(bytes()),
};
const rawTransaction = record<RawTransaction>(rawTransactionFields);
const transaction = record<Transaction>({
  ...rawTransactionFields,
  witnesses: listOf(bytes()),
});
const header = record<Header>({
  compact_target: uint(32),
  dao: bytes(32),
  epoch: uint(64),
  extra_hash: hash,
  nonce: uint(128),
  number: uint(64),
  parent_hash: hash,
  proposals_hash: hash,
  timestamp: uint(64),
  transactions_root: hash,
  version: uint(32),
});
const transactionProof = record<TransactionProof>({
  block_hash: hash,
  proof: record<TransactionProof["proof"]>({
    indices: listOf(uint(32)),
    lemmas: listOf(hash),
  }),
  witnesses_root: hash,
});

const signer: Form<Hex> = (value, check) => {
  const read = bytes()(value, check);
  if (signatureSizeOf(read) === 0) throw new Refused(check);
  return read;
};
const publicKey: Form<Hex> = (value, check) => {
  const read = signer(value, check);
  if (isKeyHash(read)) throw new Refused(check);
  return read;
};

const multisigConfig = record<MultisigConfig>({
  public_key_hashes: listOf(keyHash),
  require_first_n: byte,
  threshold: byte,
});
const quantumConfig = record<QuantumConfig>({
  public_keys: listOf(publicKey),
  require_first_n: byte,
  threshold: byte,
});
/** The settings of a group on the quantum-resistant lock are filed under 32 bytes, all others under 20 (section 2.6). */
const configUnder = (key: Hex): Form<GroupConfig> =>
  sizeOf(key) === 32 ? quantumConfig : multisigConfig;
const signatures = notEmpty(
  mapBy(signer, (its) => bytes(signatureSizeOf(its))),
);

const FIELDS: readonly (keyof Sheet)[] = [
  "version",
  "transaction",
  "context",
  "headers",
  "inclusion_proofs",
  "multisig_configs",
  "signatures",
];

/**
 * Reads an earlier transaction on its own, in the forms that it has in a file. Before that, its hash proves nothing:
 * what works it out takes the forms for granted, and a number that's written in another way can come to the same hash.
 */
export const readEarlier = (tx: RawTransaction): RawTransaction =>
  rawTransaction(readCanonical(canonicalText(tx)), "schema.context");

/** Reads a group's settings on their own, in the form that they have in a file under this key. */
export const readConfig = (key: Hex, config: GroupConfig): GroupConfig =>
  configUnder(key)(readCanonical(canonicalText(config)), "schema.multisig-configs");

/** Checks 1 to 10, on a file's text. */
export function readSheet(text: string): Sheet {
  const file = readCanonical(text);
  if (
    !isObject(file) ||
    file.size !== FIELDS.length ||
    !FIELDS.every((name) => file.has(name))
  ) {
    throw new Refused("schema.fields");
  }
  const field = (name: keyof Sheet): JsonValue => file.get(name) ?? null;
  const sheet: Sheet = Object.freeze({
    version: oneOf("0x1")(field("version"), "schema.version"),
    transaction: transaction(field("transaction"), "schema.transaction"),
    context: mapOf(hash, rawTransaction)(field("context"), "schema.context"),
    headers: mapOf(hash, header)(field("headers"), "schema.headers"),
    inclusion_proofs: mapOf(hash, transactionProof)(
      field("inclusion_proofs"),
      "schema.inclusion-proofs",
    ),
    multisig_configs: mapBy(bytes(20, 32), configUnder)(
      field("multisig_configs"),
      "schema.multisig-configs",
    ),
    signatures: mapOf(hash, signatures)(
      field("signatures"),
      "schema.signatures",
    ),
  });
  // Written again, what was read must be the whole file. Every later step works on `sheet` and never on the text, so
  // this is what ties a payment to the bytes that were sent.
  if (canonicalText(sheet) !== text) throw new Refused("canonical.form");
  return sheet;
}
