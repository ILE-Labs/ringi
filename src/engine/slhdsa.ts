// Checks what the members of CKB's quantum-resistant lock sign: pure SLH-DSA with an empty context (FIPS 205, algorithm
// 24; specification, section 6.3). This is the only file that uses @noble/post-quantum, and it only checks: Ringi signs
// nothing. That library says of itself that nobody independent has audited it yet:
// https://github.com/paulmillr/noble-post-quantum/blob/0.8.1/README.md#security
// So the tests hold it against a second implementation, the one in Node's own OpenSSL.

import {
  slh_dsa_sha2_128f,
  slh_dsa_sha2_128s,
  slh_dsa_sha2_192f,
  slh_dsa_sha2_192s,
  slh_dsa_sha2_256f,
  slh_dsa_sha2_256s,
  slh_dsa_shake_128f,
  slh_dsa_shake_128s,
  slh_dsa_shake_192f,
  slh_dsa_shake_192s,
  slh_dsa_shake_256f,
  slh_dsa_shake_256s,
} from "@noble/post-quantum/slh-dsa.js";

import { toBytes } from "./molecule.ts";
import type { Hex } from "./sheet.ts";

/** By the parameter byte that a member's public key has before it. Their sizes are in `signers.ts`. */
const SCHEMES = new Map([
  ["0x60", slh_dsa_sha2_128f],
  ["0x62", slh_dsa_sha2_128s],
  ["0x64", slh_dsa_sha2_192f],
  ["0x66", slh_dsa_sha2_192s],
  ["0x68", slh_dsa_sha2_256f],
  ["0x6a", slh_dsa_sha2_256s],
  ["0x6c", slh_dsa_shake_128f],
  ["0x6e", slh_dsa_shake_128s],
  ["0x70", slh_dsa_shake_192f],
  ["0x72", slh_dsa_shake_192s],
  ["0x74", slh_dsa_shake_256f],
  ["0x76", slh_dsa_shake_256s],
]);

/** Whether this member made this signature over a message. All three have been read, so their sizes are right. */
export function isSignedBy(member: Hex, message: Hex, signature: Hex): boolean {
  const scheme = SCHEMES.get(member.slice(0, 4));
  if (scheme === undefined) throw new RangeError("this isn't a member of the quantum-resistant lock");
  return scheme.verify(toBytes(signature), toBytes(message), toBytes(`0x${member.slice(4)}`));
}
