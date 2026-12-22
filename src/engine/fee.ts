// The fee: what the inputs hold minus the outputs, with each input that withdraws from the Nervos DAO counted at the
// most it pays out (specification, section 9.2).

import {
  accumulatedRate,
  depositHeaderIndex,
  maximumWithdraw,
  minimalSince,
  withdrawingDepositNumber,
} from "./dao.ts";
import type { Checked, Spent } from "./reader.ts";
import type { Hex } from "./sheet.ts";

/** Why the DAO's script would reject an input. */
export type Problem =
  | "no deposit header the DAO script can read"
  | "the deposit header's number isn't the cell's"
  | "no header that could be the withdrawing one"
  | "the withdrawing header isn't later"
  | "an amount the DAO script can't work out";

/** An input that withdraws from the Nervos DAO. */
export interface Withdrawal {
  readonly input: number;
  readonly depositHeader: Hex | null;
  /** The block that holds the input's cell: known only from a proof. */
  readonly withdrawHeader: Hex | null;
  /** What it counts for, in shannons. Null if the DAO's script would reject the input. */
  readonly amount: bigint | null;
  /** Whether a proof shows that it pays out exactly this amount. */
  readonly exact: boolean;
  /** The earliest since that the script accepts: known only with a proof. */
  readonly minimalSince: bigint | null;
  readonly problem: Problem | null;
}

export interface Fee {
  /** `at most`: a withdrawal lacks its proof, so its amount is an upper bound. `none`: one can't be counted. */
  readonly kind: "exact" | "at most" | "none";
  /** In shannons. Null when it's `none`. */
  readonly shannons: bigint | null;
  readonly withdrawals: readonly Withdrawal[];
}

function withdrawalOf(
  { sheet }: Checked,
  input: number,
  cell: Spent,
  depositNumber: bigint,
): Withdrawal {
  const { transaction, headers, inclusion_proofs } = sheet;
  const none = {
    input,
    depositHeader: null,
    withdrawHeader: null,
    amount: null,
    exact: false,
    minimalSince: null,
  };
  const index = depositHeaderIndex(transaction.witnesses[input]);
  const depositHeader = transaction.header_deps[index ?? -1];
  const deposit = headers.get(depositHeader ?? "0x");
  if (depositHeader === undefined || deposit === undefined) {
    return { ...none, problem: "no deposit header the DAO script can read" };
  }
  const known = { ...none, depositHeader };
  if (BigInt(deposit.number) !== depositNumber) {
    return { ...known, problem: "the deposit header's number isn't the cell's" };
  }

  const proof = inclusion_proofs.get(cell.from);
  if (proof !== undefined) {
    const proved = { ...known, withdrawHeader: proof.block_hash };
    const withdraw = headers.get(proof.block_hash);
    const minimum = withdraw ? minimalSince(deposit, withdraw) : null;
    if (withdraw === undefined || minimum === null) {
      return { ...proved, problem: "the withdrawing header isn't later" };
    }
    const amount = maximumWithdraw(cell, deposit, withdraw);
    if (amount === null) {
      return { ...proved, problem: "an amount the DAO script can't work out" };
    }
    return { ...proved, amount, exact: true, minimalSince: minimum, problem: null };
  }
  // The withdrawing block's header is one of the others, whichever it is: a header dep of this transaction. The rate
  // never falls, so the one with the highest rate gives the most the input can be worth.
  let best = null;
  for (const [hash, header] of headers) {
    if (hash === depositHeader) continue;
    if (best === null || accumulatedRate(header) > accumulatedRate(best)) {
      best = header;
    }
  }
  if (best === null) {
    return { ...known, problem: "no header that could be the withdrawing one" };
  }
  const amount = maximumWithdraw(cell, deposit, best);
  const problem = amount === null ? "an amount the DAO script can't work out" : null;
  return { ...known, amount, problem };
}

export function feeOf(file: Checked): Fee {
  let shannons = 0n;
  const withdrawals: Withdrawal[] = [];
  for (const [input, cell] of file.spent.entries()) {
    const depositNumber = withdrawingDepositNumber(cell);
    if (depositNumber === null) {
      shannons += BigInt(cell.output.capacity);
    } else {
      const withdrawal = withdrawalOf(file, input, cell, depositNumber);
      withdrawals.push(withdrawal);
      shannons += withdrawal.amount ?? 0n;
    }
  }
  for (const output of file.sheet.transaction.outputs) {
    shannons -= BigInt(output.capacity);
  }
  if (withdrawals.some(({ amount }) => amount === null)) {
    return { kind: "none", shannons: null, withdrawals };
  }
  const proved = withdrawals.every(({ exact }) => exact);
  return { kind: proved ? "exact" : "at most", shannons, withdrawals };
}
