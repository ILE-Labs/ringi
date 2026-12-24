// A chain for the tests of the group's rules: blocks that can be dropped again, and nodes that tell of them.

import type { Hex, LiveCell, OutPoint, RawTransaction, Script } from "../../src/engine/index.ts";
import { transactionHash } from "../../src/engine/hash.ts";
import { nameOf, type NodeSays, type Past } from "../../src/group/path.ts";
import { hexOf, type Output } from "../chain.ts";
import { AT } from "./items.ts";
import { hashOf, outputs } from "./past.ts";

interface Landed {
  readonly hash: Hex;
  readonly transaction: RawTransaction;
}

interface TestBlock {
  readonly number: bigint;
  readonly hash: Hex;
  readonly time: number;
  readonly landed: readonly Landed[];
}

/** Ten seconds from block to block. */
const BLOCK_TIME = 10_000;

const isSame = (a: Script, b: Script): boolean =>
  a.code_hash === b.code_hash && a.hash_type === b.hash_type && a.args === b.args;

/** The part of a transaction that its hash covers. */
export const rawOf = (tx: RawTransaction): RawTransaction => {
  const { version, cell_deps, header_deps, inputs, outputs, outputs_data } = tx;
  return { version, cell_deps, header_deps, inputs, outputs, outputs_data };
};

export class TestChain {
  readonly #blocks: TestBlock[] = [{ number: 0n, hash: hashOf(0xb000), time: AT, landed: [] }];
  /** Which transaction made each cell that was ever there, and the cells that aren't spent, by their names. */
  #there = new Map<string, { readonly by: Landed; readonly index: number }>();
  /** Every transaction there ever was. */
  readonly transactions = new Map<Hex, RawTransaction>();
  readonly #hash: (tx: RawTransaction) => Hex;
  #made = 0;
  /** What a node says at each block, for one group: many ask the same. */
  readonly #said = new Map<bigint, NodeSays>();

  /** Tests that play thousands of groups use a quicker hash. */
  constructor(hash: (tx: RawTransaction) => Hex = transactionHash) {
    this.#hash = hash;
  }

  get tip(): bigint {
    return BigInt(this.#blocks.length - 1);
  }

  /** Adds a block with these payments in it. Those that can't land are left out, and the others' hashes come back. */
  block(...payments: readonly RawTransaction[]): Hex[] {
    const landed: Landed[] = [];
    for (const each of payments) {
      const transaction = rawOf(each);
      const spent = transaction.inputs.map(({ previous_output }) => nameOf(previous_output));
      // Money from outside spends what nobody here knows.
      const isKnown = (name: string): boolean => !name.startsWith("0xeeee");
      if (new Set(spent).size < spent.length || spent.some((name) => isKnown(name) && !this.#there.has(name))) continue;
      const by = { hash: this.#hash(transaction), transaction };
      for (const name of spent) this.#there.delete(name);
      for (const index of transaction.outputs.keys()) {
        this.#there.set(nameOf({ tx_hash: by.hash, index: hexOf(index) }), { by, index });
      }
      this.transactions.set(by.hash, transaction);
      landed.push(by);
    }
    const number = BigInt(this.#blocks.length);
    this.#made += 1;
    this.#blocks.push({
      number,
      hash: hashOf(0xb0000000 + this.#made),
      time: AT + BLOCK_TIME * Number(number),
      landed,
    });
    return landed.map(({ hash }) => hash);
  }

  /** Adds empty blocks. */
  mine(count: number): void {
    for (let i = 0; i < count; i++) this.block();
  }

  /** Money from outside, in a new block. */
  pay(...gives: readonly Output[]): OutPoint[] {
    const number = this.transactions.size + 1;
    const [hash] = this.block({
      version: "0x0",
      cell_deps: [],
      header_deps: [],
      inputs: [{ since: "0x0", previous_output: { tx_hash: `0x${"ee".repeat(32)}`, index: hexOf(number) } }],
      ...outputs(gives),
    });
    return gives.map((_, i) => ({ tx_hash: hash as Hex, index: hexOf(i) }));
  }

  /** The chain drops its newest blocks. What was in them comes back, and can land again. */
  undo(count: number): RawTransaction[] {
    this.#said.clear();
    const dropped = this.#blocks.splice(this.#blocks.length - count, count);
    const kept = this.#blocks.splice(1);
    this.#there = new Map();
    for (const { landed, ...block } of kept) {
      for (const by of landed) {
        for (const { previous_output } of by.transaction.inputs) this.#there.delete(nameOf(previous_output));
        for (const index of by.transaction.outputs.keys()) {
          this.#there.set(nameOf({ tx_hash: by.hash, index: hexOf(index) }), { by, index });
        }
      }
      this.#blocks.push({ ...block, landed });
    }
    return dropped.flatMap(({ landed }) => landed.map(({ transaction }) => transaction));
  }

  isThere = (point: OutPoint): boolean => this.#there.has(nameOf(point));

  has = (hash: Hex): boolean => this.#blocks.some(({ landed }) => landed.some((each) => each.hash === hash));

  /**
   * What an honest node says whose newest block is this one. With `waiting` it's one that leaves out of its cells
   * whatever these payments spend, though they aren't in a block yet.
   */
  says(lock: Script, tip = this.tip, waiting: readonly RawTransaction[] = []): NodeSays {
    const known = waiting.length === 0 ? this.#said.get(tip) : undefined;
    if (known !== undefined) return known;
    const cells = new Map<string, LiveCell>();
    const past: Past[] = [];
    for (const { number, hash, time, landed } of this.#blocks.slice(0, Number(tip) + 1)) {
      for (const [i, by] of landed.entries()) {
        const { inputs, outputs, outputs_data } = by.transaction;
        // The first place in every block is the miner's.
        const place = i + 1;
        const spent = inputs.map(({ previous_output }) => cells.delete(nameOf(previous_output)));
        if (spent.some(Boolean)) past.push({ ...by, block: { number, hash, time }, place });
        for (const [index, output] of outputs.entries()) {
          if (!isSame(output.lock, lock)) continue;
          const out_point = { tx_hash: by.hash, index: hexOf(index) };
          cells.set(nameOf(out_point), { out_point, output, data: outputs_data[index] ?? "0x", block: number, place });
        }
      }
    }
    const taken = new Set(waiting.flatMap(({ inputs }) => inputs.map(({ previous_output }) => nameOf(previous_output))));
    const all = [...cells.values()];
    const isListed = ({ out_point, output, data }: LiveCell): boolean =>
      output.type === null && data === "0x" && !taken.has(nameOf(out_point));
    const said = { tip, cells: all.filter(isListed), there: all.map(({ out_point }) => out_point), past };
    if (waiting.length === 0) this.#said.set(tip, said);
    return said;
  }
}
