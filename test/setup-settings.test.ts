// The file with groups' settings: what Neuron and ckb-cli have written is read, and what Ringi can't have says why.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { encodeAddress } from "../src/engine/address.ts";
import { codeOf } from "../src/engine/locks.ts";
import type { FoundGroup, GroupForm } from "../src/program/setup-calls.ts";
import { groupWith, keyOf, lockIn } from "../src/setup/keys.ts";
import { readSettings } from "../src/setup/settings.ts";
import { plain } from "../src/words/group/text.ts";
import { readGroupForm } from "../src/words/setup/index.ts";
import { singleKey } from "./build.ts";
import { Random } from "./random.ts";
import { RELAYS } from "./setup/scenes.ts";

const REAL = readFileSync(new URL("./neuron/real/settings.json", import.meta.url));
const fileOf = (configs: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify({ multisig_configs: configs }));
const read = (configs: unknown): readonly FoundGroup[] => {
  const found = readSettings(fileOf(configs), RELAYS);
  assert.ok(typeof found !== "string", String(found));
  return found;
};
const address = (key: number, network: "testnet" | "mainnet" = "testnet"): string => encodeAddress(singleKey(key), network);

/** An entry as Neuron writes it, for these keys. */
function entryOf(keys: readonly number[], threshold = 2, first = 0, lock: GroupForm["lock"] = "multisig-v2") {
  const hashes = keys.map((key) => keyOf(singleKey(key)) ?? assert.fail());
  const { args, code_hash } = groupWith(lock, hashes, first, threshold).lock;
  const entry = { sighash_addresses: keys.map((key) => address(key)), require_first_n: first, threshold, alias: "Garden club", lockCodeHash: code_hash };
  return { name: `${args}_${code_hash.slice(2, 10)}`, args, entry };
}

/** The lock of a found group, once somebody has written the names. */
function lockOf({ form }: FoundGroup): string {
  assert.ok(form !== null);
  const typed = readGroupForm({ ...form, name: "x", people: form.people.map((each, i) => ({ ...each, name: `Member ${i}` })), me: 0 });
  assert.ok("content" in typed, JSON.stringify(typed));
  return `${typed.content.lock.args}_${typed.content.lock.code_hash.slice(2, 10)}`;
}

test("Neuron's own file: every group in it comes back as a form, and makes the same group again", () => {
  const { multisig_configs } = JSON.parse(REAL.toString()) as { readonly multisig_configs: Readonly<Record<string, { readonly alias: string; readonly threshold: number }>> };
  const found = readSettings(REAL, RELAYS);
  assert.ok(typeof found !== "string" && found.length > 1);
  assert.deepEqual(found.map(lockOf), Object.keys(multisig_configs));
  assert.deepEqual(found.map(({ name }) => plain(name)), Object.values(multisig_configs).map(({ alias }) => alias));
  for (const { form, address: its, addresses, rule } of found) {
    assert.ok(its !== null && plain(rule).includes("sign") && form?.relays === RELAYS && form.me === null);
    assert.ok(form.people.every(({ name, chat }) => name === "" && chat === ""));
    assert.deepEqual(addresses.map(({ text }) => text), form.people.map(({ address }) => address));
  }
});

test("ckb-cli's file: the short addresses, and the lock by its own word for it, by the entry's name, or the new one if there's neither", () => {
  const addresses = ["ckt1qyqd7trh790ytqu08xpnn8ak83a4c4m26hlqacnq2c", "ckt1qyqgnyvfzpr0zq4t5eqakc89n8ve3cjy50lq82mfxw", "ckt1qyqpurk53mxulvrpdj6qe67t6zccks8xu5ls4504pe"];
  const args = "0x593b2fc595771b0c3ebb9449e902f59e54afa135";
  const entry = { sighash_addresses: addresses, require_first_n: 0, threshold: 2 };
  const [older, newer] = [codeOf("multisig-genesis").code_hash, codeOf("multisig-v2").code_hash];
  const locks: [string, object, string][] = [
    [args, { lock_code_hash: older }, older],
    [args, { lock_code_hash: newer }, newer],
    [args, {}, newer],
    [`${args}_${older.slice(2, 10)}`, {}, older],
    [`${args}_${older.slice(2, 10)}`, { lockCodeHash: newer }, newer],
  ];
  for (const [name, more, wanted] of locks) assert.deepEqual(read({ [name]: { ...entry, ...more } }).map(lockOf), [`${args}_${wanted.slice(2, 10)}`], JSON.stringify(more));
  // The whole file of a transaction, as ckb-cli writes it.
  const whole = readSettings(new TextEncoder().encode(JSON.stringify({ transaction: { version: "0x0" }, multisig_configs: { [args]: { ...entry, lock_code_hash: older } }, signatures: {} })), RELAYS);
  assert.ok(typeof whole !== "string" && whole[0]?.form !== null);
  // Neuron shows none of the short ones any more.
  assert.deepEqual(whole[0]?.addresses.map(({ text }) => keyOf(lockIn(text)?.script ?? assert.fail())), addresses.map((each) => keyOf(lockIn(each)?.script ?? assert.fail())));
  assert.ok(whole[0]?.addresses.every(({ text }) => text.startsWith("ckt1q") && text.length === 97));
});

test("a group that Ringi can't have says why, and the others in the same file are there", () => {
  const { name, args, entry } = entryOf([21, 22, 23]);
  const many = entryOf(Array.from({ length: 21 }, (_, i) => 100 + i));
  const cases: [string, unknown, RegExp][] = [
    [name, { ...entry, lockCodeHash: `0x${"ab".repeat(32)}` }, /a lock that Neuron doesn't know/],
    [name, { ...entry, lockCodeHash: 7 }, /a lock that Neuron doesn't know/],
    [name, { ...entry, sighash_addresses: [address(21), address(22, "mainnet"), address(23)] }, /on mainnet/],
    [name, { ...entry, sighash_addresses: [address(21), "ckt1", address(23)] }, /isn't one person's/],
    [name, { ...entry, sighash_addresses: [address(21), encodeAddress(groupWith("multisig-v2", [keyOf(singleKey(21))!], 0, 1).lock, "testnet"), address(23)] }, /isn't one person's/],
    [name, { ...entry, sighash_addresses: "ckt1" }, /isn't one person's/],
    [name, { ...entry, sighash_addresses: [address(21), address(22), address(21)] }, /twice/],
    [name, { ...entry, threshold: 4 }, /needs more signatures than it has members/],
    [name, { ...entry, threshold: 0 }, /can't be right in this file/],
    [name, { ...entry, threshold: "2" }, /can't be right in this file/],
    [name, { ...entry, require_first_n: 3 }, /can't be right in this file/],
    [name, { ...entry, sighash_addresses: [] }, /needs more signatures than it has members/],
    [many.name, many.entry, /more than 20 members/],
    [name, { ...entry, threshold: 1 }, /changed or damaged/],
    [name, { ...entry, sighash_addresses: entry.sighash_addresses.toReversed() }, /changed or damaged/],
    ["Garden club", entry, /changed or damaged/],
    [args.replace(/.$/, (last) => (last === "0" ? "1" : "0")), entry, /changed or damaged/],
    [name, null, /isn't one person's/],
    [name, [], /isn't one person's/],
  ];
  const fine = entryOf([31, 32], 1, 1, "multisig-genesis");
  for (const [its, each, why] of cases) {
    const found = read({ [its]: each, [fine.name]: fine.entry });
    assert.equal(found.length, 2);
    assert.ok(found[0]?.form === null && found[0].address === null);
    assert.match(plain(found[0].why), why, JSON.stringify(each)?.slice(0, 300));
    assert.equal(lockOf(found[1]!), fine.name);
  }
});

test("a file that's too large, another one, an empty one and one with too many groups are named, and nothing brings it to a stop", () => {
  const text = (content: string) => readSettings(new TextEncoder().encode(content), RELAYS);
  assert.equal(readSettings(new Uint8Array(1_000_001), RELAYS), "settings.large");
  for (const each of ["", "null", "7", "[]", "{}", '"x"', "{", '{"multisig_configs":[]}', '{"multisig_configs":"x"}', '{"multisig_configs":null}']) assert.equal(text(each), "settings.form", each);
  assert.equal(readSettings(Uint8Array.of(0xff, 0xfe, 0x7b), RELAYS), "settings.form");
  assert.equal(text('{"multisig_configs":{}}'), "settings.none");
  assert.equal(readSettings(fileOf(Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`${i}`, {}]))), RELAYS), "settings.too-many");
  const random = new Random(5);
  const { name, entry } = entryOf([21, 22, 23]);
  const ODD: readonly unknown[] = [null, 7, -1, 1e300, "", "ckt1", "__proto__", [], [null], {}, { toString: 1 }, true, ["ckt1", 7]];
  const odd = (): unknown => random.pick(ODD);
  for (let i = 0; i < 3000; i += 1) {
    const wrong = Object.fromEntries(Object.entries({ ...entry, lock_code_hash: null }).map(([field, value]) => [field, random.chance(0.4) ? odd() : value]));
    const found = readSettings(fileOf({ [random.pick([name, "", "__proto__", "x_y"])]: wrong }), RELAYS);
    assert.ok(typeof found !== "string" || found === "settings.none", String(found));
    for (const each of typeof found === "string" ? [] : found) if (each.form !== null) assert.equal(lockOf(each), name);
  }
});
