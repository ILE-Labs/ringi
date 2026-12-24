// Whether a signature that somebody sent is one: made by a member's key, for exactly the payment that its request and
// its cells make here. Nobody's word counts for any of it.

import { choose, rebuild } from "../engine/index.ts";
import { messagesOf } from "../engine/message.ts";
import type { GroupSettings } from "../engine/request.ts";
import type { Hex, OutPoint, RawTransaction, Transaction } from "../engine/sheet.ts";
import { recoverSigner } from "../engine/signatures.ts";
import type { Known } from "./answer.ts";
import type { Item } from "./items.ts";
import type { Membership } from "./members.ts";
import { nameOf, type Chain, type View } from "./path.ts";
import { paymentRequestOf } from "./requests.ts";
import { groupIn } from "./signers.ts";

/** What the engine does for the rules. Only tests that play thousands of groups hand in something else. */
export interface Engine {
  readonly choose: typeof choose;
  readonly rebuild: typeof rebuild;
  /** What every member signs for the payment with this hash, if it spends so many of the group's cells. */
  readonly messageOf: (group: GroupSettings, hash: Hex, cells: number) => Hex;
  /** The hash of the key that made a signature over a message. Null if there's no such key. */
  readonly signerOf: (message: Hex, signature: Hex) => Hex | null;
}

/**
 * What a look at a signature has shown. Forged: the member who's named didn't sign a payment with this hash. Genuine:
 * they did, and nobody knows yet whether it's the payment that the request makes. Then it's right, or it belongs to
 * another payment.
 */
export type Checked = "forged" | "genuine" | "right" | "other payment";

/** The same message that the engine works out from the whole payment: nothing else of the payment is in it. */
function messageOf(settings: GroupSettings, hash: Hex, cells: number): Hex {
  const group = groupIn(settings, cells);
  const { inputs } = group;
  const transaction: Pick<Transaction, "witnesses"> & { readonly inputs: { readonly length: number } } = {
    inputs,
    witnesses: inputs.map(() => "0x"),
  };
  return messagesOf(hash, transaction as unknown as Transaction, [group]).get(group.lockHash) as Hex;
}

export const ENGINE: Engine = { choose, rebuild, messageOf, signerOf: recoverSigner };

/** The transactions that made these cells, as far as they're here: some are payments of the group's own past. */
export function earlierFor(
  cells: readonly OutPoint[],
  transactions: Known["transactions"],
  views: readonly View[],
): Map<Hex, RawTransaction> {
  const found = cells.flatMap(({ tx_hash }) => {
    const past = views.map(({ byHash }) => byHash.get(tx_hash)).find((each) => each !== undefined);
    const transaction = past?.transaction ?? transactions.get(tx_hash);
    return transaction === undefined ? [] : [[tx_hash, transaction] as const];
  });
  return new Map(found);
}

export interface Signatures {
  /**
   * Whether the member who's named has signed a payment with this hash. It costs little, so it comes before everything
   * else: nobody can make others work with signatures that they made up. It says nothing of any request.
   */
  readonly isMembers: (item: Item<"signature">) => boolean;
  /**
   * Whether it's for exactly the payment that its request makes from its cells. Null if that can't be said yet, because
   * transactions are missing.
   */
  readonly isRight: (item: Item<"signature">, request: Item<"request">) => boolean | null;
  /** The transactions that were missing. */
  readonly wanted: ReadonlySet<Hex>;
}

export function signaturesOf(
  group: Membership,
  { transactions, checked = new Map<string, Checked>(), engine = ENGINE }: Pick<Known, "transactions" | "checked" | "engine">,
  { views }: Chain,
): Signatures {
  const { lock, config } = group.group;
  const keys = new Set(config.public_key_hashes);
  const wanted = new Set<Hex>();
  const made = new Map<string, Hex | null | "missing">();

  const isMembers = ({ id, content }: Item<"signature">): boolean => {
    const known = checked.get(id);
    if (known !== undefined) return known !== "forged";
    const { signer, signature, payment, cells } = content;
    const isGenuine =
      keys.has(signer) &&
      engine.signerOf(engine.messageOf({ lock, config }, payment, cells.length), signature) === signer;
    checked.set(id, isGenuine ? "genuine" : "forged");
    return isGenuine;
  };

  /** The hash of the payment that a request makes from these cells. Null if it makes none. */
  const paymentOf = (request: Item<"request">, { cells }: Item<"signature">["content"]): Hex | null | "missing" => {
    const [first] = cells;
    if (first === undefined) return null;
    const earlier = earlierFor(cells, transactions, views);
    const absent = cells.filter(({ tx_hash }) => !earlier.has(tx_hash));
    if (absent.length === 0) {
      const built = engine.rebuild(paymentRequestOf(request, group, first), cells, earlier);
      if (built.outcome === "built") return built.payment.transactionHash;
      if (built.reason !== "earlier.missing") return null;
    }
    // If all of them are here and one isn't what its hash says, nobody knows which.
    for (const { tx_hash } of absent.length === 0 ? cells : absent) wanted.add(tx_hash);
    return "missing";
  };

  const isRight = (item: Item<"signature">, request: Item<"request">): boolean | null => {
    if (item.content.request !== request.id || !isMembers(item)) return false;
    if (checked.get(item.id) === "genuine") {
      // Everybody who signs the same payment names the same cells.
      const name = `${request.id} ${item.content.cells.map(nameOf).join(" ")}`;
      const payment = made.get(name) ?? paymentOf(request, item.content);
      made.set(name, payment);
      if (payment === "missing") return null;
      // Neither the item nor its request can ever change, so that's how it stays.
      checked.set(item.id, payment === item.content.payment ? "right" : "other payment");
    }
    return checked.get(item.id) === "right";
  };

  return { isMembers, isRight, wanted };
}
