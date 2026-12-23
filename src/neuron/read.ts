// The file that Neuron saved: whether it's for this payment, and which new signatures it holds.

import type { Hex, Payment } from "../engine/index.ts";
import { transactionHash } from "../engine/hash.ts";
import { decodeWitnessArgs } from "../engine/molecule.ts";
import { isBytes, isFields, transactionIn } from "./forms.ts";
import { MOST_BYTES } from "./limits.ts";
import { Stop, nothing, type Nothing } from "./reasons.ts";
import { signableIn, type Signable } from "./signable.ts";
import { signaturesIn, signed, type Signed } from "./signatures.ts";

/** How every file of Neuron's begins, and every file for it (models/offline-sign.ts, toJSON). */
const START = '{"transaction":{';

/** Neuron doesn't write its file at one moment, so it can be seen empty, or cut off anywhere. */
function valueOf(file: Uint8Array): unknown {
  const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(file);
  try {
    return JSON.parse(text);
  } catch {
    const begun = START.startsWith(text.slice(0, START.length));
    throw new Stop(begun ? "file.incomplete" : "file.foreign");
  }
}

/**
 * The lock in the first witness. Neuron writes this witness as an object, and as bytes once the payment is complete
 * (services/transaction-sender.ts, signMultisig). Null for any other form.
 */
function lockIn(witness: unknown): Hex | null {
  if (isBytes(witness)) {
    const args = decodeWitnessArgs(witness);
    return args === null || args.input_type !== null || args.output_type !== null ? null : args.lock;
  }
  if (!isFields(witness) || Object.keys(witness).join() !== "lock") return null;
  return isBytes(witness.lock) ? witness.lock : null;
}

function newIn(file: Uint8Array, signable: Signable): Signed {
  const { file: ours, group } = signable;
  const value = valueOf(file);
  if (!isFields(value) || !isFields(value.transaction)) throw new Stop("file.foreign");
  const { inputs, witnesses } = value.transaction;
  if (transactionHash(transactionIn(value.transaction)) !== ours.transactionHash) {
    // What a file says of its cells proves nothing, but it's enough to name the mistake.
    const isOurs = (input: unknown) => isFields(input) && input.lockHash === group.lockHash;
    throw new Stop(Array.isArray(inputs) && inputs.some(isOurs) ? "file.other-payment" : "file.other-group");
  }
  if (!Array.isArray(witnesses) || witnesses.length !== ours.spent.length) throw new Stop("file.damaged");
  const [first, ...others]: readonly unknown[] = witnesses;
  if (!others.every((witness) => witness === "0x")) throw new Stop("file.damaged");
  if (first === "0x") throw new Stop("file.unsigned");
  const lock = lockIn(first);
  const held = lock === null ? null : signaturesIn(lock, signable);
  if (held === null) throw new Stop("file.damaged");
  if (held.added.length > 0) return signed(held.added);
  throw new Stop(held.wrong > 0 ? "file.wrong-signature" : held.known > 0 ? "file.nothing-new" : "file.unsigned");
}

/** The new signatures for this payment in a file, whoever saved it, or the reason why there are none. */
export function readFromNeuron(file: Uint8Array, payment: Payment): Signed | Nothing {
  try {
    if (file.length >= MOST_BYTES) throw new Stop("file.large");
    return newIn(file, signableIn(payment));
  } catch (error) {
    return nothing(error);
  }
}
