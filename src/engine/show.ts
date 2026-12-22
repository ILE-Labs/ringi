// What a signer is shown (specification, section 9): only what the engine works out from the checked file. It has the
// form of `shown` in Sigsheet's test vectors, so the two can be compared as they are. Amounts are decimal strings: CKB
// in shannons, tokens in their smallest unit.

import { encodeAddress, type Network } from "./address.ts";
import { feeOf, type Fee, type Problem } from "./fee.ts";
import { finishedSize } from "./finish.ts";
import { ckbHash, scriptHash } from "./hash.ts";
import { wrongFormOf, type SignedKind, type WrongForm } from "./locks.ts";
import { sizeOf } from "./molecule.ts";
import { networksOf } from "./networks.ts";
import type { KnownGroup, Payment, PaymentRecord, UnknownGroup } from "./payment.ts";
import type { Checked } from "./reader.ts";
import type { CellOutput, Hex, Script } from "./sheet.ts";
import { isSinceAccepted, requiredSince, sinceOf, type Since } from "./since.ts";
import { tokenOf, type Token, type TokenKind } from "./tokens.ts";

export interface ShownLock {
  readonly script: Script;
  /** On the payment's network; on both when it's unknown. */
  readonly addresses: Readonly<Partial<Record<Network, string>>>;
}

export interface ShownCell {
  readonly index: number;
  readonly capacity: string;
  readonly lock: ShownLock;
  readonly type: Script | null;
  readonly data_hash: Hex;
  readonly data_bytes: number;
  readonly token: Token | null;
}

export interface ShownInput extends ShownCell {
  /** Null when there's nothing to wait for. */
  readonly since: Since | null;
}

export interface ShownOutput extends ShownCell {
  readonly label: "payment" | `back to the lock of input ${number}`;
  /** For a payment to an input's own lock: how much more CKB that lock gets, in all, than it puts in. */
  readonly capacity_gain: string | null;
}

export interface ShownTotal {
  readonly kind: TokenKind;
  readonly type_hash: Hex;
  readonly in: string;
  readonly out: string;
}

export interface ShownFee {
  readonly kind: Fee["kind"];
  readonly shannons: string | null;
  readonly dao_inputs: readonly {
    readonly input: number;
    readonly deposit_header: Hex | null;
    readonly withdraw_header: Hex | null;
    readonly amount: string | null;
    readonly exact: boolean;
    readonly minimal_since: Hex | null;
  }[];
}

export interface ShownBalance {
  /** `CKB` alone, or the CKB in cells with this type script, or an amount of the token it makes. */
  readonly asset: "CKB" | TokenKind;
  readonly type_hash: Hex | null;
  /** What the lock's inputs put in, what the outputs with this lock get, and the second minus the first. */
  readonly in: string;
  readonly out: string;
  readonly difference: string;
}

interface AnyGroup {
  readonly lock_hash: Hex;
  readonly inputs: readonly number[];
  readonly balance: readonly ShownBalance[];
}

export interface ShownKnownGroup extends AnyGroup {
  readonly kind: SignedKind;
  readonly members: readonly Hex[];
  /** Not there for a single key. */
  readonly require_first_n?: number;
  readonly threshold?: number;
  /** The positions of the members whose signatures are here and right. */
  readonly signed: readonly number[];
  readonly ready: boolean;
}

/** A lock that this program doesn't know. */
export interface ShownCarriedGroup extends AnyGroup {
  readonly kind: "carried";
  readonly code_hash: Hex;
  readonly hash_type: Script["hash_type"];
  /** How many signatures the file has for it. Nobody here can tell whether they're right. */
  readonly entries: number;
}

export type ShownGroup = ShownKnownGroup | ShownCarriedGroup;

export type Warning =
  /** No output has this input's type script, so its cell ends here, with any token in it. */
  | {
      readonly id: "type-leaves";
      readonly input: number;
      readonly type_hash: Hex;
      readonly token: Token | null;
    }
  /** The group's lock will reject this input's since. */
  | {
      readonly id: "since-rejected";
      readonly group: Hex;
      readonly input: number;
      readonly since: Hex;
    }
  /** Only a node can tell whether the genesis multisig takes these signatures. */
  | { readonly id: "genesis-node-check"; readonly group: Hex }
  | {
      readonly id: "dao-rejected";
      readonly input: number;
      readonly reason: Problem;
    }
  /** No node takes the transaction before this input's since. */
  | { readonly id: "time-lock"; readonly input: number; readonly since: Hex }
  /** Signs of both networks: it can't be sent on either. */
  | { readonly id: "network-conflict" }
  /** The output's lock is a known one in a form that nobody can open, or hardly anybody. */
  | {
      readonly id: "lock-form";
      readonly output: number;
      readonly reason: WrongForm;
    }
  /** The least that a node takes for this transaction, in shannons. */
  | { readonly id: "low-fee"; readonly needed: string }
  | { readonly id: "high-fee" };

export interface Shown {
  readonly network: Network | "unknown";
  readonly inputs: readonly ShownInput[];
  readonly outputs: readonly ShownOutput[];
  /** Every known token in the payment, with its amounts in all inputs and all outputs. */
  readonly tokens: readonly ShownTotal[];
  readonly fee: ShownFee;
  readonly groups: readonly ShownGroup[];
  readonly warnings: readonly Warning[];
}

/** The most that ckb-cli sends a multisig transaction with, unless it's told otherwise: 1 CKB. */
const HIGH_FEE = 100_000_000n;

/** A name for a script that no other script has: a code hash is always as long. */
const nameOf = ({ code_hash, hash_type, args }: Script): string =>
  code_hash + hash_type + args;

/** `work` of each key, worked out once: a payment can name one lock or one type script thousands of times. */
function once<K, V>(work: (key: K) => V, name: (key: K) => string): (key: K) => V {
  const known = new Map<string, V>();
  return (key) => {
    const id = name(key);
    const before = known.get(id);
    if (before !== undefined) return before;
    const value = work(key);
    known.set(id, value);
    return value;
  };
}

/** Two amounts of one thing: what goes in, and what comes out. */
interface Sums {
  in: bigint;
  out: bigint;
}

/** One lock's sums, by asset and type hash. */
class Balance {
  readonly #sums = new Map<string, Sums & Pick<ShownBalance, "asset" | "type_hash">>();

  constructor() {
    this.add("in", "CKB", null, 0n);
  }

  add(side: "in" | "out", asset: ShownBalance["asset"], type_hash: Hex | null, amount: bigint) {
    const name = `${type_hash ?? ""} ${asset}`;
    const sums = this.#sums.get(name) ?? { asset, type_hash, in: 0n, out: 0n };
    sums[side] += amount;
    this.#sums.set(name, sums);
  }

  /** How much more CKB comes out than goes in, whatever type scripts it's under. */
  get gain(): bigint {
    let gain = 0n;
    for (const sums of this.#sums.values()) {
      if (sums.asset === "CKB") gain += sums.out - sums.in;
    }
    return gain;
  }

  get shown(): ShownBalance[] {
    // The CKB in cells without a type script comes first, then each type script's, in the order of their hashes.
    return [...this.#sums.keys()].sort().flatMap((name) => {
      const sums = this.#sums.get(name);
      if (sums === undefined) return [];
      return {
        asset: sums.asset,
        type_hash: sums.type_hash,
        in: sums.in.toString(),
        out: sums.out.toString(),
        difference: (sums.out - sums.in).toString(),
      };
    });
  }
}

/** What each cell is shown with, whichever side it's on. */
function cellsOf({ sheet, spent }: Checked, network: Shown["network"]) {
  const networks = network === "unknown" ? (["mainnet", "testnet"] as const) : [network];
  const lockOf = once((script: Script): ShownLock => {
    const addresses = networks.map((name) => [name, encodeAddress(script, name)]);
    return { script, addresses: Object.fromEntries(addresses) };
  }, nameOf);
  const dataHash = once((data: Hex) => ckbHash((to) => to.bytes(data)), String);
  const cell = (index: number, { capacity, lock, type }: CellOutput, data: Hex): ShownCell => ({
    index,
    capacity: BigInt(capacity).toString(),
    lock: lockOf(lock),
    type,
    data_hash: dataHash(data),
    data_bytes: sizeOf(data),
    token: tokenOf(type, data),
  });
  const { outputs, outputs_data } = sheet.transaction;
  return {
    inputs: spent.map(({ output, data }, i) => cell(i, output, data)),
    outputs: outputs.map((output, i) => cell(i, output, outputs_data[i] ?? "0x")),
  };
}

/** Each input's CKB: a Nervos DAO withdrawal's amount when it's proved, and otherwise the capacity, the least it is. */
function amountsOf({ spent }: Checked, fee: Fee): bigint[] {
  const amounts = spent.map(({ output }) => BigInt(output.capacity));
  for (const { input, amount, exact } of fee.withdrawals) {
    if (exact && amount !== null) amounts[input] = amount;
  }
  return amounts;
}

function totalsOf(cells: { in: readonly ShownCell[]; out: readonly ShownCell[] }): ShownTotal[] {
  const totals = new Map<Hex, Sums & { kind: TokenKind }>();
  for (const side of ["in", "out"] as const) {
    for (const { token } of cells[side]) {
      if (token === null || token.amount === null) continue;
      const { kind, type_hash } = token;
      const sums = totals.get(type_hash) ?? { kind, in: 0n, out: 0n };
      sums[side] += BigInt(token.amount);
      totals.set(type_hash, sums);
    }
  }
  return [...totals]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([type_hash, sums]) => ({
      kind: sums.kind,
      type_hash,
      in: sums.in.toString(),
      out: sums.out.toString(),
    }));
}

const feeShown = ({ kind, shannons, withdrawals }: Fee): ShownFee => ({
  kind,
  shannons: shannons?.toString() ?? null,
  dao_inputs: withdrawals.map((each) => ({
    input: each.input,
    deposit_header: each.depositHeader,
    withdraw_header: each.withdrawHeader,
    amount: each.amount?.toString() ?? null,
    exact: each.exact,
    minimal_since: each.minimalSince === null ? null : `0x${each.minimalSince.toString(16)}`,
  })),
});

function groupShown(
  group: KnownGroup | UnknownGroup,
  { code_hash, hash_type }: Script,
  entries: number,
  balance: readonly ShownBalance[],
): ShownGroup {
  const { lockHash: lock_hash, inputs } = group;
  if (group.kind === null) {
    return { lock_hash, kind: "carried", code_hash, hash_type, inputs, entries, balance };
  }
  const { kind, members, required: require_first_n, threshold, signed, ready } = group;
  const rule = kind === "single-key" ? {} : { require_first_n, threshold };
  return { lock_hash, kind, inputs, members, ...rule, signed, ready, balance };
}

function warningsOf(
  file: Checked,
  networks: ReadonlySet<Network>,
  fee: Fee,
  amounts: readonly bigint[],
  inputs: readonly ShownCell[],
  typeHash: (script: Script) => Hex,
): Warning[] {
  const { transaction } = file.sheet;
  const warnings: Warning[] = [];
  const kept = new Set(transaction.outputs.flatMap(({ type }) => (type ? nameOf(type) : [])));
  for (const { index: input, type, token } of inputs) {
    if (type === null || kept.has(nameOf(type))) continue;
    warnings.push({ id: "type-leaves", input, type_hash: typeHash(type), token });
  }
  const sinces = transaction.inputs.map(({ since }) => since);
  for (const group of file.groups.values()) {
    const required = requiredSince(group);
    for (const input of required === null ? [] : group.inputs) {
      const since = sinces[input] ?? "0x0";
      if (required === null || isSinceAccepted(required, since)) continue;
      warnings.push({ id: "since-rejected", group: group.lockHash, input, since });
    }
    if (group.kind === "multisig-genesis" && group.rule.members.size > 10) {
      warnings.push({ id: "genesis-node-check", group: group.lockHash });
    }
  }
  for (const { input, problem } of fee.withdrawals) {
    if (problem !== null) warnings.push({ id: "dao-rejected", input, reason: problem });
  }
  for (const [input, since] of sinces.entries()) {
    if (BigInt(since) !== 0n) warnings.push({ id: "time-lock", input, since });
  }
  if (networks.size > 1) warnings.push({ id: "network-conflict" });
  const [network = null] = networks.size === 1 ? networks : [];
  for (const [output, { lock }] of transaction.outputs.entries()) {
    const reason = wrongFormOf(lock, network);
    if (reason !== null) warnings.push({ id: "lock-form", output, reason });
  }
  if (fee.shannons !== null) {
    // 1,000 shannons per 1,000 bytes, a node's own least rate.
    const needed = finishedSize(file);
    if (needed !== null && fee.shannons < needed) {
      warnings.push({ id: "low-fee", needed: needed.toString() });
    }
    // Without the interest that no proof shows: honest withdrawals would get this warning too.
    let left = 0n;
    for (const amount of amounts) left += amount;
    for (const { capacity } of transaction.outputs) left -= BigInt(capacity);
    if (left > HIGH_FEE) warnings.push({ id: "high-fee" });
  }
  return warnings;
}

function freeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const each of Object.values(value)) freeze(each);
  }
  return value;
}

export function showRecord(payment: Payment, { file, signatures }: PaymentRecord): Shown {
  const { cell_deps, inputs, outputs } = file.sheet.transaction;
  const locks = [...file.groups.values()].map(({ lock }) => lock);
  const networks = networksOf(cell_deps, locks);
  const [network = "unknown"] = networks.size === 1 ? networks : [];
  const cells = cellsOf(file, network);
  const fee = feeOf(file);
  const amounts = amountsOf(file, fee);
  const typeHash = once(scriptHash, nameOf);

  const balances = new Map(locks.map((lock) => [nameOf(lock), new Balance()]));
  const count = (side: "in" | "out", { lock, type, token }: ShownCell, capacity: bigint) => {
    const balance = balances.get(nameOf(lock.script));
    if (balance === undefined) return;
    const type_hash = type === null ? null : typeHash(type);
    balance.add(side, "CKB", type_hash, capacity);
    if (token !== null && token.amount !== null) {
      balance.add(side, token.kind, type_hash, BigInt(token.amount));
    }
  };
  cells.inputs.forEach((cell, i) => count("in", cell, amounts[i] ?? 0n));
  outputs.forEach(({ capacity }, i) => count("out", cells.outputs[i] as ShownCell, BigInt(capacity)));

  const firsts = new Map([...file.groups.values()].map(({ lock, first }) => [nameOf(lock), first]));
  const outputShown = (cell: ShownCell): ShownOutput => {
    const name = nameOf(cell.lock.script);
    const gain = balances.get(name)?.gain ?? 0n;
    // Where every input has one lock, that lock can take nothing from another.
    const isBack =
      firsts.has(name) &&
      cell.type === null &&
      cell.data_bytes === 0 &&
      (gain <= 0n || firsts.size === 1);
    return {
      ...cell,
      label: isBack ? `back to the lock of input ${firsts.get(name) ?? 0}` : "payment",
      capacity_gain: gain > 0n && !isBack ? gain.toString() : null,
    };
  };

  return freeze({
    network,
    inputs: cells.inputs.map((cell, i) => ({ ...cell, since: sinceOf(inputs[i]?.since ?? "0x0") })),
    outputs: cells.outputs.map(outputShown),
    tokens: totalsOf({ in: cells.inputs, out: cells.outputs }),
    fee: feeShown(fee),
    groups: payment.groups.map((group, i) => {
      const lock = locks[i] as Script;
      const entries = signatures.carried.get(group.lockHash)?.size ?? 0;
      return groupShown(group, lock, entries, balances.get(nameOf(lock))?.shown ?? []);
    }),
    warnings: warningsOf(file, networks, fee, amounts, cells.inputs, typeHash),
  });
}
