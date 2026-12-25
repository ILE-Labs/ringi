// What the running program knows and remembers, piece by piece and without a program: when a payment is past for good,
// and what its notes may look like.

import assert from "node:assert/strict";
import { test } from "node:test";

import type { Hex } from "../src/engine/sheet.ts";
import type { NodeSays } from "../src/group/index.ts";
import { Memory } from "../src/program/memory.ts";
import { readNotes } from "../src/program/notes.ts";
import type { Json } from "../src/store/index.ts";

const hash = (i: number): Hex => `0x${`${i}`.padStart(64, "0")}`;

test("a payment is past once both nodes have it, or another one with its money, 24 deep in the same block", () => {
  const memory = new Memory("01".repeat(32), "02".repeat(32));
  const [payment, cell, elsewhere] = [hash(1), hash(2), hash(3)];
  /** A node that has one payment in a block, with so many blocks on top. */
  const node = (name: Hex, spent: Hex, deep: number, block = hash(50)): NodeSays =>
    ({
      tip: 100n + BigInt(deep),
      past: [{ hash: name, transaction: { inputs: [{ previous_output: { tx_hash: spent, index: "0x0" } }] }, block: { number: 100n, hash: block } }],
    }) as unknown as NodeSays;
  const cases: readonly (readonly [string, NodeSays | null, NodeSays | null, boolean])[] = [
    ["it's deep enough at both", node(payment, elsewhere, 24), node(payment, elsewhere, 25), true],
    ["one that spent its money is", node(hash(4), cell, 24), node(hash(4), cell, 24), true],
    ["one node isn't there yet", node(payment, elsewhere, 24), node(payment, elsewhere, 23), false],
    ["the other isn't there yet", node(payment, elsewhere, 23), node(payment, elsewhere, 24), false],
    ["they have it in two different blocks", node(payment, elsewhere, 24), node(payment, elsewhere, 24, hash(51)), false],
    ["each names another one that spent its money", node(hash(4), cell, 24), node(hash(5), cell, 24), false],
    ["one node is silent", node(payment, elsewhere, 24), null, false],
    ["the other one is", null, node(payment, elsewhere, 24), false],
    ["it's another payment, with other money", node(hash(4), elsewhere, 24), node(hash(4), elsewhere, 24), false],
  ];
  for (const [what, one, two, isPast] of cases) {
    memory.nodes = [one, two];
    assert.equal(memory.isPast({ payment, cells: [{ tx_hash: cell, index: "0x0" }] }), isPast, what);
  }
});

test("a note that can't be read as what it should be is as good as none", () => {
  const nothing = { byHand: [], given: [], back: [], missing: [] };
  const cell = { tx_hash: hash(1), index: "0x0" };
  const given = { payment: hash(2), request: "ab".repeat(32), cells: [cell], placed: null, isOver: false, isLast: false };
  const name = `given ${hash(2)}`;
  const from = (key: string, value: Json) => readNotes(new Map([[key, value]]));
  assert.deepEqual(from(name, given), { ...nothing, given: [given] });
  assert.deepEqual(from(`by hand ${hash(2)}`, true), { ...nothing, byHand: [hash(2)] });
  assert.deepEqual(from("missing", [{ cell, since: "12" }]), { ...nothing, missing: [{ cell, since: 12n }] });
  const wrong: readonly (readonly [string, Json])[] = [
    [name, null],
    [name, true],
    [name, { ...given, payment: hash(3) }],
    [name, { ...given, request: "?" }],
    [name, { ...given, cells: null }],
    [name, { ...given, cells: [cell, null] }],
    [name, { ...given, cells: [{ ...cell, index: "0x00" }] }],
    ["given ", { ...given, payment: "" }],
    ["by hand 0x12", true],
    ["missing", null],
    ["missing", [null, {}, { cell }, { cell, since: "-1" }, { cell: { tx_hash: "0x12", index: "0x0" }, since: "12" }]],
    ["something else", true],
  ];
  for (const [key, value] of wrong) assert.deepEqual(from(key, value), nothing, `${key}: ${JSON.stringify(value)}`);
});
