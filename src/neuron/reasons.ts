// Every reason why there's no file for Neuron, or no signature from it, with the sentence that a caller may show.

export const REASONS = {
  // The payment.
  "payment.mainnet": "This payment is on mainnet, and this program works on testnet only.",
  "payment.network":
    "Nothing in this payment shows that it's on testnet, and this program works on testnet only.",
  "payment.groups": "Neuron signs a group's payment only if all of its money comes from that one group.",
  "payment.witnesses":
    "This payment carries data for its signers that Neuron leaves out, so Neuron would sign something else.",
  "payment.large":
    "This payment spends cells from such large transactions that Neuron's file would be too large to read here.",
  // The group.
  "group.lock": "The money isn't a group's, or this program doesn't know the group's lock.",
  "group.2024": "This group has CKB's multisig lock of 2024, and Neuron doesn't know that one.",
  "group.quantum": "This group has CKB's quantum-resistant lock, and Neuron doesn't know that one.",
  "group.waiting-time":
    "The group's address has a waiting time in it, and Neuron can't sign for such a group.",
  "group.settings": "The group's settings don't belong to its address.",
  // The member.
  "member.unknown": "This isn't a member of the group.",
  "member.signed": "This member has signed already.",
  "member.not-needed": "This member's signature isn't needed any more: enough others have signed.",
  "member.unusable":
    "The group's old lock doesn't accept this member's signature, so somebody else has to sign.",
  // A file that came back.
  "file.large": "This file has 5 MB or more, and this program doesn't read files as large as that.",
  "file.incomplete": "This file isn't complete: Neuron may still be writing it, or it was cut off.",
  "file.foreign": "This isn't a payment that Neuron saved.",
  "file.other-group": "This file is for a payment of another group.",
  "file.other-payment": "This file is for another payment.",
  "file.damaged":
    "This file is for this payment, but something in it was changed or lost: save it in Neuron once more.",
  "file.unsigned": 'There\'s no signature in this file: in Neuron, press "Sign & export" and not "Export Tx".',
  "file.nothing-new":
    'The signatures in this file were here before: to add yours in Neuron, press "Sign & export" and not "Export Tx".',
  "file.wrong-signature":
    "A signature in this file isn't one that a member of the group made for this payment, so it doesn't count.",
  "file.unreadable": "This program can't read this file at the moment.",
  // The folder that this program writes into.
  "folder.unusable": "This program can't write a file into this folder.",
  // A transaction that a node gave.
  "chain.foreign": "This isn't a transaction as a CKB node gives it.",
  "chain.other-payment": "This transaction isn't this payment.",
  "chain.nothing-new": "This transaction holds no signature that wasn't here before.",
  "chain.wrong-signature":
    "A signature in this transaction isn't one that a member of the group made for this payment, so it doesn't count.",
  // Not a rule at all: something went wrong in here.
  "neuron.failed": "This program failed to work out what it needs for Neuron.",
} as const;

export type Reason = keyof typeof REASONS;

/** What this folder's own code throws when there's no way on. It never leaves the folder. */
export class Stop extends Error {
  readonly reason: Reason;

  constructor(reason: Reason) {
    super(reason);
    this.reason = reason;
  }
}

/** There's no file for Neuron, and why. */
export interface Cannot {
  readonly outcome: "can't";
  readonly reason: Reason;
  /** The same in one plain sentence. */
  readonly sentence: string;
}

/** There's no new signature, and why. */
export interface Nothing {
  readonly outcome: "nothing";
  readonly reason: Reason;
  readonly sentence: string;
}

/** Whatever goes wrong, there's an answer: nothing that comes from outside may stop the program. */
const reasonOf = (error: unknown): Reason => (error instanceof Stop ? error.reason : "neuron.failed");

export function cannot(error: unknown): Cannot {
  const reason = reasonOf(error);
  return Object.freeze({ outcome: "can't", reason, sentence: REASONS[reason] });
}

export function nothing(error: unknown): Nothing {
  const reason = reasonOf(error);
  return Object.freeze({ outcome: "nothing", reason, sentence: REASONS[reason] });
}
