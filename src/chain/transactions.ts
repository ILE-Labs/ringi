// Whole transactions by their hash. A node can't make one up: Ringi works the hash out itself, so one honest node is
// enough, and nobody has to be believed.

import { transactionHash } from "../engine/hash.ts";
import type { Hex, RawTransaction } from "../engine/sheet.ts";
import { ask, both, resultOf } from "./ask.ts";
import type { Options } from "./cells.ts";
import { nonsense, orNull, rawTransaction, record } from "./form.ts";
import { LIMITS, NODES, NodeTrouble, type Both, type Limits } from "./nodes.ts";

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

/** Asks one node for transactions, until it has said all that it knows, or both together have found them all. */
async function fetchFrom(
  node: string,
  hashes: readonly Hex[],
  limits: Limits,
  found: Map<Hex, RawTransaction>,
  all: AbortController,
): Promise<object> {
  const until = performance.now() + limits.secondsInAll * 1000;
  const fetch = async (some: readonly Hex[]): Promise<void> => {
    const seconds = Math.max(0, Math.min(limits.seconds, (until - performance.now()) / 1000));
    const questions = some.map((hash) => ({ method: "get_transaction", params: [hash] }));
    try {
      const replies = await ask(node, questions, { seconds, bytes: limits.bytes }, all.signal);
      for (const [i, hash] of some.entries()) {
        const { transaction } = answer(resultOf(replies[i]));
        if (transaction === null) continue;
        if (transactionHash(transaction) !== hash) throw nonsense();
        found.set(hash, transaction);
      }
    } catch (error) {
      if (all.signal.aborted) return;
      // Some transactions are large: one by one they still fit.
      if (!(error instanceof NodeTrouble && error.trouble === "too-large" && some.length > 1)) throw error;
      for (const hash of some) await fetch([hash]);
    }
  };
  for (let i = 0; i < hashes.length; i += AT_ONCE) await fetch(hashes.slice(i, i + AT_ONCE));
  if (found.size === hashes.length) all.abort();
  return {};
}

/** Fetches whole transactions. As soon as all are there, nobody waits for the slower node. */
export async function transactionsOf(
  hashes: readonly Hex[],
  { nodes = NODES, limits = LIMITS }: Options = {},
): Promise<Found> {
  const wanted = [...new Set(hashes)];
  const transactions = new Map<Hex, RawTransaction>();
  const all = new AbortController();
  const said = await both(nodes, (node) => fetchFrom(node, wanted, limits, transactions, all));
  return { transactions, missing: wanted.filter((hash) => !transactions.has(hash)), nodes: said };
}
