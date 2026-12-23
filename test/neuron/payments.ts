// Payments for the tests of Neuron's files. The engine chooses and builds them, from a chain that exists only in here.

import { build, choose, read, type GroupSettings, type Hex, type Payment } from "../../src/engine/index.ts";
import { sign } from "../build.ts";
import { CKB, Ledger, requestOf, type Output } from "../chain.ts";
import { encoded, type Loose } from "../vectors.ts";

/** A payment, with the file that it was read from as plain JSON, which a test may change. */
export interface Made {
  readonly payment: Payment;
  readonly sheet: Loose;
}

export function opened(sheet: Loose): Made {
  const answer = read(encoded(sheet));
  if (answer.outcome !== "accepted") throw new Error(`${answer.check}: ${answer.sentence}`);
  return { payment: answer.payment, sheet };
}

/** A payment by this group that spends exactly so many cells. They came in with `transactions` transactions. */
export function paymentOf(group: GroupSettings, cells = 1, transactions = cells): Made {
  const ledger = new Ledger();
  const outputs = Array.from({ length: cells }, (): Output => ({ lock: group.lock, shannons: 200n * CKB }));
  const each = Math.ceil(cells / transactions);
  for (let i = 0; i < transactions; i++) ledger.add(100 + i, 1, ...outputs.slice(i * each, (i + 1) * each));
  const request = requestOf({ group, amount: 200n * CKB * BigInt(cells) - 100n * CKB });
  const node = ledger.at(1000);
  const chosen = choose(request, [node, node]);
  if (chosen.outcome !== "chosen") throw new Error(chosen.sentence);
  const built = build(request, chosen.cells, ledger.transactions);
  if (built.outcome !== "built") throw new Error(built.sentence);
  const spent = built.payment.groups[0]?.inputs.length;
  if (spent !== cells) throw new Error(`the payment spends ${spent} cells, not ${cells}`);
  return { payment: built.payment, sheet: JSON.parse(new TextDecoder().decode(built.file)) };
}

/** The payment's file with these signatures filed in it, right or wrong, under the members that are named. */
export function filed({ payment, sheet }: Made, signatures: Readonly<Record<Hex, Hex>>): Made {
  const group = payment.groups[0]?.lockHash ?? "0x";
  const changed = structuredClone(sheet);
  changed.signatures[group] = { ...changed.signatures[group], ...signatures };
  return opened(changed);
}

/** The payment after the members at these positions have signed. `keys` are all the members' keys, in their order. */
export function signedBy(made: Made, keys: readonly number[], positions: readonly number[]): Made {
  const [group] = made.payment.groups;
  if (group?.kind == null) throw new Error("not a group that this program knows");
  if (positions.length === 0) return made;
  const { members, message } = group;
  return filed(
    made,
    Object.fromEntries(positions.map((at) => [members[at], sign(message, keys[at] ?? 0)])),
  );
}
