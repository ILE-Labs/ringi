// Checks 11 to 33 of the specification's section 5, in its order: each one over the whole file before the next begins,
// so the first that fails is the one the specification names.

import { Refused, type CheckId } from "./checks.ts";
import { withdrawingDepositNumber } from "./dao.ts";
import {
  blake160,
  ckbHash,
  headerHash,
  quantumArgs,
  scriptHash,
  transactionHash,
} from "./hash.ts";
import {
  ARGS_SIZES,
  isMisnamed,
  kindOf,
  type Chain,
  type Kind,
} from "./locks.ts";
import { provesTransaction } from "./merkle.ts";
import { messagesOf } from "./message.ts";
import {
  decodeWitnessArgs,
  sizeOf,
  toBytes,
  writeWitnesses,
  type WitnessArgs,
} from "./molecule.ts";
import { membersOf, type CellOutput, type GroupConfig, type Hex, type Script, type Sheet } from "./sheet.ts";
import { isKeyHash } from "./signers.ts";

const CARRIED_LIMIT = 255;

/** The cell an input spends, and the transaction that made it. */
export interface Spent {
  readonly from: Hex;
  readonly output: CellOutput;
  readonly data: Hex;
}

/** Who signs a group. A single key is the one member of one, with no script before its signature. */
export interface Rule {
  /** Each member as a signer is named, and its position. */
  readonly members: ReadonlyMap<Hex, number>;
  /** R: the members at the first R positions must all sign. */
  readonly first: number;
  /** M: how many must sign. */
  readonly threshold: number;
  /** The multisig script: what the final lock says of the group, besides the signatures. */
  readonly script: Hex;
}

interface Inputs {
  readonly lockHash: Hex;
  readonly lock: Script;
  /** The positions of its inputs, in order; `first` is the first of them. */
  readonly inputs: readonly number[];
  readonly first: number;
}

export interface CarriedGroup extends Inputs {
  readonly kind: null;
}

export interface SignedGroup extends Inputs {
  readonly kind: Kind;
  readonly rule: Rule;
  readonly template: WitnessArgs;
}

export type Group = CarriedGroup | SignedGroup;

/** A group as its lock alone tells it. */
interface Found extends Inputs {
  readonly kind: Kind | null;
}

/** A file that passed every check, and what the checks derived from it. */
export interface Checked {
  readonly sheet: Sheet;
  readonly chain: Chain;
  readonly spent: readonly Spent[];
  /** The lock groups, in the order of their first input. */
  readonly groups: ReadonlyMap<Hex, Group>;
  /** What the members of each signed group sign, by the group's lock hash. */
  readonly messages: ReadonlyMap<Hex, Hex>;
  readonly transactionHash: Hex;
  readonly unsignedId: Hex;
}

function need(ok: boolean, check: CheckId): asserts ok {
  if (!ok) throw new Refused(check);
}

/** S || R || M || N || the members, and what a config with this script is filed under (sections 2.6 and 6.3). */
function multisigScript(config: GroupConfig): { script: Hex; key: Hex } {
  const members = membersOf(config);
  const { require_first_n, threshold } = config;
  const isQuantum = "public_keys" in config;
  const head = [isQuantum ? 0x80 : 0, require_first_n, threshold, members.length];
  const bytes = head.map((value) => value.toString(16).padStart(2, "0"));
  const script: Hex = `0x${bytes.join("")}${members.map((member) => member.slice(2)).join("")}`;
  return {
    script,
    key: isQuantum ? quantumArgs(script) : blake160((to) => to.bytes(script)),
  };
}

/** What the args of a group's lock begin with: its settings make them. The numbers in it have to be right. */
export const configKey = (config: GroupConfig): Hex => multisigScript(config).key;

/** Whether each of these 20-byte keys occurs in some args, at any byte. */
function areIn(args: readonly Hex[], keys: Iterable<Hex>): boolean {
  // A file has room for thousands of keys and for megabytes of args. So it's one pass for all keys together, and a
  // key's first four bytes, as one number, rule out nearly every place before any text is compared.
  const missing = new Set([...keys].map((key) => key.slice(2)));
  const heads = new Set([...missing].map((key) => parseInt(key.slice(0, 8), 16)));
  for (const each of args) {
    let head = 0;
    toBytes(each).forEach((byte, i) => {
      head = ((head << 8) | byte) >>> 0;
      const start = 2 + 2 * (i - 3);
      if (heads.has(head)) missing.delete(each.slice(start, start + 40));
    });
  }
  return missing.size === 0;
}

/** A template: `0x`, or a WitnessArgs without a lock and with something else in it (section 4). */
function readTemplate(witness: Hex): WitnessArgs | null {
  if (witness === "0x") {
    return { lock: null, input_type: null, output_type: null };
  }
  const args = decodeWitnessArgs(witness);
  if (args === null || args.lock !== null) return null;
  return args.input_type === null && args.output_type === null ? null : args;
}

/** ckbhash(transaction hash || for each witness, in order: u64le(length) || witness) (section 4). */
const unsignedIdOf = (hash: Hex, witnesses: readonly Hex[]): Hex =>
  ckbHash((to) => {
    to.bytes(hash);
    writeWitnesses(to, witnesses);
  });

/** Checks 11 to 15: gives each input's cell. */
function spentCells({ transaction, context }: Sheet): Spent[] {
  const { inputs, outputs, outputs_data } = transaction;
  need(outputs.length === outputs_data.length, "transaction.outputs-data");
  const points = inputs.map((input) => input.previous_output);
  const names = new Set(points.map((point) => point.tx_hash + point.index));
  need(names.size === points.length, "transaction.duplicate-input");

  for (const [hash, earlier] of context) {
    need(transactionHash(earlier) === hash, "context.hash");
  }
  const spent = points.map(({ tx_hash, index }) => {
    const earlier = context.get(tx_hash);
    const output = earlier?.outputs[Number(index)];
    const data = earlier?.outputs_data[Number(index)];
    need(output !== undefined && data !== undefined, "context.missing");
    return { from: tx_hash, output, data };
  });
  const from = new Set(points.map((point) => point.tx_hash));
  for (const hash of context.keys()) need(from.has(hash), "context.unused");
  return spent;
}

/** Checks 16 to 18. */
function checkHeaders({ transaction, headers }: Sheet): void {
  for (const [hash, header] of headers) {
    need(headerHash(header) === hash, "headers.hash");
  }
  const deps = new Set(transaction.header_deps);
  for (const hash of deps) need(headers.has(hash), "headers.missing");
  for (const hash of headers.keys()) need(deps.has(hash), "headers.unused");
}

/** Checks 19 to 21: gives the lock groups, in the order of their first input. */
function lockGroups(spent: readonly Spent[], chain: Chain): Found[] {
  const found = new Map<Hex, Found & { inputs: number[] }>();
  spent.forEach(({ output: { lock } }, first) => {
    const lockHash = scriptHash(lock);
    const group = found.get(lockHash);
    if (group !== undefined) {
      group.inputs.push(first);
    } else {
      const kind = kindOf(lock, chain);
      found.set(lockHash, { lockHash, lock, kind, inputs: [first], first });
    }
  });
  const groups = [...found.values()];
  for (const { lock } of groups) {
    need(!isMisnamed(lock, chain), "lock.hash-type");
  }
  for (const { kind, lock } of groups) {
    if (kind !== "single-key") continue;
    need(sizeOf(lock.args) === 20, "lock.single-key-args");
  }
  for (const { kind, lock } of groups) {
    if (kind === null || kind === "single-key") continue;
    need(ARGS_SIZES[kind].includes(sizeOf(lock.args)), "lock.multisig-args");
  }
  return groups;
}

/** Checks 22 to 25: gives each config's rule, by the config's key. */
export function readConfigs(
  configs: Sheet["multisig_configs"],
  groups: readonly Pick<Found, "lock">[],
): Map<Hex, Rule> {
  for (const config of configs.values()) {
    const { length } = membersOf(config);
    const { require_first_n, threshold } = config;
    // 1 <= M <= N, so there's at least one member.
    need(
      length <= 255 &&
        threshold >= 1 &&
        threshold <= length &&
        require_first_n <= threshold,
      "multisig-configs.values",
    );
  }
  for (const config of configs.values()) {
    const members = membersOf(config);
    need(new Set(members).size === members.length, "multisig-configs.repeated-key");
  }
  const rules = new Map<Hex, Rule>();
  for (const [key, config] of configs) {
    const members = new Map(membersOf(config).map((member, position) => [member, position]));
    const { require_first_n: first, threshold } = config;
    const { script, key: its } = multisigScript(config);
    need(its === key, "multisig-configs.hash");
    rules.set(key, { members, first, threshold, script });
  }
  // A key of 32 bytes is all of a quantum-resistant lock's args. One of 20 can stand anywhere in any lock's.
  const args = groups.map(({ lock }) => lock.args);
  const isQuantum = ({ lock }: Pick<Found, "lock">) => kindOf(lock, {}) === "multisig-slh-dsa";
  const whole = new Set(groups.filter(isQuantum).map(({ lock }) => lock.args));
  const keys = [...rules.keys()].filter((key) => !whole.has(key));
  need(keys.every((key) => sizeOf(key) === 20) && areIn(args, keys), "multisig-configs.unused");
  return rules;
}

/** Who signs a group, from its args and the configs; undefined if its config isn't there. */
function ruleOf(
  kind: Kind,
  { args }: Script,
  configs: ReadonlyMap<Hex, Rule>,
): Rule | undefined {
  if (kind === "single-key") {
    return { members: new Map([[args, 0]]), first: 0, threshold: 1, script: "0x" };
  }
  // The older locks' args can end with a since.
  const size = kind === "multisig-slh-dsa" ? 32 : 20;
  return configs.get(args.slice(0, 2 + 2 * size) as Hex);
}

/** Checks 26 to 29: gives every group, with what signing it needs. */
function readGroups(
  found: readonly Found[],
  configs: ReadonlyMap<Hex, Rule>,
  witnesses: readonly Hex[],
): Map<Hex, Group> {
  const signed: Omit<SignedGroup, "template">[] = [];
  for (const { kind, ...group } of found) {
    if (kind === null) continue;
    const rule = ruleOf(kind, group.lock, configs);
    need(rule !== undefined, "multisig-configs.missing");
    signed.push({ ...group, kind, rule });
  }
  // What a member of the quantum-resistant lock signs doesn't say for which group it is. So a signature for one of a
  // member's groups would count for the other as well.
  const quantum = signed.filter(({ kind }) => kind === "multisig-slh-dsa");
  const members = quantum.flatMap(({ rule }) => [...rule.members.keys()]);
  need(new Set(members).size === members.length, "multisig-configs.shared-key");
  for (const { first } of signed) {
    need(first < witnesses.length, "template.missing");
  }
  const groups = new Map<Hex, Group>(
    found.map((group) => [group.lockHash, { ...group, kind: null }]),
  );
  for (const group of signed) {
    const template = readTemplate(witnesses[group.first] ?? "0x");
    need(template !== null, "template.form");
    groups.set(group.lockHash, { ...group, template });
  }
  return groups;
}

/** Checks 30 to 32. */
function checkProofs(sheet: Sheet, spent: readonly Spent[]): void {
  const { headers, inclusion_proofs: proofs } = sheet;
  const withdrawing = new Set(
    spent
      .filter((cell) => withdrawingDepositNumber(cell) !== null)
      .map((cell) => cell.from),
  );
  for (const hash of proofs.keys()) {
    need(withdrawing.has(hash), "inclusion-proofs.target");
  }
  for (const { block_hash } of proofs.values()) {
    need(headers.has(block_hash), "inclusion-proofs.header");
  }
  for (const [hash, proof] of proofs) {
    const root = headers.get(proof.block_hash)?.transactions_root;
    need(
      root !== undefined && provesTransaction(hash, proof, root),
      "inclusion-proofs.verify",
    );
  }
}

export function check(sheet: Sheet, chain: Chain): Checked {
  const { transaction, multisig_configs, signatures } = sheet;
  const spent = spentCells(sheet);
  checkHeaders(sheet);
  const found = lockGroups(spent, chain);
  const configs = readConfigs(multisig_configs, found);
  const groups = readGroups(found, configs, transaction.witnesses);
  checkProofs(sheet, spent);
  for (const [lockHash, entries] of signatures) {
    if (groups.get(lockHash)?.kind !== null) continue;
    // Nobody here could check a signature of the quantum-resistant lock for one that isn't.
    need(
      entries.size <= CARRIED_LIMIT && [...entries.keys()].every(isKeyHash),
      "signatures.carried-limit",
    );
  }
  const hash = transactionHash(transaction);
  const signed = [...groups.values()].filter((group) => group.kind !== null);
  return {
    sheet,
    chain,
    spent,
    groups,
    messages: messagesOf(hash, transaction, signed, spent),
    transactionHash: hash,
    unsignedId: unsignedIdOf(hash, transaction.witnesses),
  };
}
