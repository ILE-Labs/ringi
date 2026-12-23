// Groups and their money, for the tests of building a payment: a chain that exists only in here.

import { encodeAddress } from "../src/engine/address.ts";
import { transactionHash } from "../src/engine/hash.ts";
import type {
  Earlier,
  GroupSettings,
  Hex,
  LiveCell,
  NodeCells,
  OutPoint,
  PaymentRequest,
  RawTransaction,
  Script,
} from "../src/engine/index.ts";
import { DEPTH } from "../src/engine/rules.ts";
import {
  GENESIS_CODE_HASH,
  UNKNOWN_LOCK,
  V2_CODE_HASH,
  config,
  configKey,
  keyHash,
  repeat,
  singleKey,
} from "./build.ts";
import type { Random } from "./random.ts";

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
  #cells: { readonly cell: LiveCell; spent: bigint | null }[] = [];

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

  /** The chain drops every block after this one. What was in them can land again, or not. */
  undo(block: bigint): void {
    this.#cells = this.#cells.filter(({ cell }) => cell.block <= block);
    for (const each of this.#cells) if (each.spent !== null && each.spent > block) each.spent = null;
  }

  /** The block in which a cell was spent, as far as this block shows it. Null if it wasn't. */
  spentIn({ tx_hash, index }: OutPoint, tip: bigint): bigint | null {
    const at = this.#cells.find(({ cell: { out_point } }) => out_point.tx_hash === tx_hash && out_point.index === index);
    return at === undefined || at.spent === null || at.spent > tip ? null : at.spent;
  }

  /** What can be said of a payment by somebody who has seen every block up to this one. */
  fateOf(tx_hash: Hex, { inputs }: RawTransaction, tip: bigint): Earlier["fate"] {
    if (this.#cells.some(({ cell }) => cell.out_point.tx_hash === tx_hash && cell.block <= tip)) return "landed";
    const spent = inputs.map(({ previous_output }) => this.spentIn(previous_output, tip));
    return spent.some((block) => block !== null && block + DEPTH <= tip) ? "dead" : "open";
  }

  /** What an honest node lists whose newest block is this one. */
  at(tip: number | bigint): NodeCells {
    const cells = this.#cells.filter(({ cell, spent }) => cell.block <= tip && (spent === null || spent > tip));
    return { tip: BigInt(tip), cells: cells.map(({ cell }) => cell) };
  }
}

const KEYS = Array.from({ length: 60 }, (_, i) => i + 1);
/** The key that a member of a random group signs with. */
export const keyOf = (member: Hex): number => KEYS.find((key) => keyHash(key) === member) ?? 0;

/** A group of any kind that this program can pay for. */
export function randomGroup(random: Random): GroupSettings {
  const n = random.chance(0.1) ? random.int(6, 20) : random.int(1, 5);
  const m = random.int(1, n);
  return groupOf(random.pick(KINDS), random.int(0, m), m, random.shuffled(KEYS).slice(0, n));
}

/** Somebody to pay, with any lock. */
export function randomPayee(random: Random): string {
  const strange = { ...UNKNOWN_LOCK, args: random.bytes(random.int(0, 60)) };
  const known = random.chance(0.5) ? singleKey(random.int(61, 254)) : randomGroup(random).lock;
  return addressOf(random.chance(0.2) ? strange : known);
}

const randomShannons = (random: Random): bigint =>
  BigInt(random.int(61, random.pick([62, 200, 5000]))) * CKB + BigInt(random.pick([0, random.int(0, 99_999_999)]));

/** Money for the lock in this block, among whatever else a transaction can hold. */
export function addMoney(random: Random, ledger: Ledger, lock: Script, block: number, place: number): void {
  const one = () => ({ lock, shannons: randomShannons(random) });
  // A miner is paid with one plain cell.
  if (place === 0) return void ledger.add(block, place, one());
  const other = (): Output => ({
    lock: random.chance(0.5) ? lock : UNKNOWN_LOCK,
    shannons: randomShannons(random),
    type: random.pick([null, UNKNOWN_LOCK]),
    data: random.bytes(random.int(1, 40)),
  });
  const count = random.chance(0.1) ? random.int(4, 20) : random.int(1, 3);
  ledger.add(block, place, ...Array.from({ length: count }, () => (random.chance(0.8) ? one() : other())));
}

/** The group's money that came in with these blocks. Several transactions can share a block, and none shares a place. */
export function addRandomMoney(random: Random, ledger: Ledger, lock: Script, from: number, to: number, count: number): void {
  const taken = new Set<string>();
  const blocks = Array.from({ length: 4 }, () => random.int(from, to));
  for (let i = 0; i < count; i++) {
    const block = random.chance(0.4) ? random.pick(blocks) : random.int(from, to);
    const place = random.chance(0.15) ? 0 : random.int(1, 9);
    if (taken.has(`${block} ${place}`)) continue;
    taken.add(`${block} ${place}`);
    addMoney(random, ledger, lock, block, place);
  }
}
