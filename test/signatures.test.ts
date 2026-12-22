import assert from "node:assert/strict";
import { test } from "node:test";

import { secp256k1 } from "@noble/curves/secp256k1.js";

import { Refused } from "../src/engine/checks.ts";
import { textOf } from "../src/engine/json.ts";
import { LIMITS } from "../src/engine/limits.ts";
import type { Chain } from "../src/engine/locks.ts";
import { check } from "../src/engine/reader.ts";
import { readSheet, type Hex } from "../src/engine/sheet.ts";
import {
  Recovered,
  lowS,
  recoverSigner,
  verifySignatures,
  type Signatures,
} from "../src/engine/signatures.ts";
import {
  COSIGNERS,
  addSignatures,
  config,
  configKey,
  groupOf,
  keyHash,
  repeat,
  sample,
  seal,
  sign,
  spentFrom,
} from "./build.ts";
import { Random, randomPayment } from "./random.ts";
import {
  INDEX,
  chainOf,
  fileOf,
  textFrom,
  valueOf,
  type Loose,
} from "./vectors.ts";

const { ORDER } = secp256k1.Point.Fn;
const P = secp256k1.Point.Fp.ORDER;

function verify(
  file: Uint8Array | Loose,
  chain: Chain = {},
  recovered = new Recovered(),
): Signatures {
  const text = file instanceof Uint8Array ? textOf(file) : textFrom(file);
  return verifySignatures(check(readSheet(text), chain), recovered);
}

const signatureOf = (r: bigint, s: bigint, recovery: number): Hex => {
  const part = (value: bigint, size: number) =>
    value.toString(16).padStart(size, "0");
  return `0x${part(r, 64)}${part(s, 64)}${part(BigInt(recovery), 2)}`;
};
/** The other valid form of a signature. */
function twin(signature: Hex): Hex {
  const r = BigInt(signature.slice(0, 66));
  const s = BigInt(`0x${signature.slice(66, 130)}`);
  return signatureOf(r, ORDER - s, Number(`0x${signature.slice(130)}`) ^ 1);
}

const count = (entries: Signatures["verified"]) =>
  [...entries.values()].reduce((sum, { size }) => sum + size, 0);

test("the vectors' signatures are kept, dropped and normalized as they expect", () => {
  let kept = 0;
  const reasons: Record<string, number> = {};
  for (const entry of INDEX) {
    if (entry.kind === "mainnet" || entry.id.startsWith("slh-dsa-")) continue;
    const expected = valueOf(entry.id, "expected.json");
    if (expected.outcome !== "accepted") continue;
    const name = entry.kind === "case" ? "merged.json" : "attack.json";
    const file = valueOf(entry.id, name);
    const result = verify(fileOf(entry, name), chainOf(entry));
    assert.deepEqual(result.dropped, expected.dropped, entry.id);
    assert.deepEqual(result.normalized, expected.normalized, entry.id);
    for (const { reason } of result.dropped) {
      reasons[reason] = (reasons[reason] ?? 0) + 1;
    }
    // Every entry that isn't dropped is kept, unchanged unless it's normalized.
    const all = Object.values<Loose>(file.signatures);
    const entries = all.reduce((sum, group) => sum + Object.keys(group).length, 0);
    const [verified, carried] = [count(result.verified), count(result.carried)];
    assert.equal(verified + carried + result.dropped.length, entries);
    const changed = new Set(result.normalized.map(({ signer }) => signer));
    for (const groups of [result.verified, result.carried]) {
      for (const [group, signers] of groups) {
        for (const [signer, signature] of signers) {
          const came = file.signatures[group][signer];
          assert.equal(signature === came, !changed.has(signer));
        }
      }
    }
    kept += verified;
  }
  assert.deepEqual(reasons, { "drop.mismatch": 7, "drop.not-member": 34 });
  assert.equal(kept, 76);
});

test("a member's signature over the group's message is kept", () => {
  const file = sample();
  addSignatures(file, 0, 1);
  addSignatures(file, 1, ...COSIGNERS);
  const { verified, dropped, normalized } = verify(file);
  assert.deepEqual([dropped, normalized], [[], []]);
  for (const [group, entries] of verified) {
    assert.deepEqual(Object.fromEntries(entries), file.signatures[group]);
  }
  assert.equal(count(verified), 4);
});

test("a signature is dropped for the first reason that fits", () => {
  const file = sample();
  addSignatures(file, 0, 1);
  addSignatures(file, 1, 11, 12);
  const [single, multi] = [groupOf(file, 0), groupOf(file, 1)];
  const [one, other] = [file.signatures[single], file.signatures[multi]];
  const [k1, k11, k12, k13] = [1, 11, 12, 13].map(keyHash) as [Hex, Hex, Hex, Hex];
  const nobody = repeat("99", 32);
  const cases: [string, Hex, Hex, Hex, string][] = [
    ["under no group", nobody, k1, one[k1], "drop.no-group"],
    ["under no group, and not a signature", nobody, k1, repeat("00", 65), "drop.no-group"],
    ["of a member of another group", multi, k1, one[k1], "drop.not-member"],
    ["of nobody, and not a signature", multi, keyHash(99), repeat("00", 65), "drop.not-member"],
    ["of nobody, in a single key's group", single, k11, other[k11], "drop.not-member"],
    ["not a signature", multi, k13, repeat("00", 65), "drop.invalid"],
    ["over another group's message", multi, k13, sign(repeat("01", 32), 13), "drop.mismatch"],
    ["of another member", multi, k13, other[k11], "drop.mismatch"],
    ["with the other recovery id", multi, k12, flip(other[k12]), "drop.mismatch"],
  ];
  for (const [why, group, signer, signature, reason] of cases) {
    const damaged = structuredClone(file);
    (damaged.signatures[group] ??= {})[signer] = signature;
    const { dropped, verified } = verify(damaged);
    assert.deepEqual(dropped, [{ group, signer, reason }], why);
    assert.ok(!verified.has(nobody));
  }
});

test("a group with no signature left isn't in the result", () => {
  const file = sample();
  file.signatures[groupOf(file, 1)] = { [keyHash(11)]: repeat("00", 65) };
  const { verified, dropped } = verify(file);
  assert.deepEqual([verified.size, dropped.length], [0, 1]);
});

const flip = (signature: Hex): Hex =>
  `${signature.slice(0, 131)}${Number(signature.slice(131)) ^ 1}` as Hex;

test("65 bytes that no key can have made are invalid", () => {
  const message = repeat("07", 32);
  const good = sign(message, 1);
  const r = BigInt(good.slice(0, 66));
  const s = BigInt(`0x${good.slice(66, 130)}`);
  const recovery = Number(`0x${good.slice(130)}`);
  assert.equal(recoverSigner(message, good), keyHash(1));
  // 5 isn't the x of any point: 5^3 + 7 has no square root.
  for (const [why, signature] of Object.entries({
    "r = 0": signatureOf(0n, s, recovery),
    "s = 0": signatureOf(r, 0n, recovery),
    "r = N": signatureOf(ORDER, s, recovery),
    "s = N": signatureOf(r, ORDER, recovery),
    "r = 2^256 - 1": signatureOf(2n ** 256n - 1n, s, recovery),
    "s = 2^256 - 1": signatureOf(r, 2n ** 256n - 1n, recovery),
    "recovery id 4": signatureOf(r, s, 4),
    "recovery id 27": signatureOf(r, s, 27 + recovery),
    "recovery id 255": signatureOf(r, s, 255),
    "r + N beyond the field": signatureOf(r, s, 2 + recovery),
    "r + N = the field's order": signatureOf(P - ORDER, s, 2),
    "no point": signatureOf(5n, s, 0),
    zeros: repeat("00", 65),
    ones: repeat("ff", 65),
  })) {
    assert.equal(recoverSigner(message, signature), null, why);
  }
  // u1 G + u2 R is nothing when R = G and s = the message: r is G's x, and G's y is even.
  const { x } = secp256k1.Point.BASE.toAffine();
  const z = BigInt(message) % ORDER;
  assert.equal(recoverSigner(message, signatureOf(x, z, 0)), null);
  assert.notEqual(recoverSigner(message, signatureOf(x, z + 1n, 0)), null);
});

test("r + N below the field's order is a valid x too", () => {
  // Such signatures don't come up by chance, but the locks take them: r is small, and the recovery id is 2 or 3.
  const message = repeat("07", 32);
  let found = 0;
  for (let r = 1n; r < 20n; r++) {
    for (const recovery of [2, 3]) {
      const signature = signatureOf(r, 12345n, recovery);
      const signer = recoverSigner(message, signature);
      if (signer === null) continue;
      assert.equal(recoverSigner(message, twin(signature)), signer);
      assert.equal(lowS(twin(signature)), signature);
      found += 1;
    }
  }
  assert.ok(found > 10, `${found}`);
});

test("of a signature's two forms only the low-s one is kept", () => {
  const file = sample();
  addSignatures(file, 1, 11, 12);
  const group = groupOf(file, 1);
  const low = file.signatures[group];
  const high = structuredClone(file);
  high.signatures[group][keyHash(12)] = twin(low[keyHash(12)]);
  const { verified, dropped, normalized } = verify(high);
  assert.deepEqual(dropped, []);
  assert.deepEqual(normalized, [{ group, signer: keyHash(12) }]);
  assert.deepEqual(Object.fromEntries(verified.get(group) ?? []), low);
  // The largest low s, and the smallest high one.
  const half = (ORDER - 1n) / 2n;
  assert.equal(lowS(signatureOf(1n, half, 0)), signatureOf(1n, half, 0));
  assert.equal(lowS(signatureOf(1n, half + 1n, 0)), signatureOf(1n, half, 1));
  assert.equal(lowS(signatureOf(1n, ORDER - 1n, 3)), signatureOf(1n, 1n, 2));
});

class Counting extends Recovered {
  calls = 0;
  override signer(message: Hex, signature: Hex): Hex | null {
    this.calls += 1;
    return super.signer(message, signature);
  }
}

test("entries that nobody could count cost no key recovery", () => {
  const file = sample();
  addSignatures(file, 1, 11);
  const junk: Loose = {};
  for (let i = 0; i < 1000; i++) {
    junk[`0x${i.toString(16).padStart(40, "0")}`] = sign(repeat("01", 32), 2);
  }
  Object.assign(file.signatures[groupOf(file, 1)], junk);
  file.signatures[repeat("99", 32)] = junk;
  const recovered = new Counting();
  const { dropped, verified } = verify(file, {}, recovered);
  assert.equal(recovered.calls, 1);
  assert.equal(count(verified), 1);
  assert.equal(dropped.length, 2000);
});

test("a carried group's entries are kept as they are", () => {
  const file = sample();
  const group = groupOf(file, 2);
  const entries = { [keyHash(1)]: repeat("00", 65), [keyHash(2)]: repeat("ff", 65) };
  file.signatures[group] = entries;
  const recovered = new Counting();
  const { carried, verified, dropped } = verify(file, {}, recovered);
  assert.deepEqual(Object.fromEntries(carried.get(group) ?? []), entries);
  assert.deepEqual([count(verified), dropped.length, recovered.calls], [0, 0, 0]);
});

test("the same signature is recovered once, however often it comes up", () => {
  const recovered = new Recovered();
  const [message, signature] = [repeat("07", 32), sign(repeat("07", 32), 1)];
  assert.equal(recovered.signer(message, signature), keyHash(1));
  const start = performance.now();
  for (let i = 0; i < 1000; i++) recovered.signer(message, signature);
  assert.ok(performance.now() - start < 500); // without the memory it's over 2 seconds
  assert.notEqual(recovered.signer(repeat("08", 32), signature), keyHash(1));
});

test("over 255 members' signatures in one file are refused, however they're spread", () => {
  // Two groups of 200 members each. What the entries hold doesn't matter: each would cost a recovery.
  const members = (from: number): Hex[] =>
    Array.from({ length: 200 }, (_, i): Hex => `0x${(from + i).toString(16).padStart(40, "0")}`);
  const build = (first: number, second: number, others: number) => {
    const file = sample();
    const rules = [members(1000), members(2000)].map((keys) => config(0, 1, keys));
    rules.forEach((rule, i) => {
      const key = configKey(rule);
      file.multisig_configs[key] = rule;
      const lock = { ...spentFrom(file, 1).outputs[0].lock, args: key };
      spentFrom(file, i === 0 ? 0 : 2).outputs[0].lock = lock;
    });
    file.transaction.witnesses[2] = "0x";
    const sealed = seal(file);
    const entries = (keys: Hex[], size: number) =>
      Object.fromEntries(keys.slice(0, size).map((key) => [key, repeat("00", 65)]));
    sealed.signatures = {
      [groupOf(sealed, 0)]: entries(members(1000), first),
      [groupOf(sealed, 2)]: { ...entries(members(2000), second), ...entries(members(5000), others) },
    };
    return sealed;
  };
  assert.equal(LIMITS.signatures, 255);
  assert.equal(verify(build(200, 55, 100)).dropped.length, 355);
  assert.throws(
    () => verify(build(200, 56, 0)),
    (error) => error instanceof Refused && error.check === "limit.signatures",
  );
});

test("in random payments every member's signature is kept, and nobody else's", () => {
  let kept = 0;
  let dropped = 0;
  for (let seed = 0; seed < 60; seed++) {
    const random = new Random(seed);
    const { file, keys } = randomPayment(random);
    const wanted = new Set<string>();
    const unwanted = new Set<string>();
    for (const [input, signers] of keys) {
      const group = groupOf(file, input);
      addSignatures(file, input, ...signers.filter(() => random.chance(0.5)), 90);
      if (Object.keys(file.signatures[group]).length === 0) delete file.signatures[group];
      for (const signer of Object.keys(file.signatures[group] ?? {})) {
        const place = `${group} ${signer}`;
        (signer === keyHash(90) ? unwanted : wanted).add(place);
      }
    }
    const result = verify(file);
    const got = [...result.verified].flatMap(([group, entries]) =>
      [...entries.keys()].map((signer) => `${group} ${signer}`),
    );
    assert.deepEqual(new Set(got), wanted);
    assert.deepEqual(
      new Set(result.dropped.map(({ group, signer }) => `${group} ${signer}`)),
      unwanted,
    );
    kept += wanted.size;
    dropped += unwanted.size;
  }
  assert.ok(kept > 100 && dropped > 60, `${kept} ${dropped}`);
});
