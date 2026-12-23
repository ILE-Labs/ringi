import type { Hex, Payment } from "../engine/index.ts";
import { copyOf, unite } from "../engine/join.ts";
import { bytesOf, canonicalText } from "../engine/json.ts";
import { recordOf } from "../engine/payment.ts";
import type { Signature } from "./signatures.ts";

/**
 * The payment's file with these signatures added, for the engine to read, or to join with other members' copies. The
 * engine checks every signature in it again.
 */
export function copyWith(payment: Payment, signatures: readonly Signature[]): Uint8Array {
  const record = recordOf(payment);
  const ours = copyOf(record);
  const added = new Map<Hex, Map<Hex, Hex>>();
  for (const { group, signer, signature } of signatures) {
    const entries = added.get(group) ?? new Map<Hex, Hex>();
    added.set(group, entries.set(signer, signature));
  }
  const theirs = { ...ours, verified: added };
  return bytesOf(canonicalText(unite(record.file.sheet, [ours, theirs])));
}
