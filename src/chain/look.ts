// What the chain says right now: of a payment, or of cells before there's a payment for them. People act on "landed"
// and on "can never land". So for each of these both nodes have to name the same transaction in the same block. All the
// other words only make Ringi wait, and for some of them one node is enough.

import { setTimeout as sleep } from "node:timers/promises";

import { transactionHash } from "../engine/hash.ts";
import type { Hex, OutPoint, RawTransaction, Script } from "../engine/sheet.ts";
import { resultOf, type Question } from "./ask.ts";
import { pageOf, pointKey, searchFor } from "./cells.ts";
import { big, hash, hexOf, nonsense, oneOf, orNull, record, type Block } from "./form.ts";
import { SETTLED, type Both } from "./nodes.ts";
import { both, sameBlock, withTimeFor, type Options, type Talk } from "./talk.ts";
import { fetchTransactions } from "./transactions.ts";

/** What one node says. */
export type View =
  /** The payment is in this block of its chain, which goes up to `tip`. */
  | { readonly state: "landed"; readonly block: Block; readonly tip: bigint }
  /** The payment waits there to get into a block. */
  | { readonly state: "waiting" }
  /** It doesn't know the payment, and all the cells are there, spent by nobody. */
  | { readonly state: "free" }
  /** It doesn't know the payment, and another one that waits there spends one of the cells. */
  | { readonly state: "taken" }
  /** This other transaction, in this block of its chain, spent one of the cells. */
  | { readonly state: "spent"; readonly by: Hex; readonly block: Block; readonly tip: bigint }
  /** One of the cells isn't there, and it doesn't say who spent it. */
  | { readonly state: "gone" };

/** Where something happened on the chain, and how sure that is. */
export interface Place {
  readonly block: Block;
  /** How many blocks came after that one. Any block can still be undone, the less likely the deeper it is. */
  readonly depth: bigint;
  /** Whether that's deep enough to rely on. */
  readonly settled: boolean;
}

/** What follows from what both nodes say. */
export type Now =
  /** The payment has landed. */
  | ({ readonly state: "landed" } & Place)
  /** The payment is on its way: at least one node has it, and none speaks against it. */
  | { readonly state: "waiting" }
  /** Not seen: neither node knows the payment, and all its cells are there. It can be sent, now or again. */
  | { readonly state: "free" }
  /** Another payment that waits spends one of the cells. Which of the two lands is open. */
  | { readonly state: "taken" }
  /** The payment can never land: another transaction, `by`, has spent one of its cells. */
  | ({ readonly state: "spent"; readonly by: Hex } & Place)
  /** Both say that one of the cells isn't there, but not yet the same about who spent it. */
  | { readonly state: "gone" }
  /** The nodes contradict each other. */
  | { readonly state: "disagree" }
  /** Too few answers to say more. */
  | { readonly state: "no-answer" };

/** What follows, and what each node said. */
export type Look = Now & { readonly nodes: Both<View> };

const statusOf = (id: Hex): Question => ({ method: "get_transaction", params: [id, "0x1"] });
const status = record({
  tx_status: record({
    status: oneOf("pending", "proposed", "committed", "unknown", "rejected"),
    block_number: orNull(big),
    block_hash: orNull(hash),
  }),
});

/**
 * Where a node has a transaction: in a block, in its pool, or nowhere. "Rejected" is nowhere too: the node turned the
 * transaction down or dropped it a while ago, and it can still take it, even on its own (`tx-pool/src/process.rs`).
 */
export function placeOf(value: unknown): Block | "pool" | null {
  const { tx_status } = status(value);
  if (tx_status.status === "pending" || tx_status.status === "proposed") return "pool";
  if (tx_status.status !== "committed") return null;
  const { block_number, block_hash } = tx_status;
  if (block_number === null || block_hash === null) throw nonsense();
  return { number: block_number, hash: block_hash };
}

/** Asks for a transaction's block, together with the newest one. Null when the chain moved on meanwhile. */
async function placeNow(talk: Talk, id: Hex): Promise<{ place: Block | "pool" | null; tip: bigint } | null> {
  const now = await talk.askAtOnce([statusOf(id)]);
  if (now === null) return null;
  const place = placeOf(now.results[0]);
  if (place !== null && place !== "pool" && place.number > now.tip.number) throw nonsense();
  return { place, tip: now.tip.number };
}

const liveCell = (point: OutPoint, withPool: boolean): Question => ({
  method: "get_live_cell",
  params: [point, false, withPool],
});
const cellStatus = record({ status: oneOf("live", "dead", "unknown") });
const isLive = (value: unknown): boolean => cellStatus(value).status === "live";

/** One line of a node's list of transactions: that this one spent, or made, a cell with the lock. */
const listedTransaction = record({ tx_hash: hash, io_type: oneOf("input", "output") });

/**
 * The transaction that spent a cell, from the node's list of all that touched the cell's lock, the newest first. Null
 * if it isn't in there, which is so for a while: the lists follow the chain. The list alone would be a mere claim. So
 * Ringi fetches the transaction, works out its hash, and looks at what it spends.
 */
async function spenderOf(talk: Talk, cell: OutPoint): Promise<Hex | null> {
  let lock: Script | undefined;
  await fetchTransactions(talk, [cell.tx_hash], (_, { outputs }) => (lock = outputs[Number(cell.index)]?.lock));
  if (lock === undefined) return null;
  const { page: size, entries } = talk.limits;
  let after: readonly Hex[] = [];
  let by: Hex | null = null;
  for (let seen = 0; seen < entries; seen += size) {
    const params = [searchFor(lock), "desc", hexOf(size), ...after];
    const [reply] = await talk.ask([{ method: "get_transactions", params }]);
    const { objects, last_cursor } = pageOf(listedTransaction, size)(resultOf(reply));
    const spending = objects.filter(({ io_type }) => io_type === "input").map(({ tx_hash }) => tx_hash);
    await fetchTransactions(talk, [...new Set(spending)], (id, { inputs }) => {
      if (inputs.some(({ previous_output }) => pointKey(previous_output) === pointKey(cell))) by = id;
    });
    if (by !== null || objects.length < size) return by;
    after = [last_cursor];
  }
  return null;
}

/** So many cells at a time. A node may limit the questions in one request: CKB's settings file names 2,000. */
const AT_ONCE = 100;

/** What a node says, or null when something changed while it was asked. */
async function viewOnce(talk: Talk, id: Hex | null, cells: readonly OutPoint[]): Promise<View | null> {
  if (id !== null) {
    const now = await placeNow(talk, id);
    if (now === null) return null;
    if (now.place === "pool") return { state: "waiting" };
    if (now.place !== null) return { state: "landed", block: now.place, tip: now.tip };
  }
  let isTaken = false;
  for (let i = 0; i < cells.length; i += AT_ONCE) {
    const some = cells.slice(i, i + AT_ONCE);
    const questions = some.flatMap((cell) => [liveCell(cell, false), liveCell(cell, true)]);
    const replies = await talk.ask(id === null ? questions : [...questions, statusOf(id)]);
    // If the payment came in just now, it's the one that spends the cells.
    if (id !== null && placeOf(resultOf(replies.at(-1))) !== null) return null;
    for (const [nth, cell] of some.entries()) {
      const [inChain, withPool] = [replies[2 * nth], replies[2 * nth + 1]].map((reply) => isLive(resultOf(reply)));
      if (inChain !== true) return spentOrGone(talk, id, cell);
      if (withPool !== true) isTaken = true;
    }
  }
  return { state: isTaken ? "taken" : "free" };
}

async function spentOrGone(talk: Talk, id: Hex | null, cell: OutPoint): Promise<View | null> {
  const by = await spenderOf(talk, cell);
  if (by === null) return { state: "gone" };
  // The payment itself: it has landed since the first question.
  if (by === id) return null;
  const now = await placeNow(talk, by);
  if (now === null || now.place === null || now.place === "pool") return null;
  return { state: "spent", by, block: now.place, tip: now.tip };
}

/** One node's word on a payment, or on cells alone if there's no payment yet. */
export const viewOf = (talk: Talk, id: Hex | null, cells: readonly OutPoint[]): Promise<View> =>
  talk.settle(() => viewOnce(talk, id, cells));

/** The depth by the lower of the two chains: a node that lies can't make it larger. */
function placeFrom(block: Block, one: bigint, two: bigint): Place {
  const depth = (one < two ? one : two) - block.number;
  return { block, depth, settled: depth >= SETTLED };
}

export function judge([one, two]: Both<View>): Now {
  if (one.ok && two.ok) {
    if (one.state === "landed" && two.state === "landed" && sameBlock(one.block, two.block)) {
      return { state: "landed", ...placeFrom(one.block, one.tip, two.tip) };
    }
    if (one.state === "spent" && two.state === "spent" && one.by === two.by && sameBlock(one.block, two.block)) {
      return { state: "spent", by: one.by, ...placeFrom(one.block, one.tip, two.tip) };
    }
  }
  const states = [one, two].flatMap((said) => (said.ok ? [said.state] : []));
  const areAll = (...some: readonly View["state"][]) => states.every((state) => some.includes(state));
  if (states.includes("taken") && areAll("taken", "waiting", "free")) return { state: "taken" };
  if (states.includes("waiting") && areAll("waiting", "landed", "free")) return { state: "waiting" };
  if (states.length < 2) return { state: "no-answer" };
  if (areAll("free")) return { state: "free" };
  if (areAll("gone", "spent")) return { state: "gone" };
  return { state: "disagree" };
}

async function lookFor(
  id: Hex | null,
  cells: readonly OutPoint[],
  options: Options,
  signal?: AbortSignal,
): Promise<Look> {
  const nodes = await both(withTimeFor(cells.length, options), (talk) => viewOf(talk, id, cells), signal);
  return { ...judge(nodes), nodes };
}

export const cellsOf = ({ inputs }: RawTransaction): OutPoint[] => inputs.map(({ previous_output }) => previous_output);

/** What the chain says of a payment now. */
export const look = (payment: RawTransaction, options: Options = {}): Promise<Look> =>
  lookFor(transactionHash(payment), cellsOf(payment), options);

/** What it says of cells alone: whether a payment could spend them, and if not, who did. It's never "landed" here. */
export const lookAtCells = (cells: readonly OutPoint[], options: Options = {}): Promise<Look> =>
  lookFor(null, cells, options);

export interface Watching extends Options {
  /** Seconds between two looks. After a look without an answer it's more, up to 16 times as many. */
  readonly pause?: number;
  /** Ends the watch, also in the middle of a look. */
  readonly signal?: AbortSignal;
}

/**
 * Looks at a payment again and again, until it has settled: landed, or its cells spent by another one, and so deep in
 * the chain that it stays. Until then every word can still change, "landed" too.
 */
export async function* watch(payment: RawTransaction, options: Watching = {}): AsyncGenerator<Look, void, undefined> {
  const { pause = 10, signal, ...rest } = options;
  const [id, cells] = [transactionHash(payment), cellsOf(payment)];
  const isStopped = () => signal?.aborted === true;
  for (let quiet = 0; !isStopped(); ) {
    const now = await lookFor(id, cells, rest, signal);
    if (isStopped()) return;
    yield now;
    if ((now.state === "landed" || now.state === "spent") && now.settled) return;
    quiet = now.state === "no-answer" ? Math.min(quiet + 1, 4) : 0;
    await sleep(pause * 1000 * 2 ** quiet, undefined, signal === undefined ? {} : { signal }).catch(() => {});
  }
}
