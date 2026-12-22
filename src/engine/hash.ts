// CKB's hashes: BLAKE2b with a 32-byte digest and the personalization "ckb-default-hash" (specification, section 1.1).

import { blake2b } from "@noble/hashes/blake2.js";

import { bytesOf } from "./json.ts";
import {
  Writer,
  toHex,
  writeHeader,
  writeRawTransaction,
  writeScript,
} from "./molecule.ts";
import type { Header, Hex, RawTransaction, Script } from "./sheet.ts";

const CKB = {
  dkLen: 32,
  personalization: bytesOf("ckb-default-hash"),
};

/** ckbhash of what `write` writes. */
export function ckbHash(write: (to: Writer) => void): Hex {
  const to = new Writer();
  write(to);
  return toHex(blake2b(to.written, CKB));
}

/** The first 20 bytes of the ckbhash of what `write` writes. */
export const blake160 = (write: (to: Writer) => void): Hex =>
  ckbHash(write).slice(0, 2 + 2 * 20) as Hex;

export const scriptHash = (script: Script): Hex =>
  ckbHash((to) => writeScript(to, script));

/** A transaction's hash doesn't cover its witnesses. */
export const transactionHash = (tx: RawTransaction): Hex =>
  ckbHash((to) => writeRawTransaction(to, tx));

export const headerHash = (header: Header): Hex =>
  ckbHash((to) => writeHeader(to, header));
