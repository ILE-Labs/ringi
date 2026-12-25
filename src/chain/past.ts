// What has happened at one address, as each of the two nodes tells it: which cells are there, and every payment that
// ever spent one. The rules for requests follow these payments from cell to cell, so that nothing is paid twice.
//
// What can be proved isn't believed. A payment's content has to fit its hash, a block's time has to fit the block's
// hash, and that a payment spent money of this address has to show in an earlier transaction that it names. That a
// payment is on the chain, and in which block, is a node's word. So the two answers stay apart, and whoever uses them
// compares them.

import type { NodeCells } from "../engine/cells.ts";
import { headerHash, transactionHash } from "../engine/hash.ts";
import type { Header, Hex, OutPoint, RawTransaction, Script } from "../engine/sheet.ts";
import { resultOf, type Question } from "./ask.ts";
import { LIST_TIP, pageOf, pointKey, readCells, sameScript, searchFor } from "./cells.ts";
import {
  big,
  changed,
  hash,
  hexOf,
  listOf,
  listTip,
  nonsense,
  oneOf,
  orNull,
  rawTransaction,
  record,
  small,
  uint,
  type Block,
  type Form,
} from "./form.ts";
import { placeOf } from "./look.ts";
import { FIRST_BLOCK, NodeTrouble, SETTLED, type Both, type Trouble } from "./nodes.ts";
import { both, hashAt, sameBlock, type Errand, type Options, type Talk } from "./talk.ts";
import { fetching } from "./transactions.ts";

/** A block, and the time that its header names, in milliseconds since 1970. */
export interface DatedBlock extends Block {
  readonly time: number;
}

/** A payment that spent money of the address. */
export interface Past {
  readonly hash: Hex;
  /** Without the witnesses: the hash doesn't cover those, so a node could have changed them. */
  readonly transaction: RawTransaction;
  readonly block: DatedBlock;
  /** Its place in the block. */
  readonly place: number;
}

/** What one node says of an address, all from one moment. */
export interface History extends NodeCells {
  /**
   * The names of all cells at the address that were made and haven't been spent, also those with a type or data, oldest
   * first. They're worked out from the list of transactions. A node can be set to leave out of its list of cells what a
   * waiting payment spends (`index_tx_pool` in `resource/ckb.toml`): such a cell is missing in `cells`, but not here.
   */
  readonly there: readonly OutPoint[];
  /** Every transaction that ever spent a cell of the address, oldest first. */
  readonly past: readonly Past[];
}

/** A line of a node's list: a transaction, and which of its inputs and outputs are cells with the lock. */
interface Line {
  readonly hash: Hex;
  readonly block: bigint;
  readonly place: number;
  readonly spends: readonly number[];
  readonly makes: readonly number[];
}
const [anything, side] = [(value: unknown) => value, oneOf("input", "output")];
const mark: Form<{ readonly side: "input" | "output"; readonly position: number }> = (value) => {
  const [first, second] = listOf(anything, 2)(value);
  return { side: side(first), position: small(second) };
};
const listedLine = record({ tx_hash: hash, block_number: big, tx_index: small, cells: listOf(mark) });
/** So many of the address's cells, on average, may a transaction touch. An ordinary payment touches two or three. */
const CELLS_EACH = 10;

/** What hashes have proved. It stays true whatever a node says next, so it's kept, also when a look breaks off. */
class Facts {
  readonly payments = new Map<Hex, { readonly transaction: RawTransaction; readonly size: number }>();
  /** Which outputs of a transaction have the lock. */
  readonly made = new Map<Hex, readonly number[]>();
  /** By their number: of two blocks with the same one, only one is in the chain. */
  readonly blocks = new Map<bigint, DatedBlock>();

  /** Only what these lines name: a node that lies can't fill the memory with ever new payments and blocks. */
  among(lines: readonly Line[]): Facts {
    const facts = new Facts();
    for (const { hash: id, block: number } of lines) {
      const [payment, made, block] = [this.payments.get(id), this.made.get(id), this.blocks.get(number)];
      if (payment !== undefined) facts.payments.set(id, payment);
      if (made !== undefined) facts.made.set(id, made);
      if (block !== undefined) facts.blocks.set(number, block);
    }
    return facts;
  }

  /** About how many bytes the payments take. */
  get size(): number {
    return [...this.payments.values()].reduce((sum, { size }) => sum + size, 0);
  }
}

/** The last whole answer of a node, and what it takes to build the next one on it. */
interface Last {
  readonly history: History;
  readonly lines: readonly Line[];
  /**
   * Blocks to go on from: as long as one is still in the chain, nothing up to it can have changed. The first is the
   * newest that the answer took into account, the second lies so deep that it stays.
   */
  readonly bases: readonly Block[];
  /** How many looks in a row have built on an earlier one. */
  readonly looks: number;
}
const NONE = Object.freeze([]);
const NOTHING: Last = {
  history: { tip: 0n, cells: NONE, there: NONE, past: NONE },
  ...{ lines: NONE, bases: NONE, looks: -1 },
};
/** The trouble that a wrong earlier answer can make for a right one: money that it hid, or lines that it made up. */
const AT_ODDS: readonly Trouble[] = ["nonsense", "too-large"];
/** Every chain has this one, and whatever happened came after it. */
const BEFORE_ALL: Block = { number: -1n, hash: FIRST_BLOCK };

interface Memory {
  facts: Facts;
  last: Last;
}
/** What Ringi remembers for each answer that it gave: the address, and by node. The answers themselves stay plain. */
const MEMORIES = new WeakMap<Both<History>, { readonly lock: Script; readonly nodes: ReadonlyMap<string, Memory> }>();

/**
 * Adds to the lines what has happened at the lock since this block, and gives the newest block that they take into
 * account. Null when the node's chain doesn't have the block, or its list doesn't go that far.
 */
async function addLines(talk: Talk, lock: Script, base: Block, lines: Line[]): Promise<Block | null> {
  const { page: size, entries } = talk.limits;
  const range = { block_range: [hexOf(base.number + 1n), hexOf(2n ** 64n - 1n)] };
  // By transaction: then a page never ends in the middle of one (`util/indexer/src/service.rs`).
  const search = { ...searchFor(lock, range), group_by_transaction: true };
  const known = lines.length;
  let after: readonly Hex[] = [];
  let tip: Block | null = null;
  for (;;) {
    const from: Block = tip ?? base;
    const page: Question = { method: "get_transactions", params: [search, "asc", hexOf(size), ...after] };
    const replies = await talk.ask([LIST_TIP, page, hashAt(from.number < 0n ? 0n : from.number), LIST_TIP]);
    const [listed, some, still, then] = replies.map(resultOf);
    const newest = listTip(listed);
    if (still !== from.hash || newest.number < from.number) {
      if (tip === null) return null;
      throw changed();
    }
    tip ??= newest;
    const { objects, last_cursor } = pageOf(listedLine, size)(some);
    for (const { tx_hash, block_number: block, tx_index: place, cells } of objects) {
      if (block > tip.number) throw changed();
      const before = lines.at(-1);
      const isLater = before === undefined || block > before.block || (block === before.block && place > before.place);
      if (block <= base.number || !isLater) throw nonsense();
      const positions = (which: "input" | "output") =>
        cells.flatMap(({ side, position }) => (side === which ? [position] : [])).sort((a, b) => a - b);
      lines.push({ hash: tx_hash, block, place, spends: positions("input"), makes: positions("output") });
    }
    const touched = lines.reduce((sum, { spends, makes }) => sum + spends.length + makes.length, 0);
    if (touched > CELLS_EACH * entries) throw new NodeTrouble("too-large");
    if (objects.length < size) {
      // When nothing is new, nothing more is asked. So the list must have been the same before the page and after it.
      if (lines.length === known && !sameBlock(tip, listTip(then))) throw changed();
      return tip;
    }
    if (lines.length >= entries) throw new NodeTrouble("too-large");
    after = [last_cursor];
  }
}

const withLock = ({ outputs }: RawTransaction, lock: Script): number[] =>
  outputs.flatMap((output, position) => (sameScript(output.lock, lock) ? [position] : []));

const placed = record({ transaction: orNull(rawTransaction), tx_status: record({ tx_index: orNull(small) }) });

/**
 * The hash of each payment's block, from the node's chain: its list doesn't name one. The payments that Ringi doesn't
 * have yet come with it, whole.
 */
async function blocksOf(
  talk: Talk,
  payments: readonly Line[],
  facts: Facts,
  lock: Script,
  tip: Block,
): Promise<ReadonlyMap<Hex, Hex>> {
  const blocks = new Map<Hex, Hex>();
  let size = facts.size;
  const errands = payments.map(({ hash: id, block, place }): Errand => {
    const isKnown = facts.payments.has(id);
    const take = (result: unknown) => {
      const { transaction, tx_status } = placed(result);
      const where = placeOf(result);
      // The list and the chain are two databases. For a moment, one can be ahead of the other.
      if (where === null || where === "pool" || where.number !== block || tx_status.tx_index !== place) throw changed();
      blocks.set(id, where.hash);
      if (isKnown) return;
      if (transaction === null || transactionHash(transaction) !== id) throw nonsense();
      const bytes = JSON.stringify(transaction).length;
      size += bytes;
      if (size > talk.limits.kept) throw new NodeTrouble("too-large");
      facts.payments.set(id, { transaction, size: bytes });
      facts.made.set(id, withLock(transaction, lock));
    };
    return { question: { method: "get_transaction", params: [id, isKnown ? "0x1" : "0x2"] }, take };
  });
  await talk.run(errands, tip);
  return blocks;
}

const blockHeader = record<Header>({
  version: uint(32),
  compact_target: uint(32),
  timestamp: uint(64),
  number: uint(64),
  epoch: uint(64),
  parent_hash: hash,
  transactions_root: hash,
  proposals_hash: hash,
  extra_hash: hash,
  dao: hash,
  nonce: uint(128),
});
/** The last moment that JavaScript has a date for. */
const LAST_TIME = 8.64e15;

/** A block by its own header. Its hash is worked out here, so a node can't give a block another number or another time. */
export function datedBlockIn(value: unknown): DatedBlock {
  const header = blockHeader(value);
  const time = Number(header.timestamp);
  if (time > LAST_TIME) throw nonsense();
  return Object.freeze({ number: big(header.number), hash: headerHash(header), time });
}

const datedBlock = (id: Hex, number: bigint, take: (block: DatedBlock) => void): Errand => ({
  question: { method: "get_header", params: [id] },
  take: (result) => {
    // A node only gives headers of blocks that are in its chain.
    if (result === null) throw changed();
    const block = datedBlockIn(result);
    if (block.hash !== id || block.number !== number) throw nonsense();
    take(block);
  },
});

/**
 * Fetches what's still missing to prove these payments: their blocks' headers, and for each a transaction it spent. The
 * newest block counts here too: when others have taken its place, an honest node may have lost what it's asked for.
 */
async function fetchProofs(
  talk: Talk,
  payments: readonly Line[],
  blocks: ReadonlyMap<Hex, Hex>,
  facts: Facts,
  lock: Script,
  tip: Block,
): Promise<void> {
  const [headers, makers] = [new Map<Hex, bigint>(), new Set<Hex>()];
  for (const { hash: id, block: number, spends } of payments) {
    const block = blocks.get(id);
    if (block !== undefined && facts.blocks.get(number)?.hash !== block) headers.set(block, number);
    const inputs = facts.payments.get(id)?.transaction.inputs ?? [];
    const from = spends.flatMap((position) => inputs[position]?.previous_output.tx_hash ?? []);
    if (from[0] !== undefined && !from.some((maker) => facts.made.has(maker) || makers.has(maker))) makers.add(from[0]);
  }
  const errands = [
    ...[...headers].map(([id, number]) => datedBlock(id, number, (block) => facts.blocks.set(number, block))),
    ...[...makers].map((id) => fetching(id, (transaction) => facts.made.set(id, withLock(transaction, lock)))),
  ];
  await talk.run(errands, tip);
}

const isSame = (some: readonly number[], others: readonly number[]): boolean => some.join() === others.join();

/**
 * Plays the list from its beginning, and gives the cells that are there at its end, oldest first. What a payment spends
 * must be there at that moment, and what it leaves at the address must be what its content says. So a line that's
 * missing, made up, or in the wrong place doesn't fit.
 */
function playThrough(lines: readonly Line[], facts: Facts): ReadonlyMap<string, OutPoint> {
  const there = new Map<string, OutPoint>();
  const seen = new Set<Hex>();
  for (const { hash: id, spends, makes } of lines) {
    if (seen.has(id)) throw nonsense();
    seen.add(id);
    if (!isSame(facts.made.get(id) ?? makes, makes)) throw nonsense();
    if (spends.length > 0) {
      const inputs = (facts.payments.get(id)?.transaction.inputs ?? []).map(({ previous_output }) => previous_output);
      const spent = inputs.flatMap((point, position) => (there.delete(pointKey(point)) ? [position] : []));
      // At least one of them is proved to have been this address's money.
      const isProved = ({ tx_hash, index }: OutPoint) => facts.made.get(tx_hash)?.includes(Number(index)) === true;
      if (!isSame(spent, spends) || !inputs.some(isProved)) throw nonsense();
    }
    for (const position of makes) {
      const point = Object.freeze({ tx_hash: id, index: hexOf(position) });
      there.set(pointKey(point), point);
    }
  }
  return there;
}

/** Looks once, and builds on the last answer as far as the node's chain is still the same. */
async function lookOnce(talk: Talk, lock: Script, memory: Memory): Promise<History> {
  // From time to time everything is asked again: a wrong answer, from a node that lied or was broken for a moment,
  // must not stay for ever.
  const last = memory.last.looks < talk.limits.looks ? memory.last : NOTHING;
  for (const base of [...last.bases, BEFORE_ALL]) {
    const lines = last.lines.filter(({ block }) => block <= base.number);
    const kept = lines.length;
    const tip = await addLines(talk, lock, base, lines);
    if (tip === null) continue;
    const looks = last.looks + 1;
    if (lines.length === kept && kept === last.lines.length) {
      const { cells: listed, there } = last.history;
      // Nothing has come or gone. But a cell that's there and wasn't listed may be listed by now: the payment that waited
      // for it was dropped, or the node was wrong.
      const cells = listed.length === there.length ? listed : await readCells(talk, lock, tip);
      const names = new Set(there.map(pointKey));
      if (!cells.every(({ out_point }) => names.has(pointKey(out_point)))) throw nonsense();
      const history = Object.freeze({ ...last.history, cells, tip: tip.number });
      memory.last = { ...last, history, bases: [tip, ...last.bases.slice(1)], looks };
      return history;
    }
    const cells = await readCells(talk, lock, tip);
    const facts = memory.facts.among([...memory.last.lines, ...lines]);
    memory.facts = facts;
    const payments = lines.slice(kept).filter(({ spends }) => spends.length > 0);
    const blocks = await blocksOf(talk, payments, facts, lock, tip);
    await fetchProofs(talk, payments, blocks, facts, lock, tip);
    const there = playThrough(lines, facts);
    if (!cells.every(({ out_point }) => there.has(pointKey(out_point)))) throw nonsense();
    const past = [
      ...last.history.past.filter(({ block }) => block.number <= base.number),
      ...payments.map(({ hash: id, block: number, place }): Past => {
        const [payment, block] = [facts.payments.get(id), facts.blocks.get(number)];
        // Payments of the same height are in the same block.
        if (payment === undefined || block === undefined || block.hash !== blocks.get(id)) throw nonsense();
        return Object.freeze({ hash: id, transaction: payment.transaction, block, place });
      }),
    ];
    const history = Object.freeze({
      tip: tip.number,
      cells,
      there: Object.freeze([...there.values()]),
      past: Object.freeze(past),
    });
    const settled = past.findLast(({ block }) => tip.number - block.number >= SETTLED);
    memory.last = { history, lines, bases: settled === undefined ? [tip] : [tip, settled.block], looks };
    return history;
  }
  throw nonsense();
}

/**
 * What has happened at an address, as each of the two nodes tells it. With the last answer for the same address, only
 * what's new is asked for, usually with one small request. The answer itself has to be handed in, not a copy: what
 * Ringi remembers with it isn't in it. One with trouble in it counts too: the next look goes on where that one ended.
 */
export async function historyAt(
  lock: Script,
  earlier?: Both<History>,
  options: Options = {},
): Promise<Both<History>> {
  const before = earlier === undefined ? undefined : MEMORIES.get(earlier);
  const known = before !== undefined && sameScript(before.lock, lock) ? before.nodes : new Map<string, Memory>();
  const nodes = new Map<string, Memory>();
  const said = await both(options, (talk) => {
    const memory: Memory = { ...(known.get(talk.node) ?? { facts: new Facts(), last: NOTHING }) };
    nodes.set(talk.node, memory);
    return talk.settle(() => lookOnce(talk, lock, memory));
  });
  for (const each of said) {
    // What doesn't fit may be the fault of the earlier answer: the next look builds on none, and only the proofs stay.
    const memory = nodes.get(each.node);
    if (memory !== undefined && !each.ok && AT_ODDS.includes(each.trouble)) memory.last = NOTHING;
  }
  MEMORIES.set(said, { lock, nodes });
  return said;
}
