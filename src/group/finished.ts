// The transaction of a payment that has enough signatures, for the program to send.

import { finish, read, rebuild, type Finished } from "../engine/index.ts";
import { copyOf, unite } from "../engine/join.ts";
import { bytesOf, canonicalText } from "../engine/json.ts";
import { recordOf } from "../engine/payment.ts";
import type { Known, NoAnswer, ToSend } from "./answer.ts";
import { chainOf } from "./path.ts";
import { because, whyOf } from "./reasons.ts";
import { earlierFor } from "./signatures.ts";

/** The finished payment, and its file with every signature in it, to be kept or handed on. */
export type FinishedPayment = Finished & { readonly file: Uint8Array };

/**
 * Makes the payment once more, with its signatures, and has the engine check all of it like a file from anybody. What
 * comes out is what `workOut` named in `send`, or nothing.
 */
export function finished(
  { payment: hash, request, cells, signatures }: ToSend,
  { nodes, transactions }: Pick<Known, "nodes" | "transactions">,
): FinishedPayment | NoAnswer {
  try {
    const made = rebuild(request, cells, earlierFor(cells, transactions, chainOf(nodes).views));
    if (made.outcome !== "built") {
      const { outcome, ...why } = made;
      return Object.freeze({ outcome, ...why });
    }
    const record = recordOf(made.payment);
    const ours = copyOf(record);
    const [group] = record.file.groups.keys();
    const entries = new Map(signatures.map(({ signer, signature }) => [signer, signature]));
    const theirs = { ...ours, verified: new Map(group === undefined ? [] : [[group, entries]]) };
    const file = bytesOf(canonicalText(unite(record.file.sheet, [ours, theirs])));
    const accepted = read(file);
    const done = accepted.outcome === "accepted" ? finish(accepted.payment) : null;
    if (done?.outcome !== "finished" || done.transactionHash !== hash) {
      return Object.freeze({ outcome: "can't", ...because("group.failed") });
    }
    return Object.freeze({ ...done, file });
  } catch (error) {
    return Object.freeze({ outcome: "can't", ...whyOf(error) });
  }
}
