// What leaves the engine: a payment whose file passed every check, and nothing of any other file. It holds strings and
// numbers in frozen objects, so nobody can change it. What else the engine knows of it stays in here.

import { Refused } from "./checks.ts";
import { chosenOf, finishedSize, isUsable } from "./finish.ts";
import { textOf } from "./json.ts";
import { LIMITS } from "./limits.ts";
import type { Chain, Kind } from "./locks.ts";
import { check, type Checked } from "./reader.ts";
import { readSheet, type Hex } from "./sheet.ts";
import {
  verifySignatures,
  type Drop,
  type Place,
  type Signatures,
  type Verdicts,
} from "./signatures.ts";

/** Inputs with one lock that this program can check signatures for. */
export interface KnownGroup {
  readonly lockHash: Hex;
  readonly kind: Kind;
  /** The positions of its inputs in the transaction. */
  readonly inputs: readonly number[];
  /** What each member signs. */
  readonly message: Hex;
  /**
   * Its members, in the order of the group's settings: key hashes, or for the quantum-resistant lock public keys, each
   * with its parameter byte before it.
   */
  readonly members: readonly Hex[];
  /** This many of the first members must be among those who sign. */
  readonly required: number;
  /** This many signatures are needed. */
  readonly threshold: number;
  /** The positions, among the members, of those whose signatures are here and right. */
  readonly signed: readonly number[];
  /** Those of them that the group's lock would reject all the same, a fault of the genesis multisig (section 8.2). */
  readonly rejected: readonly number[];
  /** Whether these signatures are enough. */
  readonly ready: boolean;
}

/** Inputs with a lock that this program doesn't know: it can't tell whether they're signed. */
export interface UnknownGroup {
  readonly lockHash: Hex;
  readonly kind: null;
  readonly inputs: readonly number[];
}

export interface Payment {
  /** Which payment this is: the same in every copy, whoever has signed (specification, section 4). */
  readonly unsignedId: Hex;
  readonly transactionHash: Hex;
  readonly groups: readonly (KnownGroup | UnknownGroup)[];
  /**
   * What a node counts for the transaction once it's finished, in bytes. In the quantum-resistant lock that depends on
   * who signs. Null with a group whose lock is unknown: nobody here knows its witness.
   */
  readonly size: { readonly least: number; readonly most: number } | null;
  /**
   * Whether every known group has enough signatures (section 8.2). True as well when no group is known at all: there's
   * nothing to wait for here, and `finish` gives the payment as it came, marked as partial.
   */
  readonly ready: boolean;
  /** The signatures in the file that don't count, each with its reason. */
  readonly dropped: readonly Drop[];
  /** Those that came in a signature's other valid form; they count, in the form this engine keeps. */
  readonly normalized: readonly Place[];
}

export interface PaymentRecord {
  readonly file: Checked;
  readonly signatures: Signatures;
}

const RECORDS = new WeakMap<Payment, PaymentRecord>();

/** What the engine knows of a payment. Only a payment that the engine itself made has it. */
export function recordOf(payment: Payment): PaymentRecord {
  const record = RECORDS.get(payment);
  if (record === undefined) {
    throw new TypeError("this isn't a payment that the engine accepted");
  }
  return record;
}

const freezeAll = <T extends object>(items: readonly T[]): readonly T[] =>
  Object.freeze(items.map((item) => Object.freeze(item)));

function groupsOf({ file, signatures }: PaymentRecord): Payment["groups"] {
  const groups: (KnownGroup | UnknownGroup)[] = [];
  for (const [lockHash, group] of file.groups) {
    const inputs = Object.freeze([...group.inputs]);
    const message = file.messages.get(lockHash);
    if (group.kind === null || message === undefined) {
      groups.push({ lockHash, kind: null, inputs });
      continue;
    }
    const { members, first, threshold } = group.rule;
    const signers = signatures.verified.get(lockHash);
    const signed = [...members].flatMap(([member, position]) =>
      signers?.has(member) === true ? [position] : [],
    );
    groups.push({
      lockHash,
      kind: group.kind,
      inputs,
      message,
      members: Object.freeze([...members.keys()]),
      required: first,
      threshold,
      signed: Object.freeze(signed),
      rejected: Object.freeze(
        signed.filter((position) => !isUsable(group, position)),
      ),
      ready: chosenOf(group, signed) !== null,
    });
  }
  return freezeAll(groups);
}

/** Reads a file and verifies its signatures; throws `Refused` for a file that's refused. */
export function open(
  bytes: Uint8Array,
  chain: Chain,
  verdicts: Verdicts,
): Payment {
  if (bytes.length > LIMITS.fileBytes) throw new Refused("limit.file-size");
  const file = check(readSheet(textOf(bytes)), chain);
  const signatures = verifySignatures(file, verdicts);
  const record: PaymentRecord = { file, signatures };
  const groups = groupsOf(record);
  const [least, most] = [finishedSize(file, "smallest"), finishedSize(file)];
  const payment: Payment = Object.freeze({
    unsignedId: file.unsignedId,
    transactionHash: file.transactionHash,
    groups,
    size: least === null || most === null ? null : Object.freeze({ least, most }),
    ready: groups.every((group) => group.kind === null || group.ready),
    dropped: freezeAll(signatures.dropped),
    normalized: freezeAll(signatures.normalized),
  });
  RECORDS.set(payment, record);
  return payment;
}
