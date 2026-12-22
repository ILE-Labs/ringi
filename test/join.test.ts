import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import { read, join, type Hex } from "../src/engine/index.ts";
import {
  COSIGNERS,
  UNKNOWN_LOCK,
  addSignatures,
  config,
  configKey,
  groupOf,
  keyHash,
  lockOf,
  repeat,
  sample,
  seal,
  sign,
  spentFrom,
  twin,
} from "./build.ts";
import { Random, randomPayment } from "./random.ts";
import {
  INDEX,
  chainOf,
  encoded,
  fileOf,
  namesOf,
  textFrom,
  valueOf,
  vector,
  type Loose,
} from "./vectors.ts";

/** How often each vector's copies are joined in another order; the specification's own test does it 200 times. */
const TRIALS = Number(process.env["RINGI_TRIALS"] ?? 15);

type Files = readonly [Uint8Array, ...Uint8Array[]];

function joined(files: readonly Uint8Array[], chain = {}): Uint8Array {
  const result = join(files as Files, chain);
  assert.equal(result.outcome, "joined", JSON.stringify(result));
  return result.outcome === "joined" ? result.file : new Uint8Array();
}

function refusedBy(files: readonly Uint8Array[], chain = {}) {
  const result = join(files as Files, chain);
  return result.outcome === "refused" ? [result.check, result.file] : null;
}

const textOf = (file: Uint8Array) => new TextDecoder().decode(file);
const valueIn = (file: Uint8Array): Loose => JSON.parse(textOf(file));

/** Joins the files in a random order, and in random steps. */
function joinedAnyhow(random: Random, files: readonly Uint8Array[], chain = {}) {
  let left = random.shuffled(files);
  while (left.length > 1) {
    const size = random.int(1, left.length);
    const step = joined(left.slice(0, size), chain);
    left = random.shuffled([step, ...left.slice(size)]);
    if (size === 1 && random.chance(0.5)) break;
  }
  return joined(left, chain);
}

test("the vectors' copies join to the same file in any order and grouping", () => {
  const random = new Random(20261222);
  let cases = 0;
  for (const entry of INDEX) {
    if (entry.kind !== "case" || entry.id.startsWith("slh-dsa-")) continue;
    const copies = namesOf(entry)
      .filter((name) => name.startsWith("partial/"))
      .map((name) => fileOf(entry, name));
    if (copies.length === 0) continue;
    const merged = textOf(fileOf(entry, "merged.json"));
    for (let i = 0; i < TRIALS; i++) {
      const got = joinedAnyhow(random, copies, chainOf(entry));
      assert.equal(textOf(got), merged, entry.id);
    }
    cases += 1;
  }
  assert.equal(cases, 22);
});

test("an attack's file joined with the real one gives what the vectors expect", () => {
  const counts = { refused: 0, merged: 0 };
  for (const entry of INDEX) {
    if (entry.kind !== "attack" || entry.id.startsWith("slh-dsa-")) continue;
    const expected = valueOf(entry.id, "expected.json");
    const wanted = expected.merge_with_base;
    if (wanted == null) continue;
    const base = fileOf(vector(expected.base), "merged.json");
    const attack = fileOf(entry, "attack.json");
    for (const files of [[base, attack], [attack, base]] as const) {
      const result = join(files, chainOf(entry));
      if (wanted.outcome === "refused") {
        assert.equal(result.outcome, "refused");
        if (result.outcome === "refused") assert.equal(result.check, wanted.check);
        counts.refused += 1;
      } else {
        assert.ok(result.outcome === "joined");
        const { file } = result;
        const sha256 = createHash("sha256").update(file).digest("hex");
        assert.equal(sha256, wanted.sha256);
        assert.equal(textOf(file) === textOf(base), wanted.equals_base_merged);
        counts.merged += 1;
      }
    }
  }
  assert.deepEqual(counts, { refused: 26, merged: 6 });
});

test("random payments join to one file, which holds every member's signature", () => {
  for (let seed = 0; seed < 40; seed++) {
    const random = new Random(seed);
    const { file, keys } = randomPayment(random);
    const whole = structuredClone(file);
    const copies: Uint8Array[] = [encoded(file)];
    for (const [input, signers] of keys) {
      for (const signer of new Set(signers)) {
        const copy = structuredClone(file);
        addSignatures(copy, input, signer);
        addSignatures(whole, input, signer);
        const group = groupOf(copy, input);
        const signature = copy.signatures[group][keyHash(signer)];
        if (random.chance(0.3)) copy.signatures[group][keyHash(signer)] = twin(signature);
        if (random.chance(0.3)) copy.signatures[group][keyHash(77)] = signature;
        if (random.chance(0.3)) copy.signatures[repeat("99", 32)] = { [keyHash(1)]: signature };
        copies.push(encoded(copy));
      }
    }
    const got = joinedAnyhow(random, copies);
    assert.equal(textOf(got), textFrom(whole), `seed ${seed}`);
    const again = read(got);
    assert.ok(again.outcome === "accepted");
    assert.deepEqual([again.payment.dropped, again.payment.normalized], [[], []]);
  }
});

test("a refused file refuses the join, with its own check and its place", () => {
  const good = encoded(sample());
  const bad = new TextEncoder().encode(`${textFrom(sample())}\n`);
  assert.deepEqual(refusedBy([bad]), ["canonical.form", 0]);
  assert.deepEqual(refusedBy([good, good, bad]), ["canonical.form", 2]);
  const other = sample();
  other.transaction.version = "0x1";
  assert.deepEqual(refusedBy([good, encoded(other)]), ["merge.unsigned-id", undefined]);
  assert.throws(() => join([] as unknown as Files), TypeError);
});

test("copies differ in no witness", () => {
  const good = sample();
  for (const change of [
    (w: Hex[]) => w.push("0x"),
    (w: Hex[]) => (w[2] = "0x5556"),
    (w: Hex[]) => (w[3] = "0xe1"),
    (w: Hex[]) => w.pop(),
  ]) {
    const other = structuredClone(good);
    change(other.transaction.witnesses);
    const files = [encoded(good), encoded(other)];
    assert.deepEqual(refusedBy(files), ["merge.unsigned-id", undefined]);
  }
});

test("of two right signatures of one member the smaller is kept", () => {
  const file = sample();
  const group = groupOf(file, 1);
  addSignatures(file, 1, 11);
  const result = read(encoded(file));
  assert.ok(result.outcome === "accepted");
  const { message } = result.payment.groups[1] as { message: Hex };
  const some = [0, 1, 2, 3].map((nonce) => sign(message, 11, nonce));
  assert.equal(new Set(some).size, 4);
  const smallest = some.toSorted()[0];
  const copies = some.map((signature, i) => {
    const copy = structuredClone(file);
    // In the other form it may look smaller or larger; what counts is the form that's kept.
    copy.signatures[group][keyHash(11)] = i % 2 === 0 ? signature : twin(signature);
    return encoded(copy);
  });
  for (let seed = 0; seed < 10; seed++) {
    const got = joinedAnyhow(new Random(seed), copies);
    assert.deepEqual(valueIn(got).signatures, { [group]: { [keyHash(11)]: smallest } });
  }
});

test("two different entries of one signer in an unknown group refuse the join", () => {
  const withEntry = (byte: string, signer = keyHash(1)) => {
    const file = sample();
    file.signatures[groupOf(file, 2)] = { [signer]: repeat(byte, 65) };
    return encoded(file);
  };
  const [one, two] = [withEntry("01"), withEntry("02")];
  for (const files of [[one, two], [two, one], [one, one, two]]) {
    assert.deepEqual(refusedBy(files), ["merge.carried-conflict", undefined]);
  }
  assert.equal(textOf(joined([one, one])), textOf(one));
  const both = valueIn(joined([one, withEntry("02", keyHash(2))]));
  const [entries] = Object.values<Loose>(both.signatures);
  assert.deepEqual(entries, { [keyHash(1)]: repeat("01", 65), [keyHash(2)]: repeat("02", 65) });
});

test("two different proofs for one transaction: the smaller is kept", () => {
  // The transaction is in two carried blocks, and each copy proves it with another one.
  const file = sample();
  const [name] = Object.keys(file.inclusion_proofs) as [string];
  const [firstBlock, secondBlock] = file.transaction.header_deps;
  file.headers[repeat("b3", 32)] = { ...file.headers[secondBlock], nonce: "0x9" };
  file.transaction.header_deps.push(repeat("b3", 32));
  const sealed = seal(file);
  const [, second, third] = sealed.transaction.header_deps;
  assert.notEqual(firstBlock, third);
  const other = structuredClone(sealed);
  const [tx] = Object.keys(sealed.inclusion_proofs) as [string];
  assert.equal(tx, name);
  other.inclusion_proofs[tx].block_hash = third;
  const without = structuredClone(sealed);
  without.inclusion_proofs = {};
  const [a, b, c] = [encoded(sealed), encoded(other), encoded(without)] as const;
  const smaller = [second, third].toSorted()[0];
  for (const files of [[a, b], [b, a], [c, a, b], [b, c, a]]) {
    const { inclusion_proofs } = valueIn(joined(files));
    assert.equal(inclusion_proofs[tx].block_hash, smaller);
  }
  assert.equal(textOf(joined([a, c])), textOf(a));
  assert.equal(textOf(joined([c, a])), textOf(a));
});

test("settings that only one copy has reach the joined file", () => {
  const rule = config(0, 1, [keyHash(9)]);
  const file = sample();
  spentFrom(file, 2).outputs[0].lock = { ...UNKNOWN_LOCK, args: configKey(rule) };
  const without = seal(file);
  const withRule = structuredClone(without);
  withRule.multisig_configs[configKey(rule)] = rule;
  for (const files of [[withRule, without], [without, withRule]]) {
    assert.equal(textOf(joined(files.map(encoded))), textFrom(withRule));
  }
});

test("a join that would hold too many signatures is refused", () => {
  const entries = (from: number, count: number) =>
    Object.fromEntries(
      Array.from({ length: count }, (_, i) => [
        `0x${(from + i).toString(16).padStart(40, "0")}`,
        repeat("00", 65),
      ]),
    );
  const carried = (from: number, count: number) => {
    const file = sample();
    file.signatures[groupOf(file, 2)] = entries(from, count);
    return encoded(file);
  };
  const [a, b] = [carried(0, 200), carried(200, 55)];
  assert.equal(joined([a, b]).length > a.length, true);
  for (const files of [[a, b, carried(255, 1)], [a, carried(200, 200)]]) {
    assert.deepEqual(refusedBy(files), ["signatures.carried-limit", undefined]);
  }
  // A conflict is named first, wherever it is among the files.
  const conflict = sample();
  const [shared = ""] = Object.keys(entries(0, 1));
  conflict.signatures[groupOf(conflict, 2)] = { ...entries(200, 100), [shared]: repeat("01", 65) };
  for (const files of [[a, encoded(conflict)], [encoded(conflict), a]]) {
    assert.deepEqual(refusedBy(files), ["merge.carried-conflict", undefined]);
  }
});

test("a signature that doesn't count never reaches the joined file", () => {
  const file = sample();
  const good = structuredClone(file);
  addSignatures(good, 1, ...COSIGNERS.slice(0, 2));
  const bad = structuredClone(good);
  const group = groupOf(bad, 1);
  bad.signatures[group][keyHash(13)] = good.signatures[group][keyHash(11)];
  bad.signatures[group][keyHash(1)] = good.signatures[group][keyHash(11)];
  bad.signatures[groupOf(bad, 0)] = { [keyHash(1)]: repeat("00", 65) };
  bad.signatures[repeat("99", 32)] = { [keyHash(1)]: repeat("00", 65) };
  assert.equal(textOf(joined([encoded(bad)])), textFrom(good));
  assert.equal(textOf(joined([encoded(good), encoded(bad)])), textFrom(good));
  // A bad signature can't push out a good one, whichever is smaller.
  const worse = structuredClone(good);
  worse.signatures[group][keyHash(11)] = repeat("00", 65);
  assert.equal(textOf(joined([encoded(worse), encoded(good)])), textFrom(good));
  assert.equal(lockOf(good, 1).args, lockOf(bad, 1).args);
});
