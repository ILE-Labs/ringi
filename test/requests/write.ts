// Writes the fixed requests, each with the file that has to come of it: `node test/requests/write.ts`. Members who use
// different versions of this program sign the same payment only if both make the same bytes of the same request. So
// when one of these files changes, that's a change for everybody, and never one by the way.

import { writeFileSync } from "node:fs";

import { build, choose, type LiveCell, type NodeCells, type PaymentRequest } from "../../src/engine/index.ts";
import { UNKNOWN_LOCK, repeat } from "../build.ts";
import { CKB, Ledger, PAYEE, addressOf, groupOf, requestOf, type Output } from "../chain.ts";

interface Fixed {
  readonly about: string;
  readonly request: PaymentRequest;
  readonly nodes: readonly [NodeCells, NodeCells];
  readonly ledger: Ledger;
}

type Money = readonly [block: number, place: number, ...ckb: number[]];

/** A request to a group with this money. `see` gives what the two nodes list. */
function fixed(
  about: string,
  changes: Partial<PaymentRequest>,
  money: readonly Money[],
  see: (ledger: Ledger) => readonly [NodeCells, NodeCells] = (ledger) => [ledger.at(20_000), ledger.at(20_000)],
): Fixed {
  const request = requestOf(changes);
  const ledger = new Ledger();
  const holding = (ckb: number): Output => ({ lock: request.group.lock, shannons: BigInt(Math.round(ckb * 1e8)) });
  for (const [block, place, ...amounts] of money) ledger.add(block, place, ...amounts.map(holding));
  return { about, request, nodes: see(ledger), ledger };
}

const without = ({ tip, cells }: NodeCells, block: bigint): NodeCells => ({
  tip,
  cells: cells.filter((cell) => cell.block !== block),
});

/** The name of the cell that came with this block. */
function cellOf(block: number, money: readonly Money[]): PaymentRequest["first"] {
  const { ledger } = fixed("", {}, money);
  const [cell] = ledger.at(20_000).cells.filter((each) => each.block === BigInt(block)) as [LiveCell];
  return cell.out_point;
}

const THREE: readonly Money[] = [[100, 1, 200], [200, 1, 200], [300, 1, 200]];
const MANY = Array.from({ length: 12 }, (_, i): Money => [1_000 + ((i * 7) % 5), i, 61 + i, 70.12345678, 99.5]);

const REQUESTS: Record<string, Fixed> = {
  "one-cell": fixed("One cell is enough, and the rest comes back.", {}, [[100, 1, 1000]]),
  "oldest-first": fixed(
    "The oldest cells first: by block, then by place, then by output.",
    { group: groupOf("multisig-genesis"), amount: 300n * CKB },
    [[300, 1, 100], [100, 9, 100, 100], [100, 10, 100], [200, 3, 150.5]],
  ),
  "nothing-left": fixed(
    "All that the cells hold but the fee, so nothing comes back.",
    { group: groupOf("multisig-2024", 1, 2), amount: 400n * CKB - 536n },
    [[100, 1, 200], [200, 1, 200], [300, 1, 5000]],
  ),
  "miners-reward": fixed(
    "The group mined block 5,000: its reward can be spent 7,200 blocks later, after what came in with block 12,000.",
    { amount: 400n * CKB },
    [[5_000, 0, 300], [12_000, 1, 300], [12_300, 1, 300]],
  ),
  "nodes-apart": fixed("One node is behind, so block 300's cell isn't old enough yet.", { amount: 250n * CKB }, THREE, (ledger) => [
    ledger.at(310),
    ledger.at(20_000),
  ]),
  "one-node-misses": fixed("A cell that only one node lists is left out.", { amount: 250n * CKB }, THREE, (ledger) => [
    ledger.at(20_000),
    without(ledger.at(20_000), 200n),
  ]),
  "named-cell": fixed(
    "The request names its first cell: it's spent although there's an older one.",
    { first: cellOf(200, THREE) },
    THREE,
  ),
  "unknown-payee": fixed(
    "The payee's lock is one that this program doesn't know, and its cell needs 141 CKB.",
    { payee: addressOf({ ...UNKNOWN_LOCK, args: repeat("5a", 100) }), amount: 141n * CKB },
    THREE,
  ),
  "group-to-group": fixed(
    "One group pays another.",
    { group: groupOf("multisig-genesis", 1, 1, [21]), payee: addressOf(groupOf("multisig-v2", 2, 3, [1, 2, 3, 4, 5]).lock), amount: 123_456_789_012n },
    [[100, 1, 5000]],
  ),
  "many-cells": fixed(
    "Fifteen of twenty members sign for many small cells.",
    { group: groupOf("multisig-v2", 3, 15, Array.from({ length: 20 }, (_, i) => i + 1)), amount: 2_000n * CKB },
    MANY,
  ),
  "wait-for-a-node": fixed("One node lacks the oldest cell.", {}, THREE, (ledger) => [
    without(ledger.at(20_000), 100n),
    ledger.at(20_000),
  ]),
  "wait-for-a-block": fixed("The money is there, and it's enough with block 20,014.", { amount: 700n * CKB }, [...THREE, [19_990, 1, 500]]),
  "too-little-left": fixed("What's left would be too little for a cell.", { amount: 560n * CKB }, THREE),
  "too-little-money": fixed("More than the group has.", { payee: addressOf(PAYEE), amount: 1_000n * CKB }, THREE),
};

/** An integer that JSON can't hold for sure is a text with an n after it. */
const textOf = (value: unknown): string =>
  `${JSON.stringify(value, (_, each: unknown) => (typeof each === "bigint" ? `${each}n` : each), 2)}\n`;

const write = (name: string, content: string | Uint8Array) =>
  writeFileSync(new URL(name, import.meta.url), content);

for (const [name, { about, request, nodes, ledger }] of Object.entries(REQUESTS)) {
  const chosen = choose(request, nodes);
  const answer = chosen.outcome === "chosen" ? build(request, chosen.cells, ledger.transactions) : chosen;
  const earlier = Object.fromEntries(ledger.transactions);
  if (answer.outcome === "built") write(`${name}.payment.json`, answer.file);
  const cells = chosen.outcome === "chosen" ? chosen.cells.map(({ out_point }) => out_point) : [];
  write(`${name}.request.json`, textOf({ about, request, nodes, earlier, answer: answer.outcome === "built" ? { outcome: "built", cells } : answer }));
}
