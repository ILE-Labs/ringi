// Every check id a file or a join can be refused with, in the specification's order (sections 5 and 8.1), with the
// sentence a caller may show. A sentence never repeats anything from the file: what's in a refused file stays inside.

export const CHECKS = {
  "canonical.json":
    "This isn't a payment file: it isn't JSON text in the form a payment file has to have.",
  "canonical.form":
    "The file was changed after it was written: its text isn't in the one exact form a payment file has.",
  "schema.fields":
    "The file doesn't have exactly the seven fields of a payment file.",
  "schema.version":
    "The file is of a version that this program doesn't know.",
  "schema.transaction": "The transaction in the file isn't in the right form.",
  "schema.context":
    "The earlier transactions in the file aren't in the right form.",
  "schema.headers": "The block headers in the file aren't in the right form.",
  "schema.inclusion-proofs":
    "The proofs that a transaction is in a block aren't in the right form.",
  "schema.multisig-configs":
    "The group settings in the file aren't in a form that this program reads.",
  "schema.signatures":
    "The signatures in the file aren't in a form that this program reads.",
  "transaction.outputs-data":
    "The transaction doesn't have exactly one piece of data for each output.",
  "transaction.duplicate-input": "The transaction spends the same cell twice.",
  "context.hash":
    "An earlier transaction in the file was changed: it doesn't match its hash.",
  "context.missing": "The file doesn't show what one of its inputs spends.",
  "context.unused":
    "The file carries an earlier transaction that no input spends from.",
  "headers.hash":
    "A block header in the file was changed: it doesn't match its hash.",
  "headers.missing":
    "The file lacks a block header that the transaction names.",
  "headers.unused":
    "The file carries a block header that the transaction doesn't name.",
  "lock.hash-type":
    "An input is locked by the quantum-resistant lock under a hash type it can't be used with.",
  "lock.single-key-args":
    "An input has a single-key lock whose key hash has the wrong length.",
  "lock.multisig-args":
    "An input has a multisig lock whose arguments have the wrong length.",
  "multisig-configs.values":
    "A group's settings are impossible: the numbers of members, of signatures and of required members don't fit.",
  "multisig-configs.repeated-key": "A group's settings list one member twice.",
  "multisig-configs.hash":
    "A group's settings were changed: they don't match their hash.",
  "multisig-configs.unused":
    "The file carries settings of a group that no input belongs to.",
  "multisig-configs.missing":
    "The file lacks the settings of a group whose money it spends, or this program can't read them.",
  "multisig-configs.shared-key":
    "One member is in two groups of the quantum-resistant lock.",
  "template.missing":
    "A group's first input has no witness to put its signatures in.",
  "template.form":
    "A group's first witness isn't an unsigned one in the right form.",
  "inclusion-proofs.target":
    "The file carries a proof for a transaction that no Nervos DAO withdrawal needs.",
  "inclusion-proofs.header":
    "A proof names a block whose header isn't in the file.",
  "inclusion-proofs.verify":
    "A proof that a transaction is in a block is wrong.",
  "signatures.carried-limit":
    "The file carries more than 255 signatures for a lock that this program doesn't know.",
  "merge.unsigned-id": "The files are for different payments.",
  "merge.carried-conflict":
    "The files hold two different signatures of one signer for a lock that this program doesn't know.",
  // Not the specification's: this reader's own limits (`limits.ts`).
  "limit.file-size": "The file is larger than 4 MiB, the most this program reads.",
  "limit.messages":
    "The file is too much work to check: its groups have too much to sign.",
  "limit.signatures":
    "The file holds more than 255 members' signatures, the most this program checks.",
  // Not a check at all: something went wrong in here, so nothing is known about the file.
  "reader.failed": "This program failed to check the file.",
} as const;

export type CheckId = keyof typeof CHECKS;

/** What the engine's own code throws to refuse a file. It never leaves the engine. */
export class Refused extends Error {
  readonly check: CheckId;

  constructor(check: CheckId) {
    super(check);
    this.check = check;
  }
}
