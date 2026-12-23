// Full-format CKB addresses (RFC 0021): 0x00, the code hash, the hash type and the args, as Bech32m without a limit on
// the length. The older formats aren't read, only recognized: RFC 0021 calls them deprecated.

import { bech32, bech32m } from "@scure/base";
import { concatBytes } from "@noble/hashes/utils.js";

import { HASH_TYPES, toBytes, toHex } from "./molecule.ts";
import type { Script } from "./sheet.ts";

export type Network = "mainnet" | "testnet";

const PREFIXES: Readonly<Record<Network, string>> = {
  mainnet: "ckb",
  testnet: "ckt",
};
const FULL_FORMAT = 0x00;
const DEPRECATED_FORMATS = [0x01, 0x02, 0x04];

export function encodeAddress(script: Script, network: Network): string {
  const payload = concatBytes(
    Uint8Array.of(FULL_FORMAT),
    toBytes(script.code_hash),
    Uint8Array.of(HASH_TYPES[script.hash_type]),
    toBytes(script.args),
  );
  return bech32m.encode(PREFIXES[network], bech32m.toWords(payload), false);
}

/** The network and the script of a full-format address in lowercase, or null for any other text. */
export function decodeAddress(
  address: string,
): { readonly network: Network; readonly script: Script } | null {
  if (address !== address.toLowerCase()) return null;
  const decoded = bech32m.decodeUnsafe(address, false);
  if (decoded === undefined) return null;
  const network = (Object.keys(PREFIXES) as Network[]).find(
    (name) => PREFIXES[name] === decoded.prefix,
  );
  const payload = bech32m.fromWordsUnsafe(decoded.words);
  if (network === undefined || payload === undefined) return null;
  const hashType = (Object.keys(HASH_TYPES) as Script["hash_type"][]).find(
    (name) => HASH_TYPES[name] === payload[33],
  );
  if (payload[0] !== FULL_FORMAT || hashType === undefined) return null;
  const script = Object.freeze({
    code_hash: toHex(payload.subarray(1, 33)),
    hash_type: hashType,
    args: toHex(payload.subarray(34)),
  });
  return Object.freeze({ network, script });
}

/** Whether this is an address in one of the three deprecated formats, which are Bech32 without the m. */
export function isOldAddress(address: string): boolean {
  const decoded = bech32.decodeUnsafe(address, false);
  if (decoded === undefined) return false;
  const [format] = bech32.fromWordsUnsafe(decoded.words) ?? [];
  return (
    Object.values(PREFIXES).includes(decoded.prefix) &&
    format !== undefined &&
    DEPRECATED_FORMATS.includes(format)
  );
}
