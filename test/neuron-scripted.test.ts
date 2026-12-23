// The whole way with Neuron: this program writes a payment's file, Neuron signs it, this program reads its answer, and
// the engine finishes the payment. Neuron is the scripted one here, and first it's held against the real one.

import assert from "node:assert/strict";
import { test } from "node:test";

import { finish, join, type GroupSettings, type Hex, type Payment } from "../src/engine/index.ts";
import { recordOf } from "../src/engine/payment.ts";
import { recoverSigner } from "../src/engine/signatures.ts";
import { readFromChain } from "../src/neuron/chain.ts";
import { copyWith } from "../src/neuron/copy.ts";
import { readFromNeuron } from "../src/neuron/read.ts";
import type { Nothing } from "../src/neuron/reasons.ts";
import type { Signed } from "../src/neuron/signatures.ts";
import { writeForNeuron } from "../src/neuron/write.ts";
import { GENESIS_CODE_HASH, V2_CODE_HASH, keyHash, sign } from "./build.ts";
import { groupOf, keyOf, type Multisig } from "./chain.ts";
import { paymentOf } from "./neuron/payments.ts";
import { NEURON, OTHERS, SAVED, SENT, bytesIn, valueIn } from "./neuron/real.ts";
import { openInNeuron, type MultisigConfig, type Opened, type Wallet } from "./neuron/scripted.ts";
import { Random } from "./random.ts";
import type { Loose } from "./vectors.ts";

const LOCKS = ["multisig-v2", "multisig-genesis"] as const satisfies readonly Multisig[];

/** The real files' group, with a wallet that holds NEURON's key and makes the signature that the real one made. */
function realNeuron(name: string, signature: Hex): [MultisigConfig, Wallet] {
  const wallet: Wallet = {
    blake160s: [NEURON],
    signRecoverable(message, member) {
      // It's a signature over the message that the scripted Neuron worked out, too.
      assert.equal(recoverSigner(message, signature), member, name);
      return signature;
    },
  };
  const lockCodeHash = name.startsWith("genesis") ? GENESIS_CODE_HASH : V2_CODE_HASH;
  return [{ r: 0, m: 2, blake160s: [NEURON, ...OTHERS], lockCodeHash }, wallet];
}

const lastSignature = (lock: string): Hex => `0x${lock.slice(-130)}`;

test("the scripted Neuron writes byte for byte what the real one wrote", () => {
  for (const name of SAVED) {
    const real = valueIn(`${name}/from-neuron.json`);
    const [first] = real.transaction.witnesses;
    const [config, wallet] = realNeuron(name, lastSignature(first.lock ?? first));
    const before = name === "v2-1-last" ? OTHERS.slice(0, 1) : [];
    const earlier = (hash: Hex) => real.context.find((each: Loose) => each.hash === hash);
    const opened = openInNeuron(bytesIn(`${name}/for-neuron.json`), config, wallet, before, earlier);
    assert.deepEqual(opened.signAndExport(), bytesIn(`${name}/from-neuron.json`), name);
    if (name === "v2-3-first") assert.deepEqual(opened.exportUnsigned(), bytesIn(`${name}/unsigned.json`), name);
    // Opened once more, the signed file can only be exported as it is, or sent.
    const again = openInNeuron(bytesIn(`${name}/from-neuron.json`), config, wallet, [...before, NEURON], () => null);
    assert.equal(again.button, name === "v2-1-last" ? "Broadcast" : "Export Tx", name);
    assert.deepEqual(again.exportTx(), bytesIn(`${name}/from-neuron.json`), name);
  }
  for (const name of SENT) {
    // A node adds the hash.
    const { hash: _, ...sent } = valueIn(`${name}/sent.json`);
    const [config, wallet] = realNeuron(name, lastSignature(sent.witnesses[0]));
    const opened = openInNeuron(bytesIn(`${name}/for-neuron.json`), config, wallet, OTHERS.slice(0, 1), () => null);
    assert.equal(opened.button, "Sign & Broadcast", name);
    assert.deepEqual(opened.confirm(), sent, name);
  }
});

/** A wallet that holds these members' keys, with this group in its settings. */
const walletOf = (...members: Hex[]): Wallet => ({
  blake160s: members,
  signRecoverable: (message, member) => sign(message, keyOf(member)),
});

const settingsOf = ({ lock, config }: GroupSettings): MultisigConfig => ({
  r: config.require_first_n,
  m: config.threshold,
  blake160s: config.public_key_hashes,
  lockCodeHash: lock.code_hash,
});

/** The members whose signatures the payment has, in the group's order. */
function signersIn({ groups: [group] }: Payment): Hex[] {
  assert.ok(group !== undefined && group.kind !== null);
  return group.members.filter((_, position) => group.signed.includes(position));
}

/** The member's own Neuron with the file that this program writes for them. */
function open(payment: Payment, group: GroupSettings, member: Hex, wallet = walletOf(member)): [Opened, boolean] {
  const written = writeForNeuron(payment, member);
  assert.ok(written.outcome === "written", written.outcome === "written" ? "" : written.sentence);
  const signed = signersIn(payment);
  const { signatures } = JSON.parse(new TextDecoder().decode(written.file)).transaction;
  assert.deepEqual(Object.values(signatures).flat(), signed);
  const { context } = recordOf(payment).file.sheet;
  const earlier = (hash: Hex) => ({ ...context.get(hash), hash, witnesses: [] });
  return [openInNeuron(written.file, settingsOf(group), wallet, signed, earlier), written.last];
}

function signersOf(answer: Signed | Nothing): Hex[] {
  assert.ok(answer.outcome === "signed", answer.outcome === "signed" ? "" : answer.sentence);
  return answer.signatures.map(({ signer }) => signer);
}

/** The payment with what a file held. The engine checks it again. */
function joined(payment: Payment, answer: Signed | Nothing): Payment {
  assert.ok(answer.outcome === "signed");
  const together = join([copyWith(payment, answer.signatures)]);
  assert.ok(together.outcome === "joined");
  assert.deepEqual(together.payment.dropped, []);
  return together.payment;
}

/** One member after the other signs in their own Neuron, until the payment is finished. */
function signAll(cells: number, group: GroupSettings, signers: readonly Hex[], transactions: number): void {
  const what = `${cells} cells, ${group.config.require_first_n}/${group.config.threshold} ${signers.join()}`;
  let { payment } = paymentOf(group, cells, transactions);
  const id = payment.unsignedId;
  signers.forEach((member, done) => {
    const [opened, last] = open(payment, group, member);
    assert.equal(last, done === signers.length - 1, what);
    assert.equal(opened.button, last ? "Sign & Broadcast" : "Sign & Export", what);
    const unsigned = readFromNeuron(opened.exportUnsigned(), payment);
    const reason = done === 0 ? "file.unsigned" : "file.nothing-new";
    assert.equal(unsigned.outcome === "nothing" && unsigned.reason, reason, what);
    const answer = readFromNeuron(opened.signAndExport(), payment);
    assert.deepEqual(signersOf(answer), [member], what);
    if (last) assert.deepEqual(readFromChain(opened.confirm(), payment), answer, what);
    assert.equal(finish(payment).outcome, "not ready", what);
    payment = joined(payment, answer);
  });
  const finished = finish(payment);
  assert.ok(finished.outcome === "finished", what);
  assert.equal(payment.unsignedId, id, what);
}

/** Any members that may sign together, the first `first` among them, in any order. */
function signersFor(random: Random, { config }: GroupSettings): Hex[] {
  const members = config.public_key_hashes;
  const required = members.slice(0, config.require_first_n);
  const others = random.shuffled(members.slice(config.require_first_n));
  return random.shuffled([...required, ...others.slice(0, config.threshold - required.length)]);
}

const keysFor = (random: Random, size: number) => random.shuffled([11, 12, 13, 14, 15, 16, 17, 18]).slice(0, size);

test("payments that spend 1 to 50 cells go through Neuron and are finished", () => {
  const random = new Random(1);
  for (let cells = 1; cells <= 50; cells++) {
    for (const lock of LOCKS) {
      const threshold = random.int(1, 3);
      const group = groupOf(lock, random.int(0, threshold), threshold, keysFor(random, random.int(threshold, 5)));
      signAll(cells, group, signersFor(random, group), random.pick([1, 2, cells]));
    }
  }
});

test("groups of both locks that need 1 to 5 members, some of them required, get their payments signed", () => {
  const random = new Random(2);
  for (const lock of LOCKS) {
    for (let threshold = 1; threshold <= 5; threshold++) {
      for (let first = 0; first <= threshold; first++) {
        const group = groupOf(lock, first, threshold, keysFor(random, random.int(threshold, 8)));
        signAll(random.int(1, 6), group, signersFor(random, group), 2);
      }
    }
  }
});

test("a wallet with the keys of two members signs for the first of them, and that's the signature that's taken", () => {
  const group = groupOf("multisig-v2", 0, 3, [11, 12, 13, 14]);
  const both = walletOf(keyHash(12), keyHash(14));
  let { payment } = paymentOf(group, 2);
  // The file was meant for the member whose key stands later.
  const [opened] = open(payment, group, keyHash(14), both);
  const answer = readFromNeuron(opened.signAndExport(), payment);
  assert.deepEqual(signersOf(answer), [keyHash(12)]);
  payment = joined(payment, answer);
  const [again, last] = open(payment, group, keyHash(14), both);
  assert.equal(last, false);
  const second = readFromNeuron(again.signAndExport(), payment);
  assert.deepEqual(signersOf(second), [keyHash(14)]);
  assert.equal(joined(payment, second).groups[0]?.kind, "multisig-v2");
});

test("a file that a member saved before others signed still gives their signature", () => {
  const group = groupOf("multisig-v2", 0, 2);
  const { payment } = paymentOf(group, 3);
  const answers = [11, 13].map((key) => {
    const [opened] = open(payment, group, keyHash(key));
    return opened.signAndExport();
  });
  const [early, late] = answers as [Uint8Array, Uint8Array];
  const after = joined(payment, readFromNeuron(late, payment));
  const answer = readFromNeuron(early, after);
  assert.deepEqual(signersOf(answer), [keyHash(11)]);
  assert.equal(finish(joined(after, answer)).outcome, "finished");
});

test("Neuron offers nothing to sign to a wallet without a member's key", () => {
  const group = groupOf("multisig-v2", 0, 2);
  const { payment } = paymentOf(group);
  const [opened] = open(payment, group, keyHash(11), walletOf(keyHash(99)));
  assert.equal(opened.button, "Export Tx");
  const answer = readFromNeuron(opened.exportTx(), payment);
  assert.equal(answer.outcome === "nothing" && answer.reason, "file.unsigned");
});
