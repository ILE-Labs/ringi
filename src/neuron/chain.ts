// When the last signer confirms in Neuron, it sends the payment itself and saves no file. Then their signature is only
// in the transaction that a node gives for the payment's hash, whether it's in a block yet or not.

import type { Payment } from "../engine/index.ts";
import { decodeWitnessArgs } from "../engine/molecule.ts";
import { isBytes, isFields } from "./forms.ts";
import { Stop, nothing, type Nothing } from "./reasons.ts";
import { signableIn } from "./signable.ts";
import { signaturesIn, signed, type Signed } from "./signatures.ts";

/** Whether a value from outside says the same as one of ours. It's walked along ours, so theirs can lead nowhere. */
function saysTheSame(ours: unknown, theirs: unknown): boolean {
  if (Array.isArray(ours)) {
    return (
      Array.isArray(theirs) &&
      theirs.length === ours.length &&
      ours.every((each, i) => saysTheSame(each, theirs[i]))
    );
  }
  if (!isFields(ours)) return ours === theirs;
  return isFields(theirs) && Object.entries(ours).every(([name, each]) => saysTheSame(each, theirs[name]));
}

/**
 * The new signatures for this payment in a transaction, or the reason why there are none. It takes the `transaction` of
 * a node's `get_transaction`, with its witnesses.
 */
export function readFromChain(transaction: unknown, payment: Payment): Signed | Nothing {
  try {
    const signable = signableIn(payment);
    const { witnesses: _, ...ours } = signable.file.sheet.transaction;
    if (!isFields(transaction) || !Array.isArray(transaction.witnesses)) throw new Stop("chain.foreign");
    if (!saysTheSame(ours, transaction)) throw new Stop("chain.other-payment");
    const [first]: readonly unknown[] = transaction.witnesses;
    const lock = isBytes(first) ? (decodeWitnessArgs(first)?.lock ?? null) : null;
    const held = lock === null ? null : signaturesIn(lock, signable);
    if (held === null) throw new Stop("chain.wrong-signature");
    if (held.added.length > 0) return signed(held.added);
    throw new Stop(held.wrong > 0 ? "chain.wrong-signature" : "chain.nothing-new");
  } catch (error) {
    return nothing(error);
  }
}
