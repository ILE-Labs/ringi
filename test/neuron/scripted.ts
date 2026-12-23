// A stand-in for Neuron v0.210.0 (github.com/nervosnetwork/neuron), without its windows. For the files of these tests
// it writes the same bytes as the real one, which is tested with files that the real one wrote
// (neuron-scripted.test.ts). The tests tell it who has signed before. Its hashes come from CCC, so it shares no code
// with the engine.

import { ccc } from "@ckb-ccc/core";

import type { Hex } from "../../src/engine/index.ts";
import type { Loose } from "../vectors.ts";

/** A group as Neuron keeps it (neuron-wallet, models/multisig-config.ts). */
export interface MultisigConfig {
  readonly r: number;
  readonly m: number;
  readonly blake160s: readonly Hex[];
  readonly lockCodeHash: Hex;
}

export interface Wallet {
  /** The members whose keys it holds. */
  readonly blake160s: readonly Hex[];
  signRecoverable(message: Hex, blake160: Hex): Hex;
}

/** The transaction that a spent cell came from, as Neuron writes it after asking the node. */
export type Earlier = (txHash: Hex) => Loose;

export interface Opened {
  /** The button in the window that shows the payment. */
  readonly button: "Sign & Export" | "Sign & Broadcast" | "Export Tx" | "Broadcast";
  /** The file that this window's "Export Tx" saves. */
  exportTx(): Uint8Array;
  /** The next window asks for the password. This is the file that its "Export Tx" saves, without a signature. */
  exportUnsigned(): Uint8Array;
  /** The file that its "Sign & export" saves. */
  signAndExport(): Uint8Array;
  /** The transaction that its "Confirm" sends to the node, which only the last signer sees. */
  confirm(): Loose;
}

const LEGACY_MULTISIG_CODE_HASH = "0x5c5069eb0857efc65e1bca0c07df34c31663b3622fd3876c876320fc9634e2a8";

const decimal = (value: Loose) => (value ? BigInt(value).toString() : value);
const hashOf = (script: Loose): Hex => ccc.Script.from(script).hash();
const byteLength = (value: Hex): number => value.length / 2 - 1;

// models/chain/*.ts, `fromObject`: the values in Neuron's form, and in the order in which its files have them.
const Script = ({ codeHash, args, hashType }: Loose) => ({ args, codeHash, hashType });
const OutPoint = ({ txHash, index }: Loose) => ({ txHash, index: (+index).toString() });
const CellDep = ({ outPoint, depType }: Loose) => ({ outPoint: OutPoint(outPoint), depType });

const Input = ({ previousOutput, since, capacity, lock, lockHash }: Loose) => ({
  previousOutput: OutPoint(previousOutput),
  since: decimal(since),
  capacity: decimal(capacity),
  lock: Script(lock),
  lockHash: lockHash || hashOf(lock),
});

const Output = ({ capacity, lock, type, data }: Loose) => ({
  capacity: decimal(capacity),
  lock: Script(lock),
  type: type ? Script(type) : type,
  lockHash: hashOf(lock),
  typeHash: type ? hashOf(type) : undefined,
  data: data || "0x",
});

const Transaction = (tx: Loose): Loose => ({
  cellDeps: tx.cellDeps.map(CellDep),
  headerDeps: tx.headerDeps,
  inputs: tx.inputs.map(Input),
  outputs: tx.outputs.map(Output),
  witnesses: tx.witnesses.map((wit: Loose) => (typeof wit === "string" ? wit : { lock: wit.lock })),
  description: tx.description || "",
  nervosDao: tx.nervosDao || false,
  signatures: structuredClone(tx.signatures ?? {}),
  hash: tx.hash,
  version: BigInt(tx.version || "0x0").toString(),
  outputsData: tx.outputsData,
});

const serializeWitnessArgs = ({ lock }: { lock: Hex }): Hex => ccc.hexFrom(ccc.WitnessArgs.from({ lock }).toBytes());

const computeHash = ({ witnesses: _, ...tx }: Loose): Hex => ccc.Transaction.from({ ...tx, witnesses: [] }).hash();

/** The group's settings script, and the hash of its lock. */
function multisigOf({ blake160s, r, m, lockCodeHash }: MultisigConfig) {
  const params = [0, r, m, blake160s.length].map((each) => each.toString(16).padStart(2, "0"));
  const serialized: Hex = `0x${params.join("")}${blake160s.map((each) => each.slice(2)).join("")}`;
  const args = ccc.hashCkb(serialized).slice(0, 42);
  const hashType = lockCodeHash === LEGACY_MULTISIG_CODE_HASH ? "type" : "data1";
  return { serialized, lockHash: hashOf({ codeHash: lockCodeHash, hashType, args }) };
}

/** How many signatures are missing by the group's rule when these members have signed. */
function missingAfter({ blake160s, r, m }: MultisigConfig, signed: readonly Hex[]): number {
  const required = blake160s.slice(0, r).filter((each) => !signed.includes(each));
  const others = blake160s.slice(r).filter((each) => signed.includes(each));
  return required.length + Math.max(0, m - r - others.length);
}

/** The transaction with this member's signature after those that it has. */
function signedBy(member: Hex, isLast: boolean, transaction: Loose, config: MultisigConfig, wallet: Wallet): Loose {
  const tx = Transaction(transaction);
  const txHash = computeHash(tx);
  const { serialized, lockHash } = multisigOf(config);
  if (tx.inputs.some((input: Loose) => input.lockHash !== lockHash)) throw new Error("multisig-config-need-error");

  const [first, ...rest] = tx.inputs.map((_: Loose, i: number) => {
    const wit = tx.witnesses[i];
    return typeof wit === "string" || wit === undefined ? {} : wit;
  });
  const restWitnesses: Hex[] = rest.map((args: Loose) => (args.lock === undefined ? "0x" : serializeWitnessArgs(args)));
  const empty = serializeWitnessArgs({ lock: `${serialized}${"0".repeat(130 * config.m)}` });
  const blake2b = new ccc.HasherCkb();
  blake2b.update(txHash);
  for (const wit of [empty, ...restWitnesses]) {
    blake2b.update(ccc.numLeToBytes(byteLength(wit), 8));
    blake2b.update(wit);
  }
  const before: Hex = first.lock || serialized;
  const wit = { lock: `${before}${wallet.signRecoverable(blake2b.digest(), member).slice(2)}` as const };

  tx.signatures[lockHash] = [...(tx.signatures[lockHash] ?? []), member];
  tx.witnesses = [isLast ? serializeWitnessArgs(wit) : wit, ...restWitnesses];
  tx.hash = txHash;
  return tx;
}

/** The transaction as the node gets it (@ckb-lumos/rpc 0.23.0, paramsFormatter.toRawTransaction). */
function toRawTransaction(tx: Loose): Loose {
  const hex = (value: string): Hex => `0x${BigInt(value).toString(16)}`;
  const outPoint = ({ txHash, index }: Loose) => ({ tx_hash: txHash, index: hex(index) });
  const script = ({ codeHash, hashType, args }: Loose) => ({ code_hash: codeHash, hash_type: hashType, args });
  return {
    version: hex(tx.version),
    cell_deps: tx.cellDeps.map((dep: Loose) => ({
      out_point: outPoint(dep.outPoint),
      dep_type: dep.depType === "depGroup" ? "dep_group" : dep.depType,
    })),
    inputs: tx.inputs.map((input: Loose) => ({
      previous_output: outPoint(input.previousOutput),
      since: hex(input.since),
    })),
    outputs: tx.outputs.map(({ capacity, lock, type }: Loose) => ({
      capacity: hex(capacity),
      lock: script(lock),
      type: type ? script(type) : null,
    })),
    outputs_data: tx.outputsData,
    header_deps: tx.headerDeps,
    witnesses: tx.witnesses.map((wit: Loose) => (typeof wit === "string" ? wit : serializeWitnessArgs(wit))),
  };
}

/**
 * What a wallet shows and saves for this file when these members have signed before. Throws where Neuron shows a
 * message and opens nothing.
 */
export function openInNeuron(
  file: Uint8Array,
  config: MultisigConfig,
  wallet: Wallet,
  signed: readonly Hex[],
  earlier: Earlier,
): Opened {
  const loaded = JSON.parse(new TextDecoder().decode(file));
  if (!loaded.transaction) throw new Error("messages.invalid-json");
  const transaction = Transaction(loaded.transaction);
  const { lockHash } = multisigOf(config);
  if (transaction.inputs.every((input: Loose) => input.lockHash !== lockHash)) {
    throw new Error("messages.multisig-lock-hash-mismatch");
  }

  // The first member whose key the wallet holds and whose signature is missing.
  const missing = missingAfter(config, signed);
  const isMissing = (each: Hex) => missingAfter(config, [...signed, each]) < missing;
  const signer = config.blake160s.find((each) => wallet.blake160s.includes(each) && isMissing(each));
  const isLast = signer !== undefined && missing === 1;
  const signing = isLast ? "Sign & Broadcast" : "Sign & Export";
  const button = missing === 0 ? "Broadcast" : signer === undefined ? "Export Tx" : signing;
  const type = isLast ? "Regular" : "SendFromMultisigOnlySig";
  const sign = (): Loose => {
    if (signer === undefined) throw new Error(`nobody can sign behind "${button}"`);
    return signedBy(signer, isLast, transaction, config, wallet);
  };
  const exported = (tx: Loose, itsType: string, status: string, context?: Loose): Uint8Array => {
    const entries = context ?? tx.inputs.map((input: Loose) => earlier(input.previousOutput.txHash));
    return new TextEncoder().encode(JSON.stringify({ transaction: tx, type: itsType, status, context: entries }));
  };
  return {
    button,
    exportTx: () => exported(transaction, loaded.type, loaded.status, loaded.context),
    exportUnsigned: () => exported(transaction, type, "Unsigned"),
    signAndExport: () => exported(sign(), type, isLast ? "Signed" : "PartiallySigned"),
    confirm() {
      if (!isLast) throw new Error(`there's no "Confirm" behind "${button}"`);
      return toRawTransaction(sign());
    },
  };
}
