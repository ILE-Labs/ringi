// The two kinds of token whose amounts version 1 reads (specification, section 9.1): sUDT (RFC 0025) and xUDT
// (RFC 0052). Both keep the amount in the first 16 bytes of the cell's data, little-endian.

import { scriptHash } from "./hash.ts";
import { sizeOf } from "./molecule.ts";
import type { Hex, Script } from "./sheet.ts";

export type TokenKind = "sUDT" | "xUDT";

export interface Token {
  readonly kind: TokenKind;
  /** Which token it is. */
  readonly type_hash: Hex;
  /** Null when the data is too short to hold one. */
  readonly amount: string | null;
}

/** On mainnet, then on testnet. */
const KINDS: readonly (readonly [Hex, Script["hash_type"], TokenKind])[] = [
  ["0x5e7a36a77e68eecc013dfa2fe6a23f3b6c344b04005808694ae6dd45eea4cfd5", "type", "sUDT"],
  ["0xc5e5dcf215925f7ef4dfaf5f4b4f105bc321c02776d6e7d52a1db3fcd9d011a4", "type", "sUDT"],
  ["0x50bd8d6680b8b9cf98b73f3c08faf8b2a21914311954118ad6609be6e78a1b95", "data1", "xUDT"],
  ["0x25c29dc317811a6f6f3985a7a9ebc4838bd388d19d0feeecf0bcd60f6c0975bb", "type", "xUDT"],
];

const AMOUNT_SIZE = 16;

function amountIn(data: Hex): string | null {
  if (sizeOf(data) < AMOUNT_SIZE) return null;
  const bytes = data.slice(2, 2 + 2 * AMOUNT_SIZE).match(/../g) ?? [];
  return BigInt(`0x${bytes.reverse().join("")}`).toString();
}

export function tokenOf(type: Script | null, data: Hex): Token | null {
  const known = KINDS.find(
    ([codeHash, hashType]) =>
      codeHash === type?.code_hash && hashType === type.hash_type,
  );
  if (type === null || known === undefined) return null;
  return { kind: known[2], type_hash: scriptHash(type), amount: amountIn(data) };
}
