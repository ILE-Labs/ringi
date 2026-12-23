// Whole transactions by their hash. A node can't make one up: Ringi works the hash out itself, so one honest node is
// enough, and nobody has to be believed.

import { transactionHash } from "../engine/hash.ts";
import type { Hex, RawTransaction } from "../engine/sheet.ts";
import { resultOf } from "./ask.ts";
import { nonsense, orNull, rawTransaction, record } from "./form.ts";
import { NodeTrouble, type Both } from "./nodes.ts";
import { both, withTimeFor, type Options, type Talk } from "./talk.ts";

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

/** So many at a time that the answer fits in the limit, as long as they're of an ordinary size. */
const AT_ONCE = 20;

/**
 * Fetches whole transactions from one node, and hands over each one whose content fits its hash. Nothing is kept here:
 * a node that lies can make up any number of transactions, each as large as an answer may be.
 */
export async function fetchTransactions(
  talk: Talk,
  hashes: readonly Hex[],
  take: (hash: Hex, transaction: RawTransaction) => void,
): Promise<void> {
  const fetch = async (some: readonly Hex[]): Promise<void> => {
    try {
      // One alone gets all the time that's left: the largest are more than a million bytes, and some lines are slow.
      const seconds = some.length === 1 ? Infinity : talk.limits.seconds;
      const replies = await talk.ask(some.map((hash) => ({ method: "get_transaction", params: [hash] })), seconds);
      for (const [i, hash] of some.entries()) {
        const { transaction } = answer(resultOf(replies[i]));
        if (transaction === null) continue;
        if (transactionHash(transaction) !== hash) throw nonsense();
        take(hash, transaction);
      }
    } catch (error) {
      // Some transactions are large: one by one they still fit, and come in time.
      const isMuch = error instanceof NodeTrouble && (error.trouble === "too-large" || error.trouble === "too-slow");
      if (!isMuch || some.length === 1) throw error;
      for (const hash of some) await fetch([hash]);
    }
  };
  for (let i = 0; i < hashes.length; i += AT_ONCE) await fetch(hashes.slice(i, i + AT_ONCE));
}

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
