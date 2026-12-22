// What a group's members sign: the locks' own rule, computed from the file alone (specification, section 6.2). The
// single-key lock and the three multisig deployments share it.

import { Refused } from "./checks.ts";
import { ckbHash } from "./hash.ts";
import { LIMITS } from "./limits.ts";
import { encodeWitnessArgs, sizeOf } from "./molecule.ts";
import type { SignedGroup } from "./reader.ts";
import type { Hex, Transaction } from "./sheet.ts";

export const SIGNATURE_SIZE = 65;

/** The group's first witness with this lock in it; the template's other two parts stay. */
export const withLock = (group: SignedGroup, lock: Hex): Hex =>
  encodeWitnessArgs({ ...group.template, lock });

/** The witnesses the message covers, in its order. */
function coveredWitnesses(
  { inputs, witnesses }: Transaction,
  group: SignedGroup,
): Hex[] {
  const { script, threshold } = group.rule;
  const zeros = "00".repeat(SIGNATURE_SIZE * threshold);
  const covered = [withLock(group, `${script}${zeros}`)];
  for (const input of group.inputs.slice(1)) {
    const witness = witnesses[input];
    // The locks stop at the group's first input without a witness. No later input has one either: only the last
    // witnesses of a transaction can be missing.
    if (witness !== undefined) covered.push(witness);
  }
  return covered.concat(witnesses.slice(inputs.length));
}

/** Each group's message, by its lock hash. */
export function messagesOf(
  hash: Hex,
  transaction: Transaction,
  groups: Iterable<SignedGroup>,
): Map<Hex, Hex> {
  const messages = new Map<Hex, Hex>();
  let bytes = 0;
  for (const group of groups) {
    const covered = coveredWitnesses(transaction, group);
    for (const witness of covered) bytes += 8 + sizeOf(witness);
    if (bytes > LIMITS.messageBytes) throw new Refused("limit.messages");
    const message = ckbHash((to) => {
      to.bytes(hash);
      for (const witness of covered) {
        to.count(sizeOf(witness), 8);
        to.bytes(witness);
      }
    });
    messages.set(group.lockHash, message);
  }
  return messages;
}
