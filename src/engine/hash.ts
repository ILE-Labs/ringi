// CKB's hashes: BLAKE2b with a 32-byte digest and the personalization "ckb-default-hash" (specification, section 1.1).
// The quantum-resistant lock has two personalizations of its own (section 6.3).

import { blake2b } from "@noble/hashes/blake2.js";

import { bytesOf } from "./json.ts";
import {
  Writer,
  toBytes,
  toHex,
  writeHeader,
  writeRawTransaction,
  writeScript,
} from "./molecule.ts";
import type { Header, Hex, RawTransaction, Script } from "./sheet.ts";

const named = (personalization: string) =>
  ({ dkLen: 32, personalization: bytesOf(personalization) }) as const;

const CKB = named("ckb-default-hash");
const QUANTUM_SCRIPT = named("ckb-sphincs+-sct");
const QUANTUM_MESSAGE = named("ckb-sphincs+-msg");

/** ckbhash of what `write` writes. */
export function ckbHash(write: (to: Writer) => void): Hex {
  const to = new Writer();
  write(to);
  return toHex(blake2b(to.written, CKB));
}

/** The first 20 bytes of the ckbhash of what `write` writes. */
export const blake160 = (write: (to: Writer) => void): Hex =>
  ckbHash(write).slice(0, 2 + 2 * 20) as Hex;

/** The args of the quantum-resistant lock, from its multisig script. */
export const quantumArgs = (script: Hex): Hex =>
  toHex(blake2b(toBytes(script), QUANTUM_SCRIPT));

/** What a member of the quantum-resistant lock signs. Messages that begin alike go on from one start, hashed once. */
export function quantumMessageFrom(start: Uint8Array): (...rest: Uint8Array[]) => Hex {
  const begun = blake2b.create(QUANTUM_MESSAGE).update(start);
  return (...rest) => {
    const hash = begun.clone();
    for (const bytes of rest) hash.update(bytes);
    return toHex(hash.digest());
  };
}

export const scriptHash = (script: Script): Hex =>
  ckbHash((to) => writeScript(to, script));

/** A transaction's hash doesn't cover its witnesses. */
export const transactionHash = (tx: RawTransaction): Hex =>
  ckbHash((to) => writeRawTransaction(to, tx));

export const headerHash = (header: Header): Hex =>
  ckbHash((to) => writeHeader(to, header));
