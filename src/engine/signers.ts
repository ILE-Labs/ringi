// Who can sign, and how long a signature of theirs is (specification, sections 2.7 and 6.3). A signer is the hash of a
// key, 20 bytes. For CKB's quantum-resistant lock it's a whole public key, with the byte before it that says which of
// SLH-DSA's parameter sets the key is for.

import { sizeOf } from "./molecule.ts";
import type { Hex } from "./sheet.ts";

export const isKeyHash = (signer: Hex): boolean => sizeOf(signer) === 20;

/** What the key of a key hash signs with: r || s || recovery id. */
export const SIGNATURE_SIZE = 65;

/** By a parameter byte, how long its public keys are, and how long their signatures: FIPS 205, table 2. */
const PARAMETER_SETS: ReadonlyMap<string, readonly [key: number, signature: number]> = new Map([
  // SLH-DSA-SHA2: 128f, 128s, 192f, 192s, 256f, 256s.
  ["0x60", [32, 17_088]],
  ["0x62", [32, 7_856]],
  ["0x64", [48, 35_664]],
  ["0x66", [48, 16_224]],
  ["0x68", [64, 49_856]],
  ["0x6a", [64, 29_792]],
  // SLH-DSA-SHAKE, in the same order.
  ["0x6c", [32, 17_088]],
  ["0x6e", [32, 7_856]],
  ["0x70", [48, 35_664]],
  ["0x72", [48, 16_224]],
  ["0x74", [64, 49_856]],
  ["0x76", [64, 29_792]],
]);

/** How many bytes each signature of this signer has. 0 for what can't be a signer at all. */
export function signatureSizeOf(signer: Hex): number {
  if (isKeyHash(signer)) return SIGNATURE_SIZE;
  const [key, signature] = PARAMETER_SETS.get(signer.slice(0, 4)) ?? [0, 0];
  return sizeOf(signer) === 1 + key ? signature : 0;
}
