// A random world for one payment: a chain that grows and is undone, a pool that loses payments, others that spend the
// same money, one honest node that lags, and one that can be anything. In it lives a program that knows only what
// `src/chain` says, and that follows three rules. Whatever it concludes is held against what's true.
//
//   it has landed           when a look says "landed", and that it's settled
//   it can never land       when a look says "spent", and that it's settled
//   it has to be sent again whenever a node says "free"

import assert from "node:assert/strict";

import { look, send, type Look } from "../../src/chain/index.ts";
import type { Limits } from "../../src/chain/nodes.ts";
import type { Transaction } from "../../src/engine/sheet.ts";
import { Random } from "../random.ts";
import { Chain, hex, idOf, type MockNode } from "./node.ts";
import { HOSTILE, LITTLE, closeAll } from "./servers.ts";
import { coin, money, pay, two } from "./story.ts";

/** What the other node is. */
export type Kind = "honest" | "behind" | "in a world of its own" | "silent now and then" | "a liar";

/** What a liar says of the payment. */
export const LIES = ["landed", "spent", "waiting", "free", "taken", "gone"] as const;
type Lie = (typeof LIES)[number];

/** Blocks undone at once. That's far more than ever happens, and still fewer than the 24 that Ringi waits for. */
const MOST_UNDONE = 20;

class World {
  readonly random: Random;
  readonly start = money([200, 210, 220, 230]);
  readonly chain = new Chain().land(this.start).mine(24);
  /** The first cell is named in the request, so each payment for that request spends it. */
  readonly payment = this.#pay([0, 1]);
  /** One for the same request, one that spends the other cell, and one that pays a higher fee. Not in every world. */
  readonly rivals: readonly Transaction[];
  /** What other people bring to the chain: the rivals, and in half of the worlds the payment too, from an old copy. */
  readonly brought: readonly Transaction[];
  /** One that nobody ever signed. Only a liar speaks of it. */
  readonly invented = this.#pay([1], 1);
  /** Every place that a payment had since a look began, and the highest chain since then. */
  readonly places = new Set<string>();
  highest = 0;

  constructor(random: Random) {
    this.random = random;
    this.chain.replaces = random.chance(0.7);
    const all = [this.#pay([0, 2]), this.#pay([1]), this.#pay([0], 100, 90_000n)];
    this.rivals = random.chance(0.3) ? [] : random.shuffled(all).slice(0, random.int(1, 3));
    this.brought = random.chance(0.5) ? this.rivals : [this.payment, ...this.rivals];
    // Sometimes a rival is there first.
    const first = random.pick([null, null, ...this.rivals]);
    if (first !== null && random.chance(0.5)) this.chain.send(first);
    else if (first !== null) this.chain.land(first);
  }

  #pay(cells: readonly number[], ckb = 100, fee?: bigint): Transaction {
    return pay(cells.map((nth) => coin(this.start, nth)), ckb, fee);
  }

  /** The block that a payment is in. */
  blockOf(tx: Transaction): number | null {
    const at = this.chain.blocks.findIndex(({ txs }) => txs.some((each) => idOf(each) === idOf(tx)));
    return at < 0 ? null : at;
  }

  /** How it ended, once that's too deep to be undone. All rivals spend one of the payment's cells. */
  get truth(): "landed" | "dead" | null {
    const isSettled = (tx: Transaction) => this.chain.height - (this.blockOf(tx) ?? Infinity) >= 24;
    if (isSettled(this.payment)) return "landed";
    return this.rivals.some(isSettled) ? "dead" : null;
  }

  place(tx: Transaction, at: { readonly number: number | bigint; readonly hash: string }): string {
    return `${idOf(tx)} in block ${at.number}, ${at.hash}`;
  }

  note(): void {
    this.highest = Math.max(this.highest, this.chain.height);
    for (const tx of [this.payment, ...this.rivals]) {
      const number = this.blockOf(tx);
      if (number !== null) this.places.add(this.place(tx, { number, hash: this.chain.blocks[number]!.hash }));
    }
  }

  /** Something happens to the chain, or to the payments that wait. */
  happen(): void {
    const { random, chain } = this;
    const what = random.next();
    if (what < 0.5) chain.mine(random.int(1, 3));
    else if (what < 0.6 && this.brought.length > 0) chain.send(random.pick(this.brought));
    else if (what < 0.68) this.#mineBrought();
    else if (what < 0.76) chain.pool.clear();
    else if (what < 0.8) chain.land(money([61])); // from a stranger
    else if (what < 0.96) this.#undo(Math.min(random.int(1, MOST_UNDONE), chain.height - 25)); // the start stays
    else chain.mine(30);
    this.note();
  }

  /** A block with a payment that nobody has seen waiting here, or an ordinary one if there's no such payment. */
  #mineBrought(but: readonly Transaction[] = []): void {
    const { made, spent } = this.chain.cells();
    const canLand = (tx: Transaction) =>
      tx.inputs
        .map(({ previous_output: { tx_hash, index } }) => `${tx_hash}:${Number(index)}`)
        .every((name) => made.has(name) && !spent.has(name));
    const some = this.brought.filter((tx) => canLand(tx) && !but.includes(tx));
    if (some.length > 0) this.chain.land(this.random.pick(some));
    else this.chain.mine();
  }

  /**
   * The last blocks give way to one more, in which some of the payments come in another order, or not at all. In half of
   * the cases nobody there has heard of those that had landed, and a rival comes first.
   */
  #undo(blocks: number): void {
    const { random, chain } = this;
    if (blocks < 1) return;
    const undone = chain.blocks.slice(-blocks).flatMap(({ txs }) => txs);
    chain.undo(chain.height - blocks, []);
    if (random.chance(0.5)) {
      chain.pool.clear();
      this.#mineBrought(undone);
    }
    for (let i = 0; i <= blocks; i++) {
      if (random.chance(0.2)) this.#mineBrought();
      else chain.mine();
    }
  }
}

/**
 * A liar's answers for the length of one look. Much of it is true, or nearly so: that's what makes a good lie. Mostly
 * the answers fit together, and now and then they don't.
 */
function liar(world: World, lie: Lie): MockNode["lie"] {
  const { random, chain, payment, rivals, invented, start } = world;
  const say = () => (random.chance(0.9) ? lie : random.pick(LIES));
  const { height, blocks } = chain;
  const nowhere = { status: "unknown", block_number: null, block_hash: null };
  const somewhere = (tx: Transaction) => {
    const at = world.blockOf(tx) ?? random.int(1, height);
    const [number, other] = [random.pick([at, at, at, Math.max(1, at - 30)]), random.int(1, height)];
    const { hash } = blocks[random.pick([at, at, at, other])]!;
    return { status: "committed", block_number: hex(number), block_hash: hash };
  };
  // Rather the one that has really spent the money, if there is one: then only the block is a lie.
  const landed = rivals.filter((tx) => world.blockOf(tx) !== null);
  const spender = random.pick(landed.length > 0 ? landed : [...rivals, invented]);
  const ofPayment = say();
  const places = new Map([
    [payment, ofPayment === "landed" ? somewhere(payment) : ofPayment === "waiting" ? { ...nowhere, status: "pending" } : nowhere],
    [spender, say() === "spent" ? somewhere(spender) : nowhere],
  ]);
  const tip = { number: hex(height + random.pick([0, 0, 1, 40, -1])), hash: blocks[height]!.hash };
  const cells = { free: ["live", "live"], taken: ["live", "unknown"] }[say() as string] ?? ["unknown", "unknown"];
  const named = say() === "gone" ? [] : [start, payment, spender];
  const refuses = random.chance(0.5);
  return ({ method, params }, answer) => {
    if (method === "get_tip_header") return { result: tip };
    if (method === "send_transaction" && refuses) return { error: { code: -301, message: "TransactionFailedToResolve" } };
    if (method === "get_live_cell") return { result: { status: cells[params[2] === true ? 1 : 0] } };
    if (method === "get_transactions") {
      return { result: { objects: named.map((tx) => ({ tx_hash: idOf(tx), io_type: "input" })), last_cursor: "0x" } };
    }
    const asked = [...places].find(([tx]) => method === "get_transaction" && idOf(tx) === params[0]);
    if (asked === undefined) return answer;
    return { result: { tx_status: asked[1], transaction: params[1] === "0x1" ? null : asked[0] } };
  };
}

export interface Ending {
  readonly truth: "landed" | "dead";
  /** What the program concluded, or null if it still waits at the end. */
  readonly concluded: "landed" | "dead" | null;
  /** Every word that a look came back with, and how often the payment was sent. */
  readonly words: ReadonlySet<Look["state"]>;
  readonly sent: number;
}

/** Plays one world to its end. Throws as soon as the program believes something that isn't so. */
export async function play(seed: number, kind: Kind, lie: Lie | null = null): Promise<Ending> {
  const random = new Random(seed);
  const world = new World(random);
  const { chain, payment, rivals } = world;
  // Whatever is sent to a node in a world of its own, or to a liar, stays there.
  const own = kind === "in a world of its own" || kind === "a liar" ? chain.copy() : chain;
  const { one: honest, other, nodes: both } = await two(chain, own);
  const nodes = random.chance(0.5) ? both : ([both[1], both[0]] as const);
  // Only a node that hangs has to be waited for.
  const seconds = kind === "silent now and then" ? 0.3 : 5;
  const limits: Limits = { ...LITTLE, seconds, secondsInAll: 4 * seconds, bytes: 256 * 1024, page: 5, entries: 60 };

  // Some programs are started again and again, and send the payment before they look. That does no harm at any time.
  const isRestless = random.chance(0.5);
  const words = new Set<Look["state"]>();
  let concluded: Ending["concluded"] = null;
  let sent = 0;
  // A node that doesn't tell the truth can keep Ringi waiting. Otherwise it has to conclude something in the end.
  const canHide = own !== chain;
  for (let step = 0, after = 0; after < 5 || (concluded === null && !canHide); step++) {
    const where = `world ${seed}, step ${step}, the other node is ${kind}`;
    assert.ok(step < 100, `${where}: ${world.truth === null ? "the payment is lost" : "Ringi concludes nothing"}`);
    if (world.truth !== null) after += 1;
    // From here on nothing happens but blocks, so that whatever can come to an end does.
    const isCalm = step >= 30;
    if (isCalm) chain.mine(2);
    else world.happen();
    honest.eyes.behind = isCalm ? 0 : random.pick([0, 0, 1, 2]);
    honest.eyes.listBehind = isCalm ? 0 : random.pick([0, 0, 1, 3]);
    // Now and then something happens between two questions of a look.
    let events = isCalm || random.chance(0.7) ? 0 : 2;
    honest.lie = (_, answer) => {
      if (events > 0 && random.chance(0.15)) {
        events -= 1;
        world.happen();
      }
      return answer;
    };
    if (kind === "behind") other.eyes.behind = random.int(0, 9);
    if (kind === "in a world of its own" && random.chance(0.4)) {
      const isOver = own.blocks.slice(26).some(({ txs }) => txs.length > 0);
      if (isOver || random.chance(0.5)) own.mine(random.int(1, 30));
      else own.land(random.pick([payment, ...rivals]));
    }
    if (kind === "silent now and then") {
      other.how = random.chance(0.2) ? random.pick(Object.values(HOSTILE)).how : null;
    }
    if (kind === "a liar") {
      other.lie = liar(world, lie ?? random.pick(random.chance(0.5) ? LIES : (["landed", "spent"] as const)));
    }

    world.places.clear();
    world.highest = 0;
    world.note();
    const now = await look(payment, { nodes, limits });
    words.add(now.state);
    if (now.state === "landed" || now.state === "spent") {
      const { state, block, depth, settled } = now;
      const tx = [payment, ...rivals].find((tx) => idOf(tx) === (state === "spent" ? now.by : idOf(payment)));
      assert.ok(tx !== undefined && (tx === payment) === (state === "landed"), `${where}: ${state} by the wrong one`);
      assert.ok(world.places.has(world.place(tx, block)), `${where}: ${state} in a block where it never was`);
      assert.ok(depth <= BigInt(world.highest) - block.number, `${where}: ${state} deeper than it is`);
      if (settled) concluded ??= state === "landed" ? "landed" : "dead";
    }
    const isFree = now.nodes.some((said) => said.ok && said.state === "free");
    if (isFree) sent += 1;
    if (isFree || (isRestless && random.chance(0.3))) await send(payment, { nodes, limits });
    // What was concluded once has to stay true, whatever happens afterwards.
    if (concluded !== null) assert.equal(world.blockOf(payment) !== null, concluded === "landed", `${where}: it was ${concluded}`);
  }
  await closeAll();
  return { truth: world.truth!, concluded, words, sent };
}
