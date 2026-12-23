// Sends a finished payment to both nodes. Whatever they answer, the payment may land from then on. A node that refused
// it can still take it on its own, and one that said nothing may have passed it on. So no answer here ever means "it
// failed": what became of a payment, only the chain says (`look.ts`).

import { transactionHash } from "../engine/hash.ts";
import type { Hex, Transaction } from "../engine/sheet.ts";
import { hash, nonsense } from "./form.ts";
import { cellsOf, viewOf, type View } from "./look.ts";
import type { Both } from "./nodes.ts";
import { both, withTimeFor, type Options, type Talk } from "./talk.ts";

/** Why a node doesn't take a payment now. The first of two reasons that differ says more. */
const REFUSALS = [
  /** One of its cells isn't there. */
  "money-gone",
  /** Another payment that waits spends one of its cells. */
  "money-taken",
  /** Its locks don't accept the signatures. */
  "signatures",
  /** The fee is too low. */
  "fee",
  /** Anything else. */
  "other",
] as const;
export type Refusal = (typeof REFUSALS)[number];

/** What became of it at one node: it has the payment, since now or before, or doesn't take it. */
export type SentTo = { readonly has: true } | { readonly has: false; readonly why: Refusal };

/** What follows from both answers. */
type Outcome =
  /** At least one node has it. */
  | { readonly state: "sent" }
  /** Neither node takes it now. */
  | { readonly state: "refused"; readonly why: Refusal }
  /** No node says that it has it, and at least one didn't answer. That one may have it all the same. */
  | { readonly state: "no-answer" };

export type Sent = Outcome & { readonly nodes: Both<SentTo> };

/**
 * The reason, from the code of CKB's error (`rpc/src/error.rs`) and from what the same node says of the cells. The text
 * is only compared: nothing that a node wrote gets any further.
 */
function whyNot(code: number, text: string, { state }: View): Refusal {
  switch (code) {
    case -301: // The transaction names something that the node doesn't find: a cell, a program, a header.
      if (state === "spent" || state === "gone") return "money-gone";
      return state === "taken" ? "money-taken" : "other";
    case -302: // Some check failed. Only a lock that ran and said no is about signatures.
      return /source: Inputs\[\d+\]\.Lock, cause: ValidationFailure/.test(text) ? "signatures" : "other";
    case -1104:
      return "fee";
    case -1111: // It would take the place of a waiting payment if it paid more.
      return "money-taken";
    default:
      return "other";
  }
}

async function sendTo(talk: Talk, payment: Transaction, id: Hex): Promise<SentTo> {
  // Only the first block is asked for. A node of another network never gets to see the payment.
  await talk.ask([]);
  const [reply] = await talk.ask([{ method: "send_transaction", params: [payment, "passthrough"] }]);
  if (reply === undefined) throw nonsense();
  if ("result" in reply) {
    if (hash(reply.result) !== id) throw nonsense();
    return { has: true };
  }
  const { code, text } = reply.error;
  // It waits there already.
  if (code === -1107) return { has: true };
  // A payment that has landed is refused with the very words for one whose money is gone.
  const view = await viewOf(talk, id, cellsOf(payment));
  if (view.state === "landed" || view.state === "waiting") return { has: true };
  return { has: false, why: whyNot(code, text, view) };
}

/** Sends a finished payment to both nodes, the first time or again: a second time does no harm. */
export async function send(payment: Transaction, options: Options = {}): Promise<Sent> {
  const id = transactionHash(payment);
  const nodes = await both(withTimeFor(payment.inputs.length, options), (talk) => sendTo(talk, payment, id));
  const answers = nodes.filter((said) => said.ok);
  if (answers.some(({ has }) => has)) return { state: "sent", nodes };
  if (answers.length < 2) return { state: "no-answer", nodes };
  const why = REFUSALS.find((each) => answers.some((said) => !said.has && said.why === each)) ?? "other";
  return { state: "refused", why, nodes };
}
