// What a group's members sign: the locks' own rule, computed from the file alone (specification, section 6.2). The
// single-key lock and the three multisig deployments share it.

import { Refused } from "./checks.ts";
import { ckbHash } from "./hash.ts";
import { LIMITS } from "./limits.ts";
import { Writer, encodeWitnessArgs, writeWitnesses } from "./molecule.ts";
import type { SignedGroup } from "./reader.ts";
import type { Hex, Transaction } from "./sheet.ts";

export const SIGNATURE_SIZE = 65;

/** The group's first witness with this lock in it; the template's other two parts stay. */
export const withLock = (
  { template }: Pick<SignedGroup, "template">,
  lock: Hex,
): Hex => encodeWitnessArgs({ ...template, lock });

/** The group's first witness as large as it will be, with zeros for the signatures. */
export function withZeros(group: Pick<SignedGroup, "rule" | "template">): Hex {
  const { script, threshold } = group.rule;
  const zeros = "00".repeat(SIGNATURE_SIZE * threshold);
  return withLock(group, `${script}${zeros}`);
}

/** The group's own part of what its message covers: its first witness, with zeros for signatures, then its others. */
function ownWitnesses(group: SignedGroup, witnesses: readonly Hex[]): Hex[] {
  const own = [withZeros(group)];
  for (const input of group.inputs.slice(1)) {
    const witness = witnesses[input];
    // The locks stop at the group's first input without a witness. No later input has one either: only the last
    // witnesses of a transaction can be missing.
    if (witness !== undefined) own.push(witness);
  }
  return own;
}

/** Each group's message, by its lock hash. */
export function messagesOf(
  hash: Hex,
  { inputs, witnesses }: Transaction,
  groups: Iterable<SignedGroup>,
): Map<Hex, Hex> {
  // Every message ends with all the witnesses beyond the inputs, so they're written once.
  const beyond = new Writer();
  writeWitnesses(beyond, witnesses.slice(inputs.length));
  const messages = new Map<Hex, Hex>();
  let bytes = 0;
  for (const group of groups) {
    const own = new Writer();
    own.bytes(hash);
    writeWitnesses(own, ownWitnesses(group, witnesses));
    bytes += own.written.length + beyond.written.length;
    if (bytes > LIMITS.messageBytes) throw new Refused("limit.messages");
    const message = ckbHash((to) => {
      to.copy(own.written);
      to.copy(beyond.written);
    });
    messages.set(group.lockHash, message);
  }
  return messages;
}
