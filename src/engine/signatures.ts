// The signatures of a file that passed its checks (specification, section 7). A bad one is dropped with its reason; it
// never refuses the file.

import { secp256k1 } from "@noble/curves/secp256k1.js";

import { Refused } from "./checks.ts";
import { blake160 } from "./hash.ts";
import { LIMITS } from "./limits.ts";
import { toBytes, toHex } from "./molecule.ts";
import type { Checked } from "./reader.ts";
import type { Hex } from "./sheet.ts";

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
  /** The members' signatures that are right, each in its low-s form. */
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

/** The locks also accept a signature's high-s twin. Keeping only the low-s form leaves one form of each signature. */
export function lowS(signature: Hex): Hex {
  const s = BigInt(`0x${signature.slice(66, 130)}`);
  if (s <= ORDER / 2n) return signature;
  const low = (ORDER - s).toString(16).padStart(64, "0");
  const recovery = Number(`0x${signature.slice(130)}`) ^ 1;
  return `${signature.slice(0, 66)}${low}0${recovery}` as Hex;
}

/**
 * Which key made each signature, remembered: copies of one payment hold the same signatures, and recovering a key takes
 * longer than everything else in reading a file.
 */
export class Recovered {
  readonly #signers = new Map<string, Hex | null>();

  signer(message: Hex, signature: Hex): Hex | null {
    const name = message + signature;
    let signer = this.#signers.get(name);
    if (signer === undefined) {
      signer = recoverSigner(message, signature);
      this.#signers.set(name, signer);
    }
    return signer;
  }
}

/** Every entry is looked at in the file's order: by group, then by signer. */
export function verifySignatures(
  file: Checked,
  recovered: Recovered,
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
        const actual = recovered.signer(message, signature);
        if (actual !== signer) {
          const reason = actual === null ? "drop.invalid" : "drop.mismatch";
          dropped.push({ group, signer, reason });
          continue;
        }
        const low = lowS(signature);
        if (low !== signature) normalized.push({ group, signer });
        kept.set(signer, low);
      }
      if (kept.size > 0) verified.set(group, kept);
    }
  }
  return { verified, carried, dropped, normalized };
}
