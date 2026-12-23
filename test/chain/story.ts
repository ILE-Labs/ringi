// What the tests of `src/chain` build on: a group with money on a chain, payments from it, and the ways to be hostile.

import { transactionHash } from "../../src/engine/hash.ts";
import type { CellOutput, Hex, OutPoint, Script, Transaction } from "../../src/engine/sheet.ts";
import type { Nodes, Trouble } from "../../src/chain/nodes.ts";
import { V2_CODE_HASH, repeat, singleKey } from "../build.ts";
import { Chain, hex, nodeOf, type MockNode } from "./node.ts";
import { HOSTILE, MAINNET, type Call } from "./servers.ts";

export const GROUP: Script = { code_hash: V2_CODE_HASH, hash_type: "data1", args: repeat("a7", 20) };
export const CKB = 100_000_000n;

export interface Coin {
  readonly out_point: OutPoint;
  readonly output: CellOutput;
}
export const coin = (tx: Transaction, index: number): Coin => ({
  out_point: { tx_hash: transactionHash(tx), index: hex(index) },
  output: tx.outputs[index]!,
});

let made = 0;
/** Money from nowhere for the group: one cell for each amount of CKB. */
export function money(amounts: readonly number[], lock: Script = GROUP, more: Partial<CellOutput> = {}, data: Hex = "0x"): Transaction {
  const from: OutPoint = { tx_hash: `0x${(++made).toString(16).padStart(64, "0")}`, index: "0x0" };
  return {
    version: "0x0",
    cell_deps: [],
    header_deps: [],
    inputs: [{ since: "0x0", previous_output: from }],
    outputs: amounts.map((ckb) => ({ capacity: hex(BigInt(ckb) * CKB), lock, type: null, ...more })),
    outputs_data: amounts.map(() => data),
    witnesses: [],
  };
}

/** Spends these cells: an amount of CKB goes to somebody, the rest, less the fee, back to where the first came from. */
export function pay(coins: readonly Coin[], ckb: number, fee = 1000n): Transaction {
  const total = coins.reduce((sum, { output }) => sum + BigInt(output.capacity), 0n);
  const outputs: CellOutput[] = [
    { capacity: hex(BigInt(ckb) * CKB), lock: singleKey(2), type: null },
    { capacity: hex(total - BigInt(ckb) * CKB - fee), lock: coins[0]!.output.lock, type: null },
  ];
  return {
    version: "0x0",
    cell_deps: [],
    header_deps: [],
    inputs: coins.map(({ out_point }) => ({ since: "0x0", previous_output: out_point })),
    outputs,
    outputs_data: ["0x", "0x"],
    witnesses: coins.map((_, i) => (i === 0 ? repeat("51", 200) : "0x")),
  };
}

/** Two nodes that see the same chain. */
export async function two(chain: Chain, other: Chain = chain): Promise<{ one: MockNode; other: MockNode; nodes: Nodes }> {
  const [a, b] = [await nodeOf(chain), await nodeOf(other)];
  return { one: a, other: b, nodes: [a.url, b.url] };
}

/** Changes the answers to one method. */
export const to = (method: string, change: (result: any, call: Call) => unknown) => (call: Call, answer: any) =>
  call.method === method && "result" in answer ? { result: change(answer.result, call) } : answer;

/** Everything that makes a node useless whatever it's asked, and the trouble that Ringi names. */
export const USELESS: Readonly<Record<string, { trouble: Trouble; make: (node: MockNode) => void }>> = {
  ...Object.fromEntries(
    Object.entries(HOSTILE).map(([what, { trouble, how }]) => [what, { trouble, make: (node) => void (node.how = how) }]),
  ),
  "belongs to the main network": {
    trouble: "other-network",
    make: (node) => void (node.lie = to("get_block_hash", (hash, { params }) => (params[0] === "0x0" ? MAINNET : hash))),
  },
  "can't answer": {
    trouble: "error",
    make: (node) =>
      void (node.lie = (call, answer) =>
        call.method === "get_block_hash" ? answer : { error: { code: -32603, message: "Internal error" } }),
  },
  "answers with numbers only": {
    trouble: "nonsense",
    make: (node) => void (node.lie = (call, answer) => (call.method === "get_block_hash" ? answer : { result: 7 })),
  },
  "answers with nothing": {
    trouble: "nonsense",
    make: (node) => void (node.lie = (call, answer) => (call.method === "get_block_hash" ? answer : { result: null })),
  },
};
