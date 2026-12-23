// Which payments Neuron can sign, and for which groups. What Neuron does was read in its code at v0.210.0 and seen in
// the running program: https://github.com/nervosnetwork/neuron/tree/v0.210.0/packages

import { show, type Hex, type Payment, type Script } from "../engine/index.ts";
import { ckbHash } from "../engine/hash.ts";
import { kindOf } from "../engine/locks.ts";
import { withZeros } from "../engine/message.ts";
import { sizeOf, writeWitnesses } from "../engine/molecule.ts";
import { recordOf } from "../engine/payment.ts";
import type { Checked, SignedGroup } from "../engine/reader.ts";
import { Stop } from "./reasons.ts";

/** Neuron knows two of the multisig locks, and makes their args from the settings alone (models/system-script-info.ts). */
export function checkLock(lock: Script): void {
  const kind = kindOf(lock, {});
  if (kind === "multisig-2024") throw new Stop("group.2024");
  if (kind === "multisig-slh-dsa") throw new Stop("group.quantum");
  if (kind !== "multisig-genesis" && kind !== "multisig-v2") throw new Stop("group.lock");
  if (sizeOf(lock.args) === 28) throw new Stop("group.waiting-time");
}

const NOTHING_ELSE = { lock: null, input_type: null, output_type: null } as const;

/**
 * What Neuron signs, as it works it out (services/transaction-sender.ts, signMultisig): every input has a witness, and
 * all but the first are empty.
 */
const neuronsMessage = (hash: Hex, { rule, inputs }: SignedGroup): Hex =>
  ckbHash((to) => {
    to.bytes(hash);
    writeWitnesses(to, [
      withZeros({ rule, template: NOTHING_ELSE }),
      ...inputs.slice(1).map((): Hex => "0x"),
    ]);
  });

export interface Signable {
  readonly file: Checked;
  /** The one group that all the money comes from. */
  readonly group: SignedGroup;
  /** What each member signs. */
  readonly message: Hex;
  /** The members' signatures that the engine has checked. */
  readonly signed: ReadonlyMap<Hex, Hex>;
}

/** What there is to sign in a payment. Throws `Stop` for a payment that Neuron can't sign as the engine wants it. */
export function signableIn(payment: Payment): Signable {
  const { file, signatures } = recordOf(payment);
  const { network } = show(payment);
  if (network === "mainnet") throw new Stop("payment.mainnet");
  if (network !== "testnet") throw new Stop("payment.network");
  const [group, ...others] = file.groups.values();
  if (group === undefined || others.length > 0) throw new Stop("payment.groups");
  checkLock(group.lock);
  const message = file.messages.get(group.lockHash);
  if (group.kind === null || message === undefined) throw new Stop("group.lock");
  if (neuronsMessage(file.transactionHash, group) !== message) throw new Stop("payment.witnesses");
  return { file, group, message, signed: signatures.verified.get(group.lockHash) ?? new Map() };
}
