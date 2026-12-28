// Which signatures the final transaction takes, and where they go (specification, sections 8.2 and 8.3).

import { withLock } from "./message.ts";
import { Writer, sizeOf, writeTransaction } from "./molecule.ts";
import type { PaymentRecord } from "./payment.ts";
import type { Checked, Rule, SignedGroup } from "./reader.ts";
import type { Hex, Transaction } from "./sheet.ts";
import { signatureSizeOf } from "./signers.ts";

/**
 * The genesis multisig's program rejects some sets of valid signatures: those with the member at position 10 when
 * M <= 10, and those with the member at position 18 when M = 1 (section 8.2). Neither is ever a required member.
 */
export const isUsable = ({ kind, rule }: SignedGroup, position: number): boolean =>
  kind !== "multisig-genesis" ||
  !(
    (position === 10 && rule.threshold <= 10) ||
    (position === 18 && rule.threshold === 1)
  );

/**
 * The positions whose signatures the final lock takes, in member order: the first R members, then the lowest others
 * until there are M. Null while the signatures at hand aren't enough.
 */
export function chosenOf(
  group: SignedGroup,
  signed: readonly number[],
): readonly number[] | null {
  const { first, threshold } = group.rule;
  const usable = signed
    .filter((position) => isUsable(group, position))
    .sort((a, b) => a - b);
  const required = usable.filter((position) => position < first);
  if (required.length < first || usable.length < threshold) return null;
  return usable.slice(0, threshold);
}

export interface Finished {
  readonly outcome: "finished";
  /** The transaction with its signatures, in the form a node's `send_transaction` takes. */
  readonly transaction: Transaction;
  readonly transactionHash: Hex;
  /** True when inputs with an unknown lock still have the witness they came with: their own signers complete it. */
  readonly partial: boolean;
  /**
   * True when the transaction must pass a node's `test_tx_pool_accept` before it's sent: which signatures the genesis
   * multisig rejects is known only for groups of up to 24, so the specification asks for this above 10 members.
   */
  readonly tryOnNodeFirst: boolean;
}

export interface NotReady {
  readonly outcome: "not ready";
  /** The lock hashes of the known groups that lack signatures. */
  readonly missing: readonly Hex[];
}

/** Which signatures are counted while nobody knows yet who will sign. Those of the older locks are all of one size. */
type Which = "largest" | "smallest";

/**
 * The bytes of a group's final lock: its multisig script, the signatures of the first R members, and the largest of the
 * others (section 10.1), so it's the most that the lock can have; or else the smallest of them, and so the least.
 */
export function lockSize({ members, first, threshold, script }: Rule, which: Which = "largest"): number {
  const sizes = [...members.keys()].map(signatureSizeOf);
  const others = sizes.splice(first).sort((a, b) => (which === "largest" ? b - a : a - b));
  const taken = [...sizes, ...others.slice(0, threshold - first)];
  return taken.reduce((all, size) => all + size, sizeOf(script));
}

/**
 * The bytes a node counts for the transaction once it's finished: the transaction's own, and the 4 of its place in a
 * block (section 10.1). `groups` are all the groups that sign.
 */
export function sizeOnceSigned(
  transaction: Transaction,
  groups: Iterable<Pick<SignedGroup, "first" | "rule" | "template">>,
  which?: Which,
): number {
  const to = new Writer();
  writeTransaction(to, transaction);
  let size = to.written.length + 4;
  for (const { first, rule, template } of groups) {
    // Counted and not written: a group can ask for 12 MB of signatures, and a file can hold a hundred such groups.
    const before = sizeOf(transaction.witnesses[first] ?? "0x");
    size += sizeOf(withLock({ template }, "0x")) + lockSize(rule, which) - before;
  }
  return size;
}

/** The same for a file's transaction. Null with a group whose lock is unknown: nobody here knows its witness. */
export function finishedSize({ sheet, groups }: Checked, which?: Which): number | null {
  const signed = [...groups.values()].filter((group) => group.kind !== null);
  return signed.length < groups.size
    ? null
    : sizeOnceSigned(sheet.transaction, signed, which);
}

/**
 * What the final lock holds (section 8.3): the multisig script, and the signatures after it in member order. In the
 * quantum-resistant lock each signature stands right after its member, whose parameter byte is then odd (section 6.3).
 */
function finalLock({ kind, rule }: SignedGroup, signatures: ReadonlyMap<number, Hex>): Hex {
  const { members, script } = rule;
  if (kind !== "multisig-slh-dsa") {
    return `${script}${[...signatures.values()].map((signature) => signature.slice(2)).join("")}`;
  }
  const parts = [...members].map(([member, position]) => {
    const signature = signatures.get(position);
    if (signature === undefined) return member.slice(2);
    const parameter = Number(member.slice(0, 4)) | 1;
    return `${parameter.toString(16)}${member.slice(4)}${signature.slice(2)}`;
  });
  // Before them, S, R, M and N: one byte each.
  return `0x${script.slice(2, 2 + 2 * 4)}${parts.join("")}`;
}

export function finishRecord({
  file,
  signatures,
}: PaymentRecord): Finished | NotReady {
  const { transaction } = file.sheet;
  const witnesses = [...transaction.witnesses];
  const missing: Hex[] = [];
  let partial = false;
  let tryOnNodeFirst = false;
  for (const [lockHash, group] of file.groups) {
    if (group.kind === null) {
      partial = true;
      continue;
    }
    const { members } = group.rule;
    const byPosition = new Map<number, Hex>();
    for (const [signer, signature] of signatures.verified.get(lockHash) ?? []) {
      const position = members.get(signer);
      if (position !== undefined) byPosition.set(position, signature);
    }
    const chosen = chosenOf(group, [...byPosition.keys()]);
    if (chosen === null) {
      missing.push(lockHash);
      continue;
    }
    const taken = new Map(chosen.map((position) => [position, byPosition.get(position) as Hex]));
    witnesses[group.first] = withLock(group, finalLock(group, taken));
    if (group.kind === "multisig-genesis" && members.size > 10) {
      tryOnNodeFirst = true;
    }
  }
  if (missing.length > 0) {
    return Object.freeze({
      outcome: "not ready",
      missing: Object.freeze(missing),
    });
  }
  return Object.freeze({
    outcome: "finished",
    transaction: Object.freeze({
      ...transaction,
      witnesses: Object.freeze(witnesses),
    }),
    transactionHash: file.transactionHash,
    partial,
    tryOnNodeFirst,
  });
}
