// The payments that a group makes for its requests are all alike: the money of one group, one payee, and the rest back
// to the group. For those there's a shorter way to say everything, and what a wallet will list can be said in advance.

import type { Hex } from "../engine/index.ts";
import { ckb } from "./numbers.ts";
import { addressesOf, nameOf, type Parts } from "./parts.ts";

export interface PlainWords {
  /** The payment's hash. */
  readonly payment: Hex;
  /** "Nothing else leaves the group, except a fee of 0.00000697 CKB." */
  readonly rest: string;
  /** What the payment gives, one by one and in its own order, as a wallet lists it. */
  readonly outputs: readonly {
    readonly address: string;
    readonly amount: string;
    /** It goes back to the group. */
    readonly isBack: boolean;
  }[];
}

/**
 * Null for every other payment, however harmless it may be. Whatever else there is to say about one has a line of its
 * own (`lines.ts`): money from others, more payees, tokens, an unknown network, a fee that isn't sure. So this needs only
 * to see that there's one line.
 */
export function plainOf({ shown, payees: [payee], theGroup }: Parts, payment: Hex, isOneLine: boolean): PlainWords | null {
  const { shannons } = shown.fee;
  if (!isOneLine || theGroup === null || payee?.outputs.length !== 1 || shannons === null) return null;
  return {
    payment,
    rest: `Nothing else leaves the group, except a fee of ${ckb(shannons)}.`,
    outputs: shown.outputs.map(({ lock, capacity }) => ({
      address: addressesOf(lock.script, "testnet")[0]?.text ?? "",
      amount: ckb(capacity),
      isBack: nameOf(lock.script) === nameOf(theGroup.lock),
    })),
  };
}
