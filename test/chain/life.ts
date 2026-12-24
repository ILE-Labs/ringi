// A random life of a group: money comes in, payments go out, blocks are undone and come back in another way, payments
// wait, and the nodes lag. Whoever looks at the group's past has to see exactly what's on the chain, whatever earlier
// look they build on. And what a node that lies gets believed may be old or lack something, but the hashes hold.

import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";

import type { Both, Limits, Said, Trouble } from "../../src/chain/nodes.ts";
import { historyAt, type History } from "../../src/chain/past.ts";
import { headerHash, transactionHash } from "../../src/engine/hash.ts";
import type { CellOutput, Header, Hex, OutPoint, Script, Transaction } from "../../src/engine/sheet.ts";
import { UNKNOWN_LOCK, repeat, singleKey } from "../build.ts";
import type { Random } from "../random.ts";
import { Chain, hex, idOf, type MockNode } from "./node.ts";
import { CALM, closeAll, type Call } from "./servers.ts";
import { CKB, GROUP, money, two, type Coin } from "./story.ts";

type Json = any;
const sameScript = (a: Script, b: Script) =>
  a.code_hash === b.code_hash && a.hash_type === b.hash_type && a.args === b.args;
const nameOf = ({ tx_hash, index }: OutPoint) => `${tx_hash}:${Number(index)}`;
const isOurs = ({ lock }: CellOutput) => sameScript(lock, GROUP);

/**
 * What a node has to say of an address when its chain goes up to this height. It's worked out from the cells of the
 * whole chain, and not, as in the code, by going through the address's list.
 */
export function right(chain: Chain, height = chain.height, lock = GROUP): History {
  const { made, spent, seen } = chain.cells(height);
  const isTheirs = ({ lock: its }: CellOutput) => sameScript(its, lock);
  const there = [...made]
    .filter(([point, { output }]) => isTheirs(output) && !spent.has(point))
    .map(([point, { output, data, at: [block, place, index] }]) => ({
      out_point: { tx_hash: point.split(":")[0] as Hex, index: hex(index) },
      ...{ output, data, block: BigInt(block), place },
    }));
  const past = [...seen].filter(([, { tx }]) =>
    tx.inputs.map(({ previous_output }) => made.get(nameOf(previous_output))).some((cell) => cell !== undefined && isTheirs(cell.output)));
  return {
    tip: BigInt(height),
    cells: there.filter(({ output, data }) => output.type === null && data === "0x"),
    there: there.map(({ out_point }) => out_point),
    past: past.map(([hash, { tx, block, place }]) => {
      const { witnesses, ...transaction } = tx;
      const { hash: its, header } = chain.blocks[block]!;
      return { hash, transaction, block: { number: BigInt(block), hash: its, time: Number(header.timestamp) }, place };
    }),
  };
}

/** What a node said, without its name. */
export function historyIn(said: Said<History>): History {
  assert.ok(said.ok, `trouble: ${said.ok ? "" : said.trouble}`);
  const { tip, cells, there, past } = said;
  return { tip, cells, there, past };
}

/** A type that nobody has a program for: the mock doesn't mind. */
export const TOKEN = { type: { code_hash: repeat("33", 32), hash_type: "data2", args: "0x07" } } as const;

/** One transaction: money for the group, a payment from its cells, or something that has nothing to do with it. */
function anything(random: Random, free: readonly Coin[]): Transaction {
  const kind = random.int(0, 9);
  if (kind === 0) return money([random.int(61, 99)], random.pick([UNKNOWN_LOCK, { ...GROUP, args: `${GROUP.args}00` }]));
  const amounts = Array.from({ length: random.int(1, 3) }, () => random.int(200, 900));
  if (kind < 4 || free.length === 0) {
    return money(amounts, GROUP, random.chance(0.2) ? TOKEN : {}, random.chance(0.2) ? "0x1234" : "0x");
  }
  const coins = random.shuffled(free).slice(0, random.int(1, 3));
  const lock = singleKey(random.int(1, 9));
  // Mostly somebody is paid and there's change. Sometimes there's none, or it's the group's own money in new cells.
  const locks = random.pick([[lock, GROUP], [lock, GROUP], [lock, GROUP], [lock], [GROUP], [GROUP, lock, GROUP]]);
  // A stranger may pay something to the same payment, and their input can be the first.
  const inputs = [...coins.map(({ out_point }) => out_point), ...(random.chance(0.2) ? [{ tx_hash: random.bytes(32), index: "0x1" as Hex }] : [])];
  const outputs = locks.map((lock): CellOutput => ({ capacity: hex(BigInt(random.int(61, 90)) * CKB), lock, type: null }));
  return {
    ...{ version: "0x0", cell_deps: [], header_deps: [] },
    inputs: random.shuffled(inputs).map((previous_output) => ({ since: "0x0", previous_output })),
    outputs: outputs.map((output, i) => (i > 0 && random.chance(0.1) ? { ...output, ...TOKEN } : output)),
    outputs_data: outputs.map(() => (random.chance(0.1) ? "0x77" : "0x")),
    witnesses: [],
  };
}

/** Up to four transactions for a block. Each spends what the chain has, or what came before it in the same block. */
function blockFor(random: Random, chain: Chain): Transaction[] {
  const { made, spent } = chain.cells();
  const free = new Map<string, Coin>();
  for (const [point, { output, at: [, , index] }] of made) {
    if (!isOurs(output) || spent.has(point)) continue;
    free.set(point, { out_point: { tx_hash: point.split(":")[0] as Hex, index: hex(index) }, output });
  }
  return Array.from({ length: random.int(0, 4) }, () => {
    const tx = anything(random, [...free.values()]);
    for (const { previous_output } of tx.inputs) free.delete(nameOf(previous_output));
    const tx_hash = idOf(tx);
    for (const [i, output] of tx.outputs.entries()) {
      const out_point: OutPoint = { tx_hash, index: hex(i) };
      if (isOurs(output)) free.set(nameOf(out_point), { out_point, output });
    }
    return tx;
  });
}

/** Blocks are undone. Most of what was in them comes back, in other blocks. The rest is lost, or waits. */
function undo(random: Random, chain: Chain): void {
  const above = Math.max(0, chain.height - random.pick([1, 2, 3, random.int(1, 45)]));
  const blocks: Transaction[][] = Array.from({ length: random.int(1, 50) }, () => []);
  const lost = new Set<Hex>();
  let at = 0;
  for (const tx of chain.blocks.slice(above + 1).flatMap(({ txs }) => txs)) {
    at = Math.min(blocks.length - 1, at + random.pick([0, 0, 1, random.int(0, 5)]));
    if (random.chance(0.15) || tx.inputs.some(({ previous_output }) => lost.has(previous_output.tx_hash))) lost.add(idOf(tx));
    else blocks[at]!.push(tx);
  }
  chain.undo(above, blocks);
}

function goOn(random: Random, chain: Chain): void {
  const kind = random.int(0, 9);
  if (kind < 5) chain.land(...blockFor(random, chain));
  else if (kind < 7) chain.mine(random.pick([1, 2, random.int(1, 30)]));
  else if (kind < 8) undo(random, chain);
  else for (const tx of blockFor(random, chain)) chain.send(tx);
}

/** Everything that was ever on a chain of this life. A node that lies picks from it, and is measured by it. */
class Record {
  readonly transactions = new Map<Hex, Transaction>();
  readonly headers = new Map<Hex, Header>();

  add({ blocks, pool }: Chain): void {
    for (const { hash, header, txs } of blocks) {
      this.headers.set(hash, header);
      for (const tx of txs) this.transactions.set(idOf(tx), tx);
    }
    for (const [hash, { tx }] of pool) this.transactions.set(hash, tx);
  }
}

/** Changes one thing in a list, or in one of its lines. */
function wrongList(random: Random, objects: readonly Json[], record: Record): Json[] {
  const all = structuredClone(objects) as Json[];
  const i = random.int(0, Math.max(0, all.length - 1));
  const one = all[i];
  if (one === undefined) return all;
  const near = (value: Hex) => hex(Math.max(0, Number(value) + random.pick([-1, 1, 7])));
  const wrong: (() => unknown)[] = [
    () => all.splice(i, 1),
    () => all.splice(i, 0, one),
    () => all.reverse(),
    () => all.splice(0),
    () => (one.block_number = near(one.block_number)),
    () => (one.tx_index = near(one.tx_index)),
  ];
  const hash = random.pick([random.bytes(32), random.pick([...record.transactions.keys()])]);
  if (one.out_point !== undefined) wrong.push(() => (one.out_point.tx_hash = hash), () => (one.out_point.index = near(one.out_point.index)));
  else wrong.push(() => (one.tx_hash = hash), () => (one.tx_hash = hash));
  if (one.cells !== undefined) {
    wrong.push(
      () => one.cells.push([random.pick(["input", "output"]), hex(random.int(0, 3))]),
      () => one.cells.splice(random.int(0, one.cells.length - 1), 1),
      () => (one.cells[0][0] = one.cells[0][0] === "input" ? "output" : "input"),
    );
  }
  random.pick(wrong)();
  return all;
}

const liar = (random: Random, record: Record) => (call: Call, answer: Json): Json => {
  if (!("result" in answer) || (call.params[0] === "0x0" && call.method === "get_block_hash") || !random.chance(0.08)) return answer;
  const result = structuredClone(answer.result);
  const near = (value: Hex) => hex(Math.max(0, Number(value) + random.pick([-1, 1, 30])));
  const block = random.pick([...record.headers.keys()]);
  switch (call.method) {
    case "get_cells":
    case "get_transactions":
      return { result: { ...result, objects: wrongList(random, result.objects, record) } };
    case "get_block_hash":
      return { result: block };
    case "get_indexer_tip":
      return { result: random.chance(0.5) ? { ...result, block_number: near(result.block_number) } : { ...result, block_hash: block } };
    case "get_header":
      return { result: random.pick([null, { ...record.headers.get(block), hash: params0(call) }, { ...result, timestamp: hex(1) }]) };
    case "get_transaction": {
      const other = random.pick([...record.transactions.values()]);
      const status = result.tx_status;
      const wrong: Json[] = [
        { ...result, transaction: null },
        { ...result, transaction: { ...other, hash: params0(call) } },
        { ...result, tx_status: { ...status, status: random.pick(["pending", "unknown", "rejected"]) } },
        { ...result, tx_status: { ...status, block_hash: block } },
        ...(status.block_number === null ? [] : [{ ...result, tx_status: { ...status, block_number: near(status.block_number) } }]),
        ...(status.tx_index === null ? [] : [{ ...result, tx_status: { ...status, tx_index: near(status.tx_index) } }]),
      ];
      return { result: random.pick(wrong) };
    }
    default:
      return answer;
  }
};
const params0 = (call: Call) => call.params[0];

/** What has to hold for any answer that's believed, also a liar's: what a hash or the answer itself can show. */
function isInOrder({ tip, cells, there, past }: History, record: Record): void {
  for (const [i, { hash, transaction, block, place }] of past.entries()) {
    assert.equal(transactionHash(transaction), hash);
    const from = transaction.inputs.map(({ previous_output: { tx_hash, index } }) => record.transactions.get(tx_hash)?.outputs[Number(index)]);
    assert.ok(from.some((output) => output !== undefined && isOurs(output)), "it spent this group's money");
    const header = record.headers.get(block.hash);
    assert.ok(header !== undefined && headerHash(header) === block.hash);
    assert.deepEqual([BigInt(header.number), Number(header.timestamp)], [block.number, block.time]);
    const before = past[i - 1];
    const isLater = before === undefined || block.number > before.block.number || (block.number === before.block.number && place > before.place);
    assert.ok(isLater && block.number <= tip);
  }
  assert.equal(new Set(past.map(({ hash }) => hash)).size, past.length);
  const names = new Set(there.map(nameOf));
  assert.equal(names.size, there.length);
  assert.ok(cells.every(({ out_point }) => names.has(nameOf(out_point))));
  for (const { transaction } of past) assert.ok(transaction.inputs.every(({ previous_output }) => !names.has(nameOf(previous_output))));
}

export interface Course {
  /** How many looks the honest nodes answered, and how many of them with one small request. */
  looks: number;
  quick: number;
  /** How often one of them couldn't, because its blocks changed again and again meanwhile. */
  unsettled: number;
  /** The payments of the longest past. */
  most: number;
  /** What a liar's answers came to: "believed", or the trouble. */
  readonly liar: Map<Trouble | "believed", number>;
}

/** Lives one life to its end, and throws as soon as a look doesn't say what's so. */
export async function live(random: Random, isLiar: boolean, isRestless = false): Promise<Course> {
  const chain = new Chain();
  // Sometimes the second node has a chain of its own, from some block on.
  const own = random.chance(0.5) ? chain.copy() : chain;
  const { one, other, nodes } = await two(chain, own);
  const record = new Record();
  // With many small pages and blocks that never rest, no look would come to an end.
  const page = random.pick(isRestless ? [20, 50] : [1, 2, 3, 5, 50]);
  const looks = random.pick([2, 4, 100]);
  const limits: Limits = { ...CALM, secondsInAll: 100, bytes: 1024 * 1024, page, entries: 1000, kept: 1024 * 1024, looks };
  const mocks = isLiar ? [other] : [one, other];
  for (const mock of [one, other]) mock.eyes.hidesWaiting = random.chance(0.3);
  if (isLiar) one.lie = liar(random, record);

  const course: Course = { looks: 0, quick: 0, unsettled: 0, most: 0, liar: new Map() };
  const answers: (Both<History> | undefined)[] = [undefined];
  /** What each node could truly say, at one moment or another of this look. */
  const truths = new Map<MockNode, History[]>();
  const truth = ({ eyes: { chain, behind, listBehind } }: MockNode) =>
    right(chain, Math.max(0, Math.max(0, chain.height - behind) - listBehind));
  if (isRestless) {
    // Between two questions, also of one request, blocks come or are undone. The answer was given before.
    for (const mock of mocks) {
      mock.lie = (_, answer) => {
        if (random.chance(0.02)) {
          goOn(random, mock.eyes.chain);
          for (const [each, all] of truths) all.push(truth(each));
          record.add(mock.eyes.chain);
        }
        return answer;
      };
    }
  }
  const look = async (earlier: Both<History> | undefined): Promise<void> => {
    for (const mock of [one, other]) {
      mock.came.length = 0;
      mock.eyes.behind = random.pick([0, 0, 0, 1, 2]);
      mock.eyes.listBehind = random.pick([0, 0, 0, 1, 3]);
      truths.set(mock, [truth(mock)]);
    }
    const said = await historyAt(GROUP, earlier, { nodes: random.chance(0.9) ? nodes : [nodes[1], nodes[0]], limits });
    for (const each of said) {
      const mock = each.node === one.url ? one : other;
      if (!mocks.includes(mock)) {
        const word = each.ok ? "believed" : each.trouble;
        course.liar.set(word, (course.liar.get(word) ?? 0) + 1);
        if (each.ok) isInOrder(historyIn(each), record);
        continue;
      }
      const all = truths.get(mock)!;
      if (all.length > 1 && !each.ok && each.trouble === "unsettled") {
        course.unsettled += 1;
        continue;
      }
      const answer = historyIn(each);
      // What a waiting payment spends may be left out of the list of cells, and only of that.
      const { hidesWaiting } = mock.eyes;
      const seen = (history: History) => (hidesWaiting ? { ...history, cells: [] } : history);
      const wanted = all.find((history) => isDeepStrictEqual(seen(answer), seen(history))) ?? all.at(-1)!;
      assert.deepEqual(seen(answer), seen(wanted));
      isInOrder(answer, record);
      course.looks += 1;
      course.quick += mock.came.length === 1 ? 1 : 0;
      course.most = Math.max(course.most, answer.past.length);
    }
    answers.push(said);
  };

  for (let step = random.int(8, 30); step > 0; step--) {
    for (const each of new Set([chain, own])) for (let i = random.int(0, 3); i > 0; i--) goOn(random, each);
    record.add(chain);
    record.add(own);
    await look(random.pick([answers.at(-1), answers.at(-1), answers.at(-1), random.pick(answers), undefined]));
  }
  if (isLiar) {
    // Nothing false stays: once it tells the truth, so many looks later everything is right. That holds too when the
    // group's life goes on, and what's new doesn't fit what the node said before.
    one.lie = (_, answer) => answer;
    const goesOn = random.chance(0.7);
    const next = async (earlier: Both<History> | undefined) => {
      if (goesOn) for (const each of new Set([chain, own])) goOn(random, each);
      for (const each of [chain, own]) record.add(each);
      await look(earlier);
    };
    for (let i = 0; i <= limits.looks && limits.looks < 100; i++) await next(answers.at(-1));
    mocks.push(one);
    await next(limits.looks < 100 ? answers.at(-1) : undefined);
    await next(answers.at(-1));
  }
  await closeAll();
  return course;
}
