// What a group can be asked to pay: every request that's refused, each for its own reason.

import assert from "node:assert/strict";
import { test } from "node:test";

import { bech32 } from "@scure/base";
import { concatBytes } from "@noble/hashes/utils.js";

import { decodeAddress, encodeAddress, isOldAddress } from "../src/engine/address.ts";
import { build, choose, type GroupSettings, type PaymentRequest, type Script } from "../src/engine/index.ts";
import { toBytes } from "../src/engine/molecule.ts";
import { QUANTUM_CODE_HASHES, UNKNOWN_LOCK, configKey, keyHash, repeat, singleKey } from "./build.ts";
import { CKB, KINDS, Ledger, MULTISIGS, PAYEE, addressOf, groupOf, requestOf } from "./chain.ts";

const MAINNET_2024 = "0xd1a9f877aed3f5e07cb9c52b61ab96d06f250ae6883cc7f0a2423db0976fc821";

/** What `choose` says to a request of a group that has all the money it could need. `build` has to say the same. */
function answerTo(changes: Partial<PaymentRequest>) {
  const request = requestOf(changes);
  const ledger = new Ledger();
  ledger.add(1, 1, { lock: request.group.lock, shannons: 1_000_000n * CKB });
  const node = ledger.at(1000);
  const chosen = choose(request, [node, node]);
  if (chosen.outcome === "chosen") return build(request, chosen.cells, ledger.transactions);
  assert.deepEqual(build(request, node.cells, ledger.transactions), chosen);
  return chosen;
}

function refused(changes: Partial<PaymentRequest>, reason: string, about = reason) {
  const answer = answerTo(changes);
  assert.ok(answer.outcome === "can't", `${about}: ${answer.outcome}`);
  assert.equal(answer.reason, reason, about);
  assert.match(answer.sentence, /^[A-Z][^\n]{10,140}\.$/);
  return answer;
}

const paid = (changes: Partial<PaymentRequest>, about?: string) =>
  assert.equal(answerTo(changes).outcome, "built", about);

test("every kind of group can pay every kind of address", () => {
  const quantum = { code_hash: Object.keys(QUANTUM_CODE_HASHES)[2] as Script["code_hash"], hash_type: "data2", args: repeat("07", 32) } as const;
  const payees: Script[] = [PAYEE, UNKNOWN_LOCK, { ...UNKNOWN_LOCK, args: "0x" }, quantum, ...KINDS.map((kind) => groupOf(kind, 1, 1, [77]).lock)];
  for (const kind of KINDS) {
    for (const lock of payees) paid({ group: groupOf(kind), payee: addressOf(lock) }, `${kind} to ${addressOf(lock)}`);
  }
});

test("a payee's address that isn't one", () => {
  const right = addressOf(PAYEE);
  const wrong = [
    ...["", " ", "ckt1", "ckt1q", "hello", "0x00", right.slice(0, -1), `${right}q`, ` ${right}`, `${right}\n`],
    // One character different, two of them swapped, capitals, and another prefix.
    ...[right.replace(/.$/, (last) => (last === "q" ? "p" : "q")), right.toUpperCase(), right.replace("ckt1", "ckc1")],
    ...["bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4", "ckt1".repeat(30)],
  ];
  for (const payee of wrong) refused({ payee }, "payee.not-address", payee);
});

test("a payee's address in one of the old forms", () => {
  // RFC 0021's own examples, on mainnet: the short form with index 0 and with index 1, and the full form 0x04.
  const EXAMPLES = [
    "ckb1qyqt8xaupvm8837nv3gtc9x0ekkj64vud3jqfwyw5v",
    "ckb1qyq5lv479ewscx3ms620sv34pgeuz6zagaaqklhtgg",
    "ckb1qjda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xw3vumhs9nvu786dj9p0q5elx66t24n3kxgj53qks",
  ];
  const { code_hash, args } = PAYEE;
  const old = (...parts: Uint8Array[]) => bech32.encode("ckt", bech32.toWords(concatBytes(...parts)), false);
  const own = [
    old(Uint8Array.of(1, 0), toBytes(args)),
    old(Uint8Array.of(1, 1), toBytes(args)),
    old(Uint8Array.of(2), toBytes(code_hash), toBytes(args)),
    old(Uint8Array.of(4), toBytes(code_hash), toBytes(args)),
  ];
  for (const payee of [...EXAMPLES, ...own]) {
    refused({ payee }, "payee.old-address", payee);
    // One wrong character, and it isn't even an old address.
    refused({ payee: payee.replace(/.$/, (last) => (last === "q" ? "p" : "q")) }, "payee.not-address", payee);
  }
  // A format that never was, and another network's address in the same encoding.
  for (const other of [old(Uint8Array.of(3), toBytes(args)), old(), bech32.encode("bc", bech32.toWords(Uint8Array.of(1, 0, 5)), false)]) {
    assert.equal(isOldAddress(other), false);
    refused({ payee: other }, "payee.not-address", other);
  }
});

test("a payee's address for mainnet", () => {
  for (const lock of [PAYEE, UNKNOWN_LOCK, groupOf().lock]) {
    refused({ payee: encodeAddress(lock, "mainnet") }, "payee.mainnet");
  }
  const group = groupOf("multisig-genesis");
  refused({ group, payee: encodeAddress(group.lock, "mainnet") }, "payee.mainnet", "the group's own, on mainnet");
});

test("a payee's address that nobody could open", () => {
  const broken = (lock: Script, part: string) => refused({ payee: addressOf(lock) }, `payee.${part}`, addressOf(lock));
  const args = keyHash(5);
  for (const hash_type of ["data", "data1", "data2"] as const) broken({ ...PAYEE, hash_type }, "hash-type");
  for (const hash_type of ["data", "type", "data2"] as const) broken({ ...MULTISIGS["multisig-v2"], hash_type, args }, "hash-type");
  for (const size of [0, 19, 21, 28, 32]) broken({ ...PAYEE, args: repeat("05", size) }, "args-length");
  for (const kind of KINDS) {
    for (const size of [0, 19, 21, 27, 29, 32]) broken({ ...MULTISIGS[kind], args: repeat("05", size) }, "args-length");
  }
  broken({ code_hash: MAINNET_2024, hash_type: "type", args }, "network");
  const [quantumByType = "0x"] = Object.keys(QUANTUM_CODE_HASHES) as Script["code_hash"][];
  broken({ code_hash: quantumByType, hash_type: "type", args: repeat("05", 32) }, "network");
});

test("a payee's address with a waiting time in it", () => {
  for (const kind of KINDS) {
    for (const since of ["0000000000000000", "0a00000000000020"]) {
      refused({ payee: addressOf({ ...MULTISIGS[kind], args: `${keyHash(5)}${since}` }) }, "payee.waiting-time");
    }
  }
});

test("the group's own address", () => {
  for (const kind of KINDS) {
    const group = groupOf(kind);
    refused({ group, payee: addressOf(group.lock) }, "payee.own");
    // The same members under another of the three locks are another address: moving there is a payment.
    for (const other of KINDS) if (other !== kind) paid({ group, payee: addressOf(groupOf(other).lock) });
  }
});

test("an amount that's zero, below zero, or too small for a cell", () => {
  refused({ amount: 0n }, "amount.zero");
  for (const amount of [-1n, -100n * CKB]) refused({ amount }, "amount.negative");
  // 8 bytes for the amount, 32 for the code hash, 1 for the hash type, and the args: 1 CKB each.
  const cases = [
    [PAYEE, 61n],
    [groupOf("multisig-genesis").lock, 61n],
    [{ ...UNKNOWN_LOCK, args: "0x" }, 41n],
    [{ ...UNKNOWN_LOCK, args: repeat("01", 22) }, 63n],
    [{ ...UNKNOWN_LOCK, args: repeat("01", 100) }, 141n],
  ] as const;
  for (const [lock, least] of cases) {
    const payee = addressOf(lock);
    for (const amount of [1n, least * CKB - 1n]) {
      assert.deepEqual(refused({ payee, amount }, "amount.too-small").amounts, { least: least * CKB });
    }
    paid({ payee, amount: least * CKB }, "the least itself");
  }
});

test("a group that this program can't pay for", () => {
  const { lock, config } = groupOf();
  const withLock = (changes: Partial<Script>): GroupSettings => ({ lock: { ...lock, ...changes }, config });
  refused({ group: { lock: singleKey(11), config } }, "group.lock", "one key");
  refused({ group: { lock: UNKNOWN_LOCK, config } }, "group.lock", "an unknown lock");
  // The quantum-resistant lock has settings of another form: see test/quantum-build.test.ts.
  const [, , quantum] = Object.keys(QUANTUM_CODE_HASHES) as Script["code_hash"][];
  refused({ group: withLock({ code_hash: quantum ?? "0x", hash_type: "data2", args: repeat("07", 32) }) }, "schema.multisig-configs");
  refused({ group: withLock({ hash_type: "type" }) }, "group.form", "another hash type");
  refused({ group: withLock({ args: `${lock.args}00` }) }, "group.form", "args too long");
  refused({ group: withLock({ code_hash: MAINNET_2024, hash_type: "type" }) }, "group.network");
  for (const kind of KINDS) {
    refused({ group: withLock({ ...MULTISIGS[kind], args: `${lock.args}0000000000000000` }) }, "group.waiting-time");
  }
});

test("settings that aren't the group's, or can't be right", () => {
  const { lock, config } = groupOf();
  const keys = config.public_key_hashes;
  const own = (changes: Partial<GroupSettings["config"]>): GroupSettings => {
    const settings = { ...config, ...changes };
    return { config: settings, lock: { ...lock, args: configKey(settings) } };
  };
  refused({ group: { lock, config: { ...config, threshold: 1 } } }, "multisig-configs.hash", "another threshold");
  refused({ group: { lock, config: { ...config, require_first_n: 1 } } }, "multisig-configs.hash");
  refused({ group: { lock, config: { ...config, public_key_hashes: keys.toReversed() } } }, "multisig-configs.hash", "another order");
  refused({ group: own({ public_key_hashes: [...keys, keyHash(11)] }) }, "multisig-configs.repeated-key");
  for (const impossible of [{ threshold: 0 }, { threshold: 4 }, { require_first_n: 3 }, { public_key_hashes: [] }]) {
    refused({ group: own(impossible) }, "multisig-configs.values", JSON.stringify(impossible));
  }
  paid({ group: own({ threshold: 3, require_first_n: 3 }) });
  paid({ group: own({ threshold: 1, public_key_hashes: keys.slice(0, 1) }) }, "one member");
});

test("a group that needs more signatures than one file can hold", () => {
  const keys = Array.from({ length: 200 }, (_, i) => i + 1);
  paid({ group: groupOf("multisig-v2", 0, 128, keys) });
  refused({ group: groupOf("multisig-v2", 0, 129, keys) }, "group.signatures");
});

test("a request with nonsense in it is refused, not a crash", () => {
  const { lock, config } = groupOf();
  const ledger = new Ledger();
  ledger.add(1, 1, { lock, shannons: 1000n * CKB });
  const node = ledger.at(1000);
  const nonsense: object[] = [
    ...[{ group: {} }, { group: null }, { payee: null }, { payee: 7 }, { amount: null }, { amount: "1e9" }, { amount: 1e10 }],
    ...[{ first: undefined }, { first: {} }, { group: { lock, config: { ...config, public_key_hashes: ["0x12"] } } }],
    ...[{ group: { lock: { ...lock, args: "0xZZ" }, config } }, { group: { lock, config: { ...config, threshold: 1.5 } } }],
  ];
  for (const changes of nonsense) {
    const request = { ...requestOf(), ...changes };
    for (const answer of [choose(request, [node, node]), build(request, node.cells, ledger.transactions)]) {
      assert.equal(answer.outcome, "can't", JSON.stringify(changes));
    }
  }
  assert.equal(choose(null as never, null as never).outcome, "can't");
  assert.equal(build(requestOf(), null as never, null as never).outcome, "can't");
});

test("an address is read back from what it's written as", () => {
  const { network, script } = decodeAddress(addressOf(PAYEE)) ?? {};
  assert.deepEqual([network, script], ["testnet", PAYEE]);
});
