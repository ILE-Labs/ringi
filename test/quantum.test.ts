// CKB's quantum-resistant lock (specification, section 6.3): its forms, its groups, what their members sign, and the
// lock that a finished payment has. Every other test that goes through Sigsheet's vectors covers this lock as well.

import assert from "node:assert/strict";
import { createPublicKey, generateKeyPairSync, sign, verify, type KeyObject } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { promisify } from "node:util";

import { JsonRpcTransformers } from "@ckb-ccc/core/advanced";

import { finish, join, read, show, type Hex, type KnownGroup, type Script } from "../src/engine/index.ts";
import { Refused } from "../src/engine/checks.ts";
import { finishedSize, lockSize } from "../src/engine/finish.ts";
import { ckbHash } from "../src/engine/hash.ts";
import { messagesOf } from "../src/engine/message.ts";
import { encodeWitnessArgs, sizeOf, toBytes, toHex } from "../src/engine/molecule.ts";
import { check } from "../src/engine/reader.ts";
import { readSheet } from "../src/engine/sheet.ts";
import { signatureSizeOf } from "../src/engine/signers.ts";
import { isSignedBy } from "../src/engine/slhdsa.ts";
import {
  QUANTUM_CODE_HASHES,
  UNKNOWN_LOCK,
  groupOf,
  keyHash,
  repeat,
  sample,
  seal,
  spentFrom,
} from "./build.ts";
import {
  FAST,
  KEVIN,
  MARY,
  PARAMETERS,
  SETS,
  TOM,
  addQuantum,
  argsOf,
  groupOfThese,
  nameOf,
  quantumConfig,
  quantumLock,
  quantumSample,
  scriptAndArgs,
  type Signer,
} from "./quantum.ts";
import { Random } from "./random.ts";
import { encoded, textFrom, type Loose } from "./vectors.ts";

/** The check that refuses a file, or "accepted". */
function verdict(file: Loose): string {
  try {
    check(readSheet(textFrom(file)), {});
    return "accepted";
  } catch (error) {
    if (error instanceof Refused) return error.check;
    throw error;
  }
}

/** What the engine finds of input 0's group in a file that it accepts. */
function groupIn(file: Loose) {
  const result = read(encoded(file));
  assert.ok(result.outcome === "accepted", JSON.stringify(result));
  const { payment } = result;
  const [group] = payment.groups;
  assert.ok(group !== undefined && group.kind === "multisig-slh-dsa");
  return { payment, group: group as KnownGroup, dropped: payment.dropped.map(({ signer, reason }) => [signer, reason]) };
}

const NOBODY = repeat("ab", 32);
/** A byte that stands for no parameter set, or for one in a finished lock, where its lowest bit says "signed". */
const WRONG_BYTES = ["0x00", "0x01", "0x5e", "0x5f", "0x61", "0x6d", "0x77", "0x78", "0x80", "0xe2", "0xff"];
const keyBytes = (size: number) => "11".repeat(size);

test("the sizes of the twelve sets are the library's, and nothing else is a signer", () => {
  assert.equal(PARAMETERS.length, 12);
  for (const parameter of PARAMETERS) {
    const { scheme, key, signature } = SETS[parameter];
    assert.deepEqual([scheme.lengths.publicKey, scheme.lengths.signature], [key, signature], parameter);
    assert.equal(signatureSizeOf(`${parameter}${keyBytes(key)}`), signature);
    // With 19 bytes behind the first one it would be a key hash.
    for (const size of [0, 18, 20, 31, 32, 33, 47, 48, 49, 63, 64, 65]) {
      if (size !== key) assert.equal(signatureSizeOf(`${parameter}${keyBytes(size)}`), 0, `${parameter} ${size}`);
    }
  }
  for (let byte = 0; byte < 256; byte++) {
    const parameter = `0x${byte.toString(16).padStart(2, "0")}`;
    const sizes = [32, 48, 64].filter((size) => signatureSizeOf(`${parameter}${keyBytes(size)}` as Hex) > 0);
    assert.equal(sizes.length, parameter in SETS ? 1 : 0, parameter);
  }
  assert.deepEqual([signatureSizeOf(keyHash(1)), signatureSizeOf("0x")], [65, 0]);
});

test("a file may name a signer in this lock's form, with a signature of its set's size and no other", () => {
  const checkOf = (signer: string, size: number) => {
    const file = sample();
    file.signatures[NOBODY] = { [signer]: repeat("00", size) };
    return verdict(file);
  };
  for (const parameter of PARAMETERS) {
    const { key, signature } = SETS[parameter];
    const signer = `${parameter}${keyBytes(key)}`;
    assert.equal(checkOf(signer, signature), "accepted", parameter);
    for (const size of [0, 65, signature - 1, signature + 1, signature === 7_856 ? 17_088 : 7_856]) {
      assert.equal(checkOf(signer, size), "schema.signatures", `${parameter} ${size}`);
    }
    for (const size of [key - 1, key + 1, key === 32 ? 48 : 32]) {
      assert.equal(checkOf(`${parameter}${keyBytes(size)}`, signature), "schema.signatures", `${parameter} ${size}`);
    }
  }
  for (const byte of WRONG_BYTES) {
    for (const size of [32, 48, 64]) {
      for (const signature of [65, 7_856, 17_088]) {
        assert.equal(checkOf(`${byte}${keyBytes(size)}`, signature), "schema.signatures", byte);
      }
    }
  }
  assert.equal(checkOf(keyHash(1), 65), "accepted");
  assert.equal(checkOf(keyHash(1), 7_856), "schema.signatures");
});

test("a group's settings have public keys under 32 bytes, and key hashes under 20", () => {
  const settings = groupOfThese();
  const { public_keys: members, ...numbers } = settings;
  const older = { public_key_hashes: [keyHash(1)], ...numbers };
  const checkOf = (name: string, value: Loose) => {
    const file = quantumSample(settings);
    file.multisig_configs[name] = value;
    return verdict(file);
  };
  const [long, short] = [argsOf(settings), repeat("07", 20)];
  assert.equal(checkOf(long, settings), "accepted");
  const wrong: [string, Loose][] = [
    [long, older],
    [short, settings],
    [short, { ...older, ...settings }],
    [long, { ...older, ...settings }],
    [long, numbers],
    [long, { ...settings, note: "0x" }],
    [`${long}00`, settings],
    [long.slice(0, -2), settings],
    ...["0x", keyHash(1), `0x61${keyBytes(32)}`, `0x60${keyBytes(33)}`, `0x60${keyBytes(48)}`, `0x64${keyBytes(32)}`, 7, null].map(
      (member): [string, Loose] => [long, { ...settings, public_keys: [...members, member] }],
    ),
    ...WRONG_BYTES.map((byte): [string, Loose] => [long, { ...settings, public_keys: [`${byte}${keyBytes(32)}`] }]),
    ...[-1, 256, "0x1", null].map((value): [string, Loose] => [long, { ...settings, threshold: value }]),
  ];
  for (const [name, value] of wrong) {
    assert.equal(checkOf(name, value), "schema.multisig-configs", JSON.stringify(value).slice(0, 300));
  }
  // No members, or too many, are the next check's to refuse.
  assert.equal(checkOf(long, { ...settings, public_keys: [] }), "multisig-configs.values");
});

test("a group's settings make sense, name each member once, and fit their hash", () => {
  const random = new Random(9);
  const members = Array.from({ length: 256 }, () => `0x62${random.bytes(32).slice(2)}` as Hex);
  const verdictOf = (first: number, threshold: number, count: number) =>
    verdict(quantumSample(quantumConfig(first, threshold, members.slice(0, count))));
  for (const [r, m, n] of [[0, 1, 1], [1, 1, 1], [0, 1, 255], [255, 255, 255], [2, 2, 3]] as const) {
    assert.equal(verdictOf(r, m, n), "accepted", `${r} ${m} ${n}`);
  }
  for (const [r, m, n] of [[0, 0, 1], [0, 0, 0], [0, 1, 0], [0, 2, 1], [2, 1, 2], [0, 1, 256]] as const) {
    assert.equal(verdictOf(r, m, n), "multisig-configs.values", `${r} ${m} ${n}`);
  }
  const [one, two] = members as [Hex, Hex];
  assert.equal(verdict(quantumSample(quantumConfig(0, 1, [one, two, one]))), "multisig-configs.repeated-key");
  // The parameter byte is a part of the member: the same key under another one is somebody else.
  assert.equal(verdict(quantumSample(quantumConfig(0, 1, [one, `0x6e${one.slice(4)}`]))), "accepted");

  const settings = groupOfThese();
  const { public_keys: [first = "0x", ...others] } = settings;
  const file = quantumSample(settings);
  for (const changed of [
    { ...settings, threshold: 1 },
    { ...settings, require_first_n: 1 },
    { ...settings, public_keys: [...others, first] },
    { ...settings, public_keys: others },
    { ...settings, public_keys: [`0x6c${first.slice(4)}`, ...others] },
    { ...settings, public_keys: [`${first.slice(0, -1)}${first.endsWith("0") ? 1 : 0}`, ...others] },
  ]) {
    const damaged = structuredClone(file);
    damaged.multisig_configs[argsOf(settings)] = changed;
    assert.equal(verdict(damaged), "multisig-configs.hash", JSON.stringify(changed).slice(0, 100));
  }
  // CKB's usual hash of the same script isn't this lock's: that has a personalization of its own.
  const usual = ckbHash((to) => to.bytes(scriptAndArgs(settings)[0]));
  const plain = structuredClone(file);
  plain.multisig_configs = { ...sample().multisig_configs, [usual]: settings };
  spentFrom(plain, 0).outputs[0].lock.args = usual;
  assert.equal(verdict(seal(plain)), "multisig-configs.hash");
});

test("settings belong to the group whose args are their hash, on each of the lock's programs", () => {
  const settings = groupOfThese();
  const right = quantumLock(settings);
  const verdictOf = (lock: Script, configs: Loose = { [argsOf(settings)]: settings }) => {
    const file = sample();
    Object.assign(file.multisig_configs, configs);
    spentFrom(file, 0).outputs[0].lock = lock;
    return verdict(seal(file));
  };
  for (const [code_hash, hash_type] of Object.entries(QUANTUM_CODE_HASHES)) {
    const lock = { ...right, code_hash: code_hash as Hex, hash_type };
    assert.equal(verdictOf(lock), "accepted");
    assert.equal(verdictOf(lock, {}), "multisig-configs.missing");
    assert.equal(verdictOf({ ...lock, args: repeat("07", 32) }), "multisig-configs.unused");
    assert.equal(verdictOf({ ...lock, args: `${right.args}00` }), "lock.multisig-args");
    assert.equal(verdictOf({ ...lock, args: right.args.slice(0, 42) as Hex }), "lock.multisig-args");
    for (const other of ["type", "data", "data1", "data2"] as const) {
      if (other !== hash_type) assert.equal(verdictOf({ ...lock, hash_type: other }), "lock.hash-type");
    }
  }
  // An older group's settings may lie in any lock's args. These can't: only this lock looks at them.
  for (const args of [right.args, `${right.args}00`, `0x00${right.args.slice(2)}`] as Hex[]) {
    assert.equal(verdictOf({ ...UNKNOWN_LOCK, args }), "multisig-configs.unused");
  }
});

/** The file with one more input, which spends a cell with this lock. */
function withInput(file: Loose, lock: Script): Loose {
  const from = structuredClone(spentFrom(file, 0));
  from.outputs[0].lock = lock;
  from.version = "0x1";
  const tx_hash = repeat("cc", 32);
  file.context[tx_hash] = from;
  file.transaction.inputs.push({ since: "0x0", previous_output: { tx_hash, index: "0x0" } });
  file.transaction.witnesses.splice(3, 0, "0x");
  return seal(file);
}

test("a member is in one group of this lock only, or one signature would count for two", () => {
  const settings = groupOfThese();
  const [kevin = "0x", tom = "0x"] = settings.public_keys;
  const second = (others: readonly Hex[]) => {
    const other = quantumConfig(0, 1, others);
    const file = quantumSample(settings);
    file.multisig_configs[argsOf(other)] = other;
    return verdict(withInput(file, quantumLock(other)));
  };
  assert.equal(second([`0x60${keyBytes(32)}`, tom]), "multisig-configs.shared-key");
  assert.equal(second([kevin]), "multisig-configs.shared-key");
  assert.equal(second([`0x60${keyBytes(32)}`]), "accepted");
  // The same key with another parameter set makes other signatures.
  assert.equal(second([`0x6c${kevin.slice(4)}`]), "accepted");
  // One group on two of the lock's programs is two groups.
  const [type = "0x"] = Object.keys(QUANTUM_CODE_HASHES) as Hex[];
  const lock = { ...quantumLock(settings), code_hash: type, hash_type: "type" } as const;
  assert.equal(verdict(withInput(quantumSample(settings), lock)), "multisig-configs.shared-key");
  // Two inputs of one group are one group.
  assert.equal(verdict(withInput(quantumSample(settings), quantumLock(settings))), "accepted");
});

test("a lock that nobody here knows has no signature in this lock's form", () => {
  const file = quantumSample();
  addQuantum(file, 0, [KEVIN]);
  const entries = file.signatures[groupOf(file, 0)];
  file.signatures[groupOf(file, 2)] = entries;
  assert.equal(verdict(file), "signatures.carried-limit");
  file.signatures[groupOf(file, 2)] = { [keyHash(1)]: repeat("00", 65) };
  assert.equal(verdict(file), "accepted");
});

/** The signature with one bit changed. */
function flipped(signature: Hex, byte: number, bit = 0): Hex {
  const bytes = toBytes(signature);
  bytes[byte] = (bytes[byte] ?? 0) ^ (1 << bit);
  return toHex(bytes);
}

test("a signature counts for the member who made it, over this payment, and for nobody else", () => {
  // The fourth member has Kevin's key with another parameter set, whose signatures are as long.
  const [kevin, tom, mary] = [KEVIN, TOM, MARY].map(nameOf) as [Hex, Hex, Hex];
  const twin: Hex = `0x6c${kevin.slice(4)}`;
  const file = quantumSample(quantumConfig(0, 2, [kevin, tom, mary, twin]));
  addQuantum(file, 0, [KEVIN, TOM, MARY]);
  const group = groupOf(file, 0);
  const right = file.signatures[group];
  assert.deepEqual(groupIn(file).group.signed, [0, 1, 2]);
  assert.deepEqual(groupIn(file).dropped, []);

  const cases: [string, Loose, signed: number[], dropped: [Hex, string][]][] = [
    ["Kevin's under Mary, and Mary's under Kevin", { [kevin]: right[mary], [mary]: right[kevin] }, [], [[kevin, "drop.mismatch"], [mary, "drop.mismatch"]]],
    ["Kevin's under the same key with another set", { [kevin]: right[kevin], [twin]: right[kevin] }, [0], [[twin, "drop.mismatch"]]],
    ["zeros", { [kevin]: repeat("00", 17_088) }, [], [[kevin, "drop.mismatch"]]],
    ["ones", { [tom]: repeat("ff", 35_664), [mary]: right[mary] }, [2], [[tom, "drop.mismatch"]]],
    ["of somebody who isn't a member", { [`0x60${keyBytes(32)}`]: right[kevin], [tom]: right[tom] }, [1], [[`0x60${keyBytes(32)}`, "drop.not-member"]]],
    ["of the older kind", { [keyHash(1)]: repeat("00", 65) }, [], [[keyHash(1), "drop.not-member"]]],
  ];
  for (const [why, entries, signed, dropped] of cases) {
    const found = groupIn({ ...file, signatures: { [group]: entries } });
    assert.deepEqual([[...found.group.signed], found.dropped], [signed, dropped], why);
  }
  // Every part of a signature counts: its random number, the few-time signatures in it, and each layer of the tree.
  const random = new Random(4);
  for (const byte of [0, 15, 16, 31, 3_000, 3_695, 3_696, 10_000, 17_087, ...Array.from({ length: 30 }, () => random.int(0, 17_087))]) {
    const entries = { [kevin]: flipped(right[kevin], byte, random.int(0, 7)) };
    assert.deepEqual(groupIn({ ...file, signatures: { [group]: entries } }).dropped, [[kevin, "drop.mismatch"]], `${byte}`);
  }
  // Under a group that isn't in this payment, or in the older multisig's.
  for (const [other, reason] of [[NOBODY, "drop.no-group"], [groupOf(file, 1), "drop.not-member"]] as const) {
    const found = groupIn({ ...file, signatures: { [other]: right } });
    assert.deepEqual(found.dropped, Object.keys(right).sort().map((signer) => [signer, reason]));
  }
});

test("a signature is for one payment: whatever changes in it, it no longer counts", () => {
  const file = quantumSample();
  file.transaction.witnesses[0] = encodeWitnessArgs({ lock: null, input_type: "0x01", output_type: null });
  addQuantum(file, 0, [KEVIN]);
  const group = groupOf(file, 0);
  assert.deepEqual(groupIn(file).group.signed, [0]);
  const changes: Record<string, (changed: Loose) => void> = {
    "the amount": (f) => (f.transaction.outputs[0].capacity = "0x174876e801"),
    "the payee": (f) => (f.transaction.outputs[0].lock.args = keyHash(3)),
    "an output's data": (f) => (f.transaction.outputs_data[0] = "0x00"),
    "a since": (f) => (f.transaction.inputs[2].since = "0x1"),
    "a cell dep": (f) => f.transaction.cell_deps.pop(),
    "what another input spends": (f) => (spentFrom(f, 2).outputs[0].capacity = "0x174876e801"),
    "the data of what another input spends": (f) => (spentFrom(f, 2).outputs_data[0] = "0x00"),
    "this group's witness": (f) => (f.transaction.witnesses[0] = encodeWitnessArgs({ lock: null, input_type: "0x02", output_type: null })),
    "a witness beyond the inputs": (f) => (f.transaction.witnesses[3] = "0xe1"),
    "one more beyond the inputs": (f) => f.transaction.witnesses.push("0x"),
  };
  for (const [what, change] of Object.entries(changes)) {
    const changed = structuredClone(file);
    change(changed);
    // The older multisig's settings and the proof stay right: `seal` puts every hash right again.
    const found = groupIn(seal(changed));
    assert.deepEqual([[...found.group.signed], found.dropped], [[], [[nameOf(KEVIN), "drop.mismatch"]]], what);
  }
  // What another group's inputs have for witnesses is theirs to sign, or nobody's.
  const other = structuredClone(file);
  other.transaction.witnesses[2] = "0x7777";
  assert.deepEqual(groupIn(other).group.signed, [0]);
  assert.equal(groupOf(other, 0), group);
  // Whoever has no cells to hand in gets no message at all, and not one that nobody could sign.
  const { transactionHash, sheet, groups, spent } = check(readSheet(textFrom(file)), {});
  const known = [...groups.values()].filter((each) => each.kind !== null);
  assert.equal(messagesOf(transactionHash, sheet.transaction, known, spent).get(group), groupIn(file).group.message);
  assert.throws(() => messagesOf(transactionHash, sheet.transaction, known), RangeError);
});

type Files = readonly [Uint8Array, ...Uint8Array[]];

test("who signs again makes another signature: one of them counts, and in any order it's the same one", () => {
  const settings = groupOfThese();
  const copyWith = (signers: readonly Signer[], nonce: number) => {
    const file = quantumSample(settings);
    addQuantum(file, 0, signers, nonce);
    return file;
  };
  const copies = [copyWith([KEVIN], 0), copyWith([KEVIN], 8), copyWith([KEVIN], 9), copyWith([MARY], 0), copyWith([TOM], 0)];
  const [kevin, group] = [nameOf(KEVIN), groupOf(quantumSample(settings), 0)];
  const kevins = copies.slice(0, 3).map((file) => file.signatures[group][kevin] as Hex);
  assert.equal(new Set(kevins).size, 3);
  for (const file of copies.slice(0, 3)) assert.deepEqual(groupIn(file).group.signed, [0]);

  const random = new Random(20261228);
  const wanted = quantumSample(settings);
  wanted.signatures = { [group]: { ...copies[3].signatures[group], ...copies[4].signatures[group], [kevin]: kevins.toSorted()[0] } };
  for (let i = 0; i < 6; i++) {
    // In steps: two of them first, and then the result with the others.
    const [one, two, ...others] = random.shuffled(copies.map(encoded)) as [Uint8Array, Uint8Array];
    const step = join([one, two]);
    assert.ok(step.outcome === "joined");
    const result = join(random.shuffled([step.file, ...others, one]) as unknown as Files);
    assert.ok(result.outcome === "joined");
    assert.equal(new TextDecoder().decode(result.file), textFrom(wanted));
  }
  // Two signatures of one member aren't two members' signatures.
  const twice = join([encoded(copies[0]), encoded(copies[1])]);
  assert.ok(twice.outcome === "joined");
  assert.deepEqual([twice.payment.ready, finish(twice.payment).outcome], [false, "not ready"]);
});

/** What the lock's program takes, put together by hand: each member, and after an odd parameter byte a signature. */
function finalLock({ public_keys, require_first_n, threshold }: Loose, signatures: Loose, signers: readonly Hex[]): Hex {
  const head = [0x80, require_first_n, threshold, public_keys.length].map((value) => value.toString(16).padStart(2, "0"));
  const members = public_keys.map((member: Hex) => {
    if (!signers.includes(member)) return member.slice(2);
    return `${(Number(member.slice(0, 4)) + 1).toString(16)}${member.slice(4)}${signatures[member].slice(2)}`;
  });
  return `0x${head.join("")}${members.join("")}`;
}

test("a finished payment names every member, and has a signature behind each one that it takes", () => {
  const [kevin, tom, mary] = [KEVIN, TOM, MARY].map(nameOf) as [Hex, Hex, Hex];
  const input_type = "0x0102";
  // R, M, who has signed, and whose signatures are taken: the first R members, then the lowest others.
  const cases: [first: number, threshold: number, signed: Signer[], taken: Hex[] | null][] = [
    [0, 1, [MARY], [mary]],
    [0, 1, [KEVIN, TOM, MARY], [kevin]],
    [0, 2, [KEVIN, TOM, MARY], [kevin, tom]],
    [0, 2, [TOM, MARY], [tom, mary]],
    [1, 2, [KEVIN, MARY], [kevin, mary]],
    [1, 2, [TOM, MARY], null],
    [2, 2, [KEVIN, TOM, MARY], [kevin, tom]],
    [0, 3, [KEVIN, TOM, MARY], [kevin, tom, mary]],
    [3, 3, [KEVIN, TOM], null],
  ];
  for (const [first, threshold, signed, taken] of cases) {
    const settings = groupOfThese(first, threshold);
    const file = quantumSample(settings);
    // Nobody else's money is in it: then it can be sent as it is.
    file.transaction.inputs.length = 1;
    file.transaction.witnesses = [encodeWitnessArgs({ lock: null, input_type, output_type: null })];
    file.transaction.header_deps = [];
    const from = file.transaction.inputs[0].previous_output.tx_hash;
    Object.assign(file, { context: { [from]: file.context[from] }, headers: {}, inclusion_proofs: {}, multisig_configs: { [argsOf(settings)]: settings } });
    addQuantum(file, 0, signed);
    const { payment, group } = groupIn(file);
    const result = finish(payment);
    const why = `${first} ${threshold} ${signed.length}`;
    assert.equal(group.ready, taken !== null, why);
    if (taken === null) {
      assert.equal(result.outcome, "not ready", why);
      continue;
    }
    assert.ok(result.outcome === "finished", why);
    const lock = finalLock(settings, file.signatures[groupOf(file, 0)], taken);
    assert.deepEqual(result.transaction, { ...file.transaction, witnesses: [encodeWitnessArgs({ lock, input_type, output_type: null })] }, why);
    assert.equal(result.partial, false);
    // The fee is for the largest signatures that could have come. Tom's is the largest of these three.
    const checked = check(readSheet(textFrom(file)), {});
    const [its] = checked.groups.values();
    assert.ok(its !== undefined && its.kind !== null);
    const finished = check(readSheet(textFrom({ ...file, signatures: {} })), {});
    const less = taken.includes(tom) || first + threshold === 0 ? 0 : 35_664 - 17_088;
    assert.equal(lockSize(its.rule), sizeOf(lock) + less, why);
    assert.equal(finishedSize(checked), finishedSize(finished));
  }
});

/** Node's types don't list these keys yet. Its documentation does (crypto.md, "Asymmetric key types"). */
const makePair = generateKeyPairSync as unknown as (type: string) => { readonly publicKey: KeyObject; readonly privateKey: KeyObject };

test("Node's own OpenSSL and the library take each other's signatures, for all twelve sets", async () => {
  // In Node's own threads: the six sets with short signatures take seconds each.
  const signLater = promisify(sign) as (algorithm: null, data: Uint8Array, key: KeyObject) => Promise<Buffer>;
  const message = repeat("5a", 32);
  const other = repeat("5b", 32);
  const all = PARAMETERS.map(async (parameter) => {
    const { name, scheme, key, signature: size } = SETS[parameter];
    const { publicKey, privateKey } = makePair(name.toLowerCase());
    // A key's own bytes come last in its usual form.
    const its = publicKey.export({ type: "spki", format: "der" });
    const member: Hex = `${parameter}${its.subarray(-key).toString("hex")}`;
    const signature = toHex(await signLater(null, toBytes(message), privateKey));
    assert.equal(sizeOf(signature), size, name);
    assert.equal(isSignedBy(member, message, signature), true, name);
    assert.equal(isSignedBy(member, other, signature), false, name);
    assert.equal(isSignedBy(member, message, flipped(signature, size - 1)), false, name);
    // The other set of this size, with the other hash function: the parameter byte says which one it is.
    const twin = PARAMETERS.find((each) => each !== parameter && SETS[each].signature === size);
    assert.equal(isSignedBy(`${twin}${member.slice(4)}` as Hex, message, signature), false, name);
    // The other way round, with the sets that sign fast.
    if (!FAST.includes(parameter)) return 1;
    const pair = scheme.keygen();
    const mine = scheme.sign(toBytes(message), pair.secretKey);
    const sealed = createPublicKey({ key: Buffer.concat([its.subarray(0, -key), pair.publicKey]), type: "spki", format: "der" });
    assert.equal(verify(null, toBytes(message), sealed, mine), true, name);
    assert.equal(verify(null, toBytes(other), sealed, mine), false, name);
    return 2;
  });
  assert.equal((await Promise.all(all)).reduce((sum, count) => sum + count, 0), 12 + 6);
  assert.throws(() => isSignedBy(keyHash(1), message, repeat("00", 65)), RangeError);
});

test("a payment that has landed on testnet: signed by two members' own wallets, finished to the chain's bytes", () => {
  // In block 23,536,346, on 28 December 2026. Member 1's key is for SLH-DSA-SHA2-128s, member 3's for SLH-DSA-SHAKE-128s.
  const file = new Uint8Array(readFileSync(new URL("./payments/quantum.json", import.meta.url)));
  const its = read(file);
  assert(its.outcome === "accepted");
  const group = "ckt1qq28aja4c5f8mxpwuymz6tptksn8sq7696cqd52saz90dj42pfl27p8pkdlfpnknrr44a8mud3tjtlrvsndfp8atvfhyel5jygm5ag3cscs5t0ke";
  const payee = "ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqwya3pazv65e47w8tvhuumfr9qj8zahw6qmdjdgp";
  const { network, outputs, fee, groups, warnings } = show(its.payment);
  assert.equal(network, "testnet");
  assert.deepEqual(
    outputs.map(({ label, capacity, lock }) => [label, capacity, lock.addresses.testnet]),
    [["payment", "10000000000", payee], ["back to the lock of input 0", "989999983774", group]],
  );
  assert.equal(fee.shannons, "16226");
  assert.deepEqual(warnings, []);
  const [shown] = groups;
  assert(groups.length === 1 && shown !== undefined && shown.kind === "multisig-slh-dsa");
  assert.deepEqual(shown.members.map((member) => member.slice(0, 4)), ["0x62", "0x62", "0x6e"]);
  assert.deepEqual([shown.threshold, shown.require_first_n, shown.signed, shown.ready], [2, 0, [0, 2], true]);

  const done = finish(its.payment);
  assert(done.outcome === "finished" && !done.partial);
  assert.equal(done.transactionHash, "0xeb4923c86e3a058c824b727007314017a32ed3447be3fbc54fe3f1a5a7966a9a");
  // The transaction's hash leaves the signatures out. So this is the hash of all the bytes that the block has of it,
  // as two nodes gave them, and CCC writes the bytes here.
  const whole = JsonRpcTransformers.transactionTo(done.transaction as Loose).toBytes();
  assert.equal(whole.length, 16_222);
  assert.equal(ckbHash((to) => to.bytes(toHex(whole))), "0x30343e29b76f0d3ea4c3f93f4d50563ae1977148d7159183e9cb1e8caf098cce");
});
