import { decodeAddress } from "../../engine/address.ts";
import { addressesOf, type Address } from "../parts.ts";

/** A testnet address that somebody named, with the part in it that tells one from another. */
export function addressOf(text: string): Address {
  const decoded = decodeAddress(text);
  const [own] = decoded?.network === "testnet" ? addressesOf(decoded.script, "testnet") : [];
  return own ?? { label: "", text: text.slice(0, 1_100), common: 0 };
}
