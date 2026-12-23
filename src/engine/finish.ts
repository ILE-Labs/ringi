// Which signatures the final transaction takes, and where they go (specification, sections 8.2 and 8.3).

import { withLock, withZeros } from "./message.ts";
import { Writer, writeTransaction } from "./molecule.ts";
import type { PaymentRecord } from "./payment.ts";
import type { Checked, SignedGroup } from "./reader.ts";
import type { Hex, Transaction } from "./sheet.ts";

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

/**
 * The bytes a node counts for the transaction once it's finished, whoever signs: the transaction's own, and the 4 of
 * its place in a block (section 10.1). `groups` are all the groups that sign.
 */
export function sizeOnceSigned(
  transaction: Transaction,
  groups: Iterable<Pick<SignedGroup, "first" | "rule" | "template">>,
): number {
  const witnesses = [...transaction.witnesses];
  for (const group of groups) witnesses[group.first] = withZeros(group);
  const to = new Writer();
  writeTransaction(to, { ...transaction, witnesses });
  return to.written.length + 4;
}

/** The same for a file's transaction. Null with a group whose lock is unknown: nobody here knows its witness. */
export function finishedSize({ sheet, groups }: Checked): number | null {
  const signed = [...groups.values()].filter((group) => group.kind !== null);
  return signed.length < groups.size
    ? null
    : sizeOnceSigned(sheet.transaction, signed);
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
    const { members, script } = group.rule;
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
    const taken = chosen.map((position) => byPosition.get(position)?.slice(2));
    witnesses[group.first] = withLock(group, `${script}${taken.join("")}`);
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
