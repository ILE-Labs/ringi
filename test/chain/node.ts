// A node of CKB for the tests, on this computer: a chain, the payments that wait, its lists, and the answers that
// `src/chain` asks for. When it's honest it answers as CKB v0.210.0 does: `answers.json` holds that program's own
// answers, and `chain-node.test.ts` plays them against this one. Every lie in the tests starts from an honest answer.

import type { Socket } from "node:net";

import { headerHash, transactionHash } from "../../src/engine/hash.ts";
import { HASH_TYPES, Writer, writeTransaction } from "../../src/engine/molecule.ts";
import type { CellOutput, Header, Hex, OutPoint, Script, Transaction } from "../../src/engine/sheet.ts";
import { FIRST_BLOCK } from "../../src/chain/nodes.ts";
import { say, stand, type Call, type Stand } from "./servers.ts";

type Json = any;
export type Answer = { readonly result: Json } | { readonly error: { readonly code: number; readonly message: string } };

interface Block {
  readonly hash: Hex;
  readonly header: Header;
  /** Without the first one, the miner's own, which every block has. */
  readonly txs: readonly Transaction[];
}
interface Made {
  readonly output: CellOutput;
  readonly data: Hex;
  readonly at: readonly [block: number, place: number, index: number];
}
interface Seen {
  readonly tx: Transaction;
  readonly block: number;
  readonly place: number;
}

interface History {
  readonly made: ReadonlyMap<string, Made>;
  readonly spent: ReadonlyMap<string, Hex>;
  readonly seen: ReadonlyMap<Hex, Seen>;
}
/** By a chain's newest block: what's below a block never changes. */
const HISTORIES = new WeakMap<Block, History>();

export const hex = (n: number | bigint): Hex => `0x${n.toString(16)}`;
const wide = (n: number, digits: number) => n.toString(16).padStart(digits, "0");
const key = ({ tx_hash, index }: OutPoint) => `${tx_hash}:${Number(index)}`;
const sameScript = (a: Script, b: Script) =>
  a.code_hash === b.code_hash && a.hash_type === b.hash_type && a.args === b.args;

/** An out point as CKB prints it: the hash, then the index in 4 bytes, the smallest first. */
const printed = ({ tx_hash, index }: OutPoint) =>
  `OutPoint(${tx_hash}${wide(Number(index), 8).match(/../g)!.reverse().join("")})`;

const ids = new WeakMap<Transaction, Hex>();
/** A transaction's hash, worked out once: the mock looks for it in every answer. */
export const idOf = (tx: Transaction): Hex => {
  const id = ids.get(tx) ?? transactionHash(tx);
  ids.set(tx, id);
  return id;
};

/** What a node counts as a transaction's size: its bytes in a block, with the 4 that say where it starts. */
const sizeOf = (tx: Transaction) => {
  const to = new Writer();
  writeTransaction(to, tx);
  return to.written.length + 4;
};

const NONE: Hex = `0x${"00".repeat(32)}`;
/** A block's header with a real one's form. Of what's in it, the tests need the number, the time and the hash. */
const headerOf = (number: number, parent_hash: Hex, nonce: number, late = 0): Header => ({
  ...{ version: "0x0", compact_target: "0x1d0992bd", epoch: "0x708044a003857" },
  ...{ number: hex(number), parent_hash, nonce: hex(nonce), timestamp: hex(FIRST_TIME + late + 8000 * number + (nonce % 1000)) },
  ...{ transactions_root: NONE, proposals_hash: NONE, extra_hash: NONE, dao: NONE },
});
/** 1 December 2026, in milliseconds. */
const FIRST_TIME = Date.UTC(2026, 11, 1);
const FIRST: Block = { hash: FIRST_BLOCK, header: headerOf(0, NONE, 0), txs: [] };

let blocksMade = 0;
/** No two blocks are the same, also when they have the same number and nothing in them. */
const newBlock = (below: Block, txs: readonly Transaction[], late: number): Block => {
  const header = headerOf(Number(below.header.number) + 1, below.hash, ++blocksMade, late);
  return { hash: headerHash(header), header, txs };
};

/**
 * A page of the list of transactions, by transaction instead of one line for each cell. The page ends where another
 * transaction would begin, and the cursor is the last line's (`util/indexer/src/service.rs`, from line 465).
 */
export function grouped(lines: readonly Listed[], limit: number): Json {
  const objects: Json[] = [];
  let last_cursor = "0x";
  for (const { cursor, object } of lines) {
    const { io_index, io_type, ...transaction } = object;
    if (objects.at(-1)?.tx_hash !== transaction.tx_hash) {
      if (objects.length === limit) break;
      objects.push({ ...transaction, cells: [] });
    }
    objects.at(-1).cells.push([io_type, io_index]);
    last_cursor = cursor;
  }
  return { last_cursor, objects };
}
export interface Listed {
  readonly cursor: string;
  readonly object: Json;
}

/** One history, and the payments that wait to get into it. Nodes that agree share one. */
export class Chain {
  blocks: Block[] = [FIRST];
  /** The payments that wait, with the blocks that came since: proposed in the first, they land in the third. */
  pool = new Map<Hex, { readonly tx: Transaction; age: number }>();
  /** Why the node turned a payment down, or dropped it. */
  refused = new Map<Hex, string>();
  /** Payments that had to give way to another one. The node keeps them, and tries again when their money is free. */
  aside = new Map<Hex, Transaction>();
  /** So much later than usual the next blocks are dated, in milliseconds: then days go by without thousands of blocks. */
  late = 0;
  /** Whether a payment with a higher fee takes the place of a waiting one. */
  replaces = true;
  /** What the locks and rules say of a payment, for the tests that need a "no". */
  verify: (tx: Transaction) => { code: number; message: string } | null = () => null;

  get height(): number {
    return this.blocks.length - 1;
  }

  /** The same history so far, for another node. */
  copy(): Chain {
    const other = new Chain();
    other.blocks = [...this.blocks];
    other.late = this.late;
    other.pool = new Map([...this.pool].map(([hash, entry]) => [hash, { ...entry }]));
    return other;
  }

  mine(blocks = 1): this {
    for (let i = 0; i < blocks; i++) {
      const landed: Transaction[] = [];
      for (const [hash, entry] of [...this.pool]) {
        // Blocks may have been undone since it was sent. Then it waits until what it spends is there again.
        if (++entry.age < 3 || !this.#hasMoney(entry.tx, landed)) continue;
        landed.push(entry.tx);
        this.pool.delete(hash);
      }
      this.blocks.push(newBlock(this.blocks.at(-1)!, landed, this.late));
    }
    return this;
  }

  /** Whether everything that it spends is there, or is made by one of those before it in the same block. */
  #hasMoney(tx: Transaction, before: readonly Transaction[]): boolean {
    const { made, spent } = this.cells();
    return tx.inputs.every(({ previous_output: from }) => {
      if (before.some((other) => other.inputs.some((input) => key(input.previous_output) === key(from)))) return false;
      return (made.has(key(from)) && !spent.has(key(from))) || before.some((other) => idOf(other) === from.tx_hash);
    });
  }

  /** A block with these payments in it. What waits and spends the same money is dropped. */
  land(...txs: Transaction[]): this {
    this.blocks.push(newBlock(this.blocks.at(-1)!, txs, this.late));
    for (const tx of txs) this.pool.delete(idOf(tx));
    const spent = new Set(txs.flatMap((tx) => tx.inputs.map((input) => key(input.previous_output))));
    for (const [hash, { tx }] of [...this.pool]) {
      const gone = tx.inputs.find((input) => spent.has(key(input.previous_output)));
      if (gone === undefined) continue;
      this.pool.delete(hash);
      this.#refuse(hash, "Resolve", `Resolve failed Dead(${printed(gone.previous_output)})`);
    }
    return this;
  }

  /** Other blocks take the place of those above one height. What had landed there waits again, if it still can. */
  undo(above: number, blocks: readonly (readonly Transaction[])[]): this {
    const undone = this.blocks.splice(above + 1).flatMap(({ txs }) => txs);
    for (const txs of blocks) this.land(...txs);
    const landed = new Set(this.blocks.flatMap(({ txs }) => txs.map(idOf)));
    for (const tx of undone) {
      const hash = idOf(tx);
      const { made, spent } = this.cells();
      const can = tx.inputs.every(({ previous_output: from }) => made.has(key(from)) && !spent.has(key(from)));
      if (can && !landed.has(hash)) this.pool.set(hash, { tx, age: 0 });
    }
    return this;
  }

  /** Every cell that the blocks up to a height made, and who spent it. */
  cells(height = this.height): History {
    const newest = this.blocks[height]!;
    const known = HISTORIES.get(newest);
    if (known !== undefined) return known;
    const made = new Map<string, Made>();
    const spent = new Map<string, Hex>();
    const seen = new Map<Hex, Seen>();
    this.blocks.slice(0, height + 1).forEach(({ txs }, block) =>
      txs.forEach((tx, i) => {
        const [hash, place] = [idOf(tx), i + 1];
        seen.set(hash, { tx, block, place });
        for (const input of tx.inputs) spent.set(key(input.previous_output), hash);
        tx.outputs.forEach((output, index) =>
          made.set(key({ tx_hash: hash, index: hex(index) }), { output, data: tx.outputs_data[index]!, at: [block, place, index] }),
        );
      }),
    );
    const history = { made, spent, seen };
    HISTORIES.set(newest, history);
    return history;
  }

  send(tx: Transaction): Answer {
    const hash = idOf(tx);
    if (this.pool.has(hash)) {
      return no(-1107, `PoolRejectedDuplicatedTransaction: Transaction(Byte32(${hash})) already exists in transaction_pool`);
    }
    const { made, spent } = this.cells();
    const waiting = [...this.pool.values()].map((entry) => entry.tx);
    const from = tx.inputs.map(({ previous_output: point }) => {
      const cell = spent.has(key(point)) ? undefined : made.get(key(point))?.output;
      return cell ?? waiting.find((other) => idOf(other) === point.tx_hash)?.outputs[Number(point.index)];
    });
    const unknown = from.indexOf(undefined);
    if (unknown >= 0) return this.#unresolved(hash, "Unknown", tx.inputs[unknown]!.previous_output);

    const sum = (outputs: readonly (CellOutput | undefined)[]) =>
      outputs.reduce((total, output) => total + BigInt(output?.capacity ?? 0), 0n);
    const feeOf = (other: Transaction, inputs = other.inputs.map((i) => made.get(key(i.previous_output))?.output)) =>
      sum(inputs) - sum(other.outputs);
    const [fee, size] = [feeOf(tx, from), BigInt(sizeOf(tx))];
    if (fee < size) {
      const why = `The min fee rate is 1000 shannons/KW, requiring a transaction fee of at least ${size} shannons, but the fee provided is only ${fee}`;
      this.#refuse(hash, "LowFeeRate", why);
      return no(-1104, `PoolRejectedTransactionByMinFeeRate: ${why}`);
    }
    const wrong = this.verify(tx);
    if (wrong !== null) {
      this.#refuse(hash, "Verification", wrong.message.replace(/^[^:]*: /, ""));
      return no(wrong.code, wrong.message);
    }

    const mine = new Set(tx.inputs.map((input) => key(input.previous_output)));
    const rivals = waiting.filter((other) => other.inputs.some((input) => mine.has(key(input.previous_output))));
    if (rivals.length > 0) {
      if (!this.replaces) {
        const taken = tx.inputs.find(({ previous_output: point }) =>
          rivals.some((rival) => rival.inputs.some((input) => key(input.previous_output) === key(point))),
        )!;
        this.aside.set(hash, tx);
        return this.#unresolved(hash, "Dead", taken.previous_output);
      }
      const least = rivals.reduce((total, rival) => total + feeOf(rival), 0n) + (size * 1500n) / 1000n;
      if (fee < least) {
        const why = `Tx's current fee is ${fee}, expect it to >= ${least} to replace old txs`;
        this.#refuse(hash, "RBFRejected", `RBF rejected: ${why}`);
        this.aside.set(hash, tx);
        return no(-1111, `PoolRejectedRBF: RBF rejected: ${why}`);
      }
      for (const rival of rivals) {
        this.pool.delete(idOf(rival));
        this.#refuse(idOf(rival), "RBFRejected", `RBF rejected: replaced by tx Byte32(${hash})`);
      }
    }
    const free = new Set(rivals.flatMap((rival) => rival.inputs.map((input) => key(input.previous_output))));
    for (const taken of mine) free.delete(taken);
    this.pool.set(hash, { tx, age: 0 });
    this.refused.delete(hash);
    this.aside.delete(hash);
    for (const [other, kept] of [...this.aside]) {
      if (kept.inputs.some((input) => free.has(key(input.previous_output)))) {
        this.aside.delete(other);
        this.send(kept);
      }
    }
    for (const rival of rivals) this.aside.set(idOf(rival), rival);
    return { result: hash };
  }

  #unresolved(hash: Hex, how: "Unknown" | "Dead", point: OutPoint): Answer {
    const why = `Resolve failed ${how}(${printed(point)})`;
    this.#refuse(hash, "Resolve", why);
    return no(-301, `TransactionFailedToResolve: ${why}`);
  }

  #refuse(hash: Hex, type: string, description: string): void {
    this.refused.set(hash, JSON.stringify({ type, description }));
  }
}

const no = (code: number, message: string): Answer => ({ error: { code, message } });

/** What one node sees of a chain. */
export class Eyes {
  chain: Chain;
  /** Blocks that this node hasn't seen yet. */
  behind = 0;
  /** Blocks that it has seen, and its lists haven't. */
  listBehind = 0;
  /** Whether its list of cells leaves out what a waiting payment spends (`index_tx_pool` in `resource/ckb.toml`). */
  hidesWaiting = false;

  constructor(chain: Chain) {
    this.chain = chain;
  }

  answer({ method, params }: { readonly method: string; readonly params: readonly Json[] }): Answer {
    const { chain } = this;
    const height = Math.max(0, chain.height - this.behind);
    const listed = Math.max(0, height - this.listBehind);
    switch (method) {
      case "get_block_hash":
        return { result: Number(params[0]) > height ? null : chain.blocks[Number(params[0])]!.hash };
      case "get_tip_header":
        return { result: this.#header(height) };
      case "get_header": {
        const at = chain.blocks.findIndex(({ hash }) => hash === params[0]);
        return { result: at < 0 || at > height ? null : this.#header(at) };
      }
      case "get_indexer_tip":
        return { result: { block_number: hex(listed), block_hash: chain.blocks[listed]!.hash } };
      case "get_transaction":
        return { result: this.#transaction(params[0], params[1] !== "0x1", height) };
      case "get_live_cell":
        return { result: this.#cell(params[0], params[2] === true, height) };
      case "get_cells":
      case "get_transactions":
        if (Number(params[2]) === 0) return no(-1200, "Indexer: Invalid params limit should be greater than 0");
        return { result: this.#page(method, params, listed) };
      case "send_transaction":
        return chain.send(params[0]);
      default:
        return no(-32601, "Method not found");
    }
  }

  #header(at: number): Json {
    const { header, hash } = this.chain.blocks[at]!;
    return { ...header, hash };
  }

  /** The payments that wait here: also those in blocks that this node hasn't seen. */
  #waiting(height: number): Map<Hex, { tx: Transaction; age: number }> {
    const later = this.chain.blocks.slice(height + 1).flatMap(({ txs }) => txs);
    return new Map([...later.map((tx) => [idOf(tx), { tx, age: 2 }] as const), ...this.chain.pool]);
  }

  #transaction(hash: Hex, whole: boolean, height: number): Json {
    const seen = this.chain.cells(height).seen.get(hash);
    const waiting = this.#waiting(height).get(hash);
    const reason = this.chain.refused.get(hash) ?? null;
    const none = { block_hash: null, block_number: null, reason: null, tx_index: null };
    const tx_status =
      seen !== undefined
        ? {
            block_hash: this.chain.blocks[seen.block]!.hash,
            block_number: hex(seen.block),
            reason: null,
            status: "committed",
            tx_index: hex(seen.place),
          }
        : waiting !== undefined
          ? { ...none, status: waiting.age < 2 ? "pending" : "proposed" }
          : { ...none, status: reason === null ? "unknown" : "rejected", reason };
    const tx = seen?.tx ?? waiting?.tx;
    const transaction = whole && tx !== undefined ? { ...tx, hash } : null;
    return { cycles: null, fee: null, min_replace_fee: null, time_added_to_pool: null, transaction, tx_status };
  }

  #cell(point: OutPoint, withPool: boolean, height: number): Json {
    const none = { block_hash: null, cell: null, status: "unknown" };
    const { made, spent } = this.chain.cells(height);
    if (spent.has(key(point))) return none;
    const cell = made.get(key(point));
    const waiting = withPool ? [...this.#waiting(height).values()].map(({ tx }) => tx) : [];
    if (waiting.some((tx) => tx.inputs.some((input) => key(input.previous_output) === key(point)))) return none;
    if (cell !== undefined) {
      return { block_hash: this.chain.blocks[cell.at[0]]!.hash, cell: { data: null, output: cell.output }, status: "live" };
    }
    const maker = waiting.find((tx) => idOf(tx) === point.tx_hash);
    const output = maker?.outputs[Number(point.index)];
    if (maker === undefined || output === undefined) return none;
    const data = { content: maker.outputs_data[Number(point.index)], hash: `0x${"00".repeat(32)}` };
    return { block_hash: null, cell: { data, output }, status: "live" };
  }

  /** A page of cells, or of transactions, in the order of the keys under which CKB keeps them. */
  #page(method: string, [search, order, limit, after]: readonly Json[], height: number): Json {
    const { made, spent, seen } = this.chain.cells(height);
    const { script, script_search_mode: mode = "prefix", filter = {}, group_by_transaction: isGrouped = false } = search;
    const waiting = this.hidesWaiting ? [...this.#waiting(this.chain.height - this.behind).values()] : [];
    const hidden = new Set(waiting.flatMap(({ tx }) => tx.inputs.map((input) => key(input.previous_output))));
    const fits = (lock: Script) =>
      mode === "exact" ? sameScript(lock, script) : sameScript({ ...lock, args: script.args }, script) && lock.args.startsWith(script.args);
    const isIn = (range: readonly [Hex, Hex] | undefined, n: number) =>
      range === undefined || (n >= Number(range[0]) && n < Number(range[1]));
    const within = (block: number) => isIn(filter.block_range, block);
    // The bytes of the type's code hash, hash type and args. A cell without a type counts as 0.
    const lengthOf = (type: Script | null) => (type === null ? 0 : 33 + (type.args.length - 2) / 2);
    const name = (first: string, lock: Script, ...rest: string[]) =>
      `0x${first}${lock.code_hash.slice(2)}${wide(HASH_TYPES[lock.hash_type], 2)}${lock.args.slice(2)}${rest.join("")}`;

    const found: Listed[] = [];
    if (method === "get_cells") {
      for (const [point, { output, data, at }] of made) {
        const [block, place, index] = at;
        if (spent.has(point) || hidden.has(point) || !fits(output.lock) || !within(block)) continue;
        if (!isIn(filter.script_len_range, lengthOf(output.type))) continue;
        if (!isIn(filter.output_data_len_range, (data.length - 2) / 2)) continue;
        const out_point = { index: hex(index), tx_hash: point.split(":")[0] };
        found.push({
          cursor: name("40", output.lock, wide(block, 16), wide(place, 8), wide(index, 8)),
          object: { block_number: hex(block), out_point, output, output_data: data, tx_index: hex(place) },
        });
      }
    } else {
      for (const [hash, { tx, block, place }] of seen) {
        const put = (io_type: "input" | "output", index: number, lock: Script | undefined) => {
          if (lock === undefined || !fits(lock) || !within(block)) return;
          found.push({
            cursor: name("80", lock, wide(block, 16), wide(place, 8), wide(index, 8), io_type === "input" ? "00" : "01"),
            object: { block_number: hex(block), io_index: hex(index), io_type, tx_hash: hash, tx_index: hex(place) },
          });
        };
        tx.inputs.forEach((input, i) => put("input", i, made.get(key(input.previous_output))?.output.lock));
        tx.outputs.forEach((output, i) => put("output", i, output.lock));
      }
    }
    found.sort((a, b) => (a.cursor < b.cursor ? -1 : 1));
    if (order === "desc") found.reverse();
    // From the cursor on, without the first: that's the cursor's own, as long as it's still there.
    const start = after === undefined ? 0 : found.findIndex(({ cursor }) => (order === "desc" ? cursor <= after : cursor >= after));
    const rest = after === "0x" || start < 0 ? [] : found.slice(after === undefined ? 0 : start + 1);
    if (isGrouped) return grouped(rest, Number(limit));
    const page = rest.slice(0, Number(limit));
    return { last_cursor: page.at(-1)?.cursor ?? "0x", objects: page.map(({ object }) => object) };
  }
}

export interface MockNode extends Stand {
  readonly eyes: Eyes;
  /** Changes an honest answer. */
  lie: (call: Call, answer: Json) => Json;
  /** Sends the answer, instead of simply sending it. */
  how: ((socket: Socket, right: string) => void) | null;
}

/** A node that sees this chain. Honest, until a test says otherwise. */
export async function nodeOf(chain: Chain): Promise<MockNode> {
  const eyes = new Eyes(chain);
  const server = await stand((socket, { calls }) => {
    const answers = calls.map((call) => ({ jsonrpc: "2.0", ...node.lie(call, eyes.answer(call)), id: call.id }));
    if (node.how === null) say(socket, JSON.stringify(answers));
    else node.how(socket, JSON.stringify(answers));
  });
  const node: MockNode = { ...server, eyes, lie: (_, answer) => answer, how: null };
  return node;
}
