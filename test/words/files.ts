// Payment files that make Ringi say each of its sentences, by name: Sigsheet's vectors, a real payment, and small ones
// made here.

import { readFileSync } from "node:fs";

import type { Hex, Script } from "../../src/engine/index.ts";
import {
  COSIGNERS,
  DAO_CODE_HASH,
  GENESIS_CODE_HASH,
  UNKNOWN_LOCK,
  V2_CODE_HASH,
  addSignatures,
  cell,
  config,
  configKey,
  earlier,
  keyHash,
  repeat,
  sample,
  seal,
  singleKey,
} from "../build.ts";
import { groupOfThese, nobodyIn, quantumConfig, quantumLock } from "../quantum.ts";
import { Random } from "../random.ts";
import { INDEX, encoded, fileOf, type Loose } from "../vectors.ts";

/** The cells of the known scripts on both networks, and the 2024 multisig's code hashes. */
const TWINS = [
  ["0x71a7ba8fc96349fea0ed3a5c47992e3b4084b031a42264a018e0072e8172e46c", "0xf8de3bb47d055cdf460d93a2a6e1b05f7432f9777c8c474abf4eec1d4aee5d37"],
  ["0x6888aa39ab30c570c2c30d9d5684d3769bf77265a7973211a3c087fe8efbf738", "0x2eefdeb21f3a3edf697c28a52601b4419806ed60bb427420455cc29a090b26d5"],
  ["0x44be4f4feda80c0e41783ab10e191df3b2bb5c3731b0970c916dbec385dcdc60", "0xf2013f123b2cb745e3fdf5c935a3925647496f88090503eef58332a9245b4172"],
  ["0xe2fb199810d49a4d8beec56718ba2593b665db9d52299a0f9e6e75416d73ff5c", "0x8f8c79eb6671709633fe6a46de93c0fedc9c1b8a6527a18d3983879542635c9f"],
  ["0xc07844ce21b38e4b071dd0e1ee3b0e27afd8d7532491327f39b786343f558ab7", "0xbf6fb538763efec2a70a6a3dcb7242787087e1030c4e7d86585bc63a9d337f5f"],
  ["0xd1a9f877aed3f5e07cb9c52b61ab96d06f250ae6883cc7f0a2423db0976fc821", "0x765b3ed6ae264b335d07e73ac332bf2c0f38f8d3340ed521cb447b4c42dd5f09"],
] as const;
const [[MAINNET, TESTNET]] = TWINS;
const TESTNET_DEP = { out_point: { tx_hash: TESTNET, index: "0x0" }, dep_type: "dep_group" };

/** A vector's file as it would be on testnet, where nobody has signed it: Ringi shows nothing of a mainnet payment. */
function onTestnet(text: string): Uint8Array {
  for (const [mainnet, testnet] of TWINS) {
    text = text.replaceAll(testnet, "other").replaceAll(mainnet, testnet).replaceAll("other", mainnet);
  }
  return encoded(seal({ ...JSON.parse(text), signatures: {} }));
}

const CKB = 100_000_000;
const hex = (value: number | bigint): Hex => `0x${value.toString(16)}`;
const amount = (value: bigint): Hex =>
  `0x${(value.toString(16).padStart(32, "0").match(/../g) ?? []).reverse().join("")}`;

interface Cell {
  readonly lock: Script;
  readonly ckb: number;
  readonly type?: Script;
  readonly data?: Hex;
  readonly since?: bigint;
}

const RULES = {
  group: config(0, 2, COSIGNERS.map(keyHash)),
  other: config(1, 2, [21, 22, 23].map(keyHash)),
  strict: config(2, 2, [31, 32, 33].map(keyHash)),
  everyone: config(0, 3, [41, 42, 43].map(keyHash)),
  long: config(4, 5, [51, 52, 53, 54, 55, 56].map(keyHash)),
  alone: config(0, 1, [61].map(keyHash)),
  any: config(0, 1, [71, 72].map(keyHash)),
  many: config(0, 2, Array.from({ length: 12 }, (_, i) => keyHash(101 + i))),
};
const lockOf = (rule: Loose, since = ""): Script => ({
  code_hash: V2_CODE_HASH,
  hash_type: "data1",
  args: `${configKey(rule)}${since}`,
});
/** The first multisig, whose old fault rejects the signatures of the member at position 10. */
const OLD: Script = { code_hash: GENESIS_CODE_HASH, hash_type: "type", args: configKey(RULES.many) };
const GROUP = lockOf(RULES.group);
const OTHER = lockOf(RULES.other);
const PAYEE = singleKey(2);
const SIGNER = singleKey(3);

/** A testnet payment from these cells to those, signed by nobody. */
function payment(inputs: readonly Cell[], outputs: readonly Cell[]): Loose {
  const names = inputs.map((_, i) => repeat((i + 1).toString(16).padStart(2, "0"), 32));
  const output = ({ lock, ckb, type }: Cell) => ({
    ...cell(lock, type ?? null),
    capacity: hex(Math.round(ckb * CKB)),
  });
  const used = new Set(inputs.map(({ lock }) => lock.args.slice(0, 42)));
  return seal({
    version: "0x1",
    transaction: {
      version: "0x0",
      cell_deps: [TESTNET_DEP],
      header_deps: [],
      inputs: inputs.map(({ since }, i) => ({
        since: hex(since ?? 0n),
        previous_output: { tx_hash: names[i], index: "0x0" },
      })),
      outputs: outputs.map(output),
      outputs_data: outputs.map(({ data }) => data ?? "0x"),
      witnesses: inputs.map(() => "0x"),
    },
    context: Object.fromEntries(
      inputs.map((input, i) => [names[i], earlier(i + 1, output(input), input.data)]),
    ),
    headers: {},
    inclusion_proofs: {},
    multisig_configs: Object.fromEntries(
      Object.values(RULES)
        .map((rule) => [configKey(rule), rule] as const)
        .filter(([key]) => used.has(key)),
    ),
    signatures: {},
  });
}

const XUDT = (owner: string): Script => ({
  code_hash: "0x50bd8d6680b8b9cf98b73f3c08faf8b2a21914311954118ad6609be6e78a1b95",
  hash_type: "data1",
  args: repeat(owner, 32),
});
const NFT: Script = { code_hash: repeat("66", 32), hash_type: "data1", args: "0x01" };
const DAO: Script = { code_hash: DAO_CODE_HASH, hash_type: "type", args: "0x" };
const DEPOSIT = { type: DAO, data: repeat("00", 8) } as const;
const WITHDRAWING = { type: DAO, data: "0x6400000000000000" } as const;

const FEE = 0.001;
const from = (ckb = 1000, more: Partial<Cell> = {}): Cell => ({ lock: GROUP, ckb, ...more });
const to = (ckb: number, more: Partial<Cell> = {}): Cell => ({ lock: PAYEE, ckb, ...more });
/** The group pays 100 CKB from a cell of 1,000: with this input, this output for the payee, and these besides. */
const paying = (input: Partial<Cell>, output: Partial<Cell> = {}, ...others: Cell[]) =>
  payment([from(1000, input)], [to(100, output), ...others, from(900 - FEE - others.reduce((all, { ckb }) => all + ckb, 0))]);

/** The same payment out of a group with the quantum-resistant lock, with a fee for its long signatures. */
function quantum(settings: Loose): Loose {
  const lock = quantumLock(settings);
  const file = payment([from()], [to(100), from(899.99)]);
  const [source] = Object.values<Loose>(file.context);
  for (const output of [...file.transaction.outputs, ...source.outputs]) if (output.lock.args === GROUP.args) output.lock = lock;
  file.multisig_configs = { [lock.args]: settings };
  return seal(file);
}
/** Members with the smallest signatures there are, and after them some with the largest. */
const mixed = (small: number, large: number): Hex[] => {
  const random = new Random(9);
  return Array.from({ length: small + large }, (_, i) => nobodyIn(random, i < small ? "0x62" : "0x68"));
};

function signed(file: Loose, input: number, ...keys: number[]): Loose {
  addSignatures(file, input, ...keys);
  return file;
}

/** An epoch of the network that a payment waits for. */
const epoch = (number: number): Hex => hex((0x20n << 56n) | (1800n << 40n) | BigInt(number));

/** The sample's withdrawal from the Nervos DAO by a group, on testnet, with only what belongs to it. */
function withdrawal(change: (file: Loose) => void = () => {}): Loose {
  const file = sample();
  const [, input] = file.transaction.inputs;
  const name = input.previous_output.tx_hash;
  file.transaction.cell_deps = [TESTNET_DEP];
  file.transaction.inputs = [{ ...input, since: epoch(370) }];
  file.context = { [name]: file.context[name] };
  file.transaction.witnesses = [file.transaction.witnesses[1]];
  file.transaction.outputs = [cell(GROUP)];
  file.transaction.outputs[0].capacity = hex(108_979_900_000);
  file.transaction.outputs_data = ["0x"];
  change(file);
  return seal(file);
}

const MADE: Readonly<Record<string, () => Loose>> = {
  "one payee": () => paying({}),
  "one payee in two cells, and the last shannon": () =>
    paying({}, {}, to(100.00000001)),
  "one payee that takes all": () => payment([from()], [to(1000 - FEE)]),
  "three payees": () =>
    paying({}, {}, to(200, { lock: singleKey(4) }), to(300, { lock: OTHER })),
  "seven payees": () =>
    paying({}, {}, ...[4, 5, 6, 7, 8, 9].map((key) => to(100, { lock: singleKey(key) }))),
  "a payee with an address that Ringi doesn't know": () => paying({}, { lock: UNKNOWN_LOCK }),
  "a payee whose address waits": () =>
    paying({}, { lock: lockOf(RULES.other, "00c0c36b00000040") }),
  "a payee with a broken address, twice, and one with a good one": () =>
    paying({}, { lock: { ...PAYEE, hash_type: "data" } }, to(100, { lock: { ...PAYEE, hash_type: "data" } }), to(100)),
  "a payee with a mainnet address": () =>
    paying({}, { lock: { ...GROUP, code_hash: "0xd1a9f877aed3f5e07cb9c52b61ab96d06f250ae6883cc7f0a2423db0976fc821", hash_type: "type" } }),
  "change to a broken address": () =>
    payment([from()], [to(100), { lock: { ...GROUP, hash_type: "type" }, ckb: 900 - FEE }]),

  "one signer pays": () => payment([{ lock: SIGNER, ckb: 500 }], [to(100), { lock: SIGNER, ckb: 400 - FEE }]),
  "somebody pays into the group": () =>
    payment([from(1000), { lock: SIGNER, ckb: 500 }], [from(1200), { lock: SIGNER, ckb: 300 - FEE }]),
  "of two groups that pay, one gets more": () =>
    payment([from(1000), { lock: OTHER, ckb: 500 }], [from(1200), { lock: OTHER, ckb: 300 - FEE }]),
  "six addresses pay": () =>
    payment([1, 3, 4, 5, 6, 7].map((key) => ({ lock: singleKey(key), ckb: 100 })), [to(600 - FEE)]),
  "nobody is paid, from two addresses": () =>
    payment([from(), { lock: SIGNER, ckb: 500 }], [from(), { lock: SIGNER, ckb: 500 - FEE }]),
  "the money of an unknown lock": () => payment([{ lock: UNKNOWN_LOCK, ckb: 500 }], [to(500 - FEE)]),

  "a token for the payee": () =>
    paying({ type: XUDT("aa"), data: amount(1000n) }, { type: XUDT("aa"), data: amount(300n) }, from(200, { type: XUDT("aa"), data: amount(700n) })),
  "a payee who gets one unit of a token": () =>
    paying({ type: XUDT("aa"), data: amount(1n) }, { type: XUDT("aa"), data: amount(1n) }),
  "one token partly destroyed, one wholly, one made": () =>
    payment(
      [from(1000, { type: XUDT("aa"), data: amount(1000n) }), from(1000, { type: XUDT("bb"), data: amount(1n) })],
      [
        to(100, { type: XUDT("aa"), data: amount(300n) }),
        from(200, { type: XUDT("aa"), data: amount(600n) }),
        from(200, { type: XUDT("cc"), data: amount(5n) }),
        from(1500 - FEE),
      ],
    ),
  "a token destroyed in two cells": () =>
    payment(
      [from(1000, { type: XUDT("aa"), data: amount(5n) }), from(1000, { type: XUDT("aa"), data: amount(6n) })],
      [to(100), from(1900 - FEE)],
    ),
  "a token whose amount can't be read destroyed": () => paying({ type: XUDT("aa"), data: "0x01" }),
  "a token whose amount can't be read for the payee": () =>
    paying({ type: XUDT("aa"), data: amount(5n) }, { type: XUDT("aa"), data: "0x01" }, from(200, { type: XUDT("aa"), data: amount(5n) })),
  "a payee who puts in CKB and gets a token": () =>
    payment(
      [from(1000, { type: XUDT("aa"), data: amount(1000n) }), { lock: PAYEE, ckb: 500 }],
      [from(1000), to(200, { type: XUDT("aa"), data: amount(1000n) }), to(300 - FEE)],
    ),
  "a token that goes back to whoever put it in": () =>
    payment(
      [from(), { lock: SIGNER, ckb: 500, type: XUDT("aa"), data: amount(1000n) }],
      [from(1000 - FEE), { lock: SIGNER, ckb: 500, type: XUDT("aa"), data: amount(1000n) }],
    ),

  "an unknown thing destroyed": () => paying({ type: NFT }),
  "an unknown thing for the payee": () => paying({ type: NFT }, { type: NFT }),
  "a cell of the Nervos DAO that isn't one": () => paying({}, { type: DAO, data: "0x01" }),
  "an unknown thing that comes back": () => paying({ type: NFT, data: "0x77" }, {}, from(200, { type: NFT, data: "0x77" })),
  "an unknown thing that comes back changed": () =>
    paying({ type: NFT, data: "0x77" }, {}, from(200, { type: NFT, data: "0x78" })),
  "of two unknown things only one comes back": () =>
    payment([from(1000, { type: NFT }), from(1000, { type: NFT })], [to(100), from(200, { type: NFT }), from(1700 - FEE)]),
  "an unknown thing goes to one who also puts money in": () =>
    payment([from(1000, { type: NFT }), { lock: PAYEE, ckb: 500 }], [from(1000), to(200, { type: NFT }), to(300 - FEE)]),

  "data destroyed": () => paying({ data: repeat("77", 1000) }),
  "data for the payee": () => paying({}, { data: "0x01" }),
  "data that comes back": () => paying({ data: repeat("77", 32) }, {}, from(200, { data: repeat("77", 32) })),

  "a fee of 1 CKB": () => payment([from()], [to(999)]),
  "a fee of more than 1 CKB": () => payment([from()], [to(998.99999999)]),
  "too small a fee": () => payment([from()], [to(999.99999999)]),
  "more paid out than there is": () => payment([from()], [to(1003)]),
  "signs of both networks": () => {
    const file = paying({});
    file.transaction.cell_deps.push({ out_point: { tx_hash: MAINNET, index: "0x0" }, dep_type: "dep_group" });
    return file;
  },

  ...Object.fromEntries(
    [
      ["a block", 1_000_000n],
      ["an epoch", (0x20n << 56n) | (1800n << 40n) | (900n << 24n) | 14_000n],
      ["a moment to come", (0x40n << 56n) | 1_830_297_599n],
      ["a moment beyond every calendar", (0x40n << 56n) | 0xff_ffff_ffff_ffffn],
      ["a moment that has passed", (0x40n << 56n) | 1_700_000_000n],
      ["blocks after its cell", (0x80n << 56n) | 1_000n],
      ["epochs after its cell", (0xa0n << 56n) | 180n],
      ["time after its cell", (0xc0n << 56n) | 90_061n],
      ["a form that no node knows", (0x60n << 56n) | 5n],
    ].map(([name, since]) => [`waits for ${name}`, () => paying({ since: since as bigint })]),
  ),
  "two inputs that wait for the same, and one for something else": () =>
    payment([from(1000, { since: 5n }), from(1000, { since: 5n }), from(1000, { since: 6n })], [to(3000 - FEE)]),
  "the group's own address waits, and this payment waits longer": () => {
    const lock = lockOf(RULES.group, "6400000000000000");
    return payment([{ lock, ckb: 1000, since: 101n }], [to(1000 - FEE)]);
  },

  "a deposit in the Nervos DAO": () => payment([from()], [from(900, DEPOSIT), from(100 - FEE)]),
  "a deposit in the Nervos DAO for the payee": () => paying({}, { ...DEPOSIT }),
  "a deposit asked back": () => payment([from(900, DEPOSIT), from(100)], [from(900, WITHDRAWING), from(100 - FEE)]),
  "a deposit asked back for somebody else": () =>
    payment([from(900, DEPOSIT), from(100)], [to(900, WITHDRAWING), from(100 - FEE)]),
  "a deposit asked back, and somebody else pays the fee": () =>
    payment([from(900, DEPOSIT), { lock: SIGNER, ckb: 100 }], [from(900, WITHDRAWING), { lock: SIGNER, ckb: 100 - FEE }]),
  "a deposit asked back by one who puts in other money": () =>
    payment([from(900, DEPOSIT), { lock: PAYEE, ckb: 900 }], [to(900, WITHDRAWING), from(900 - FEE)]),
  "a deposit taken out without asking": () => payment([from(900, DEPOSIT)], [to(900 - FEE)]),
  "the Nervos DAO pays out": () => withdrawal(),
  "the Nervos DAO pays out, but not yet": () =>
    withdrawal((file) => {
      file.transaction.inputs[0].since = epoch(369);
    }),
  "the Nervos DAO pays out, but this payment doesn't wait": () =>
    withdrawal((file) => {
      file.transaction.inputs[0].since = "0x0";
    }),
  "the Nervos DAO pays out later than it has to": () =>
    withdrawal((file) => {
      file.transaction.inputs[0].since = epoch(371);
    }),
  "the Nervos DAO pays out without a proof, and the payment waits for a block": () =>
    withdrawal((file) => {
      file.inclusion_proofs = {};
      file.transaction.inputs[0].since = "0x172";
    }),
  "the Nervos DAO pays out without a proof, and the fee is small": () =>
    withdrawal((file) => {
      file.inclusion_proofs = {};
      file.transaction.outputs[0].capacity = hex(108_979_999_999);
    }),
  "the Nervos DAO pays out without a proof, and the fee is large": () =>
    withdrawal((file) => {
      file.inclusion_proofs = {};
      file.transaction.outputs[0].capacity = hex(99_000_000_000);
    }),
  "the Nervos DAO refuses": () => withdrawal((file) => void file.transaction.header_deps.reverse()),

  "the first member has to sign": () => signed(payment([from(1000, { lock: OTHER })], [to(1000 - FEE)]), 0, 22, 23),
  "the first member has signed": () => signed(payment([from(1000, { lock: OTHER })], [to(1000 - FEE)]), 0, 21),
  "only the first two members have to sign": () =>
    signed(payment([from(1000, { lock: lockOf(RULES.strict) })], [to(1000 - FEE)]), 0, 31, 33),
  "everybody has to sign": () => payment([from(1000, { lock: lockOf(RULES.everyone) })], [to(1000 - FEE)]),
  "four members always have to sign": () =>
    payment([from(1000, { lock: lockOf(RULES.long) })], [to(1000 - FEE)]),
  "a group of one": () => payment([from(1000, { lock: lockOf(RULES.alone) })], [to(1000 - FEE)]),
  "one of two has to sign": () => payment([from(1000, { lock: lockOf(RULES.any) })], [to(1000 - FEE)]),
  "two have signed, and the old lock takes one of them": () => signed(payment([from(1000, { lock: OLD })], [to(1000 - FEE)]), 0, 111, 112),
  "one of three has signed": () => signed(paying({}), 0, 12),
  "all three have signed": () => signed(paying({}), 0, 11, 12, 13),
};

export const REAL = new Uint8Array(readFileSync(new URL("../payments/testnet.json", import.meta.url)));

/** Every file with its name. A vector that shows itself as a mainnet payment is here a second time, as on testnet. */
/** After the others, so that what's said of those stays where it was. */
const QUANTUM: Record<string, () => Loose> = {
  "a group with the quantum-resistant lock": () => quantum(groupOfThese()),
  "one that needs all the signatures it can get": () => quantum(groupOfThese(3, 3)),
  "signatures that never fit in one payment": () => quantum(quantumConfig(0, 11, mixed(0, 11))),
  "signatures that fit in one payment if the right members sign": () => quantum(quantumConfig(0, 11, mixed(11, 11))),
};

export function files(): [name: string, file: Uint8Array][] {
  const vectors = INDEX.flatMap((entry): [string, Uint8Array][] => {
    if (entry.kind === "mainnet") return [];
    const names = ["merged.json", "attack.json", "file.json"];
    const file = fileOf(entry, names.find((name) => name in entry.files) ?? "");
    const text = new TextDecoder().decode(file);
    const isMainnet = TWINS.some(([mainnet]) => text.includes(mainnet));
    return [[entry.id, file], ...(isMainnet ? [[`${entry.id}, on testnet`, onTestnet(text)] as [string, Uint8Array]] : [])];
  });
  const made = Object.entries({ ...MADE, ...QUANTUM }).map(([name, make]): [string, Uint8Array] => [name, encoded(make())]);
  return [["a real payment", REAL], ...vectors, ...made];
}
