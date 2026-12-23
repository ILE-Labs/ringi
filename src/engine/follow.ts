// Whether a request may get another payment. People abandon a payment and build a new one: then both could land, unless
// they need the same cell.

import { isSamePoint } from "./choose.ts";
import { recordOf, type Payment } from "./payment.ts";
import { Stopped } from "./reasons.ts";

/** A payment that was built for the same request before, and what the chain says of it. */
export interface Earlier {
  readonly payment: Payment;
  /**
   * `landed`: a block holds it. `dead`: it can never land, because another transaction spent one of its cells and lies
   * as deep as a cell has to before it's spent. `open`: anything else, and every doubt.
   */
  readonly fate: "landed" | "dead" | "open";
}

export interface Allowed {
  readonly outcome: "allowed";
}

const inputsOf = (payment: Payment) =>
  recordOf(payment).file.sheet.transaction.inputs;

/** Whether at most one of two payments can land. */
const shareACell = (one: Payment, two: Payment): boolean =>
  inputsOf(one).some(({ previous_output: point }) =>
    inputsOf(two).some((input) => isSamePoint(input.previous_output, point)),
  );

export function checkFollowing(
  payment: Payment,
  earlier: readonly Earlier[],
): Allowed {
  if (earlier.some(({ fate }) => fate === "landed")) {
    throw new Stopped("request.paid");
  }
  // Every one of them: a cell shared with one doesn't keep another from landing.
  if (!earlier.every((each) => each.fate === "dead" || shareACell(payment, each.payment))) {
    throw new Stopped("request.open");
  }
  return Object.freeze({ outcome: "allowed" });
}
