// The file of one payment, from the cells that `choose` gave and the transactions that made them. Nothing a node said
// goes into it unproven: a cell's amount and lock come from a transaction whose hash the cell's own name holds. So the
// cells' names are enough to make the same file again, also when the nodes have long stopped listing these cells.

import type { LiveCell } from "./cells.ts";
import { inOrder, isAt, isPlain, sumOf, type Cell } from "./choose.ts";
import { transactionHash } from "./hash.ts";
import { bytesOf, canonicalText } from "./json.ts";
import { LIMITS } from "./limits.ts";
import { sizeOf } from "./molecule.ts";
import { open, type Payment } from "./payment.ts";
import { Stopped } from "./reasons.ts";
import { termsOf, type PaymentRequest, type Terms } from "./request.ts";
import { readEarlier, type Hex, type OutPoint, type RawTransaction, type Transaction } from "./sheet.ts";
import { Verdicts } from "./signatures.ts";
import { signatureSizeOf } from "./signers.ts";
import { Budget, transactionFor } from "./transaction.ts";

export interface Built {
  readonly outcome: "built";
  /** The payment's file, unsigned. */
  readonly file: Uint8Array;
  readonly payment: Payment;
}

/** The part that a hash covers, which is all that a file holds of an earlier transaction. */
const rawOf = (tx: RawTransaction): RawTransaction => {
  const { version, cell_deps, header_deps, inputs, outputs, outputs_data } = tx;
  return { version, cell_deps, header_deps, inputs, outputs, outputs_data };
};

/** Null for what isn't in a transaction's form at all. */
function readOrNull(tx: RawTransaction): RawTransaction | null {
  try {
    return readEarlier(rawOf(tx));
  } catch {
    return null;
  }
}

/** Finds an earlier transaction by its hash, and hands out none that wasn't read and hashed first. */
function provenFrom(earlier: ReadonlyMap<Hex, RawTransaction>) {
  const proven = new Map<Hex, RawTransaction>();
  return (hash: Hex): RawTransaction => {
    const known = proven.get(hash);
    if (known !== undefined) return known;
    const tx = earlier.get(hash);
    const made = tx === undefined ? null : readOrNull(tx);
    if (made === null || transactionHash(made) !== hash) throw new Stopped("earlier.missing");
    proven.set(hash, made);
    return made;
  };
}

/**
 * Whether this is a transaction that pays a block's miner. Its one input spends nothing:
 * https://github.com/nervosnetwork/ckb/blob/2592ddf0502cd4adfe886db893cccc866db3c60f/util/gen-types/src/extension/shortcut.rs#L56-L63
 */
const paysMiner = ({ inputs }: RawTransaction): boolean =>
  inputs.length === 1 &&
  inputs[0]?.previous_output.index === "0xffffffff" &&
  /^0x0+$/.test(inputs[0].previous_output.tx_hash);

/** What a transaction says of one of the cells that it made. Null if it made no such cell. */
function cellIn(made: RawTransaction, out_point: OutPoint): Cell | null {
  const index = Number(out_point.index);
  const [output, data] = [made.outputs[index], made.outputs_data[index]];
  return output === undefined || data === undefined ? null : { out_point, output, data };
}

/** Whether the transaction that made a cell says the same of it as the nodes. */
function isTrue({ out_point, output, data, place }: LiveCell, made: RawTransaction): boolean {
  const real = cellIn(made, out_point);
  return (
    real !== null &&
    canonicalText(real.output) === canonicalText(output) &&
    real.data === data &&
    // Otherwise a miner's reward could be spent before a node takes it.
    paysMiner(made) === (place === 0)
  );
}

/** What a member's signature adds to the file's text, and what the group adds around them all. */
const textBy = (member: Hex): number =>
  '"0x":"0x",'.length + 2 * (sizeOf(member) + signatureSizeOf(member));
const GROUP_TEXT = '"0x":{}'.length + 2 * 32;

/**
 * How long the file's text may be, so that it can still be read once everybody has signed. In the quantum-resistant
 * lock the signatures of a large group can be too long for that. Then half of the file is kept for them. That's more
 * than enough: those that a payment needs take a quarter of it at most, because a node takes no larger ones.
 */
function roomFor({ rule }: Terms): number {
  const longest = [...rule.members.keys()].map(textBy).sort((a, b) => b - a);
  const all = longest.slice(0, LIMITS.signatures).reduce((sum, length) => sum + length, 0);
  return LIMITS.fileBytes - GROUP_TEXT - Math.min(all, LIMITS.fileBytes / 2);
}

/** The file that spends these cells, in this order. For each of them, `madeBy` gives the transaction that made it. */
function fileOf<T extends Cell>(
  terms: Terms,
  cells: readonly T[],
  madeBy: (cell: T) => RawTransaction,
): Built {
  const { lock, configKey, config, first } = terms;
  const budget = new Budget(terms);
  const change = budget.changeFrom(cells.length, sumOf(cells));
  if (
    change === null ||
    cells.length > budget.mostCells ||
    !cells.every((cell) => isPlain(cell, lock)) ||
    (first !== null && !cells.some((cell) => isAt(cell, first)))
  ) {
    throw new Stopped("cells.wrong");
  }

  const transaction = transactionFor(terms, cells.map(({ out_point }) => out_point), change);
  const context = new Map<Hex, RawTransaction>();
  const textWith = (parts: Pick<Transaction, "inputs" | "witnesses">): string =>
    canonicalText({
      version: "0x1",
      transaction: { ...transaction, ...parts },
      context,
      headers: {},
      inclusion_proofs: {},
      multisig_configs: { [configKey]: config },
      signatures: {},
    });
  let left = roomFor(terms) - textWith({ inputs: [], witnesses: [] }).length;
  for (const [i, cell] of cells.entries()) {
    const { tx_hash } = cell.out_point;
    const made = madeBy(cell);
    if (!context.has(tx_hash)) {
      left -= canonicalText({ [tx_hash]: made }).length;
      context.set(tx_hash, made);
    }
    left -= canonicalText([transaction.inputs[i] ?? null, "0x"]).length;
    if (left < 0) {
      // The amounts that work with the cells before this one: their file is small enough.
      const { least, most, exactly } = budget.amountsFrom(i, sumOf(cells.slice(0, i)));
      throw new Stopped("money.large-file", { least, most, exactly });
    }
  }
  const file = bytesOf(textWith(transaction));
  const payment = open(file, {}, new Verdicts());
  return Object.freeze({ outcome: "built", file, payment });
}

export function buildFile(
  request: PaymentRequest,
  given: readonly LiveCell[],
  earlier: ReadonlyMap<Hex, RawTransaction>,
): Built {
  const terms = termsOf(request);
  const cells = inOrder(given);
  if (cells.length !== given.length) throw new Stopped("cells.wrong");
  const proven = provenFrom(earlier);
  return fileOf(terms, cells, (cell) => {
    const made = proven(cell.out_point.tx_hash);
    if (!isTrue(cell, made)) throw new Stopped("earlier.other");
    return made;
  });
}

export function rebuildFile(
  request: PaymentRequest,
  points: readonly OutPoint[],
  earlier: ReadonlyMap<Hex, RawTransaction>,
): Built {
  const terms = termsOf(request);
  // The list is somebody else's. If it's longer than any payment can be, nothing in it is looked at.
  if (terms.first === null || points.length > new Budget(terms).mostCells) {
    throw new Stopped("cells.wrong");
  }
  const names = new Set(points.map(({ tx_hash, index }) => tx_hash + index));
  if (names.size !== points.length) throw new Stopped("cells.wrong");
  const proven = provenFrom(earlier);
  const cells = points.map((point): Cell => {
    const cell = cellIn(proven(point.tx_hash), point);
    if (cell === null) throw new Stopped("cells.wrong");
    return cell;
  });
  return fileOf(terms, cells, ({ out_point }) => proven(out_point.tx_hash));
}
