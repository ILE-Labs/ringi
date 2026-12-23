// A thousand damaged files. Every one gets an answer, and never a signature that nobody made for the payment.

import assert from "node:assert/strict";
import { test } from "node:test";

import type { Hex, Payment } from "../src/engine/index.ts";
import { decodeWitnessArgs, encodeWitnessArgs } from "../src/engine/molecule.ts";
import { readFromChain } from "../src/neuron/chain.ts";
import { readFromNeuron } from "../src/neuron/read.ts";
import { REASONS, type Nothing } from "../src/neuron/reasons.ts";
import type { Signed } from "../src/neuron/signatures.ts";
import { writeForNeuron } from "../src/neuron/write.ts";
import { keyHash, sign, twin } from "./build.ts";
import { groupOf } from "./chain.ts";
import { paymentOf } from "./neuron/payments.ts";
import { NEURON, SAVED, SENT, bytesIn, paymentIn, valueIn } from "./neuron/real.ts";
import { Random } from "./random.ts";
import type { Loose } from "./vectors.ts";

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

const lastSignature = (lock: string): Hex => `0x${lock.slice(-130)}`;
/** The same Neuron's signature over another payment of the same group. */
const ELSEWHERE = lastSignature(valueIn("v2-2-first/from-neuron.json").transaction.witnesses[0].lock);

/** Every place in a value where another value can stand. */
function placesIn(value: Loose, places: [Loose, string][] = []): [Loose, string][] {
  if (typeof value !== "object" || value === null) return places;
  for (const name of Object.keys(value)) {
    places.push([value, name]);
    placesIn(value[name], places);
  }
  return places;
}

const RUBBISH: readonly Loose[] = [
  null,
  true,
  0,
  -1,
  1e300,
  "",
  "0",
  "0x",
  "0x0",
  "11",
  "text",
  "\ud800",
  [],
  {},
  [[]],
  { lock: "0x" },
  { length: 1e9 },
  { toString: null },
  `0x${"00".repeat(20)}`,
  `0x${"11".repeat(32)}`,
  "9".repeat(5000),
];

/** One value in it is lost, doubled, or something else entirely. */
function spoiled(random: Random, value: Loose): void {
  const places = placesIn(value);
  const [within, name] = random.pick(places);
  const [other, itsName] = random.pick(places);
  const kind = random.int(0, 5);
  if (kind === 0) delete within[name];
  else if (kind === 1) within[name] = structuredClone(other[itsName]);
  else if (kind === 2 && Array.isArray(within)) within.push(structuredClone(within[Number(name)]));
  else if (kind === 3 && Array.isArray(within)) within.splice(Number(name), 1);
  else if (kind === 4 && typeof within[name] === "string") {
    const text = within[name];
    const at = random.int(0, text.length);
    const after = text.slice(at + random.int(0, 2));
    within[name] = `${text.slice(0, at)}${random.pick(["", "0", "f", "x", " ", "A"])}${after}`;
  } else within[name] = structuredClone(random.pick(RUBBISH));
}

/** The bytes of a file after something went wrong with them. */
function broken(random: Random, whole: Uint8Array): Uint8Array {
  const at = random.int(0, whole.length - 1);
  const some = random.int(1, 40);
  const [before, after] = [whole.subarray(0, at), whole.subarray(at)];
  switch (random.int(0, 4)) {
    case 0:
      return before;
    case 1:
      return after;
    case 2:
      return new Uint8Array([...before, ...after.subarray(some)]);
    case 3:
      return new Uint8Array([...before, ...Array.from({ length: some }, () => random.int(0, 255)), ...after]);
    default:
      return whole.map((byte) => (random.chance(some / 4000) ? random.int(0, 255) : byte));
  }
}

/** One digit of the file is another one, and it still looks right. */
function mistyped(random: Random, whole: Uint8Array): Uint8Array {
  const text = new TextDecoder().decode(whole);
  // Beyond the last witness, nothing that counts is left.
  const digits = [...text.slice(0, text.indexOf('"status"')).matchAll(/[0-9a-f]/g)].map(({ index }) => index);
  const at = random.pick(digits);
  const digit = random.pick([..."0123456789abcdef"].filter((each) => each !== text.charAt(at)));
  return encode(`${text.slice(0, at)}${digit}${text.slice(at + 1)}`);
}

/** Whole signatures in the lock are left out, doubled, swapped, or others: another payment's, and rubbish. */
function shuffled(random: Random, whole: Uint8Array): Uint8Array {
  const value = JSON.parse(new TextDecoder().decode(whole));
  const { witnesses } = value.transaction ?? value;
  const [first] = witnesses;
  const lock: Hex = first.lock ?? decodeWitnessArgs(first)?.lock;
  const script = lock.slice(0, 10 + 40 * Number.parseInt(lock.slice(8, 10), 16));
  const held = (lock.slice(script.length).match(/.{130}/g) ?? []).map((each): Hex => `0x${each}`);
  const others = [ELSEWHERE, random.bytes(65), `0x${"00".repeat(65)}` as const];
  const pool = [...held, ...held, ...held.map(twin), ...others];
  const some = Array.from({ length: random.int(0, 4) }, () => random.pick(pool).slice(2));
  const other: Hex = `${script}${some.join("")}` as Hex;
  witnesses[0] = first.lock ? { lock: other } : encodeWitnessArgs({ lock: other, input_type: null, output_type: null });
  return encode(JSON.stringify(value));
}

interface Case {
  readonly name: string;
  readonly payment: Payment;
  /** A file with every signature that a file for this payment can hold rightly. */
  readonly file: Uint8Array;
  readonly right: ReadonlyMap<Hex, Hex>;
  readonly read: (file: Uint8Array, payment: Payment) => Signed | Nothing;
}

const readSent = (file: Uint8Array, payment: Payment): Signed | Nothing => {
  let transaction: unknown;
  try {
    transaction = JSON.parse(new TextDecoder().decode(file));
  } catch {
    transaction = null;
  }
  return readFromChain(transaction, payment);
};

/** Neuron's own files, and one with two new signatures in it. */
function cases(): Case[] {
  const all: Case[] = SAVED.map((name) => {
    const file = bytesIn(`${name}/from-neuron.json`);
    const [first] = valueIn(`${name}/from-neuron.json`).transaction.witnesses;
    const right = new Map([[NEURON, lastSignature(first.lock ?? first)]]);
    return { name, payment: paymentIn(name), file, right, read: readFromNeuron };
  });
  for (const name of SENT) {
    const right = new Map([[NEURON, lastSignature(valueIn(`${name}/sent.json`).witnesses[0])]]);
    all.push({ name, payment: paymentIn(name), file: bytesIn(`${name}/sent.json`), right, read: readSent });
  }
  const { payment } = paymentOf(groupOf("multisig-v2", 1, 3, [11, 12, 13, 14]), 4);
  const [group] = payment.groups;
  assert.ok(group !== undefined && group.kind !== null);
  const written = writeForNeuron(payment, keyHash(11));
  assert.ok(written.outcome === "written");
  const file = JSON.parse(new TextDecoder().decode(written.file));
  const [a, b] = [sign(group.message, 11), sign(group.message, 13)];
  const script = `0x00010304${[11, 12, 13, 14].map((key) => keyHash(key).slice(2)).join("")}`;
  file.transaction.witnesses[0] = { lock: `${script}${a.slice(2)}${b.slice(2)}` };
  const right = new Map([
    [keyHash(11), a],
    [keyHash(13), b],
  ]);
  all.push({ name: "two at once", payment, file: encode(JSON.stringify(file)), right, read: readFromNeuron });
  return all;
}

const DAMAGES = {
  "a value that's lost, doubled or rubbish": (random: Random, whole: Uint8Array) => {
    const value = JSON.parse(new TextDecoder().decode(whole));
    for (let times = random.int(1, 3); times > 0; times--) spoiled(random, value);
    return encode(JSON.stringify(value));
  },
  "bytes that are lost, added or changed": broken,
  "one digit": mistyped,
  "other signatures in the lock": shuffled,
};

test("a thousand damaged files each get an answer, and never a wrong signature", (t) => {
  const random = new Random(20261223);
  const all = cases();
  const counts = new Map<string, number>();
  let files = 0;
  for (let round = 0; files < 1000; round++) {
    for (const [what, damage] of Object.entries(DAMAGES)) {
      const { name, payment, file, right, read } = random.pick(all);
      const damaged = damage(random, file);
      const which = `${name}, round ${round}, ${what}`;
      const answer = read(damaged, payment);
      files += 1;
      const key = answer.outcome === "signed" ? "signed" : answer.reason;
      counts.set(key, (counts.get(key) ?? 0) + 1);
      if (answer.outcome === "nothing") {
        assert.equal(answer.sentence, REASONS[answer.reason], which);
        // This one would mean that something broke in the program itself.
        assert.notEqual(answer.reason, "neuron.failed", which);
        continue;
      }
      assert.ok(answer.signatures.length > 0, which);
      for (const { signer, signature } of answer.signatures) assert.equal(signature, right.get(signer), which);
    }
  }
  t.diagnostic([...counts].map(([key, count]) => `${count} ${key}`).join(", "));
  // The damage is of every kind, or this wouldn't say much.
  for (const reason of ["incomplete", "foreign", "other-payment", "damaged", "wrong-signature", "unsigned"]) {
    assert.ok((counts.get(`file.${reason}`) ?? 0) > 5, reason);
  }
  assert.ok((counts.get("signed") ?? 0) > 0);
});
