// A group that somebody has typed in. From the same settings, Neuron and ckb-cli have made the same one; every mistake
// stands beside its field; and whatever passes here is a group for the rules and for Neuron too.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { bech32 } from "@scure/base";

import { codeOf, typedCode } from "../src/words/setup/code.ts";
import { encodeAddress } from "../src/engine/address.ts";
import { membersOf } from "../src/group/members.ts";
import { looksOf } from "../src/group/text.ts";
import { settingsForNeuron } from "../src/neuron/settings.ts";
import type { ChangeForm, GroupForm } from "../src/program/setup-calls.ts";
import { keyOf, lockIn } from "../src/setup/keys.ts";
import { readChangeForm, readGroupForm } from "../src/words/setup/index.ts";
import { singleKey } from "./build.ts";
import { AT, MINUTE, itemIn, written } from "./group/items.ts";
import { Random } from "./random.ts";
import { FORM } from "./setup/scenes.ts";

const people = (addresses: readonly string[]): GroupForm["people"] => addresses.map((address, i) => ({ name: `Member ${i}`, address, chat: "" }));
const groupIn = (form: GroupForm) => {
  const read = readGroupForm(form);
  assert.ok("content" in read, JSON.stringify(read));
  return read.content;
};

/** What ckb-cli 2.0 wrote for the tests of the engine: settings, and the address that it made of them. */
const FROM_CKB_CLI = [
  { args: "0x593b2fc595771b0c3ebb9449e902f59e54afa135", lock: "multisig-genesis", first: 0, threshold: 2, addresses: ["ckt1qyqd7trh790ytqu08xpnn8ak83a4c4m26hlqacnq2c", "ckt1qyqgnyvfzpr0zq4t5eqakc89n8ve3cjy50lq82mfxw", "ckt1qyqpurk53mxulvrpdj6qe67t6zccks8xu5ls4504pe"] },
  { args: "0x593b2fc595771b0c3ebb9449e902f59e54afa135", lock: "multisig-v2", first: 0, threshold: 2, addresses: ["ckt1qyqd7trh790ytqu08xpnn8ak83a4c4m26hlqacnq2c", "ckt1qyqgnyvfzpr0zq4t5eqakc89n8ve3cjy50lq82mfxw", "ckt1qyqpurk53mxulvrpdj6qe67t6zccks8xu5ls4504pe"] },
] as const;

test("a group that's typed in has the address that Neuron and ckb-cli make for it", () => {
  const neuron = JSON.parse(readFileSync(new URL("./neuron/real/settings.json", import.meta.url), "utf8")) as {
    readonly multisig_configs: Readonly<Record<string, { readonly sighash_addresses: readonly string[]; readonly require_first_n: number; readonly threshold: number; readonly lockCodeHash: string }>>;
  };
  const all = Object.entries(neuron.multisig_configs);
  assert.ok(all.length > 1);
  for (const [name, { sighash_addresses, require_first_n, threshold, lockCodeHash }] of all) {
    const lock = lockCodeHash.startsWith("0x5c5069eb") ? "multisig-genesis" : "multisig-v2";
    const { lock: found } = groupIn({ ...FORM, people: people(sighash_addresses), first: require_first_n, threshold: `${threshold}`, lock, me: 0 });
    assert.equal(`${found.args}_${found.code_hash.slice(2, 10)}`, name);
    assert.equal(found.code_hash, lockCodeHash);
  }
  for (const { args, lock, first, threshold, addresses } of FROM_CKB_CLI) {
    assert.equal(groupIn({ ...FORM, people: people(addresses), first, threshold: `${threshold}`, lock, me: 0 }).lock.args, args);
  }
});

test("an address in the short form of before stands for the same lock, and no broken one for any", () => {
  // The two examples of RFC 0021: one person's key in both forms, and a group.
  const [short, full, group] = ["ckb1qyqt8xaupvm8837nv3gtc9x0ekkj64vud3jqfwyw5v", "ckb1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqdnnw7qkdnnclfkg59uzn8umtfd2kwxceqxwquc4", "ckb1qyq5lv479ewscx3ms620sv34pgeuz6zagaaqklhtgg"];
  assert.deepEqual(lockIn(short), lockIn(full));
  assert.equal(lockIn(short)?.network, "mainnet");
  assert.equal(lockIn(short)?.script.args, "0xb39bbc0b3673c7d36450bc14cfcdad2d559c6c64");
  const its = lockIn(group)?.script;
  assert.ok(its !== undefined && its.args === "0x4fb2be2e5d0c1a3b8694f832350a33c1685d477a" && keyOf(its) === null);
  // Somebody can put a right checksum to anything.
  const made = (...bytes: readonly number[]) => lockIn(bech32.encode("ckt", bech32.toWords(Uint8Array.from(bytes)), 1_000));
  const key = Array.from({ length: 20 }, (_, i) => i);
  assert.ok(made(1, 0, ...key) !== null && made(1, 1, ...key) !== null);
  for (const wrong of [[], [1], [1, 0], [1, 0, ...key.slice(1)], [1, 0, ...key, 1], [1, 2, ...key], [2, 0, ...key], [4, 0, ...key]]) assert.equal(made(...wrong), null, `${wrong}`);
  const letters = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
  for (const text of [short, full, group]) {
    for (let at = 4; at < text.length; at += 1) {
      for (const letter of letters) if (letter !== text[at]) assert.equal(lockIn(text.slice(0, at) + letter + text.slice(at + 1)), null);
      assert.equal(lockIn(text.slice(0, at) + text.slice(at + 1)), null, `without letter ${at}`);
      for (const letter of letters) assert.equal(lockIn(text.slice(0, at) + letter + text.slice(at)), null, `with ${letter} at ${at}`);
    }
  }
});

test("an address that somebody forgot is a mistake, and doesn't make a group in which fewer can sign", () => {
  const withSams = (address: string | null) => readGroupForm({ ...FORM, people: FORM.people.map((each, i) => (i === 2 ? { ...each, address } : each)) });
  for (const forgotten of ["", " \n"]) {
    const read = withSams(forgotten);
    assert.ok("outcome" in read, "no group");
    assert.deepEqual(read.people.map(({ address }) => address), [undefined, undefined, "Put in their address. Neuron shows it to them under “Receive”.", undefined]);
  }
  // Whoever has no key says so.
  const read = withSams(null);
  assert.ok("content" in read && read.content.config.public_key_hashes.length === 2 && read.content.seats[2]?.signer === undefined);
});

test("two names that a person can't tell apart are the same name", () => {
  const same = [
    ["Kai", "kai", "KAI", " K a i ", "Kai\u200b", "K\u00adai", "\uff2b\uff41\uff49", "\u041aai", "K\u0430i", "Ka\u0456", "\u039a\u03b1\u03b9", "Kai\u3164"],
    ["Zo\u00eb", "Zoe\u0308", "ZO\u00cb"],
    ["\ufb01n", "fin"],
  ];
  for (const [name = "", ...others] of same) for (const other of others) assert.equal(looksOf(other), looksOf(name), JSON.stringify(other));
  const others = ["Kai", "Lin", "Kay", "Kaj", "Zoe", "Zo\u00eb", "\u51ef", "\u5f00", "\u0418\u0432\u0430\u043d", "Ivan"];
  assert.equal(new Set(others.map(looksOf)).size, others.length);
  // In a form both of them are marked, and nobody else.
  const read = readGroupForm({ ...FORM, people: FORM.people.map((each, i) => (i === 3 ? { ...each, name: "\u041a\u0410I" } : each)) });
  assert.ok("outcome" in read);
  assert.deepEqual(read.people.map(({ name }) => name !== undefined), [true, false, false, true]);
});

// Whatever somebody types.

const HOSTILE = ["", " ", "\u0000", "\n", "\u202eabc", "\u2028", "\ud800", "\u200b", "a".repeat(41), "x".repeat(10_000), "__proto__", "constructor", "<b>", "\u{1f600}".repeat(41), "\u{1f600}", "-1", "2.0", "1e2", "0x2", "\uff12", "999", "00", "https://", "wss://a@b.example", "wss://relay.example", "https://chat.example/\u202e"];
const NAMES = ["Kai", "Lin", "Sam", "Rui", "Ada", "Ben", "Cleo", "\u51ef", "\u{1f600}", "O'Neil, \"Kai\""];

function randomForm(random: Random): GroupForm {
  const odd = (right: string, chance = 0.05): string => (random.chance(chance) ? random.pick(HOSTILE) : right);
  const names = random.shuffled(NAMES);
  const count = random.chance(0.05) ? random.int(15, 24) : random.int(1, 6);
  const keys = random.shuffled(Array.from({ length: 30 }, (_, i) => i + 1));
  const network = random.chance(0.05) ? "mainnet" : "testnet";
  const all = Array.from({ length: count }, (_, i) => ({
    name: odd(names[i] ?? `Member ${i}`),
    address: random.chance(0.3) ? null : odd(encodeAddress(singleKey(random.chance(0.05) ? 1 : (keys[i] ?? 1)), network)),
    chat: random.chance(0.7) ? "" : odd(`${100_000_000_000_000_000n + BigInt(random.chance(0.05) ? 0 : i)}`),
  }));
  const signers = all.filter(({ address }) => address !== null).length;
  return {
    name: odd("Treasury"),
    people: all,
    threshold: odd(`${random.int(1, Math.max(1, signers))}`),
    first: random.chance(0.8) ? 0 : random.int(0, 3),
    lock: random.pick(["multisig-v2", "multisig-genesis"]),
    me: random.chance(0.05) ? random.pick([null, -1, 99, 0.5]) : random.int(0, count - 1),
    chat: random.chance(0.5) ? "" : odd("https://discord.com/api/webhooks/111111111111111111/abcd"),
    relays: random.chance(0.1) ? random.pick(HOSTILE) : Array.from({ length: random.int(1, 5) }, (_, i) => `wss://${i}.relay.example${random.pick(["", "/", "/x"])}`).join(random.pick([" ", "\n", ", "])),
  };
}

test("a number in the chat belongs to one person, and all who share one are told so", () => {
  const shared = "123456789012345678";
  const read = readGroupForm({ ...FORM, people: FORM.people.map((each, i) => (i === 0 || i === 3 ? { ...each, chat: ` ${shared} ` } : each)) });
  assert.ok("outcome" in read);
  const twice = "This number stands here twice. Each person has one of their own.";
  assert.deepEqual(read.people?.map((each) => each.chat), [twice, undefined, undefined, twice]);
});

test("whatever is typed is refused with the reason, or makes a group that the rules and Neuron take", () => {
  const random = new Random(28);
  const count = { groups: 0, mistakes: 0, changes: 0, refused: 0 };
  for (let i = 0; i < 2_000; i += 1) {
    const form = randomForm(random);
    const read = readGroupForm(form);
    if ("outcome" in read) {
      assert.ok([read.fields, ...read.people].some((each) => Object.keys(each).length > 0), `no reason for ${JSON.stringify(form)}`);
      count.mistakes += 1;
      continue;
    }
    count.groups += 1;
    const { content, me } = read;
    assert.ok(content.seats[me] !== undefined && content.seats.length === form.people.length);
    // One in twenty: signing takes a while.
    if (i % 20 !== 0) continue;
    const first = itemIn(written({ type: "group", group: null, content }, 1).text);
    assert.equal(settingsForNeuron([{ group: content, name: content.name }]).outcome, "written");
    const names = random.shuffled(["Ada", "Ben", "Cleo", "Dan"]);
    const change: ChangeForm = {
      name: random.chance(0.1) ? random.pick(HOSTILE) : "Garden club",
      people: [...content.seats.map(({ name, chat }) => ({ name: random.chance(0.05) ? random.pick(HOSTILE) : name, chat: chat ?? "" })), ...names.slice(0, random.int(0, 2)).map((name) => ({ name: `${name} the new one`, chat: "" }))],
      chat: random.pick([null, "", "https://discord.com/api/webhooks/222222222222222222/efgh"]),
    };
    const changed = readChangeForm(change, content);
    if ("outcome" in changed) {
      count.refused += 1;
      continue;
    }
    const second = itemIn(written({ type: "group", group: first.id, content: changed.content }, 1, AT + MINUTE).text);
    const known = membersOf([first, second], first.id);
    assert.ok(known !== null && known.ignored.size === 0);
    assert.deepEqual(known.group, changed.content);
    assert.deepEqual([known.group.lock, known.group.relays, known.group.chat], [content.lock, content.relays, change.chat === null ? content.chat : change.chat === "" ? undefined : change.chat]);
    count.changes += 1;
  }
  assert.ok(count.groups > 500 && count.mistakes > 500 && count.changes > 15 && count.refused > 1, JSON.stringify(count));
});

test("the group's code is the first 80 bits of its id, and is taken as somebody types it who hears it", () => {
  const letters = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
  const ids = ["0".repeat(64), "f".repeat(64), ...Array.from({ length: 50 }, (_, i) => createHash("sha256").update(`${i}`).digest("hex"))];
  for (const id of ids) {
    let [rest, wanted] = [BigInt(`0x${id.slice(0, 20)}`), ""];
    for (let i = 0; i < 16; i += 1) [rest, wanted] = [rest >> 5n, letters[Number(rest & 31n)] + wanted];
    assert.equal(codeOf(id), wanted);
    // One bit more or less among the first 80 makes another code.
    for (const at of [0, 19]) assert.notEqual(codeOf(id.slice(0, at) + (Number.parseInt(id[at]!, 16) ^ 1).toString(16) + id.slice(at + 1)), wanted);
    assert.equal(typedCode(` ${wanted.toUpperCase().replaceAll("0", "o").replaceAll("L", "1").replace(/(.{4})/g, "$1-")}\n`), wanted);
    assert.equal(typedCode(wanted.replaceAll("l", "I")), wanted);
    for (const wrong of ["", wanted.slice(1), `${wanted}q`, `${wanted.slice(1)}b`]) assert.equal(typedCode(wrong), null, wrong);
  }
});
