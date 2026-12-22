// CKB's hashes: BLAKE2b with a 32-byte digest and the personalization "ckb-default-hash" (specification, section 1.1).

import { blake2b } from "@noble/hashes/blake2.js";

import { bytesOf } from "./json.ts";
import {
  encodeHeader,
  encodeRawTransaction,
  encodeScript,
  toHex,
} from "./molecule.ts";
import type { Header, Hex, RawTransaction, Script } from "./sheet.ts";

const CKB = {
  dkLen: 32,
  personalization: bytesOf("ckb-default-hash"),
};

/** ckbhash of the parts, one after another. */
export function ckbHash(...parts: readonly Uint8Array[]): Hex {
  const hasher = blake2b.create(CKB);
  for (const part of parts) hasher.update(part);
  return toHex(hasher.digest());
}

/** The first 20 bytes of ckbhash. */
export const blake160 = (bytes: Uint8Array): Hex =>
  ckbHash(bytes).slice(0, 2 + 2 * 20) as Hex;

export const scriptHash = (script: Script): Hex => ckbHash(encodeScript(script));

/** A transaction's hash doesn't cover its witnesses. */
export const transactionHash = (tx: RawTransaction): Hex =>
  ckbHash(encodeRawTransaction(tx));

export const headerHash = (header: Header): Hex =>
  ckbHash(encodeHeader(header));
