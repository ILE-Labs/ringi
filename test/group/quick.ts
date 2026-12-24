// Quick stand-ins for what the engine and the wallets do, for the tests that play thousands of groups. They go in
// through the same doors as the real ones. Nothing here costs a hash of CKB's or a curve: the rules can't tell.

import { createHash } from "node:crypto";

import { decodeAddress } from "../../src/engine/address.ts";
import { inOrder } from "../../src/engine/choose.ts";
import { REASONS, type Reason } from "../../src/engine/reasons.ts";
import type { Built, Cannot, Chosen, Hex, LiveCell, NodeCells, PaymentRequest, RawTransaction, Script, Wait } from "../../src/engine/index.ts";
import type { Item } from "../../src/group/items.ts";
import { nameOf } from "../../src/group/path.ts";
import type { Engine } from "../../src/group/signatures.ts";
import { CKB, hexOf } from "../chain.ts";
import { messageKey } from "./items.ts";
import type { Random } from "../random.ts";
import type { Tools } from "./stage.ts";

/** The least that a cell can hold here. */
const LEAST = 61n * CKB;
const DEPTH = 24n;

const locks = new Map<string, Script>();
function lockOf(address: string): Script {
  const known = locks.get(address) ?? decodeAddress(address)?.script;
  if (known === undefined) throw new Error("this isn't an address");
  locks.set(address, known);
  return known;
}

/** Something that's as long as a hash, and the same for the same transaction. */
export const quickHash = ({ inputs, outputs, outputs_data }: RawTransaction): Hex => {
  const spent = inputs.map(({ previous_output }) => nameOf(previous_output));
  const given = outputs.map(({ capacity, lock, type }) => `${capacity} ${lock.args} ${type?.args}`);
  return `0x${createHash("sha256").update(`${spent}|${given}|${outputs_data}`).digest("hex")}`;
};

const no = (outcome: "can't", reason: Reason): Cannot => ({ outcome, reason, sentence: REASONS[reason] }) as Cannot;
const wait = (reason: Reason, block?: bigint): Wait =>
  ({ outcome: "wait", reason, sentence: REASONS[reason], ...(block === undefined ? {} : { block }) }) as Wait;

/** The engine's rules for choosing, without a fee, without miners' cells, and only by age. */
function choose({ amount, first }: PaymentRequest, nodes: readonly [NodeCells, NodeCells]): Chosen | Wait | Cannot {
  const [one, two] = nodes;
  const tip = one.tip < two.tip ? one.tip : two.tip;
  if (first === null) throw new Error("the rules always name the first cell");
  const start = nameOf(first);
  const names = nodes.map(({ cells }) => new Map(cells.map((cell) => [nameOf(cell.out_point), cell])));
  if (!names.some((each) => each.has(start))) return no("can't", "request.spent");
  const isOld = ({ block }: LiveCell): boolean => block + DEPTH <= tip;
  const all = inOrder(nodes.flatMap(({ cells }) => cells));
  const isBoth = ({ out_point }: LiveCell): boolean => names.every((each) => each.has(nameOf(out_point)));
  const take = (cells: readonly LiveCell[]): LiveCell[] | null => {
    const named = cells.filter(({ out_point }) => nameOf(out_point) === start);
    const order = named.length === 0 ? [] : [...named, ...cells.filter(({ out_point }) => nameOf(out_point) !== start)];
    let sum = 0n;
    for (const [i, { output }] of order.entries()) {
      sum += BigInt(output.capacity);
      if (sum === amount || sum >= amount + LEAST) return order.slice(0, i + 1);
    }
    return null;
  };
  const both = all.filter((cell) => isOld(cell) && isBoth(cell));
  const chosen = take(both);
  if (chosen !== null) return { outcome: "chosen", cells: inOrder(chosen) };
  if (all.some((cell) => isOld(cell) && !isBoth(cell))) return wait("nodes.cells");
  for (const { block } of all.filter((cell) => !isOld(cell))) {
    if (take(all.filter((cell) => cell.block <= block)) !== null) return wait("money.too-new", block + DEPTH);
  }
  return no("can't", "money.not-enough");
}

/** The payment that these cells make: the payee's cell, and what's left for the group. */
export function paymentFrom(
  { group: { lock }, payee, amount }: Pick<PaymentRequest, "group" | "payee" | "amount">,
  cells: readonly { readonly tx_hash: Hex; readonly index: Hex }[],
  earlier: ReadonlyMap<Hex, RawTransaction>,
): RawTransaction | null {
  let sum = 0n;
  for (const { tx_hash, index } of cells) {
    const output = earlier.get(tx_hash)?.outputs[Number(index)];
    if (output === undefined) return null;
    sum += BigInt(output.capacity);
  }
  if (sum < amount || (sum !== amount && sum < amount + LEAST)) return null;
  const outputs = [{ capacity: hexOf(amount), lock: lockOf(payee), type: null }];
  if (sum !== amount) outputs.push({ capacity: hexOf(sum - amount), lock, type: null });
  return {
    version: "0x0",
    cell_deps: [],
    header_deps: [],
    inputs: cells.map((previous_output) => ({ since: "0x0", previous_output })),
    outputs,
    outputs_data: outputs.map(() => "0x"),
  };
}

const rebuild: Engine["rebuild"] = (request, cells, earlier) => {
  if (cells.some(({ tx_hash }) => !earlier.has(tx_hash))) return no("can't", "earlier.missing") as ReturnType<Engine["rebuild"]>;
  const transaction = paymentFrom(request, cells, earlier);
  if (transaction === null) return no("can't", "money.not-enough") as ReturnType<Engine["rebuild"]>;
  return { outcome: "built", payment: { transactionHash: quickHash(transaction), transaction } } as unknown as Built;
};

export const quickEngine: Engine = {
  choose: choose as Engine["choose"],
  rebuild,
  messageOf: (_, hash) => hash,
  // A signature is its signer's name and what they signed.
  signerOf: (message, signature) =>
    signature.length === 106 && signature.endsWith(message.slice(2)) ? (signature.slice(0, 42) as Hex) : null,
};

/** An id that looks like any other. */
export const randomId = (random: Random): string =>
  Array.from({ length: 8 }, () => Math.floor(random.next() * 2 ** 32).toString(16).padStart(8, "0")).join("");

export const quickTools = (random: Random): Tools => ({
  engine: quickEngine,
  hash: quickHash,
  sign: (message, signer) => `${signer}${message.slice(2)}`,
  write: (draft, person, time) => {
    const id = randomId(random);
    return { id, key: messageKey(person), time, group: draft.group ?? id, type: draft.type, content: draft.content } as Item;
  },
  finish: ({ request, cells }, { transactions, nodes }) => {
    const past = nodes.flatMap((node) => node?.past ?? []);
    const earlier = new Map([...transactions, ...past.map(({ hash, transaction }) => [hash, transaction] as const)]);
    const transaction = paymentFrom(request, cells, earlier);
    if (transaction === null) throw new Error("a complete payment can't be made");
    return transaction;
  },
});
