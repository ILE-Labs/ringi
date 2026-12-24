// Real payments for the tests of the group's rules: the engine builds them, and test keys sign them.

import assert from "node:assert/strict";

import { build, choose, type GroupSettings, type Hex, type KnownGroup, type LiveCell, type NodeCells, type PaymentRequest } from "../../src/engine/index.ts";
import type { Item } from "../../src/group/items.ts";
import type { Contents } from "../../src/group/types.ts";
import { sign } from "../build.ts";
import { keyOf } from "../chain.ts";
import { AT, itemAs } from "./items.ts";
import type { TestChain } from "./ledger.ts";

export interface Made {
  readonly payment: Hex;
  readonly message: Hex;
  readonly cells: readonly LiveCell[];
}

/** The payment that one Ringi would build for a request, with the cells that it chooses. */
export function makePayment(request: PaymentRequest, chain: TestChain, nodes?: readonly [NodeCells, NodeCells]): Made {
  const says = chain.says(request.group.lock);
  const chosen = choose(request, nodes ?? [says, says]);
  assert(chosen.outcome === "chosen", chosen.outcome === "chosen" ? "" : chosen.reason);
  return paymentOf(request, chosen.cells, chain);
}

export function paymentOf(request: PaymentRequest, cells: readonly LiveCell[], chain: TestChain): Made {
  const built = build(request, cells, chain.transactions);
  assert(built.outcome === "built", built.outcome === "built" ? "" : built.reason);
  const [group] = built.payment.groups as readonly KnownGroup[];
  assert(group !== undefined);
  return { payment: built.payment.transactionHash, message: group.message, cells };
}

/** What a member's Ringi writes once that member has signed. */
export const signatureOn = (made: Made, request: string, signer: Hex, nonce = 0): Contents["signature"] => ({
  request,
  cells: made.cells.map(({ out_point }) => out_point),
  payment: made.payment,
  signer,
  signature: sign(made.message, keyOf(signer), nonce),
});

/** The key hash of the member at this place in the settings. */
export const signerAt = ({ config }: GroupSettings, position: number): Hex => {
  const signer = config.public_key_hashes[position];
  assert(signer !== undefined);
  return signer;
};

/** The item of a signature, from the program of the member at this place. */
export const signatureItem = (
  id: number,
  made: Made,
  request: string,
  settings: GroupSettings,
  position: number,
  time = AT,
): Item<"signature"> => itemAs(id, position + 1, "signature", signatureOn(made, request, signerAt(settings, position)), { time });
