// Groups and their money, for the tests of building a payment: a chain that exists only in here.

import { encodeAddress } from "../src/engine/address.ts";
import { transactionHash } from "../src/engine/hash.ts";
import type {
  GroupSettings,
  Hex,
  LiveCell,
  NodeCells,
  PaymentRequest,
  RawTransaction,
  Script,
} from "../src/engine/index.ts";
import {
  GENESIS_CODE_HASH,
  V2_CODE_HASH,
  config,
  configKey,
  keyHash,
  repeat,
  singleKey,
} from "./build.ts";

export const CKB = 100_000_000n;
export const hexOf = (value: bigint | number): Hex => `0x${value.toString(16)}`;

export const TESTNET_2024 = "0x765b3ed6ae264b335d07e73ac332bf2c0f38f8d3340ed521cb447b4c42dd5f09";
export const MULTISIGS = {
  "multisig-genesis": { code_hash: GENESIS_CODE_HASH, hash_type: "type" },
  "multisig-2024": { code_hash: TESTNET_2024, hash_type: "type" },
  "multisig-v2": { code_hash: V2_CODE_HASH, hash_type: "data1" },
} as const;
export type Multisig = keyof typeof MULTISIGS;
export const KINDS = Object.keys(MULTISIGS) as Multisig[];

/** A group whose members are these keys: any `threshold` of them have to sign, among them the first `first`. */
export function groupOf(
  kind: Multisig = "multisig-v2",
  first = 0,
  threshold = 2,
  keys: readonly number[] = [11, 12, 13],
): GroupSettings {
  const settings = config(first, threshold, keys.map(keyHash));
  return {
    lock: { ...MULTISIGS[kind], args: configKey(settings) },
    config: settings,
  };
}

export const addressOf = (lock: Script): string => encodeAddress(lock, "testnet");
export const PAYEE = singleKey(200);

/** A request for 100 CKB to an ordinary address, unless it says otherwise. */
export const requestOf = (changes: Partial<PaymentRequest> = {}): PaymentRequest => ({
  group: groupOf(),
  payee: addressOf(PAYEE),
  amount: 100n * CKB,
  first: null,
  ...changes,
});

export interface Output {
  readonly lock: Script;
  readonly shannons: bigint;
  readonly type?: Script | null;
  readonly data?: Hex;
}

/** The input of a transaction that pays a block's miner. */
const NOTHING = { tx_hash: repeat("00", 32), index: "0xffffffff" } as const;

export class Ledger {
  /** Every transaction there ever was, by its hash. */
  readonly transactions = new Map<Hex, RawTransaction>();
  readonly #cells: { readonly cell: LiveCell; spent: bigint | null }[] = [];

  #record(tx: RawTransaction, block: bigint, place: number): LiveCell[] {
    const tx_hash = transactionHash(tx);
    this.transactions.set(tx_hash, tx);
    const cells = tx.outputs.map((output, i): LiveCell => ({
      out_point: { tx_hash, index: hexOf(i) },
      output,
      data: tx.outputs_data[i] ?? "0x",
      block,
      place,
    }));
    this.#cells.push(...cells.map((cell) => ({ cell, spent: null })));
    return cells;
  }

  /** Money from outside, in one transaction. At place 0 of a block it's the reward of the block's miner. */
  add(block: number | bigint, place: number, ...outputs: Output[]): LiveCell[] {
    const number = this.transactions.size + 1;
    const input =
      place === 0
        ? { since: hexOf(block), previous_output: NOTHING }
        : { since: "0x0" as const, previous_output: { tx_hash: repeat("ee", 32), index: hexOf(number) } };
    const tx: RawTransaction = {
      version: "0x0",
      cell_deps: [],
      header_deps: [],
      inputs: [input],
      outputs: outputs.map(({ shannons, lock, type = null }) => ({ capacity: hexOf(shannons), lock, type })),
      outputs_data: outputs.map(({ data = "0x" }) => data),
    };
    return this.#record(tx, BigInt(block), place);
  }

  /** Puts a payment into a block, unless one of its cells is spent already, or isn't there. */
  land(tx: RawTransaction, block: bigint, place = 1): boolean {
    const spent = tx.inputs.map(({ previous_output: { tx_hash, index } }) =>
      this.#cells.find(({ cell: { out_point } }) => out_point.tx_hash === tx_hash && out_point.index === index),
    );
    if (!spent.every((each) => each !== undefined && each.spent === null)) return false;
    for (const each of spent) if (each !== undefined) each.spent = block;
    const { version, cell_deps, header_deps, inputs, outputs, outputs_data } = tx;
    this.#record({ version, cell_deps, header_deps, inputs, outputs, outputs_data }, block, place);
    return true;
  }

  /** What an honest node lists whose newest block is this one. */
  at(tip: number | bigint): NodeCells {
    const cells = this.#cells.filter(({ cell, spent }) => cell.block <= tip && (spent === null || spent > tip));
    return { tip: BigInt(tip), cells: cells.map(({ cell }) => cell) };
  }
}
