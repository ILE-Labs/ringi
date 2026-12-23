// What this program takes from a file that Neuron saved, and from a transaction that Neuron sent.

import assert from "node:assert/strict";
import { test } from "node:test";

import { finish, join, read, type Hex, type Payment } from "../src/engine/index.ts";
import { ckbHash } from "../src/engine/hash.ts";
import { encodeWitnessArgs } from "../src/engine/molecule.ts";
import { readFromChain } from "../src/neuron/chain.ts";
import { copyWith } from "../src/neuron/copy.ts";
import { transactionIn } from "../src/neuron/forms.ts";
import { MOST_BYTES } from "../src/neuron/limits.ts";
import { readFromNeuron } from "../src/neuron/read.ts";
import { REASONS, Stop, type Nothing, type Reason } from "../src/neuron/reasons.ts";
import type { Signed } from "../src/neuron/signatures.ts";
import { writeForNeuron } from "../src/neuron/write.ts";
import { keyHash, sign, twin } from "./build.ts";
import { groupOf } from "./chain.ts";
import { paymentOf, signedBy, type Made } from "./neuron/payments.ts";
import { NEURON, SAVED, SENT, bytesIn, paymentIn, valueIn } from "./neuron/real.ts";
import type { Loose } from "./vectors.ts";

const bytesOf = (value: Loose): Uint8Array =>
  new TextEncoder().encode(typeof value === "string" ? value : JSON.stringify(value));

function nothing(answer: Signed | Nothing, reason: Reason, what = ""): void {
  assert.equal(answer.outcome === "nothing" ? answer.reason : answer.outcome, reason, what);
  assert.equal(answer.outcome === "nothing" ? answer.sentence : "", REASONS[reason], what);
  assert.ok(Object.isFrozen(answer), what);
}

function signersOf(answer: Signed | Nothing): Hex[] {
  assert.ok(answer.outcome === "signed", answer.outcome === "nothing" ? answer.sentence : "");
  return answer.signatures.map(({ signer }) => signer);
}

/** The payment once these signatures are in its file. The engine checks them on its own. */
function joined(payment: Payment, answer: Signed | Nothing): Payment {
  assert.ok(answer.outcome === "signed");
  const together = join([copyWith(payment, []), copyWith(payment, answer.signatures)]);
  assert.ok(together.outcome === "joined");
  assert.deepEqual(together.payment.dropped, []);
  assert.deepEqual(together.payment.normalized, []);
  return together.payment;
}

const signedIn = ({ groups: [group] }: Payment) => (group === undefined || group.kind === null ? null : group.signed);

test("every file that the real Neuron saved gives the signature that Neuron made", () => {
  for (const name of SAVED) {
    const payment = paymentIn(name);
    const answer = readFromNeuron(bytesIn(`${name}/from-neuron.json`), payment);
    assert.deepEqual(signersOf(answer), [NEURON], name);
    const after = joined(payment, answer);
    assert.deepEqual(signedIn(after), name === "v2-1-last" ? [0, 1] : [0], name);
    assert.equal(finish(after).outcome, name === "v2-1-last" ? "finished" : "not ready", name);
    // The file that Neuron opened holds nothing new, and neither does its answer once the signature is in.
    const before = name === "v2-1-last" ? "file.nothing-new" : "file.unsigned";
    nothing(readFromNeuron(bytesIn(`${name}/for-neuron.json`), payment), before, name);
    nothing(readFromNeuron(bytesIn(`${name}/from-neuron.json`), after), "file.nothing-new", name);
  }
});

test('the real file after "Export Tx" holds no signature, and the answer says so', () => {
  nothing(readFromNeuron(bytesIn("v2-3-first/unsigned.json"), paymentIn("v2-3-first")), "file.unsigned");
});

test("a payment that Neuron sent itself gives its signature from the chain", () => {
  for (const name of SENT) {
    const payment = paymentIn(name);
    const answer = readFromChain(valueIn(`${name}/sent.json`), payment);
    assert.deepEqual(signersOf(answer), [NEURON], name);
    const after = joined(payment, answer);
    assert.deepEqual(signedIn(after), [0, 1], name);
    assert.equal(finish(after).outcome, "finished", name);
    nothing(readFromChain(valueIn(`${name}/sent.json`), after), "chain.nothing-new", name);
  }
});

test("a file for another payment, or for another group's, isn't taken", () => {
  for (const [file, of] of [
    ["v2-2-first", "v2-1-first"],
    ["v2-1-restarted", "v2-1-first"],
    ["v2-1-last", "v2-5-last-sent"],
  ]) {
    nothing(readFromNeuron(bytesIn(`${file}/from-neuron.json`), paymentIn(of ?? "")), "file.other-payment", file);
  }
  // The same members and the same settings, but on the other lock: another group.
  nothing(readFromNeuron(bytesIn("genesis-2-first/from-neuron.json"), paymentIn("v2-2-first")), "file.other-group");
  nothing(readFromNeuron(bytesIn("v2-2-first/from-neuron.json"), paymentIn("genesis-2-first")), "file.other-group");
});

const KEYS = [11, 12, 13];

/** The tests' usual group, or another one, and a file like Neuron's that holds what `first` says. */
function answerFor(made: Made, first: Loose, change: (file: Loose) => void = () => {}): Uint8Array {
  const [group] = made.payment.groups;
  assert.ok(group !== undefined && group.kind !== null);
  const written = writeForNeuron(made.payment, group.members[0] ?? "0x");
  assert.ok(written.outcome === "written");
  const file = JSON.parse(new TextDecoder().decode(written.file));
  file.transaction.witnesses[0] = first;
  change(file);
  return bytesOf(file);
}

const scriptOf = (first: number, threshold: number, keys: readonly number[]): Hex =>
  `0x000${first}0${threshold}0${keys.length}${keys.map((key) => keyHash(key).slice(2)).join("")}`;
const SCRIPT = scriptOf(0, 2, KEYS);
const lockOf = (...signatures: Hex[]): Hex => `${SCRIPT}${signatures.map((each) => each.slice(2)).join("")}`;

function messageOf({ groups: [group] }: Payment): Hex {
  assert.ok(group !== undefined && group.kind !== null);
  return group.message;
}

test("a signature counts in both forms of the first witness, and in no other", () => {
  const made = paymentOf(groupOf(), 2);
  const right = lockOf(sign(messageOf(made.payment), 11));
  const from = (first: Loose) => readFromNeuron(answerFor(made, first), made.payment);
  assert.deepEqual(signersOf(from({ lock: right })), [keyHash(11)]);
  const args = { lock: right, input_type: null, output_type: null } as const;
  assert.deepEqual(signersOf(from(encodeWitnessArgs(args))), [keyHash(11)]);
  nothing(from("0x"), "file.unsigned");
  nothing(from({ lock: SCRIPT }), "file.unsigned");
  for (const other of [
    null,
    1,
    [],
    {},
    [right],
    right,
    "",
    "0x00",
    { lock: null },
    { lock: "" },
    { lock: right.toUpperCase() },
    { lock: `${right.slice(0, -1)}g` },
    { lock: `${right.slice(0, -1)}A` },
    { lock: right.slice(2) },
    { lock: right.slice(0, -1) },
    { lock: right.slice(0, -2) },
    { lock: `${right}00` },
    { lock: right, inputType: "0x00" },
    { lock: right, inputType: null },
    { Lock: right },
    encodeWitnessArgs({ ...args, input_type: "0x00" }),
    encodeWitnessArgs({ ...args, output_type: "0x" }),
    encodeWitnessArgs({ ...args, lock: null }),
    `${encodeWitnessArgs(args)}00`,
  ]) {
    nothing(from(other), "file.damaged", JSON.stringify(other)?.slice(0, 60));
  }
});

test("a lock with other settings in front, or with too many signatures, isn't taken", () => {
  const made = paymentOf(groupOf(), 2);
  const message = messageOf(made.payment);
  const [a, b, c] = KEYS.map((key) => sign(message, key).slice(2));
  const from = (lock: string) => readFromNeuron(answerFor(made, { lock }), made.payment);
  assert.equal(from(`${SCRIPT}${a}${b}`).outcome, "signed");
  nothing(from(`${SCRIPT}${a}${b}${c}`), "file.damaged");
  nothing(from(`0x${a}`), "file.damaged");
  nothing(from(`${scriptOf(0, 1, KEYS)}${a}`), "file.damaged");
  nothing(from(`${scriptOf(0, 2, [12, 11, 13])}${a}`), "file.damaged");
  nothing(from(`0x01${SCRIPT.slice(4)}${a}`), "file.damaged");
});

test("only a member's signature over this payment counts", () => {
  const made = paymentOf(groupOf(), 2);
  const message = messageOf(made.payment);
  const other = ckbHash((to) => to.bytes(message));
  const from = (...signatures: Hex[]) =>
    readFromNeuron(answerFor(made, { lock: lockOf(...signatures) }), made.payment);
  const right = sign(message, 12);
  const wrong: Record<string, Hex> = {
    "over another message": sign(other, 12),
    "a stranger's": sign(message, 99),
    zeros: `0x${"00".repeat(65)}`,
    ones: `0x${"ff".repeat(65)}`,
    "with another recovery id": `${right.slice(0, -2)}0${Number(right.slice(-1)) ^ 1}` as Hex,
    "with a byte changed": `${right.slice(0, 40)}${right.charAt(40) === "0" ? "1" : "0"}${right.slice(41)}` as Hex,
  };
  for (const [what, signature] of Object.entries(wrong)) {
    nothing(from(signature), "file.wrong-signature", what);
    nothing(from(signature, signature), "file.wrong-signature", what);
    // Beside a right one, in either order, only the right one counts.
    for (const both of [from(signature, right), from(right, signature)]) {
      assert.deepEqual(signersOf(both), [keyHash(12)], what);
      assert.deepEqual(signedIn(joined(made.payment, both)), [1], what);
    }
  }
});

test("a signature is taken once, in the engine's form, whatever its order", () => {
  const made = paymentOf(groupOf(), 2);
  const message = messageOf(made.payment);
  const [a, c] = [sign(message, 11), sign(message, 13)];
  const from = (...signatures: Hex[]) =>
    readFromNeuron(answerFor(made, { lock: lockOf(...signatures) }), made.payment);
  const group = made.payment.groups[0]?.lockHash;
  const both = [
    { group, signer: keyHash(11), signature: a },
    { group, signer: keyHash(13), signature: c },
  ];
  assert.deepEqual(from(c, a), { outcome: "signed", signatures: both });
  assert.deepEqual(from(twin(c), twin(a)), { outcome: "signed", signatures: both });
  assert.deepEqual(from(a, a), { outcome: "signed", signatures: both.slice(0, 1) });
  // What the payment has already is nothing new.
  const { payment } = signedBy(made, KEYS, [2]);
  assert.deepEqual(readFromNeuron(answerFor(made, { lock: lockOf(c, a) }), payment), {
    outcome: "signed",
    signatures: both.slice(0, 1),
  });
  nothing(readFromNeuron(answerFor(made, { lock: lockOf(c) }), payment), "file.nothing-new");
  nothing(readFromNeuron(answerFor(made, { lock: lockOf(c, sign(message, 99)) }), payment), "file.wrong-signature");
  nothing(readFromNeuron(answerFor(made, { lock: SCRIPT }), payment), "file.unsigned");
});

test("only the signatures count, whatever the other fields hold", () => {
  const made = paymentOf(groupOf(), 2);
  const group = made.payment.groups[0]?.lockHash ?? "";
  const others = (file: Loose) => {
    file.status = "Signed";
    file.transaction.signatures = { [group]: KEYS.map(keyHash) };
  };
  nothing(readFromNeuron(answerFor(made, "0x", others), made.payment), "file.unsigned");
  const silent = (file: Loose) => {
    file.status = "Unsigned";
    file.transaction.signatures = {};
    file.transaction.hash = "0x";
    delete file.context;
  };
  const right = { lock: lockOf(sign(messageOf(made.payment), 13)) };
  assert.deepEqual(signersOf(readFromNeuron(answerFor(made, right, silent), made.payment)), [keyHash(13)]);
});

/** A right file for a payment that spends two cells, after a change to its transaction. */
function changed(change: (transaction: Loose) => void): Signed | Nothing {
  const made = paymentOf(groupOf(), 2);
  const right = { lock: lockOf(sign(messageOf(made.payment), 11)) };
  return readFromNeuron(answerFor(made, right, ({ transaction }) => change(transaction)), made.payment);
}

test("the payment is known by the hash of what's in the file, not by the hash that it names", () => {
  const others: readonly ((transaction: Loose) => void)[] = [
    (tx) => (tx.outputs[0].capacity = "10000000001"),
    (tx) => (tx.outputs[0].lock.args = keyHash(99)),
    (tx) => (tx.outputs[0].type = tx.outputs[0].lock),
    (tx) => tx.outputs.reverse(),
    (tx) => (tx.outputsData[0] = "0x00"),
    (tx) => (tx.inputs[0].since = "1"),
    (tx) => (tx.inputs[0].previousOutput.index = "7"),
    (tx) => tx.inputs.reverse(),
    (tx) => (tx.cellDeps[0].depType = "code"),
    (tx) => tx.headerDeps.push(`0x${"11".repeat(32)}`),
    (tx) => (tx.version = "1"),
  ];
  for (const change of others) nothing(changed(change), "file.other-payment", String(change));
  // What the hash doesn't cover can't make it another payment.
  for (const change of [
    (tx: Loose) => (tx.hash = `0x${"11".repeat(32)}`),
    (tx: Loose) => tx.inputs.forEach((input: Loose) => (input.lockHash = null)),
    (tx: Loose) => delete tx.outputs[1].type,
  ]) {
    assert.deepEqual(signersOf(changed(change)), [keyHash(11)]);
  }
});

test("numbers are read as Neuron writes them and as this program does, and in no other form", () => {
  const capacity = (value: Loose) => changed((tx) => (tx.outputs[0].capacity = value));
  assert.equal(capacity("30000000000").outcome, "signed");
  assert.equal(capacity("0x6fc23ac00").outcome, "signed");
  assert.equal(changed((tx) => (tx.inputs[1].previousOutput.index = "0")).outcome, "signed");
  assert.equal(changed((tx) => (tx.cellDeps[0].outPoint.index = "0")).outcome, "signed");
  assert.equal(changed((tx) => (tx.version = "0")).outcome, "signed");
  nothing(capacity("18446744073709551615"), "file.other-payment");
  nothing(capacity("0xffffffffffffffff"), "file.other-payment");
  for (const value of [
    30000000000,
    null,
    "",
    "0x",
    "030000000000",
    "0x06fc23ac00",
    "0x6FC23AC00",
    "0X6fc23ac00",
    "6fc23ac00",
    "3e10",
    "30000000000.0",
    " 30000000000",
    "30000000000\n",
    "+30000000000",
    "-1",
    "30_000_000_000",
    "18446744073709551616",
    "0x10000000000000000",
    "9".repeat(100_000),
    ["30000000000"],
  ]) {
    nothing(capacity(value), "file.foreign", String(value).slice(0, 30));
  }
  nothing(changed((tx) => (tx.inputs[1].previousOutput.index = "4294967296")), "file.foreign");
  nothing(changed((tx) => (tx.version = "4294967296")), "file.foreign");
});

test("a number's digits are counted before anything is computed from them", () => {
  const { transaction } = valueIn("v2-1-first/from-neuron.json");
  const digits = "9".repeat(1_000_000);
  transaction.outputs[0].capacity = digits;
  const timeOf = (work: () => void): number => {
    const start = performance.now();
    work();
    return performance.now() - start;
  };
  // Five million digits would keep the whole program busy for seconds.
  const computing = timeOf(() => BigInt(digits));
  const reading = timeOf(() => assert.throws(() => transactionIn(transaction), Stop));
  assert.ok(reading < computing / 4, `${reading} ms of ${computing} ms`);
});

test("every part of the transaction has to be in Neuron's form", () => {
  const changes: readonly ((transaction: Loose) => void)[] = [
    (tx) => delete tx.version,
    (tx) => delete tx.cellDeps,
    (tx) => delete tx.headerDeps,
    (tx) => delete tx.inputs,
    (tx) => delete tx.outputs,
    (tx) => delete tx.outputsData,
    (tx) => (tx.inputs = {}),
    (tx) => (tx.inputs[0] = null),
    (tx) => (tx.inputs[0] = [tx.inputs[0]]),
    (tx) => (tx.inputs[0].previousOutput = null),
    (tx) => (tx.inputs[0].previousOutput.txHash = "0x"),
    (tx) => delete tx.inputs[0].since,
    (tx) => (tx.cellDeps[0].depType = "dep_group"),
    (tx) => (tx.cellDeps[0].depType = "DepGroup"),
    (tx) => (tx.outputs[0].lock.hashType = "data3"),
    (tx) => (tx.outputs[0].lock.hashType = "toString"),
    (tx) => (tx.outputs[0].lock.args = "0x0"),
    (tx) => (tx.outputs[0].lock.args = `${tx.outputs[0].lock.args} `),
    (tx) => (tx.outputs[0].lock.args = `${tx.outputs[0].lock.args.slice(0, -1)}g`),
    (tx) => (tx.outputs[0].lock.args = `${tx.outputs[0].lock.args.slice(0, -1)}A`),
    (tx) => (tx.outputs[0].lock.codeHash = tx.outputs[0].lock.codeHash.slice(0, -2)),
    (tx) => (tx.outputs[0].type = ""),
    (tx) => (tx.outputs[0] = "0x"),
    (tx) => (tx.outputsData[0] = null),
    (tx) => (tx.headerDeps = ["0x"]),
  ];
  for (const change of changes) nothing(changed(change), "file.foreign", String(change));
});

test("there's one witness for every cell, and all but the first are empty", () => {
  nothing(changed((tx) => tx.witnesses.pop()), "file.damaged");
  nothing(changed((tx) => tx.witnesses.push("0x")), "file.damaged");
  nothing(changed((tx) => (tx.witnesses[1] = "0x00")), "file.damaged");
  nothing(changed((tx) => (tx.witnesses[1] = {})), "file.damaged");
  nothing(changed((tx) => tx.witnesses.reverse()), "file.damaged");
  nothing(changed((tx) => (tx.witnesses = [])), "file.damaged");
  nothing(changed((tx) => delete tx.witnesses), "file.damaged");
});

test("a file that Neuron is still writing isn't complete, wherever it ends", () => {
  const payment = paymentIn("v2-1-first");
  const whole = bytesIn("v2-1-first/from-neuron.json");
  for (let size = 0; size < whole.length; size += size < 64 ? 1 : 97) {
    nothing(readFromNeuron(whole.subarray(0, size), payment), "file.incomplete", `${size} bytes`);
  }
  nothing(readFromNeuron(whole.subarray(0, -1), payment), "file.incomplete");
  // Cut in the middle of a character that takes three bytes.
  const text = new TextDecoder().decode(whole).replace('"description":""', '"description":"多签"');
  const cut = bytesOf(text).subarray(0, bytesOf(text.slice(0, text.indexOf("签"))).length + 1);
  nothing(readFromNeuron(cut, payment), "file.incomplete");
  assert.deepEqual(signersOf(readFromNeuron(bytesOf(text), payment)), [NEURON]);
});

test("files that aren't Neuron's payments are told apart from unfinished ones", () => {
  const payment = paymentIn("v2-1-first");
  const whole = new TextDecoder().decode(bytesIn("v2-1-first/from-neuron.json"));
  const foreign: readonly Loose[] = [
    null,
    1,
    true,
    '"text"',
    [],
    {},
    { transaction: null },
    { transaction: [] },
    { transaction: {} },
    { transaction: "0x" },
    { "": whole },
    [JSON.parse(whole)],
    "a note",
    "{ ",
    '{"transactions":',
    "\u0089PNG\r\n",
    `\ufeff${whole}`,
    `${whole}}`.slice(1),
  ];
  for (const value of foreign) {
    nothing(readFromNeuron(bytesOf(value), payment), "file.foreign", JSON.stringify(value).slice(0, 40));
  }
  nothing(readFromNeuron(bytesIn("settings.json"), payment), "file.foreign");
  nothing(readFromNeuron(bytesIn("v2-1-first/payment.json"), payment), "file.foreign");
  const deep = `${"[".repeat(1_000_000)}`;
  nothing(readFromNeuron(bytesOf(deep), payment), "file.foreign");
  nothing(readFromNeuron(bytesOf(`${deep}${"]".repeat(1_000_000)}`), payment), "file.foreign");
});

test("a file of 5 MB or more isn't read at all", () => {
  const payment = paymentIn("v2-1-first");
  const whole = bytesIn("v2-1-first/from-neuron.json");
  const padded = (size: number) => {
    const file = new Uint8Array(size).fill(0x20);
    file.set(whole);
    return file;
  };
  assert.equal(MOST_BYTES, 5_000_000);
  assert.deepEqual(signersOf(readFromNeuron(padded(MOST_BYTES - 1), payment)), [NEURON]);
  nothing(readFromNeuron(padded(MOST_BYTES), payment), "file.large");
});

test("a payment that Neuron can't sign has nothing to read", () => {
  const { payment } = paymentOf(groupOf("multisig-2024"));
  nothing(readFromNeuron(bytesIn("v2-1-first/from-neuron.json"), payment), "group.2024");
  nothing(readFromChain(valueIn("v2-5-last-sent/sent.json"), payment), "group.2024");
  const real = paymentIn("v2-1-first");
  nothing(readFromNeuron(bytesIn("v2-1-first/from-neuron.json"), { ...real }), "neuron.failed");
  nothing(readFromNeuron(null as unknown as Uint8Array, real), "neuron.failed");
});

test("a transaction from a node is taken only if it's this payment, with a member's new signature", () => {
  const payment = paymentIn("v2-5-last-sent");
  const sent = () => valueIn("v2-5-last-sent/sent.json");
  const from = (change: (transaction: Loose) => void) => {
    const transaction = sent();
    change(transaction);
    return readFromChain(transaction, payment);
  };
  // A node adds the hash, and nobody needs it.
  assert.deepEqual(signersOf(from((tx) => (tx.hash = payment.transactionHash))), [NEURON]);
  for (const value of [null, undefined, 1, "0x", [], {}, { ...sent(), witnesses: null }, JSON.stringify(sent())]) {
    nothing(readFromChain(value, payment), "chain.foreign", String(value).slice(0, 40));
  }
  nothing(readFromChain(sent(), paymentIn("v2-1-last")), "chain.other-payment");
  nothing(from((tx) => (tx.outputs[0].capacity = "0x1")), "chain.other-payment");
  nothing(from((tx) => tx.outputs.push(tx.outputs[0])), "chain.other-payment");
  nothing(from((tx) => (tx.outputs = null)), "chain.other-payment");
  nothing(from((tx) => (tx.outputs = { ...tx.outputs, length: tx.outputs.length })), "chain.other-payment");
  nothing(from((tx) => (tx.inputs[4] = null)), "chain.other-payment");
  nothing(from((tx) => delete tx.version), "chain.other-payment");
  nothing(from((tx) => (tx.witnesses = [])), "chain.wrong-signature");
  nothing(from((tx) => (tx.witnesses[0] = "0x")), "chain.wrong-signature");
  nothing(from((tx) => (tx.witnesses[0] = 1)), "chain.wrong-signature");
  nothing(from((tx) => (tx.witnesses[0] = tx.witnesses[0].slice(0, -2))), "chain.wrong-signature");
  // The last signature, Neuron's, with one digit changed: the other member's is right, but it's known already.
  const flipped = (text: string) => `${text.slice(0, -40)}${text.at(-40) === "0" ? "1" : "0"}${text.slice(-39)}`;
  nothing(from((tx) => (tx.witnesses[0] = flipped(tx.witnesses[0]))), "chain.wrong-signature");
});

test("a copy with signatures goes to the engine, and it takes only the right ones", () => {
  const made = paymentOf(groupOf(), 1);
  const [group] = made.payment.groups;
  assert.ok(group !== undefined && group.kind !== null);
  const place = (key: number) => ({ group: group.lockHash, signer: keyHash(key) });
  const right = { ...place(11), signature: sign(group.message, 11) };
  const wrong = { ...place(12), signature: sign(group.message, 13) };
  const answer = read(copyWith(made.payment, [right, wrong]));
  assert.ok(answer.outcome === "accepted");
  assert.equal(answer.payment.unsignedId, made.payment.unsignedId);
  assert.deepEqual(signedIn(answer.payment), [0]);
  assert.deepEqual(answer.payment.dropped, [{ ...place(12), reason: "drop.mismatch" }]);
  // What was in the payment before stays in the copy.
  const later = read(copyWith(signedBy(made, KEYS, [2]).payment, [right]));
  assert.ok(later.outcome === "accepted");
  assert.deepEqual(signedIn(later.payment), [0, 2]);
});
