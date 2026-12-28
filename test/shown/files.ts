// Random valid payment files that hold everything a signer can be shown: tokens, the Nervos DAO, moments to wait for,
// both networks' scripts, change and what only looks like it, locks in forms nobody can open, and fees around the
// limits. Each number makes one file, always the same.

import type { Chain } from "../../src/engine/locks.ts";
import { encodeWitnessArgs, toHex } from "../../src/engine/molecule.ts";
import type { Hex, Script } from "../../src/engine/sheet.ts";
import {
  DAO_CODE_HASH,
  GENESIS_CODE_HASH,
  QUANTUM_CODE_HASHES,
  SINGLE_KEY_CODE_HASH,
  UNKNOWN_LOCK,
  V2_CODE_HASH,
  addSignatures,
  groupOf,
  keyHash,
  repeat,
  seal,
} from "../build.ts";
import { SETS, type Parameter } from "../quantum.ts";
import { Random, randomPayment } from "../random.ts";
import { DEVELOPMENT_CHAIN, encoded, type Loose } from "../vectors.ts";

const CKB = 100_000_000;
const MAINNET_2024 =
  "0xd1a9f877aed3f5e07cb9c52b61ab96d06f250ae6883cc7f0a2423db0976fc821";
const TESTNET_2024 =
  "0x765b3ed6ae264b335d07e73ac332bf2c0f38f8d3340ed521cb447b4c42dd5f09";

/** Some cells of known scripts on each network, and some that are nearly one of them. */
const DEPS = {
  mainnet: [
    ["0x71a7ba8fc96349fea0ed3a5c47992e3b4084b031a42264a018e0072e8172e46c", 1, "dep_group"],
    ["0x6888aa39ab30c570c2c30d9d5684d3769bf77265a7973211a3c087fe8efbf738", 0, "dep_group"],
    ["0xe2fb199810d49a4d8beec56718ba2593b665db9d52299a0f9e6e75416d73ff5c", 2, "code"],
    ["0xc07844ce21b38e4b071dd0e1ee3b0e27afd8d7532491327f39b786343f558ab7", 0, "code"],
  ],
  testnet: [
    ["0xf8de3bb47d055cdf460d93a2a6e1b05f7432f9777c8c474abf4eec1d4aee5d37", 0, "dep_group"],
    ["0xf2013f123b2cb745e3fdf5c935a3925647496f88090503eef58332a9245b4172", 0, "dep_group"],
    ["0xe12877ebd2c3c364dc46c5c992bcfaf4fee33fa13eebdf82c591fc9825aab769", 0, "code"],
    ["0x631d9a6049fb1fc3790e89d9daf35abe535b5e754cd8c3404319319710f0b106", 0, "code"],
  ],
  neither: [
    ["0x71a7ba8fc96349fea0ed3a5c47992e3b4084b031a42264a018e0072e8172e46c", 1, "code"],
    ["0xf8de3bb47d055cdf460d93a2a6e1b05f7432f9777c8c474abf4eec1d4aee5d37", 2, "dep_group"],
    ["0x71a7ba8fc96349fea0ed3a5c47992e3b4084b031a42264a018e0072e8172e46d", 0, "dep_group"],
  ],
} as const;

/** sUDT and xUDT on both networks, two of each, and the same code hashes under another hash type. */
const TOKENS: readonly Script[] = (
  [
    ["0x5e7a36a77e68eecc013dfa2fe6a23f3b6c344b04005808694ae6dd45eea4cfd5", "type"],
    ["0xc5e5dcf215925f7ef4dfaf5f4b4f105bc321c02776d6e7d52a1db3fcd9d011a4", "type"],
    ["0x50bd8d6680b8b9cf98b73f3c08faf8b2a21914311954118ad6609be6e78a1b95", "data1"],
    ["0x25c29dc317811a6f6f3985a7a9ebc4838bd388d19d0feeecf0bcd60f6c0975bb", "type"],
    ["0x25c29dc317811a6f6f3985a7a9ebc4838bd388d19d0feeecf0bcd60f6c0975bb", "data1"],
  ] as const
).flatMap(([code_hash, hash_type]) =>
  [repeat("aa", 32), repeat("bb", 32)].map((args) => ({ code_hash, hash_type, args })),
);
const OTHER_TYPE: Script = { code_hash: repeat("66", 32), hash_type: "data1", args: "0x01" };
const DAO: Script = { code_hash: DAO_CODE_HASH, hash_type: "type", args: "0x" };
const NOT_DAO: Script = { ...DAO, args: "0x00" };

const LOCK_CODE_HASHES = [
  ...[SINGLE_KEY_CODE_HASH, GENESIS_CODE_HASH, V2_CODE_HASH, MAINNET_2024, TESTNET_2024],
  ...Object.keys(QUANTUM_CODE_HASHES),
] as Hex[];

const hex = (value: number | bigint): Hex => `0x${value.toString(16)}`;
/** Little-endian bytes. */
function little(value: bigint, size: number): Hex {
  const digits = value.toString(16).padStart(2 * size, "0").slice(-2 * size);
  return `0x${(digits.match(/../g) ?? []).reverse().join("")}`;
}

/** A known lock's code hash in any form: often one that nobody can open. */
const anyForm = (random: Random): Script => ({
  code_hash: random.pick(LOCK_CODE_HASHES),
  hash_type: random.pick(["type", "type", "data", "data1", "data2"] as const),
  args: random.bytes(random.pick([0, 19, 20, 20, 21, 28, 28, 32, 32])),
});

function typeAndData(random: Random): [Script | null, Hex] {
  const kind = random.int(0, 19);
  if (kind < 11) return [null, random.chance(0.85) ? "0x" : random.bytes(random.int(1, 9))];
  if (kind < 17) {
    const amount = random.chance(0.3) ? random.bytes(16) : little(BigInt(random.int(0, 5)), 16);
    const size = random.pick([0, 15]);
    const data = random.chance(0.85) ? `${amount}${random.chance(0.2) ? "ff00" : ""}` : random.bytes(size);
    return [random.pick(TOKENS), data as Hex];
  }
  if (kind < 18) return [DAO, random.pick([repeat("00", 8), repeat("00", 7), "0x"])];
  return [random.pick([OTHER_TYPE, NOT_DAO]), random.pick(["0x", "0x0100000000000000"] as const)];
}

const capacity = (random: Random): bigint =>
  random.chance(0.7)
    ? BigInt(random.int(61, 70) * CKB)
    : BigInt(random.int(0, 2 ** 20)) * BigInt(random.int(1, 2 ** 24));

const epoch = (number: number, index: number, length: number) =>
  (BigInt(length) << 40n) | (BigInt(index) << 24n) | BigInt(number);

/** Mostly none; otherwise any kind, some that no node takes, and those around what the input's lock asks for. */
function randomSince(random: Random, lock: Script): Hex {
  if (random.chance(0.5)) return "0x0";
  const asked = lock.args.length === 58 ? BigInt(little(BigInt(`0x${lock.args.slice(-16)}`), 8)) : 0n;
  if (random.chance(0.5) && asked > 0n) {
    const [flags, value] = [asked >> 56n << 56n, asked & (2n ** 56n - 1n)];
    const [number, index, length] = [value & 0xff_ffffn, (value >> 24n) & 0xffffn, value >> 40n];
    return hex(
      random.pick([
        asked,
        flags | (value === 0n ? 0n : value - 1n),
        flags | ((value + 1n) & (2n ** 56n - 1n)),
        // The same part of an epoch of another length, and a little less.
        flags | ((2n * length) & 0xffffn) << 40n | ((2n * index) & 0xffffn) << 24n | number,
        flags | ((2n * length + 1n) & 0xffffn) << 40n | ((2n * index) & 0xffffn) << 24n | number,
        value,
      ]),
    );
  }
  const flags = BigInt(random.pick([0x00, 0x20, 0x20, 0x40, 0x80, 0xa0, 0xc0, 0x60, 0x01, 0xe0])) << 56n;
  const length = random.pick([0, 1, 1000, 1800]);
  const value = random.pick([
    BigInt(random.int(0, 3)),
    BigInt(random.int(0, 2_000_000_000)),
    epoch(random.int(0, 5000), random.int(0, 1800), length),
    epoch(random.int(0, 5000), 0, 0),
  ]);
  return hex(flags | value);
}

function headerOf(random: Random, number: number, at: bigint, rate: bigint): Loose {
  return {
    compact_target: "0x1a08a97e",
    dao: `${repeat("00", 8)}${little(rate, 8).slice(2)}${"00".repeat(16)}`,
    epoch: hex(at),
    extra_hash: repeat("00", 32),
    nonce: hex(random.int(1, 2 ** 30)),
    number: hex(number),
    parent_hash: random.bytes(32),
    proposals_hash: repeat("00", 32),
    timestamp: "0x1",
    transactions_root: random.bytes(32),
    version: "0x0",
  };
}

/**
 * Makes some inputs withdraw from the Nervos DAO: mostly as they should, with a proof or without one, and now and then
 * in a way that its script would reject.
 */
function addWithdrawals(random: Random, file: Loose, first: ReadonlyMap<Hex, number>) {
  const { transaction, context } = file;
  const deps: Hex[] = [];
  const add = (header: Loose): Hex => {
    const name = `${repeat("b7", 30)}${(deps.length + 1).toString(16).padStart(4, "0")}` as Hex;
    deps.push(name);
    file.headers[name] = header;
    return name;
  };
  const proved = new Set<Hex>();
  for (const [i, input] of transaction.inputs.entries()) {
    if (random.chance(0.4)) continue;
    const { tx_hash, index } = input.previous_output;
    const from = context[tx_hash];
    const cell = from.outputs[Number(index)];
    const number = random.int(1, 9999);
    const length = random.pick([1, 900, 1800]);
    const at = epoch(random.int(1, 500), random.int(0, length - 1), length);
    const rate = random.chance(0.02) ? 0n : BigInt(random.int(10 ** 6, 2 ** 40));
    const deposit = add(headerOf(random, random.chance(0.03) ? number + 1 : number, at, rate));
    // Mostly later than the deposit; now and then in the same epoch, before it, or nowhere.
    const later = random.chance(0.04)
      ? at
      : epoch(Number(at & 0xff_ffffn) + random.pick([-1, 0, 1, 180, 181, 400, 900]), random.int(1, 1801), 1801);
    const risen = rate + BigInt(random.int(0, 2 ** 38));
    const isProved = random.chance(0.6) && !proved.has(tx_hash);
    const withdraw = isProved || random.chance(0.95) ? add(headerOf(random, number + 500, later, risen)) : null;
    cell.type = DAO;
    cell.capacity = hex(random.chance(0.02) ? 100n * BigInt(CKB) : BigInt(random.int(110, 90_000)) * BigInt(CKB));
    from.outputs_data[Number(index)] = little(BigInt(number), 8);
    // Its script reads the first byte of these eight.
    const position = random.chance(0.02) ? 250 : deps.indexOf(deposit);
    const rest = random.chance(0.1) ? random.bytes(7).slice(2) : "00".repeat(7);
    const input_type = `${toHex(Uint8Array.of(position))}${random.chance(0.02) ? "" : rest}` as Hex;
    while (transaction.witnesses.length <= i) transaction.witnesses.push("0x");
    transaction.witnesses[i] = encodeWitnessArgs({
      lock: first.has(tx_hash + index) || random.chance(0.5) ? null : random.bytes(65),
      input_type,
      output_type: null,
    });
    if (isProved) {
      proved.add(tx_hash);
      file.inclusion_proofs[tx_hash] = {
        block_hash: withdraw,
        proof: { indices: ["0x0"], lemmas: [] },
        witnesses_root: random.bytes(32),
      };
    }
  }
  if (deps.length > 0 && random.chance(0.2)) add(headerOf(random, 77, epoch(1600, 1, 2), 2n ** 41n));
  transaction.header_deps = deps;
}

/** The files from this one on have groups of the quantum-resistant lock. Nobody can sign for those. */
export const QUANTUM_FROM = 3001;

export function shownFile(seed: number) {
  const random = new Random(seed);
  const { file, keys } = randomPayment(random, seed < QUANTUM_FROM ? 0 : 0.5);
  const { transaction, context } = file;
  const chain: Chain = random.chance(0.1) ? DEVELOPMENT_CHAIN : {};

  const cells: Loose[] = [];
  const first = new Map<Hex, number>();
  for (const [i, { previous_output }] of transaction.inputs.entries()) {
    const { tx_hash, index } = previous_output;
    const { outputs, outputs_data } = context[tx_hash];
    const cell = outputs[Number(index)];
    cells.push(cell);
    if (keys.has(i)) first.set((tx_hash + index) as Hex, i);
    cell.capacity = hex(capacity(random));
    [cell.type, outputs_data[Number(index)]] = typeAndData(random);
  }
  // Only one of the networks' 2024 multisigs in most files, or nearly every file would show signs of both.
  const only = chain.multisig2024 ?? random.pick([MAINNET_2024, TESTNET_2024, null]);
  for (const { lock } of cells) {
    if (only !== null && [MAINNET_2024, TESTNET_2024].includes(lock.code_hash)) lock.code_hash = only;
  }
  if (random.chance(0.35)) addWithdrawals(random, file, first);
  for (const [i, input] of transaction.inputs.entries()) input.since = randomSince(random, cells[i].lock);

  for (const network of random.pick([["mainnet"], ["testnet"], ["testnet"], ["neither"], [], ["mainnet", "testnet"]] as const)) {
    const [tx_hash, index, dep_type] = random.pick<readonly [string, number, string]>(DEPS[network]);
    const dep = { out_point: { tx_hash, index: hex(index) }, dep_type };
    transaction.cell_deps.splice(random.int(0, transaction.cell_deps.length), 0, dep);
  }

  const locks = cells.map(({ lock }) => lock);
  const lockFor = () => {
    const kind = random.int(0, 9);
    if (kind < 5) return random.pick(locks);
    if (kind < 8) return anyForm(random);
    return kind < 9 ? UNKNOWN_LOCK : { ...anyForm(random), hash_type: "type", args: keyHash(random.int(1, 9)) };
  };
  transaction.outputs = [];
  transaction.outputs_data = [];
  for (let i = random.int(0, 5); i > 0; i--) {
    const [type, data] = random.chance(0.6) ? [null, "0x"] : typeAndData(random);
    transaction.outputs.push({ capacity: hex(capacity(random)), lock: lockFor(), type });
    transaction.outputs_data.push(data);
  }
  // The last output takes what's left but a fee: around nothing, a node's least, and 1 CKB.
  if (transaction.outputs.length > 0 && random.chance(0.8)) {
    const sum = (list: Loose[]): bigint => list.reduce((all, each) => all + BigInt(each.capacity), 0n);
    const fee = random.pick([0, 1, random.int(200, 1500), random.int(200, 1500), CKB - 1, CKB, CKB + 1, random.int(0, 9 * CKB)]);
    const last = transaction.outputs.at(-1);
    const left = sum(cells) - sum(transaction.outputs.slice(0, -1)) - BigInt(fee);
    if (left >= 0n && left < 2n ** 64n) last.capacity = hex(left);
  }

  const sealed = seal(JSON.parse(JSON.stringify(file)));
  for (const [input, signers] of keys) {
    // The keys sign nothing on a development chain.
    if (chain.multisig2024 !== undefined || random.chance(0.6)) continue;
    if (signers.length === 0) {
      // What stands under the first of these members is no signature.
      const [member]: Hex[] = file.multisig_configs[locks[input].args].public_keys;
      const { signature } = SETS[member?.slice(0, 4) as Parameter];
      if (signature < 10_000) sealed.signatures[groupOf(sealed, input)] = { [member ?? ""]: repeat("5a", signature) };
      continue;
    }
    addSignatures(sealed, input, ...random.shuffled(signers).slice(0, random.int(1, 3)));
  }
  for (const [input, { code_hash }] of locks.entries()) {
    if (code_hash !== UNKNOWN_LOCK.code_hash || random.chance(0.7)) continue;
    const entries = Array.from({ length: random.int(1, 3) }, () => [random.bytes(20), random.bytes(65)]);
    sealed.signatures[groupOf(sealed, input)] = Object.fromEntries(entries);
  }
  return { story: "", bytes: encoded(sealed), chain };
}
