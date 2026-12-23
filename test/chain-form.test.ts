// The forms that every answer of a node has to pass, field by field, before anything in it is used.

import assert from "node:assert/strict";
import { test } from "node:test";

import { big, bytes, hash, listOf, oneOf, orNull, rawTransaction, record, script, small, uint, type Form } from "../src/chain/form.ts";
import { NodeTrouble } from "../src/chain/nodes.ts";
import { GROUP, money } from "./chain/story.ts";
import { repeat } from "./build.ts";

const takes = (form: Form<unknown>, values: readonly unknown[]) => {
  for (const value of values) assert.deepEqual(form(value), value, JSON.stringify(value));
};
const refuses = (form: Form<unknown>, values: readonly unknown[]) => {
  for (const value of values) {
    const isNonsense = (error: unknown) => error instanceof NodeTrouble && error.trouble === "nonsense";
    assert.throws(() => form(value), isNonsense, String(JSON.stringify(value)));
  }
};
const NEVER = [undefined, null, true, 0, 1, "", " ", [], {}, ["0x0"], ["0x00"], { length: 4 }];

test("bytes: 0x and two small digits for each", () => {
  takes(bytes(), ["0x", "0x00", "0xab12", repeat("0f", 1000)]);
  refuses(bytes(), [...NEVER, "0", "00", "ab12", "0X00", "0x0", "0x123", "0xAB", "0xzz", "0x0x", " 0x00", "0x00 ", "0x00\n", "0x００"]);
  takes(hash, [repeat("00", 32), repeat("9f", 32)]);
  refuses(hash, [...NEVER, "0x", repeat("9f", 31), repeat("9f", 33), "9f".repeat(33), repeat("9F", 32)]);
});

test("whole numbers: 0x, no zero in front, and no more bits than there may be", () => {
  takes(uint(32), ["0x0", "0x1", "0xa0", "0xffffffff"]);
  refuses(uint(32), [...NEVER, "0", "1", "10", "0x", "0x00", "0x01", "0xA", "0x100000000", "-0x1", "0x-1", "0x1.0", "0x1e+", "0x1 ", "0X1"]);
  takes(uint(64), ["0xffffffffffffffff"]);
  refuses(uint(64), ["0x10000000000000000"]);
  assert.deepEqual([small("0xffffffff"), big("0xffffffffffffffff")], [4294967295, 18446744073709551615n]);
  refuses(small, [...NEVER, "0x100000000", "7"]);
  refuses(big, [...NEVER, "0x10000000000000000", "7"]);
});

test("words, lists and objects", () => {
  takes(oneOf("yes", "no"), ["yes", "no"]);
  refuses(oneOf("yes", "no"), [...NEVER, "Yes", "yes ", "maybe", ["yes"], "toString"]);
  takes(orNull(hash), [null, repeat("00", 32)]);
  refuses(orNull(hash), [undefined, "0x", "null"]);
  takes(listOf(small, 2), [[]]);
  assert.deepEqual(listOf(small, 2)(["0x1", "0x2"]), [1, 2]);
  refuses(listOf(small, 2), [undefined, null, {}, "0x1", { 0: "0x1", length: 1 }, ["0x1", "0x2", "0x3"], ["0x1", null]]);
  const form = record({ a: small, b: orNull(small) });
  const read = form({ a: "0x1", b: null, c: "more" });
  assert.deepEqual([read, Object.isFrozen(read)], [{ a: 1, b: null }, true], "what nobody asked for is left out");
  refuses(form, [...NEVER, { a: "0x1" }, { b: null }, { a: null, b: null }]);
});

test("scripts and whole transactions", () => {
  takes(script, ["data", "type", "data1", "data2"].map((hash_type) => ({ ...GROUP, hash_type })));
  refuses(script, [...NEVER, ...["data3", "Type", "", null, 1].map((hash_type) => ({ ...GROUP, hash_type }))]);
  refuses(script, [{ ...GROUP, args: "0x1" }, { ...GROUP, code_hash: "0x" }]);
  const { witnesses, ...tx } = money([200], GROUP, {}, "0x1234");
  takes(rawTransaction, [tx]);
  assert.deepEqual(rawTransaction({ ...tx, witnesses, hash: "0x" }), tx);
  for (const field of Object.keys(tx)) refuses(rawTransaction, [{ ...tx, [field]: undefined }, { ...tx, [field]: {} }]);
  const dep = { out_point: { tx_hash: repeat("00", 32), index: "0x0" }, dep_type: "dep_group" };
  takes(rawTransaction, [{ ...tx, cell_deps: [dep, { ...dep, dep_type: "code" }], header_deps: [repeat("00", 32)] }]);
  refuses(rawTransaction, [{ ...tx, cell_deps: [{ ...dep, dep_type: "group" }] }, { ...tx, header_deps: ["0x00"] }]);
});
