// Whose key an address stands for, and the group that several keys make.

import { bech32 } from "@scure/base";

import { decodeAddress } from "../engine/address.ts";
import { SINGLE_KEY, codeOf } from "../engine/locks.ts";
import { toHex } from "../engine/molecule.ts";
import { configKey } from "../engine/reader.ts";
import type { GroupSettings } from "../engine/request.ts";
import type { Hex, Script } from "../engine/sheet.ts";
import type { GroupLock } from "../program/setup-calls.ts";

/**
 * An address in the short form of before (RFC 0021): ckb-cli still writes it, and Neuron can show it. Its checksum misses
 * some mistakes that make it longer or shorter, and here it has one length only.
 */
function shortIn(text: string): ReturnType<typeof decodeAddress> {
  const decoded = bech32.decodeUnsafe(text);
  const [format, which, ...args] = (decoded && bech32.fromWordsUnsafe(decoded.words)) ?? [];
  const network = decoded?.prefix === "ckt" ? "testnet" : decoded?.prefix === "ckb" ? "mainnet" : null;
  const code = which === 0 ? SINGLE_KEY : which === 1 ? codeOf("multisig-genesis") : null;
  if (network === null || format !== 1 || code === null || args.length !== 20) return null;
  return { network, script: { ...code, args: toHex(Uint8Array.from(args)) } };
}

/** The lock that an address stands for, in today's form or in the short one. Null for any other text. */
export const lockIn = (text: string): ReturnType<typeof decodeAddress> => decodeAddress(text) ?? shortIn(text);

/** The hash of the key that an ordinary lock belongs to. Null for every other lock. */
export const keyOf = ({ code_hash, hash_type, args }: Script): Hex | null =>
  code_hash === SINGLE_KEY.code_hash && hash_type === SINGLE_KEY.hash_type && args.length === 42 ? args : null;

/** A group as Neuron makes it from the same settings. How many have to sign must fit the number of keys. */
export function groupWith(lock: GroupLock, keys: readonly Hex[], first: number, threshold: number): GroupSettings {
  const config = { public_key_hashes: keys, require_first_n: first, threshold };
  return { lock: { ...codeOf(lock), args: configKey(config) }, config };
}
