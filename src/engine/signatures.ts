// The signatures of a file that passed its checks (specification, section 7). A bad one is dropped with its reason; it
// never refuses the file.

import { secp256k1 } from "@noble/curves/secp256k1.js";

import { Refused } from "./checks.ts";
import { blake160 } from "./hash.ts";
import { LIMITS } from "./limits.ts";
import { toBytes, toHex } from "./molecule.ts";
import type { Checked } from "./reader.ts";
import type { Hex } from "./sheet.ts";
import { isKeyHash } from "./signers.ts";
import { isSignedBy } from "./slhdsa.ts";

export type DropReason =
  | "drop.no-group"
  | "drop.not-member"
  | "drop.invalid"
  | "drop.mismatch";

/** Where a signature is filed. */
export interface Place {
  readonly group: Hex;
  readonly signer: Hex;
}

export interface Drop extends Place {
  readonly reason: DropReason;
}

/** Signatures by group and signer. */
export type Entries = ReadonlyMap<Hex, ReadonlyMap<Hex, Hex>>;

export interface Signatures {
  /** The members' signatures that are right, those of the older locks in their low-s form. */
  readonly verified: Entries;
  /** The entries of carried groups, as they came: this reader can't tell whether they're right. */
  readonly carried: Entries;
  readonly dropped: readonly Drop[];
  /** The verified ones that came in high-s form. */
  readonly normalized: readonly Place[];
}

const ORDER = secp256k1.Point.Fn.ORDER;

/** The hash of the key that made a signature over a message, or null if no key can be recovered from it. */
export function recoverSigner(message: Hex, signature: Hex): Hex | null {
  // CKB has the recovery id last, the library first.
  const recovery = signature.slice(130);
  const bytes = toBytes(`0x${recovery}${signature.slice(2, 130)}`);
  let key: Uint8Array;
  try {
    key = secp256k1.recoverPublicKey(bytes, toBytes(message), {
      prehash: false,
    });
  } catch {
    return null;
  }
  const publicKey = toHex(key);
  return blake160((to) => to.bytes(publicKey));
}

/** The older locks also accept a signature's high-s twin. Keeping only the low-s form leaves one form of each. */
export function lowS(signature: Hex): Hex {
  const s = BigInt(`0x${signature.slice(66, 130)}`);
  if (s <= ORDER / 2n) return signature;
  const low = (ORDER - s).toString(16).padStart(64, "0");
  const recovery = Number(`0x${signature.slice(130)}`) ^ 1;
  return `${signature.slice(0, 66)}${low}0${recovery}` as Hex;
}

/** Why a signature over a message isn't this signer's. Null if it is. */
function faultOf(message: Hex, signer: Hex, signature: Hex): DropReason | null {
  // No key can be recovered from a signature of the quantum-resistant lock: it's checked against the signer's own.
  if (!isKeyHash(signer)) {
    return isSignedBy(signer, message, signature) ? null : "drop.mismatch";
  }
  const actual = recoverSigner(message, signature);
  if (actual === null) return "drop.invalid";
  return actual === signer ? null : "drop.mismatch";
}

/**
 * What was found of each signature, remembered: copies of one payment hold the same signatures, and checking them takes
 * longer than everything else in reading a file.
 */
export class Verdicts {
  readonly #faults = new Map<string, DropReason | null>();

  /** Why a signature over a message isn't this signer's. Null if it is. */
  faultOf(message: Hex, signer: Hex, signature: Hex): DropReason | null {
    const name = message + signer + signature;
    let fault = this.#faults.get(name);
    if (fault === undefined) {
      fault = faultOf(message, signer, signature);
      this.#faults.set(name, fault);
    }
    return fault;
  }
}

/** Every entry is looked at in the file's order: by group, then by signer. */
export function verifySignatures(
  file: Checked,
  verdicts: Verdicts,
): Signatures {
  const verified = new Map<Hex, Map<Hex, Hex>>();
  const carried = new Map<Hex, ReadonlyMap<Hex, Hex>>();
  const dropped: Drop[] = [];
  const normalized: Place[] = [];
  let members = 0;
  for (const [group, entries] of file.sheet.signatures) {
    const found = file.groups.get(group);
    const message = file.messages.get(group);
    if (found === undefined) {
      for (const signer of entries.keys()) {
        dropped.push({ group, signer, reason: "drop.no-group" });
      }
    } else if (found.kind === null || message === undefined) {
      carried.set(group, entries);
    } else {
      const kept = new Map<Hex, Hex>();
      for (const [signer, signature] of entries) {
        // Before anything is computed: entries of others must cost nothing.
        if (!found.rule.members.has(signer)) {
          dropped.push({ group, signer, reason: "drop.not-member" });
          continue;
        }
        members += 1;
        if (members > LIMITS.signatures) throw new Refused("limit.signatures");
        const reason = verdicts.faultOf(message, signer, signature);
        if (reason !== null) {
          dropped.push({ group, signer, reason });
          continue;
        }
        const its = isKeyHash(signer) ? lowS(signature) : signature;
        if (its !== signature) normalized.push({ group, signer });
        kept.set(signer, its);
      }
      if (kept.size > 0) verified.set(group, kept);
    }
  }
  return { verified, carried, dropped, normalized };
}
