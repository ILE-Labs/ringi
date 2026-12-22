// The fee: what the inputs hold minus the outputs, with each input that withdraws from the Nervos DAO counted at the
// most it pays out (specification, section 9.2).

import {
  accumulatedRate,
  depositHeaderIndex,
  maximumWithdraw,
  minimalSince,
  withdrawingDepositNumber,
} from "./dao.ts";
import type { Checked } from "./reader.ts";
import type { Hex } from "./sheet.ts";

/** An input that withdraws from the Nervos DAO. */
export interface Withdrawal {
  readonly input: number;
  readonly depositHeader: Hex | null;
  /** The block that holds the input's cell: known only from a proof. */
  readonly withdrawHeader: Hex | null;
  /** What it counts for, in shannons. Null if the DAO's script would reject the input. */
  readonly amount: bigint | null;
  /** The earliest since that the script accepts: known only with a proof. */
  readonly minimalSince: bigint | null;
}

export interface Fee {
  /** `at most`: a withdrawal lacks its proof, so its amount is an upper bound. `none`: one can't be counted. */
  readonly kind: "exact" | "at most" | "none";
  /** In shannons. Null when it's `none`. */
  readonly shannons: bigint | null;
  readonly withdrawals: readonly Withdrawal[];
}

function withdrawalOf(
  { sheet, spent }: Checked,
  input: number,
  depositNumber: bigint,
): Withdrawal {
  const { transaction, headers, inclusion_proofs } = sheet;
  const none = {
    input,
    depositHeader: null,
    withdrawHeader: null,
    amount: null,
    minimalSince: null,
  };
  const cell = spent[input];
  const index = depositHeaderIndex(transaction.witnesses[input]);
  const depositHeader = transaction.header_deps[index ?? -1];
  const deposit = headers.get(depositHeader ?? "0x");
  if (!cell || !depositHeader || !deposit) return none;
  const known = { ...none, depositHeader };
  if (BigInt(deposit.number) !== depositNumber) return known;

  const proof = inclusion_proofs.get(cell.from);
  if (proof !== undefined) {
    const withdrawHeader = proof.block_hash;
    const withdraw = headers.get(withdrawHeader);
    const since = withdraw ? minimalSince(deposit, withdraw) : null;
    if (!withdraw || since === null) return { ...known, withdrawHeader };
    const amount = maximumWithdraw(cell, deposit, withdraw);
    return { ...known, withdrawHeader, amount, minimalSince: since };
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
  const amount = best === null ? null : maximumWithdraw(cell, deposit, best);
  return { ...known, amount };
}

export function feeOf(file: Checked): Fee {
  let shannons = 0n;
  const withdrawals: Withdrawal[] = [];
  for (const [input, cell] of file.spent.entries()) {
    const depositNumber = withdrawingDepositNumber(cell);
    if (depositNumber === null) {
      shannons += BigInt(cell.output.capacity);
    } else {
      const withdrawal = withdrawalOf(file, input, depositNumber);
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
  const proved = withdrawals.every(({ withdrawHeader }) => withdrawHeader);
  return { kind: proved ? "exact" : "at most", shannons, withdrawals };
}
