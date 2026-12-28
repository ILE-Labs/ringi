// Every reason why a payment isn't built, with the sentence a caller may show: like the checks of a file, and beside
// them, because a group's settings are held to the same checks here as in a file.

import { CHECKS, Refused, type CheckId } from "./checks.ts";

export const REASONS = {
  // The group.
  "group.lock":
    "This program builds payments only for groups with one of CKB's own multisig locks.",
  "group.form":
    "The group's address is broken: nobody is known who could open it.",
  "group.network":
    "The group's address works on mainnet only, and this program pays on testnet only.",
  "group.waiting-time":
    "The group's address has a waiting time in it, and this program can't build a payment for such a group.",
  "group.signatures":
    "The group needs more than 128 signatures, the most that this program can check in one file.",
  "group.too-large":
    "The signatures that this group needs can take more room than one payment has, so its money could be stuck.",
  // The payee.
  "payee.not-address":
    "The payee's address isn't a CKB address: a character of it may be wrong or missing.",
  "payee.old-address":
    "The payee's address is in an old form that CKB gave up because it doesn't catch every mistake: ask for the new one.",
  "payee.mainnet":
    "The payee's address is for mainnet, and this program pays on testnet only.",
  "payee.hash-type":
    "The payee's address is broken: it names a known lock in a way that doesn't work, so the money would be lost.",
  "payee.args-length":
    "The payee's address is broken: a part of it is too long or too short for its lock, so the money would be lost.",
  "payee.network":
    "The payee's address names a lock that only mainnet has, so on testnet nobody could spend the money.",
  "payee.waiting-time":
    "The payee's address has a waiting time in it, so nobody could spend the money before that.",
  "payee.own": "The payee's address is the group's own.",
  // The amount.
  "amount.negative": "The amount is less than zero.",
  "amount.zero": "The amount is zero.",
  "amount.too-small":
    "The amount is too small: a cell at the payee's address has to hold more than that.",
  // The money. Those that say "can't" come with the amounts that would work.
  "money.not-enough": "The group doesn't have enough money for this payment.",
  "money.left-over":
    "What's left of the group's money would be too little for a cell of its own, and there's no other cell to add.",
  "money.many-cells":
    "The group's money lies in too many small cells: one payment can spend 100 of them at most.",
  "money.large-file":
    "The payment's file would be too large to read, because of the earlier transactions that it has to show.",
  "money.too-new":
    "Some of the money came in too recently to be spent safely.",
  "nodes.oldest":
    "The two nodes don't agree on the group's oldest cell: one of them may be behind.",
  "nodes.cells":
    "The two nodes don't list the same cells, and those that both list aren't enough: one of them may be behind.",
  // The request.
  "request.spent":
    "Neither node lists the cell that this request names, so it seems to be spent: the group may have paid this already.",
  "request.paid": "This request is paid already.",
  "request.open":
    "An earlier payment for this request can still land, and this one could land as well.",
  // What `build` is handed.
  "cells.wrong":
    "These aren't cells that a payment for this request can spend.",
  "earlier.missing":
    "An earlier transaction is missing, or it was changed: none here has the hash that a cell names.",
  "earlier.other":
    "A cell isn't what the nodes say: the transaction that made it says something else.",
  // Not a rule at all: something went wrong in here.
  "builder.failed": "This program failed to work out the payment.",
} as const;

export type Reason = keyof typeof REASONS;

/** The amounts that work, in shannons, for whoever asked for one that doesn't. */
export interface Amounts {
  /** The least that a cell at the payee's address has to hold. */
  readonly least: bigint;
  /** What the group's cells hold that can be spent now. */
  readonly has?: bigint;
  /**
   * Every amount from `least` up to this one can be paid now, and the rest comes back, unless the payment's file gets
   * too large. Null if none can.
   */
  readonly most?: bigint | null;
  /** This one can be paid as well: it uses its cells up, and nothing comes back. Null if it's less than `least`. */
  readonly exactly?: bigint | null;
}

/** What the engine's own code throws where a payment can't be built. It never leaves the engine. */
export class Stopped extends Error {
  readonly reason: Reason;
  readonly amounts: Amounts | null;

  constructor(reason: Reason, amounts: Amounts | null = null) {
    super(reason);
    this.reason = reason;
    this.amounts = amounts;
  }
}

/** Not now. The answer can be another one soon, from the same nodes. */
export interface Wait {
  readonly outcome: "wait";
  readonly reason: Reason;
  /** The same in one plain sentence. */
  readonly sentence: string;
  /** When the money is too new: the number of the block with which it's old enough. */
  readonly block?: bigint;
}

/** Not this way: the request has to change, or the group's money, or what `build` was handed. */
export interface Cannot {
  readonly outcome: "can't";
  /** Settings of a group that can't be right fail one of the checks that a file has to pass. */
  readonly reason: Reason | CheckId;
  readonly sentence: string;
  /** When another amount would work. */
  readonly amounts?: Amounts;
}

export const wait = (reason: Reason, block?: bigint): Wait =>
  Object.freeze({
    outcome: "wait",
    reason,
    sentence: REASONS[reason],
    ...(block === undefined ? {} : { block }),
  });

/** Whatever goes wrong with a request, there's an answer, and no payment. */
export function cannot(error: unknown): Cannot {
  const [reason, sentence, amounts] =
    error instanceof Stopped
      ? ([error.reason, REASONS[error.reason], error.amounts] as const)
      : error instanceof Refused
        ? ([error.check, CHECKS[error.check], null] as const)
        : (["builder.failed", REASONS["builder.failed"], null] as const);
  return Object.freeze({
    outcome: "can't",
    reason,
    sentence,
    ...(amounts === null ? {} : { amounts: Object.freeze(amounts) }),
  });
}
