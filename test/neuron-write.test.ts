// The files that this program writes for Neuron: a payment to sign, and a group's settings.

import assert from "node:assert/strict";
import { test } from "node:test";

import { finish, type Hex, type Payment, type Script } from "../src/engine/index.ts";
import { ckbHash } from "../src/engine/hash.ts";
import { MOST_BYTES } from "../src/neuron/limits.ts";
import type { Reason } from "../src/neuron/reasons.ts";
import { settingsForNeuron, type NamedGroup } from "../src/neuron/settings.ts";
import { writeForNeuron } from "../src/neuron/write.ts";
import {
  QUANTUM_CODE_HASHES,
  UNKNOWN_LOCK,
  addSignatures,
  config,
  configKey,
  keyHash,
  sample,
  seal,
  sign,
  singleKey,
} from "./build.ts";
import { groupOf, MULTISIGS } from "./chain.ts";
import { filed, opened, paymentOf, signedBy, type Made } from "./neuron/payments.ts";
import { NEURON, OTHERS, OURS, SAVED, SENT, bytesIn, paymentIn, valueIn } from "./neuron/real.ts";
import type { Loose } from "./vectors.ts";

const textOf = (file: Uint8Array): string => new TextDecoder().decode(file);

function written(payment: Payment, member: Hex): Loose {
  const answer = writeForNeuron(payment, member);
  assert.ok(answer.outcome === "written", answer.outcome === "can't" ? answer.sentence : "");
  assert.equal(answer.file.some((byte) => byte > 0x7f), false);
  return { ...JSON.parse(textOf(answer.file)), last: answer.last };
}

function refused(payment: Payment, member: Hex, reason: Reason): void {
  const answer = writeForNeuron(payment, member);
  assert.equal(answer.outcome === "can't" ? answer.reason : answer.outcome, reason);
  assert.ok(Object.isFrozen(answer));
}

const KEYS = [11, 12, 13];
/** Where testnet and mainnet keep the new lock's program: it shows which of the two a payment is for. */
const TESTNET: Hex = "0x2eefdeb21f3a3edf697c28a52601b4419806ed60bb427420455cc29a090b26d5";
const MAINNET: Hex = "0x6888aa39ab30c570c2c30d9d5684d3769bf77265a7973211a3c087fe8efbf738";
const depsAt = (...hashes: Hex[]) =>
  hashes.map((tx_hash) => ({ out_point: { tx_hash, index: "0x0" }, dep_type: "dep_group" }));
/** The member at a position of the tests' usual group. */
const member = (at: number, keys: readonly number[] = KEYS): Hex => keyHash(keys[at] ?? 0);

test("the file for Neuron is the one that the real Neuron opened, byte for byte", () => {
  for (const name of OURS) {
    const answer = writeForNeuron(paymentIn(name), NEURON);
    assert.ok(answer.outcome === "written", name);
    assert.deepEqual(answer.file, bytesIn(`${name}/for-neuron.json`), name);
    assert.equal(answer.last, name.includes("last"), name);
  }
});

test("it holds the same as every other file that the real Neuron signed", () => {
  for (const name of [...SAVED, ...SENT]) {
    const { last, ...file } = written(paymentIn(name), NEURON);
    const real = valueIn(`${name}/for-neuron.json`);
    // Fields of our own that one of those files had, and that Neuron left out of its answer.
    delete real.ringi;
    delete real.transaction.ringi;
    const byHash = (a: Loose, b: Loose) => (a.hash < b.hash ? -1 : 1);
    file.context.sort(byHash);
    real.context.sort(byHash);
    assert.deepEqual(file, real, name);
    assert.equal(last, name.includes("last"), name);
  }
});

test("every cell that's spent has its witness, and they're empty before anybody signs", () => {
  for (const cells of [1, 2, 5, 50]) {
    const { payment } = paymentOf(groupOf(), cells);
    const { transaction, status, context, last } = written(payment, member(0));
    assert.equal(transaction.inputs.length, cells);
    assert.deepEqual(transaction.witnesses, Array(cells).fill("0x"));
    assert.deepEqual(transaction.signatures, {});
    assert.equal(transaction.hash, payment.transactionHash);
    assert.equal(status, "Unsigned");
    assert.equal(context.length, cells);
    assert.equal(last, false);
  }
});

test("a signature that the engine has checked goes in, under its member's name", () => {
  const made = signedBy(paymentOf(groupOf(), 3), KEYS, [2]);
  const [group] = made.payment.groups;
  assert.ok(group !== undefined && group.kind !== null);
  const { transaction, status, last } = written(made.payment, member(0));
  const script = `00000203${KEYS.map((key) => keyHash(key).slice(2)).join("")}`;
  assert.deepEqual(transaction.witnesses, [
    { lock: `0x${script}${sign(group.message, 13).slice(2)}` },
    "0x",
    "0x",
  ]);
  assert.deepEqual(transaction.signatures, { [group.lockHash]: [member(2)] });
  assert.equal(status, "PartiallySigned");
  assert.equal(last, true);
});

test("a wrong signature stays out, and so does its member's name", () => {
  const made = paymentOf(groupOf(), 2);
  const [group] = made.payment.groups;
  assert.ok(group !== undefined && group.kind !== null);
  const other = ckbHash((to) => to.bytes(group.message));
  const wrong: readonly [string, Record<Hex, Hex>][] = [
    ["over another message", { [member(1)]: sign(other, 12) }],
    ["another member's", { [member(1)]: sign(group.message, 13) }],
    ["a stranger's, under a member's name", { [member(1)]: sign(group.message, 99) }],
    ["a stranger's", { [keyHash(99)]: sign(group.message, 99) }],
    ["nothing but zeros", { [member(1)]: `0x${"00".repeat(65)}` }],
  ];
  for (const [what, signatures] of wrong) {
    const { payment } = filed(made, signatures);
    assert.equal(payment.dropped.length, 1, what);
    const { transaction, status } = written(payment, member(0));
    assert.deepEqual(transaction.signatures, {}, what);
    assert.deepEqual(transaction.witnesses, ["0x", "0x"], what);
    assert.equal(status, "Unsigned", what);
  }
  // Beside a right one, only the right one goes in.
  const { payment } = filed(made, { [member(1)]: sign(other, 12), [member(2)]: sign(group.message, 13) });
  const { transaction } = written(payment, member(0));
  assert.deepEqual(transaction.signatures, { [group.lockHash]: [member(2)] });
  assert.equal(transaction.witnesses[0].lock.length, 2 + 2 * (4 + 3 * 20 + 65));
});

test("only a member who can still sign gets a file", () => {
  const made = paymentOf(groupOf("multisig-v2", 1, 2));
  refused(made.payment, keyHash(99), "member.unknown");
  refused(made.payment, "0x", "member.unknown");
  // One of the group's two signatures has to be the first member's.
  const second = signedBy(made, KEYS, [1]).payment;
  refused(second, member(1), "member.signed");
  refused(second, member(2), "member.not-needed");
  assert.equal(written(second, member(0)).last, true);
  const first = signedBy(made, KEYS, [0]).payment;
  assert.equal(written(first, member(1)).last, true);
  assert.equal(written(first, member(2)).last, true);
  const ready = signedBy(made, KEYS, [0, 2]).payment;
  assert.equal(finish(ready).outcome, "finished");
  refused(ready, member(1), "member.not-needed");
});

/** The names in a file, as positions in the group. */
function positionsIn({ transaction }: Loose, keys: readonly number[]): number[] {
  const names: Hex[] = Object.values<Hex[]>(transaction.signatures).flat();
  const [first] = transaction.witnesses;
  const size = first === "0x" ? 0 : (first.lock.length - 2) / 2 - 4 - 20 * keys.length;
  assert.equal(size, 65 * names.length);
  return names.map((name) => keys.map(keyHash).indexOf(name));
}

test("the file never holds more signatures than the lock takes beside this member's", () => {
  const keys = [21, 22, 23, 24, 25, 26];
  const made = paymentOf(groupOf("multisig-v2", 2, 4, keys), 2);
  // Three of the members who aren't required have signed, and only two of their signatures have a place.
  const { payment } = signedBy(made, keys, [5, 4, 2]);
  for (const at of [0, 1]) {
    const file = written(payment, member(at, keys));
    assert.deepEqual(positionsIn(file, keys), [2, 4]);
    assert.equal(file.last, false);
  }
  refused(payment, member(3, keys), "member.not-needed");
  const later = signedBy(made, keys, [5, 4, 2, 1]).payment;
  const file = written(later, member(0, keys));
  assert.deepEqual(positionsIn(file, keys), [1, 2, 4]);
  assert.equal(file.last, true);
});

test("members whose signature the old lock rejects are neither asked nor counted", () => {
  const keys = Array.from({ length: 12 }, (_, i) => 21 + i);
  const old = paymentOf(groupOf("multisig-genesis", 0, 2, keys));
  refused(old.payment, member(10, keys), "member.unusable");
  const { payment } = signedBy(old, keys, [10]);
  const file = written(payment, member(3, keys));
  assert.deepEqual(positionsIn(file, keys), []);
  assert.equal(file.last, false);
  const both = signedBy(old, keys, [10, 11]).payment;
  assert.deepEqual(positionsIn(written(both, member(3, keys)), keys), [11]);
  // The new lock has no such fault.
  const now = paymentOf(groupOf("multisig-v2", 0, 2, keys));
  assert.deepEqual(positionsIn(written(signedBy(now, keys, [10]).payment, member(3, keys)), keys), [10]);
});

/** The payment after a change to its file, sealed again. */
function after({ sheet }: Made, change: (sheet: Loose) => void): Payment {
  const changed = structuredClone(sheet);
  change(changed);
  return opened(seal(changed)).payment;
}

test("a payment is refused if Neuron would sign another message for it, or none", () => {
  const made = paymentOf(groupOf(), 3);
  const witnesses = (...all: Hex[]) => after(made, ({ transaction }) => (transaction.witnesses = all));
  refused(witnesses("0x"), member(0), "payment.witnesses");
  refused(witnesses("0x", "0x"), member(0), "payment.witnesses");
  refused(witnesses("0x", "0x", "0x", "0x"), member(0), "payment.witnesses");
  refused(witnesses("0x", "0x", "0x00"), member(0), "payment.witnesses");
  // A first witness with something in it besides the lock.
  const filled: Hex = "0x180000001000000010000000140000000000000000000000";
  refused(witnesses(filled, "0x", "0x"), member(0), "payment.witnesses");
  assert.equal(writeForNeuron(witnesses("0x", "0x", "0x"), member(0)).outcome, "written");
});

test("a payment that spends more than one group's money is refused", () => {
  const file = sample();
  file.transaction.cell_deps = depsAt(TESTNET);
  addSignatures(file, 1, 11);
  refused(opened(file).payment, member(1), "payment.groups");
  // Nor one that spends nothing at all.
  const { sheet } = paymentOf(groupOf());
  sheet.transaction.inputs = [];
  sheet.transaction.witnesses = [];
  sheet.context = {};
  sheet.multisig_configs = {};
  refused(opened(sheet).payment, member(0), "payment.groups");
});

test("a payment is refused on mainnet, and when nothing says that it's on testnet", () => {
  const made = paymentOf(groupOf());
  const naming = (...hashes: Hex[]) =>
    after(made, ({ transaction }) => (transaction.cell_deps = depsAt(...hashes)));
  refused(naming(MAINNET), member(0), "payment.mainnet");
  refused(naming(), member(0), "payment.network");
  refused(naming(TESTNET, MAINNET), member(0), "payment.network");
  assert.equal(writeForNeuron(naming(TESTNET), member(0)).outcome, "written");
});

test("groups whose lock Neuron doesn't know are refused with the reason", () => {
  refused(paymentOf(groupOf("multisig-2024")).payment, member(0), "group.2024");
  // The other locks, in the place of the group's.
  const spending = (lock: Script, configs: Loose = {}): Payment =>
    after(paymentOf(groupOf()), (sheet) => {
      for (const earlier of Object.values<Loose>(sheet.context)) earlier.outputs[0].lock = lock;
      sheet.multisig_configs = configs;
    });
  refused(spending(singleKey(11)), member(0), "group.lock");
  refused(spending(UNKNOWN_LOCK), member(0), "group.lock");
  const { lock, config: settings } = groupOf();
  const waiting = { ...lock, args: `${lock.args}0000000000000000` as Hex };
  refused(spending(waiting, { [lock.args]: settings }), member(0), "group.waiting-time");
});

test("a payment is refused if Neuron's answer would be too large to read", () => {
  // All the cells come from one transaction that also made a large one. Neuron repeats it for every cell.
  const size = MOST_BYTES / 8;
  const large = (cells: number): Payment =>
    after(paymentOf(groupOf(), cells, 1), (sheet) => {
      const [earlier] = Object.values<Loose>(sheet.context);
      earlier.outputs.push({ capacity: "0x174876e800", lock: UNKNOWN_LOCK, type: null });
      earlier.outputs_data.push(`0x${"00".repeat(size)}`);
    });
  assert.equal(writeForNeuron(large(3), member(0)).outcome, "written");
  refused(large(4), member(0), "payment.large");
});

test("something that isn't the engine's payment is refused, and nothing is thrown", () => {
  const { payment } = paymentOf(groupOf());
  refused({ ...payment }, member(0), "neuron.failed");
  refused(null as unknown as Payment, member(0), "neuron.failed");
});

const lockWith = (kind: "multisig-v2" | "multisig-genesis", args: Hex): Script => ({ ...MULTISIGS[kind], args });

test("a group's settings are byte for byte what Neuron exports", () => {
  const real = bytesIn("settings.json");
  const settings = config(0, 2, [NEURON, ...OTHERS]);
  const args = configKey(settings);
  const answer = settingsForNeuron([
    { name: "Garden club", group: { lock: lockWith("multisig-v2", args), config: settings } },
    { name: "Garden club (old)", group: { lock: lockWith("multisig-genesis", args), config: settings } },
  ]);
  assert.ok(answer.outcome === "written");
  assert.equal(textOf(answer.file), textOf(real));
});

test("a group's settings keep the members' order, the required ones, and any name", () => {
  for (const name of ["", "财务小组", 'a "quoted" \\ name\n', "🌱"]) {
    const group = groupOf("multisig-v2", 1, 2, [13, 11, 12]);
    const answer = settingsForNeuron([{ group, name }]);
    assert.ok(answer.outcome === "written");
    const { multisig_configs } = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(answer.file));
    const key = `${group.lock.args}_36c971b8`;
    assert.deepEqual(Object.keys(multisig_configs), [key]);
    const { sighash_addresses, ...rest } = multisig_configs[key];
    assert.deepEqual(rest, {
      require_first_n: 1,
      threshold: 2,
      alias: name,
      lockCodeHash: group.lock.code_hash,
    });
    assert.equal(sighash_addresses.length, 3);
    assert.ok(sighash_addresses.every((address: string) => address.startsWith("ckt1")));
  }
});

test("settings are refused for a group that Neuron can't sign for, and when they aren't the group's", () => {
  const refusedFor = (group: NamedGroup["group"], reason: Reason) => {
    const good = { group: groupOf(), name: "" };
    for (const groups of [[{ group, name: "" }], [good, { group, name: "" }]] as [NamedGroup][]) {
      const answer = settingsForNeuron(groups);
      assert.equal(answer.outcome === "can't" ? answer.reason : answer.outcome, reason);
    }
  };
  refusedFor(groupOf("multisig-2024"), "group.2024");
  const right = groupOf();
  for (const [code_hash, hash_type] of Object.entries(QUANTUM_CODE_HASHES)) {
    const lock = { code_hash: code_hash as Hex, hash_type, args: `0x${"11".repeat(32)}` as Hex };
    refusedFor({ ...right, lock }, "group.quantum");
  }
  refusedFor({ ...right, lock: singleKey(11) }, "group.lock");
  refusedFor({ ...right, lock: { ...right.lock, hash_type: "type" } }, "group.lock");
  refusedFor({ ...right, lock: { ...right.lock, args: `${right.lock.args}0000000000000000` } }, "group.waiting-time");
  for (const [first, threshold, keys] of [[0, 1, KEYS], [1, 2, KEYS], [0, 2, [12, 11, 13]]] as const) {
    refusedFor({ ...right, config: groupOf("multisig-v2", first, threshold, keys).config }, "group.settings");
  }
  refusedFor({ ...right, config: config(0, 4, KEYS.map(keyHash)) }, "group.settings");
  refusedFor({ ...right, config: config(0, 2, [keyHash(11), keyHash(11)]) }, "group.settings");
  refusedFor(null as unknown as NamedGroup["group"], "neuron.failed");
});
