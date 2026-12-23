import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import { ccc } from "@ckb-ccc/core";

import {
  finish,
  read,
  type Hex,
  type KnownGroup,
  type Payment,
} from "../src/engine/index.ts";
import { chosenOf } from "../src/engine/finish.ts";
import { decodeWitnessArgs, sizeOf } from "../src/engine/molecule.ts";
import type { SignedGroup } from "../src/engine/reader.ts";
import {
  COSIGNERS,
  GENESIS_CODE_HASH,
  UNKNOWN_LOCK,
  V2_CODE_HASH,
  addSignatures,
  config,
  configKey,
  groupOf,
  keyHash,
  sample,
  seal,
  spentFrom,
} from "./build.ts";
import { Random, randomPayment } from "./random.ts";
import {
  INDEX,
  chainOf,
  encoded,
  fileOf,
  textFrom,
  valueOf,
  vector,
  type Loose,
} from "./vectors.ts";

function payment(file: Uint8Array | Loose, chain = {}): Payment {
  const bytes = file instanceof Uint8Array ? file : encoded(file);
  const result = read(bytes, chain);
  assert.ok(result.outcome === "accepted", JSON.stringify(result));
  return result.payment;
}

const known = (from: Payment): KnownGroup[] =>
  from.groups.filter((group) => group.kind !== null);

test("the vectors finish as they expect, byte for byte", () => {
  const counts = { whole: 0, partial: 0, "not ready": 0 };
  for (const entry of INDEX) {
    if (entry.kind === "mainnet" || entry.id.startsWith("slh-dsa-")) continue;
    const expected = valueOf(entry.id, "expected.json");
    if (expected.outcome !== "accepted") continue;
    const isCase = entry.kind === "case";
    const name = isCase ? "merged.json" : "attack.json";
    const result = finish(payment(fileOf(entry, name), chainOf(entry)));
    if (expected.final === null) {
      assert.equal(result.outcome, "not ready", entry.id);
      counts["not ready"] += 1;
      continue;
    }
    assert.ok(result.outcome === "finished", entry.id);
    const text = textFrom(result.transaction);
    const sha256 = createHash("sha256").update(text).digest("hex");
    assert.equal(result.partial, expected.final.partial);
    assert.equal(sha256, isCase ? entry.files["final-tx.json"] : expected.final.sha256);
    if (isCase) {
      const wanted = new TextDecoder().decode(fileOf(entry, "final-tx.json"));
      assert.equal(text, wanted, entry.id);
    }
    counts[result.partial ? "partial" : "whole"] += 1;
  }
  assert.deepEqual(counts, { whole: 20, partial: 3, "not ready": 12 });
});

test("who signed, and whether it's enough, is what the vectors expect", () => {
  let groups = 0;
  for (const entry of INDEX) {
    if (entry.kind === "mainnet" || entry.id.startsWith("slh-dsa-")) continue;
    const expected = valueOf(entry.id, "expected.json");
    if (expected.outcome !== "accepted") continue;
    const name = entry.kind === "case" ? "merged.json" : "attack.json";
    const read = payment(fileOf(entry, name), chainOf(entry));
    assert.equal(read.ready, expected.ready, entry.id);
    assert.deepEqual(
      read.groups.map((group) => [group.lockHash, group.kind ?? "carried", group.inputs]),
      expected.shown.groups.map((group: Loose) => [group.lock_hash, group.kind, group.inputs]),
    );
    for (const group of known(read)) {
      const wanted = expected.shown.groups.find(
        (each: Loose) => each.lock_hash === group.lockHash,
      );
      assert.deepEqual([...group.signed], wanted.signed, entry.id);
      assert.equal(group.ready, wanted.ready, entry.id);
      if (group.kind !== "single-key") {
        assert.deepEqual([...group.members], wanted.members);
        assert.equal(group.required, wanted.require_first_n);
        assert.equal(group.threshold, wanted.threshold);
      }
      groups += 1;
    }
  }
  assert.equal(groups, 41);
});

/** A group of which only the choice of signatures is looked at. */
const groupWith = (kind: string, first: number, threshold: number) =>
  ({ kind, rule: { first, threshold } }) as SignedGroup;

test("a right signature that the genesis lock rejects all the same is named", () => {
  const signatures = (id: string) =>
    known(payment(fileOf(vector(id), "merged.json"))).map((group) => [group.signed, group.rejected]);
  assert.deepEqual(signatures("genesis-n12-m2-10-11-not-ready"), [[[10, 11], [10]]]);
  assert.deepEqual(signatures("genesis-n20-m1-18-not-ready"), [[[18], [18]]]);
  assert.deepEqual(signatures("genesis-n12-m11-r11")[0]?.[1], []);
});

test("the first R members are taken, then the lowest others until there are M", () => {
  const choose = (r: number, m: number, signed: number[]) =>
    chosenOf(groupWith("multisig-v2", r, m), signed);
  assert.deepEqual(choose(0, 2, [0, 1]), [0, 1]);
  assert.deepEqual(choose(0, 2, [0, 1, 2]), [0, 1]);
  assert.deepEqual(choose(0, 2, [2, 1]), [1, 2]);
  assert.deepEqual(choose(1, 2, [0, 3, 10, 2]), [0, 2]);
  assert.deepEqual(choose(2, 2, [0, 1, 2]), [0, 1]);
  assert.deepEqual(choose(3, 3, [2, 1, 0]), [0, 1, 2]);
  assert.equal(choose(0, 2, [1]), null);
  assert.equal(choose(0, 1, []), null);
  assert.equal(choose(1, 2, [1, 2, 3]), null, "the required member is missing");
  assert.equal(choose(2, 3, [0, 2, 3, 4]), null, "one of two is missing");
  assert.equal(choose(2, 3, [0, 1]), null);
});

test("a genesis group never takes the signatures its lock rejects", () => {
  const all = Array.from({ length: 60 }, (_, i) => i);
  for (let m = 1; m <= 20; m++) {
    for (const kind of ["multisig-genesis", "multisig-2024", "multisig-v2"]) {
      const rejected =
        kind !== "multisig-genesis" || m > 10 ? [] : m === 1 ? [10, 18] : [10];
      for (const from of all) {
        const signed = all.slice(from);
        const usable = signed.filter((position) => !rejected.includes(position));
        const wanted = usable.length < m ? null : usable.slice(0, m);
        assert.deepEqual(chosenOf(groupWith(kind, 0, m), signed), wanted);
      }
      // Alone, or with one too few beside it, such a signature isn't enough.
      for (const position of [10, 18]) {
        const others = all.filter((i) => i > 18).slice(0, m - 1);
        const got = chosenOf(groupWith(kind, 0, m), [position, ...others]);
        assert.equal(got === null, rejected.includes(position), `${kind} ${m} ${position}`);
      }
    }
  }
});

test("a finished witness holds the lock and what the template had", () => {
  const file = sample();
  addSignatures(file, 0, 1);
  addSignatures(file, 1, ...COSIGNERS);
  const result = finish(payment(file));
  assert.ok(result.outcome === "finished");
  assert.equal(result.partial, true);
  const { witnesses } = result.transaction;
  const [single, multi] = witnesses.map((witness) => decodeWitnessArgs(witness));
  assert.deepEqual(single, {
    lock: file.signatures[groupOf(file, 0)][keyHash(1)],
    input_type: null,
    output_type: null,
  });
  const lock = multi?.lock ?? "0x";
  assert.equal(sizeOf(lock), 4 + 20 * 3 + 65 * 2);
  assert.ok(lock.startsWith("0x00000203"));
  assert.equal(multi?.input_type, "0x0000000000000000");
  // The rest is as it was, also the unknown group's witness.
  assert.deepEqual(witnesses.slice(2), file.transaction.witnesses.slice(2));
  const { witnesses: _, ...rest } = result.transaction;
  const { witnesses: __, ...before } = file.transaction;
  assert.deepEqual(rest, before);
});

test("a payment isn't finished while a group lacks signatures", () => {
  const file = sample();
  const missing = (value: Loose) => {
    const from = payment(value);
    const result = finish(from);
    assert.equal(from.ready, result.outcome === "finished");
    assert.equal(from.ready, known(from).every((group) => group.ready));
    return result.outcome === "not ready" ? result.missing : null;
  };
  const [one, multi] = [groupOf(file, 0), groupOf(file, 1)];
  assert.deepEqual(missing(file), [one, multi]);
  addSignatures(file, 1, 11);
  assert.deepEqual(missing(file), [one, multi]);
  addSignatures(file, 1, 12);
  assert.deepEqual(missing(file), [one]);
  addSignatures(file, 0, 1);
  assert.deepEqual(missing(file), null);
});

test("a payment without a group we know is ready as it came, but partial", () => {
  const file = sample();
  for (const input of [0, 1]) {
    spentFrom(file, input).outputs[0].lock = { ...UNKNOWN_LOCK, args: "0x" };
  }
  file.multisig_configs = {};
  const sealed = seal(file);
  const from = payment(sealed);
  assert.equal(from.ready, true);
  assert.deepEqual(finish(from), {
    outcome: "finished",
    transaction: sealed.transaction,
    transactionHash: from.transactionHash,
    partial: true,
    tryOnNodeFirst: false,
  });
});

test("a genesis group of over 10 members must be tried on a node first", () => {
  const keys = Array.from({ length: 11 }, (_, i) => i + 30);
  const build = (code: typeof GENESIS_CODE_HASH | typeof V2_CODE_HASH, n: number) => {
    const rule = config(0, 1, keys.slice(0, n).map(keyHash));
    const file = sample();
    spentFrom(file, 0).outputs[0].lock = {
      code_hash: code,
      hash_type: code === V2_CODE_HASH ? "data1" : "type",
      args: configKey(rule),
    };
    file.multisig_configs[configKey(rule)] = rule;
    const sealed = seal(file);
    addSignatures(sealed, 0, 30);
    addSignatures(sealed, 1, 11, 12);
    const result = finish(payment(sealed));
    return result.outcome === "finished" && result.tryOnNodeFirst;
  };
  assert.equal(build(GENESIS_CODE_HASH, 11), true);
  assert.equal(build(GENESIS_CODE_HASH, 10), false);
  assert.equal(build(V2_CODE_HASH, 11), false);
});

test("CCC finds every signature it needs in a finished payment", async () => {
  let checked = 0;
  for (let seed = 0; seed < 60; seed++) {
    const random = new Random(seed);
    const { file, keys } = randomPayment(random);
    for (const [input, signers] of keys) {
      addSignatures(file, input, ...signers);
    }
    const from = payment(file);
    const result = finish(from);
    if (result.outcome !== "finished") continue;
    for (const group of known(from)) {
      const { args } = spentLock(file, group.inputs[0] ?? 0);
      const witness = result.transaction.witnesses[group.inputs[0] ?? 0] as Hex;
      const { lock } = ccc.WitnessArgs.fromBytes(witness);
      assert.ok(lock);
      const recover = (signature: string) =>
        ccc.hashCkb(ccc.recoverMessageSecp256k1(group.message, signature)).slice(0, 42);
      if (group.kind === "single-key") {
        assert.equal(recover(lock), args);
      } else {
        const multisig = ccc.MultisigCkbWitness.fromBytes(lock);
        const { required, flexible } = multisig.calcMatchedSignaturesCount(group.message);
        assert.equal(required, group.required);
        assert.equal(required + flexible, group.threshold);
        const script: Hex = `0x${lock.slice(2, 2 + 2 * (4 + 20 * group.members.length))}`;
        assert.equal(ccc.hashCkb(script).slice(0, 42), args.slice(0, 42));
      }
      checked += 1;
    }
  }
  assert.ok(checked > 100, `${checked}`);
});

const spentLock = (file: Loose, input: number) => {
  const { index } = file.transaction.inputs[input].previous_output;
  return spentFrom(file, input).outputs[Number(index)].lock;
};
