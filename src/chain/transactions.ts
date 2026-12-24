// Whole transactions by their hash. A node can't make one up: Ringi works the hash out itself, so one honest node is
// enough, and nobody has to be believed. Only the witnesses aren't covered: whoever needs them has to check them.

import { transactionHash } from "../engine/hash.ts";
import type { Hex, RawTransaction } from "../engine/sheet.ts";
import { resultOf } from "./ask.ts";
import { nonsense, orNull, rawTransaction, record } from "./form.ts";
import type { Both } from "./nodes.ts";
import { both, withTimeFor, type Errand, type Options, type Talk } from "./talk.ts";

export interface Found {
  /**
   * The transactions that were found, under their own hashes. Without the witnesses: the hash doesn't cover those, so
   * a node could have changed them.
   */
  readonly transactions: ReadonlyMap<Hex, RawTransaction>;
  readonly missing: readonly Hex[];
  /** Whether each node answered, or its trouble. */
  readonly nodes: Both<object>;
}

const answer = record({ transaction: orNull(rawTransaction) });

/** Fetches a whole transaction, and hands it over if its content fits its hash. */
export const fetching = (hash: Hex, take: (transaction: RawTransaction) => void): Errand => ({
  question: { method: "get_transaction", params: [hash] },
  take: (result) => {
    const { transaction } = answer(result);
    if (transaction === null) return;
    if (transactionHash(transaction) !== hash) throw nonsense();
    take(transaction);
  },
});

/**
 * Fetches whole transactions from one node. Nothing is kept here: a node that lies can make up any number of
 * transactions, each as large as an answer may be.
 */
export const fetchTransactions = (
  talk: Talk,
  hashes: readonly Hex[],
  take: (hash: Hex, transaction: RawTransaction) => void,
): Promise<void> => talk.run(hashes.map((hash) => fetching(hash, (transaction) => take(hash, transaction))));

/** Fetches whole transactions. As soon as all are there, nobody waits for the slower node. */
export async function transactionsOf(hashes: readonly Hex[], options: Options = {}): Promise<Found> {
  const wanted = [...new Set(hashes)];
  const transactions = new Map<Hex, RawTransaction>();
  const all = new AbortController();
  const work = async (talk: Talk): Promise<object> => {
    try {
      await fetchTransactions(talk, wanted, (hash, transaction) => transactions.set(hash, transaction));
    } catch (error) {
      // It isn't this node's fault that Ringi hung up.
      if (!all.signal.aborted) throw error;
    }
    if (transactions.size === wanted.length) all.abort();
    return {};
  };
  const nodes = await both(withTimeFor(wanted.length, options), work, all.signal);
  return { transactions, missing: wanted.filter((hash) => !transactions.has(hash)), nodes };
}

const copy = record({
  transaction: (value: unknown): unknown => {
    if (value !== null && (typeof value !== "object" || Array.isArray(value))) throw nonsense();
    return value;
  },
});

/**
 * One payment as each node has it, waiting or in a block, with its witnesses. Null when the node doesn't know it.
 *
 * It has no type on purpose: nothing in it is checked here, not even that it's this payment. When the last signer's
 * wallet sends the payment by itself, their signature is nowhere else. `readFromChain` (`src/neuron/chain.ts`) takes it
 * from here: it walks along Ringi's own copy of the payment, and checks each signature.
 */
export const signedCopies = (hash: Hex, options: Options = {}): Promise<Both<{ readonly transaction: unknown }>> =>
  both(options, async (talk) => {
    const [reply] = await talk.ask([{ method: "get_transaction", params: [hash] }]);
    return { transaction: copy(resultOf(reply)).transaction };
  });
