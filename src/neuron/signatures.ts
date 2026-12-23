// The signatures in a group's first witness. One counts only if a member of the group made it, and over the message of
// the payment that the engine has checked. Nothing else in a file counts.

import type { Hex, Place } from "../engine/index.ts";
import { SIGNATURE_SIZE } from "../engine/message.ts";
import { lowS, recoverSigner } from "../engine/signatures.ts";
import type { Signable } from "./signable.ts";

/** A member's signature over the payment, checked. */
export interface Signature extends Place {
  /** r, s and the recovery id, in the form that the engine keeps. */
  readonly signature: Hex;
}

export interface Signed {
  readonly outcome: "signed";
  /** The members' signatures that the payment didn't have before: at least one, in the order of the group's members. */
  readonly signatures: readonly Signature[];
}

export const signed = (signatures: readonly Signature[]): Signed =>
  Object.freeze({ outcome: "signed", signatures: Object.freeze(signatures) });

export interface Held {
  /** The right ones that the payment doesn't have yet. */
  readonly added: readonly Signature[];
  /** How many of them the payment has already. */
  readonly known: number;
  /** How many of them no member made for this payment. */
  readonly wrong: number;
}

/**
 * What a lock holds: the group's settings stand first, and up to M signatures after them, in any order. Null if it
 * isn't this group's lock.
 */
export function signaturesIn(lock: Hex, { group, message, signed }: Signable): Held | null {
  const { script, threshold, members } = group.rule;
  const digits = 2 * SIGNATURE_SIZE;
  const count = (lock.length - script.length) / digits;
  // For each signature a key is recovered, so no more of them are looked at than the lock can take.
  if (!lock.startsWith(script) || !Number.isInteger(count) || count > threshold) return null;
  const found = new Map<Hex, Hex>();
  let known = 0;
  let wrong = 0;
  for (let at = script.length; at < lock.length; at += digits) {
    const signature: Hex = `0x${lock.slice(at, at + digits)}`;
    const signer = recoverSigner(message, signature);
    if (signer === null || !members.has(signer)) wrong += 1;
    else if (signed.has(signer)) known += 1;
    else found.set(signer, lowS(signature));
  }
  const added = [...members.keys()].flatMap((signer) => {
    const signature = found.get(signer);
    return signature === undefined ? [] : [Object.freeze({ group: group.lockHash, signer, signature })];
  });
  return { added, known, wrong };
}
