// Ringi's engine: it decides exactly what the Sigsheet specification decides about a payment file. It uses no disk, no
// network and no clock, and whatever is in a file, it comes to an answer.
//
//   choose     picks the group's cells that a payment for a request spends, from what two nodes list
//   build      makes the payment's file from those cells
//   rebuild    makes the same file again from the names of its cells, when the nodes may not list them any more
//   mayFollow  says whether a request may get this payment too, after earlier ones
//   read       checks a file, and gives the payment in it or the reason why it's refused
//   show       gives what a signer is shown of a payment
//   join       makes one file from copies of a payment that different people signed
//   finish     puts the signatures into the transaction, once there are enough

import { buildFile, rebuildFile, type Built } from "./build.ts";
import type { LiveCell, NodeCells } from "./cells.ts";
import { CHECKS, Refused, type CheckId } from "./checks.ts";
import { chooseCells, type Chosen } from "./choose.ts";
import { finishRecord, type Finished, type NotReady } from "./finish.ts";
import { checkFollowing, type Allowed, type Earlier } from "./follow.ts";
import { copyOf, unite, type Copy } from "./join.ts";
import { bytesOf, canonicalText } from "./json.ts";
import type { Chain } from "./locks.ts";
import { open, recordOf, type Payment } from "./payment.ts";
import { cannot, type Cannot, type Wait } from "./reasons.ts";
import type { PaymentRequest } from "./request.ts";
import type { Hex, OutPoint, RawTransaction, Sheet } from "./sheet.ts";
import { showRecord, type Shown } from "./show.ts";
import { Verdicts } from "./signatures.ts";

export type { Network } from "./address.ts";
export type { Built } from "./build.ts";
export type { LiveCell, NodeCells } from "./cells.ts";
export type { CheckId } from "./checks.ts";
export type { Chosen } from "./choose.ts";
export type { Finished, NotReady } from "./finish.ts";
export type { Allowed, Earlier } from "./follow.ts";
export type { Chain, Kind } from "./locks.ts";
export type { KnownGroup, Payment, UnknownGroup } from "./payment.ts";
export type { Amounts, Cannot, Reason, Wait } from "./reasons.ts";
export type { GroupSettings, PaymentRequest } from "./request.ts";
export type {
  CellOutput,
  GroupConfig,
  Hex,
  MultisigConfig,
  OutPoint,
  QuantumConfig,
  RawTransaction,
  Script,
  Transaction,
} from "./sheet.ts";
export type * from "./show.ts";
export type { Since } from "./since.ts";
export type { Drop, DropReason, Place } from "./signatures.ts";
export type { Token, TokenKind } from "./tokens.ts";

/** Why a file is refused, and nothing of what's in it. */
export interface Refusal {
  readonly outcome: "refused";
  /** The specification's id of the first check that failed; one of our own for a limit or a failure of this program. */
  readonly check: CheckId;
  /** The same in one plain sentence. */
  readonly sentence: string;
  /** Which of the files to join was refused, from 0, unless it's about all of them. */
  readonly file?: number;
}

export interface Accepted {
  readonly outcome: "accepted";
  readonly payment: Payment;
}

export interface Joined {
  readonly outcome: "joined";
  /** The joined file. */
  readonly file: Uint8Array;
  readonly payment: Payment;
}

/** Whatever goes wrong with a file, the answer is a refusal. Nothing a file holds may stop the program. */
function refusal(error: unknown, file?: number): Refusal {
  const check = error instanceof Refused ? error.check : "reader.failed";
  const sentence = CHECKS[check];
  return Object.freeze({
    outcome: "refused",
    check,
    sentence,
    ...(file === undefined ? {} : { file }),
  });
}

/** `chain` is for a development chain only: it has its own code hash for the 2024 multisig. */
export function read(file: Uint8Array, chain: Chain = {}): Accepted | Refusal {
  try {
    const payment = open(file, chain, new Verdicts());
    return Object.freeze({ outcome: "accepted", payment });
  } catch (error) {
    return refusal(error);
  }
}

export function join(
  files: readonly [Uint8Array, ...Uint8Array[]],
  chain: Chain = {},
): Joined | Refusal {
  const verdicts = new Verdicts();
  // Only one file is held whole, however many there are: the largest take over 100 MB each.
  let whole: Sheet | undefined;
  const copies: Copy[] = [];
  for (const [position, file] of files.entries()) {
    try {
      const record = recordOf(open(file, chain, verdicts));
      whole ??= record.file.sheet;
      copies.push(copyOf(record));
    } catch (error) {
      return refusal(error, position);
    }
  }
  if (whole === undefined) throw new TypeError("there's no file to join");
  try {
    const file = bytesOf(canonicalText(unite(whole, copies)));
    // Read like any other file: what's handed out has passed every check itself.
    const payment = open(file, chain, verdicts);
    return Object.freeze({ outcome: "joined", file, payment });
  } catch (error) {
    return refusal(error);
  }
}

export const finish = (payment: Payment): Finished | NotReady =>
  finishRecord(recordOf(payment));

/** What a signer is shown (section 9), worked out from the checked file and from nothing else. */
export const show = (payment: Payment): Shown =>
  showRecord(payment, recordOf(payment));

export function choose(
  request: PaymentRequest,
  nodes: readonly [NodeCells, NodeCells],
): Chosen | Wait | Cannot {
  try {
    return chooseCells(request, nodes);
  } catch (error) {
    return cannot(error);
  }
}

/** `earlier` holds, by their hashes, at least the transactions that made these cells. */
export function build(
  request: PaymentRequest,
  cells: readonly LiveCell[],
  earlier: ReadonlyMap<Hex, RawTransaction>,
): Built | Cannot {
  try {
    return buildFile(request, cells, earlier);
  } catch (error) {
    return cannot(error);
  }
}

/**
 * The payment for a request from its cells' names, in this order, as somebody else has signed it. For the cells and the
 * order of `build` it's the same file, to the last byte. The request has to name its first cell. Whether the cells are
 * still there isn't known here, nor whether a miner's reward is old enough yet. With other transactions in `earlier`,
 * "earlier.missing" can become another answer. No other answer can.
 */
export function rebuild(
  request: PaymentRequest,
  points: readonly OutPoint[],
  earlier: ReadonlyMap<Hex, RawTransaction>,
): Built | Cannot {
  try {
    return rebuildFile(request, points, earlier);
  } catch (error) {
    return cannot(error);
  }
}

/** Whether this payment and any of the earlier ones for its request could both land. `earlier` has to name them all. */
export function mayFollow(
  payment: Payment,
  earlier: readonly Earlier[],
): Allowed | Cannot {
  try {
    return checkFollowing(payment, earlier);
  } catch (error) {
    return cannot(error);
  }
}
