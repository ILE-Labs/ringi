// Every reason that this folder can give, with the sentence a caller may show. What the engine says of an address, an
// amount or the group's money is passed on in its own words.

import { cannot, type Amounts, type Reason as EngineReason } from "../engine/reasons.ts";
import type { CheckId } from "../engine/checks.ts";

export const REASONS = {
  // An item that isn't taken.
  "item.large": "This item is larger than 40,960 bytes, the most that can be sent to the others.",
  "item.form": "This isn't an item in the form in which Ringi writes one.",
  "item.kind": "This is a message of some other kind, and not one of Ringi's.",
  "item.signature": "This item isn't from the one who's named in it, or it was changed since.",
  "item.group": "This item doesn't say which group it belongs to.",
  // One field of it.
  "field.missing": "Something is missing that has to be there.",
  "field.unknown": "There's something in it that this program doesn't know.",
  "field.form": "This isn't written in the form that it has to have.",
  "text.empty": "This can't be empty.",
  "text.long": "This text is too long.",
  "text.characters":
    "This text has a character in it that can't be shown safely: a line break, a control character, or one that turns the writing direction around.",
  "link.form": "This isn't a link as a browser writes it, and it has to start with https.",
  "relay.form": "This isn't a relay's address as a browser writes it, and it has to start with wss.",
  "day.form": "This isn't a day, written like 2027-01-14.",
  "list.long": "There are too many of them.",
  "list.order": "A list of names has to be in order, each of them once.",
  "amount.too-large": "There isn't that much CKB.",
  "group.seats": "Everybody who signs has to have exactly one seat in the group, and nobody else can sign.",
  "group.chat": "Two seats have the same name in the chat.",
  "group.version": "Only the first version of a group has the number 1, and only the first one names no group.",
  // Why an item counts for nothing. It's kept and passed on all the same.
  "counts.newer": "This was made by a newer Ringi, and this program doesn't know what it means.",
  "counts.other-group": "This belongs to another group.",
  "counts.creator": "Only whoever set up the group can say this.",
  "counts.stranger":
    "Whoever wrote this isn't in the group, or the news that they were let in hasn't come yet.",
  "counts.removed":
    "The program that wrote this was taken out of the group, and this isn't among what still counts of it.",
  "counts.lock": "The group's lock and who signs for it can't be changed: that would be another group.",
  "counts.no-seat": "There's no such seat in the group.",
  "counts.other-seat": "This program speaks for another seat already.",
  "counts.creator-stays": "Whoever set up the group can't be taken out of it.",
  "counts.not-own": "Only the program that asked for a payment can correct the request, and another one made what this corrects.",
  "counts.no-key": "Only somebody who can sign, or whoever asked, can say no.",
  // Why nothing that this program writes is of any use to the others.
  "me.full":
    "This program has written as many items as one can, and the others take no more from it. Whoever set the group up can let it in again, with a new key.",
  // Why nothing can be signed at this moment.
  "wait.no-node": "Neither of the two nodes answers, so nobody knows where the group's money is now.",
  "wait.one-node":
    "Only one of the two nodes answers, and it takes both to say that something has landed, or that it's over.",
  "wait.nodes-apart": "The two nodes don't say the same of the group's payments: one of them may be behind.",
  "wait.node-wrong": "What a node says of the group's payments contradicts itself.",
  "wait.in-block": "A payment for this is in a block. It has landed once 24 more blocks lie on top of that one.",
  "wait.ended":
    "A payment has used up the money that this request started from. If that stays, the request is over.",
  "wait.gone":
    "The money that this request started from isn't there, though nothing has spent it. The chain may have dropped its block, and it can still come back.",
  "wait.elsewhere":
    "Another version of this request can still be paid with other money, and then both payments would land. Ringi waits until that's over. If it stays like this, whoever asked has to take the request back and ask anew.",
  "wait.version":
    "An earlier version of this request hasn't arrived here yet. Ringi waits for it. If it never comes, whoever asked has to take the request back and ask anew.",
  "wait.version-newer":
    "An earlier version of this request was made by a newer Ringi, and this program can't read it. Update Ringi to go on.",
  "wait.version-removed":
    "An earlier version of this request doesn't count any more, because the program that wrote it was taken out of the group. Whoever asked has to take the request back and ask anew.",
  // A broken program can also name a cell that no payment may spend, like a token's. It's there, and it isn't listed.
  "wait.on-its-way":
    "A payment that spends the same money is on its way. If it's still like this tomorrow, whoever asked has to take the request back and ask anew.",
  "wait.transactions": "Some earlier transactions aren't here yet, and without them a signature can't be checked.",
  // Why a request that a signature names doesn't explain a payment.
  "named.absent": "The request that this was signed for isn't here yet.",
  "named.other-payment": "The request that the signature names makes another payment than this one.",
  // Why nothing can be asked, or not at this moment.
  "ask.no-seat": "This program isn't in the group, or not yet, so nobody would see what it asks for.",
  "ask.no-money": "The group has no money, so there's nothing that a request could start from.",
  "ask.nodes": "It takes both nodes to say which of the group's money is the oldest, and not both of them answer.",
  "ask.not-own": "Only the program that asked for a payment can correct the request.",
  "ask.paid": "A payment for this request is on the chain already.",
  "ask.elsewhere":
    "The versions of this request start from different money, so one payment wouldn't end them all, and nothing would ever be offered for one more. Take the request back and ask anew.",
  // Why there's no answer at all.
  "group.absent": "The item that says what the group is isn't here yet.",
  // Not a rule at all: something went wrong in here.
  "group.failed": "This program failed to work this out.",
} as const;

export type OwnReason = keyof typeof REASONS;
export type Reason = OwnReason | EngineReason | CheckId;

/** What this folder's own code throws when something isn't taken. It never leaves the folder. */
export class Stop extends Error {
  readonly reason: OwnReason;
  /** For a limit: the most that there may be. */
  readonly most: number | undefined;

  constructor(reason: OwnReason, most?: number) {
    super(reason);
    this.reason = reason;
    this.most = most;
  }
}

/** The field where something was wrong, and what. The one that's furthest outside comes first: `seats.chat`. */
export class InField extends Error {
  readonly field: string;
  readonly error: unknown;

  constructor(field: string, error: unknown) {
    super(field);
    this.field = error instanceof InField ? `${field}.${error.field}` : field;
    this.error = error instanceof InField ? error.error : error;
  }
}

/** Why something isn't so, in one plain sentence, and nothing of what somebody else wrote. */
export interface Why {
  readonly reason: Reason;
  readonly sentence: string;
  /** Which part of an item it's about. */
  readonly field?: string;
  /** For a limit: the most that there may be. */
  readonly most?: number;
  /** For an amount that doesn't work: those that would. */
  readonly amounts?: Amounts;
}

/** One of our own reasons, with its sentence. */
export const because = (reason: OwnReason): Why => Object.freeze({ reason, sentence: REASONS[reason] });

/** Whatever went wrong, there's a reason for it. */
export function whyOf(error: unknown): Why {
  if (error instanceof InField) return Object.freeze({ ...whyOf(error.error), field: error.field });
  if (error instanceof Stop) {
    const { reason, most } = error;
    return Object.freeze({ reason, sentence: REASONS[reason], ...(most === undefined ? {} : { most }) });
  }
  const { reason, sentence, amounts } = cannot(error);
  if (reason === "builder.failed") return Object.freeze({ reason: "group.failed", sentence: REASONS["group.failed"] });
  return Object.freeze({ reason, sentence, ...(amounts === undefined ? {} : { amounts }) });
}
