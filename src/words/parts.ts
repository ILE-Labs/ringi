// The parts of a payment that the sentences are about: whose money it is, who gets it, and what comes back. Worked out
// from what the engine shows, and from nothing else.

import { encodeAddress } from "../engine/address.ts";
import { isDao } from "../engine/dao.ts";
import { ckbHash } from "../engine/hash.ts";
import type {
  Hex,
  Script,
  Shown,
  ShownBalance,
  ShownGroup,
  ShownInput,
  ShownOutput,
} from "../engine/index.ts";
import { SINGLE_KEY, kindOf } from "../engine/locks.ts";
import { isKeyHash } from "../engine/signers.ts";
import { ckb, grouped, listed } from "./numbers.ts";

export interface Address {
  /** When Ringi can't tell the network: for which one this form is. And what it is, when it's no address. */
  readonly label: string;
  readonly text: string;
  /** How many characters at its start are the same in every address of its kind. */
  readonly common: number;
}

/**
 * The version, the code hash and the hash type are 34 bytes: 54 characters and a bit, after "ckt1". What follows tells
 * one address of a kind from another.
 */
const COMMON = 4 + 54;

const NETWORKS = ["testnet", "mainnet"] as const;

export function addressesOf(lock: Script, network: Shown["network"]): Address[] {
  const common = kindOf(lock, {}) === null ? 0 : COMMON;
  return NETWORKS.filter((name) => network === "unknown" || name === network).map((name) => ({
    label: network === "unknown" ? `On ${name}` : "",
    text: encodeAddress(lock, name),
    common,
  }));
}

/** The ordinary address of a member's key. A key for the quantum-resistant lock has none, and is shown itself. */
export const memberAddresses = (member: Hex, network: Shown["network"]): Address[] =>
  isKeyHash(member)
    ? addressesOf({ ...SINGLE_KEY, args: member }, network)
    : [{ label: "Public key", text: member, common: 0 }];

/** One text for each script: equal scripts, equal texts. */
export const nameOf = ({ code_hash, hash_type, args }: Script): string =>
  `${code_hash} ${hash_type} ${args}`;

/** Everyone whose money goes in: the inputs with one lock. */
export interface Source {
  readonly group: ShownGroup;
  readonly lock: Script;
  /** At the start of a sentence, and inside one. */
  readonly Name: string;
  readonly name: string;
  readonly isGroup: boolean;
  /** The tokens that it gets more of than it puts in. */
  readonly gained: ReadonlySet<Hex | null>;
}

function sourcesOf(shown: Shown): Source[] {
  const kinds = shown.groups.map(({ kind }) =>
    kind === "carried" ? "lock" : kind === "single-key" ? "key" : "group",
  );
  const all = { lock: 0, key: 0, group: 0 };
  for (const kind of kinds) all[kind] += 1;
  const seen = { lock: 0, key: 0, group: 0 };
  return shown.groups.map((group, i) => {
    const kind = kinds[i] ?? "lock";
    seen[kind] += 1;
    const isOnly = all[kind] === 1;
    const which = isOnly ? "" : ` ${seen[kind]}`;
    const name = {
      group: isOnly ? "the group" : `group${which}`,
      key: `${isOnly ? "the " : ""}single signer${which}`,
      lock: `${isOnly ? "the " : ""}address with an unknown lock${which}`,
    }[kind];
    const first = shown.inputs[group.inputs[0] ?? 0];
    if (first === undefined) throw new RangeError("a group has no input");
    const Name = name.charAt(0).toUpperCase() + name.slice(1);
    const gains = group.balance.filter(({ asset, difference }) => asset !== "CKB" && BigInt(difference) > 0n);
    const gained = new Set(gains.map(({ type_hash }) => type_hash));
    return { group, lock: first.lock.script, Name, name, isGroup: kind === "group", gained };
  });
}

/** What an output holds besides its CKB. */
export type Content =
  | "nothing"
  | "token"
  | "deposit" // in the Nervos DAO
  | "withdrawal" // asked back from the Nervos DAO, and not paid out yet
  | "unknown" // a type script that nobody here knows
  | "data";

const EMPTY_DEPOSIT = ckbHash((to) => to.bytes("0x0000000000000000"));

export function contentOf(cell: Shown["outputs"][number] | Shown["inputs"][number]): Content {
  // A token's cell that holds too little to read an amount from is as good as unknown.
  if (cell.token !== null) return cell.token.amount === null ? "unknown" : "token";
  if (isDao(cell.type) && cell.data_bytes === 8) {
    return cell.data_hash === EMPTY_DEPOSIT ? "deposit" : "withdrawal";
  }
  if (cell.type !== null) return "unknown";
  return cell.data_bytes === 0 ? "nothing" : "data";
}

/** Everything that goes to one address and doesn't just go back. */
export interface Payee {
  /** "The payee" when there's one, otherwise "Payee 2"; and the same inside a sentence. */
  readonly Name: string;
  readonly name: string;
  readonly lock: Script;
  readonly outputs: readonly ShownOutput[];
  readonly shannons: bigint;
  /** The source with the same lock, which then gets more than it puts in. */
  readonly source: Source | null;
}

export interface Parts {
  readonly shown: Shown;
  readonly sources: readonly Source[];
  /** The only group whose money goes in: a payee with its lock is paid by others. */
  readonly theGroup: Source | null;
  readonly payees: readonly Payee[];
  /** The payee with a lock, by the lock's name. */
  readonly payeeOf: ReadonlyMap<string, Payee>;
  /** What comes back to each source. */
  readonly kept: ReadonlyMap<Source, readonly ShownOutput[]>;
  readonly tokenNames: ReadonlyMap<Hex, string>;
}

/** Whether these cells of one source are exactly those with unknown contents that it put in. */
export function isUnchanged(shown: Shown, { group }: Source, cells: readonly ShownOutput[]): boolean {
  const listOf = (all: readonly (ShownInput | ShownOutput | undefined)[]) =>
    all
      .flatMap((cell) =>
        cell === undefined || cell.type === null || contentOf(cell) !== "unknown"
          ? []
          : `${nameOf(cell.type)} ${cell.data_hash}`,
      )
      .sort()
      .join();
  return listOf(group.inputs.map((input) => shown.inputs[input])) === listOf(cells);
}

const sumOf = (rows: readonly ShownBalance[], side: "in" | "out"): bigint =>
  rows.reduce((all, row) => all + BigInt(row[side]), 0n);

/** All the CKB that a source puts in, or gets back, whatever else is in those cells. */
export const ckbOf = ({ group }: Source, side: "in" | "out"): bigint =>
  sumOf(group.balance.filter(({ asset }) => asset === "CKB"), side);

/** The amounts of each known token that a source puts in and gets. */
export const tokensOf = ({ group }: Source): readonly ShownBalance[] =>
  group.balance.filter(({ asset }) => asset !== "CKB");

/**
 * Whether an output with a source's lock only comes back to that source: the lock gains no CKB, and no more of the
 * token than it put in. Where all the money has one lock, there's nobody else it could come from. When others put
 * money in too, what nobody here can read could be theirs.
 */
function comesBack(output: ShownOutput, source: Source, sources: readonly Source[]): boolean {
  if (sources.length === 1) return true;
  if (output.capacity_gain !== null) return false;
  const content = contentOf(output);
  if (content === "token") return !source.gained.has(output.token?.type_hash ?? null);
  // Its deposit is the input at the same place: the Nervos DAO's own rule.
  if (content === "withdrawal") return source.group.inputs.includes(output.index);
  return content !== "unknown";
}

/** "a token" when it's the only one, otherwise "token A", "token B" in the order they're shown in. */
const tokenNamesOf = ({ tokens }: Shown): Map<Hex, string> =>
  new Map(tokens.map(({ type_hash }, at) => [type_hash, tokens.length === 1 ? "a token" : `token ${letters(at)}`]));

function letters(at: number): string {
  const last = String.fromCharCode(65 + (at % 26));
  return at < 26 ? last : letters(Math.floor(at / 26) - 1) + last;
}

export function partsOf(shown: Shown): Parts {
  const sources = sourcesOf(shown);
  const byLock = new Map(sources.map((source) => [nameOf(source.lock), source]));
  const paid = new Map<string, ShownOutput[]>();
  const kept = new Map<Source, ShownOutput[]>();
  const add = <Key>(to: Map<Key, ShownOutput[]>, key: Key, output: ShownOutput) => {
    const before = to.get(key);
    if (before === undefined) to.set(key, [output]);
    else before.push(output);
  };
  for (const output of shown.outputs) {
    const name = nameOf(output.lock.script);
    const source = byLock.get(name);
    if (source !== undefined && comesBack(output, source, sources)) add(kept, source, output);
    else add(paid, name, output);
  }
  const payeeOf = new Map(
    [...paid].map(([lockName, outputs], at) => {
      const isOnly = paid.size === 1;
      const payee = {
        Name: isOnly ? "The payee" : `Payee ${at + 1}`,
        name: isOnly ? "the payee" : `payee ${at + 1}`,
        lock: (outputs[0] as ShownOutput).lock.script,
        outputs,
        shannons: outputs.reduce((all, { capacity }) => all + BigInt(capacity), 0n),
        source: byLock.get(lockName) ?? null,
      };
      return [lockName, payee];
    }),
  );
  const groups = sources.filter(({ isGroup }) => isGroup);
  return {
    shown,
    sources,
    theGroup: groups.length === 1 ? (groups[0] ?? null) : null,
    payees: [...payeeOf.values()],
    payeeOf,
    kept,
    tokenNames: tokenNamesOf(shown),
  };
}

export const tokenName = ({ tokenNames }: Parts, typeHash: Hex | null): string =>
  (typeHash === null ? undefined : tokenNames.get(typeHash)) ?? "another token";

export const units = (amount: bigint | string): string =>
  `${grouped(amount)} ${BigInt(amount) === 1n ? "unit" : "units"}`;

/** How much of each token these cells hold. */
export function tokenSums(cells: readonly ShownOutput[]): Map<Hex | null, bigint> {
  const sums = new Map<Hex | null, bigint>();
  for (const { token } of cells) {
    if (token === null || token.amount === null) continue;
    sums.set(token.type_hash, (sums.get(token.type_hash) ?? 0n) + BigInt(token.amount));
  }
  return sums;
}

/** "500 CKB", "142 CKB and 1,000 units of a token". */
export const holding = (shannons: bigint, tokens: ReadonlyMap<Hex | null, bigint>, parts: Parts): string =>
  listed([
    ckb(shannons),
    ...[...tokens].flatMap(([hash, sum]) => (sum === 0n ? [] : `${units(sum)} of ${tokenName(parts, hash)}`)),
  ]);

export const amountOf = ({ shannons, outputs }: Payee, parts: Parts): string =>
  holding(shannons, tokenSums(outputs), parts);
