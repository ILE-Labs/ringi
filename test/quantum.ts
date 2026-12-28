// Members, groups and signatures of CKB's quantum-resistant lock, for the tests. A key is made on the spot from a
// number, as in `build.ts`: the same number gives the same key.

import { blake2b } from "@noble/hashes/blake2.js";
import { utf8ToBytes } from "@noble/hashes/utils.js";
import {
  slh_dsa_sha2_128f,
  slh_dsa_sha2_128s,
  slh_dsa_sha2_192f,
  slh_dsa_sha2_192s,
  slh_dsa_sha2_256f,
  slh_dsa_sha2_256s,
  slh_dsa_shake_128f,
  slh_dsa_shake_128s,
  slh_dsa_shake_192f,
  slh_dsa_shake_192s,
  slh_dsa_shake_256f,
  slh_dsa_shake_256s,
} from "@noble/post-quantum/slh-dsa.js";

import { toBytes, toHex } from "../src/engine/molecule.ts";
import { check } from "../src/engine/reader.ts";
import { readSheet, type Hex, type QuantumConfig, type Script } from "../src/engine/sheet.ts";
import { groupOf, sample, seal, spentFrom } from "./build.ts";
import type { Random } from "./random.ts";
import { textFrom, type Loose } from "./vectors.ts";

/** The twelve parameter sets by their bytes, each with the sizes that FIPS 205 gives for it. */
export const SETS = {
  "0x60": { name: "SLH-DSA-SHA2-128f", scheme: slh_dsa_sha2_128f, key: 32, signature: 17_088 },
  "0x62": { name: "SLH-DSA-SHA2-128s", scheme: slh_dsa_sha2_128s, key: 32, signature: 7_856 },
  "0x64": { name: "SLH-DSA-SHA2-192f", scheme: slh_dsa_sha2_192f, key: 48, signature: 35_664 },
  "0x66": { name: "SLH-DSA-SHA2-192s", scheme: slh_dsa_sha2_192s, key: 48, signature: 16_224 },
  "0x68": { name: "SLH-DSA-SHA2-256f", scheme: slh_dsa_sha2_256f, key: 64, signature: 49_856 },
  "0x6a": { name: "SLH-DSA-SHA2-256s", scheme: slh_dsa_sha2_256s, key: 64, signature: 29_792 },
  "0x6c": { name: "SLH-DSA-SHAKE-128f", scheme: slh_dsa_shake_128f, key: 32, signature: 17_088 },
  "0x6e": { name: "SLH-DSA-SHAKE-128s", scheme: slh_dsa_shake_128s, key: 32, signature: 7_856 },
  "0x70": { name: "SLH-DSA-SHAKE-192f", scheme: slh_dsa_shake_192f, key: 48, signature: 35_664 },
  "0x72": { name: "SLH-DSA-SHAKE-192s", scheme: slh_dsa_shake_192s, key: 48, signature: 16_224 },
  "0x74": { name: "SLH-DSA-SHAKE-256f", scheme: slh_dsa_shake_256f, key: 64, signature: 49_856 },
  "0x76": { name: "SLH-DSA-SHAKE-256s", scheme: slh_dsa_shake_256s, key: 64, signature: 29_792 },
} as const;
export type Parameter = keyof typeof SETS;
export const PARAMETERS = Object.keys(SETS) as Parameter[];

/** Of the two sets of a size, the one that signs fast. The other one takes ten to twenty times as long. */
export const FAST: readonly Parameter[] = ["0x60", "0x64", "0x68", "0x6c", "0x70", "0x74"];

const pairs = new Map<string, { readonly publicKey: Uint8Array; readonly secretKey: Uint8Array }>();
function pairOf(parameter: Parameter, key: number) {
  const name = `${parameter} ${key}`;
  const { scheme } = SETS[parameter];
  const pair = pairs.get(name) ?? scheme.keygen(new Uint8Array(scheme.lengths.seed ?? 0).fill(key));
  pairs.set(name, pair);
  return pair;
}

/** A member as a file names it: the parameter byte, and the public key that a number stands for, 1 to 255. */
export const memberOf = (parameter: Parameter, key: number): Hex =>
  `${parameter}${toHex(pairOf(parameter, key).publicKey).slice(2)}`;

/** A member's signature over a message. Another `nonce` makes another one, as each of a wallet's is. */
export function signAs(parameter: Parameter, key: number, message: Hex, nonce = 0): Hex {
  const { scheme, key: size } = SETS[parameter];
  const extraEntropy = nonce === 0 ? false : new Uint8Array(size / 2).fill(nonce);
  return toHex(scheme.sign(toBytes(message), pairOf(parameter, key).secretKey, { extraEntropy }));
}

/** A member that nobody has the key of. */
export const nobodyIn = (random: Random, parameter: Parameter = random.pick(PARAMETERS)): Hex =>
  `${parameter}${random.bytes(SETS[parameter].key).slice(2)}`;

export const quantumConfig = (first: number, threshold: number, public_keys: readonly Hex[]): QuantumConfig => ({
  public_keys,
  require_first_n: first,
  threshold,
});

/** The multisig script of a config, and the args that a lock has for it, worked out without the engine. */
export function scriptAndArgs({ public_keys, require_first_n, threshold }: Loose): [script: Hex, args: Hex] {
  const head = [0x80, require_first_n, threshold, public_keys.length % 256].map((value) => value.toString(16).padStart(2, "0"));
  const script: Hex = `0x${head.join("")}${public_keys.map((member: Hex) => member.slice(2)).join("")}`;
  return [script, toHex(blake2b(toBytes(script), { dkLen: 32, personalization: utf8ToBytes("ckb-sphincs+-sct") }))];
}
export const argsOf = (config: Loose): Hex => scriptAndArgs(config)[1];

/** The lock as it lies on testnet. */
export const quantumLock = (config: Loose): Script => ({
  code_hash: "0x147ecbb5c5127d982ee1362d2c2bb4267803da2eb006d150e88af6caaa0a7eaf",
  hash_type: "data2",
  args: argsOf(config),
});

export interface Signer {
  readonly parameter: Parameter;
  readonly key: number;
}

/** Three members, each with another parameter set, whose signatures are of two sizes. */
export const KEVIN: Signer = { parameter: "0x60", key: 1 };
export const TOM: Signer = { parameter: "0x64", key: 2 };
export const MARY: Signer = { parameter: "0x6c", key: 3 };
export const nameOf = ({ parameter, key }: Signer): Hex => memberOf(parameter, key);

/** Settings of a group: the first `first` of these members always have to sign, and `threshold` of them all. */
export const groupOfThese = (first = 0, threshold = 2, members: readonly Signer[] = [KEVIN, TOM, MARY]): QuantumConfig =>
  quantumConfig(first, threshold, members.map(nameOf));

/** Puts a group with this lock, and its settings, where another lock was: at what an input spends. */
export function setGroup(file: Loose, input: number, settings: Loose): void {
  file.multisig_configs[argsOf(settings)] = settings;
  spentFrom(file, input).outputs[0].lock = quantumLock(settings);
}

/** The sample payment of `build.ts`, but input 0 belongs to a group with this lock. */
export function quantumSample(settings: Loose = groupOfThese()): Loose {
  const file = sample();
  setGroup(file, 0, settings);
  return seal(file);
}

const made = new Map<string, Hex>();
/** Files signatures over the right message in the group of an input. Each is made once: that takes a while. */
export function addQuantum(file: Loose, input: number, signers: readonly Signer[], nonce = 0): void {
  const group = groupOf(file, input);
  const message = check(readSheet(textFrom(file)), {}).messages.get(group);
  if (message === undefined) throw new Error("not a group that's signed here");
  const entries = (file.signatures[group] ??= {});
  for (const signer of signers) {
    const name = `${message} ${nameOf(signer)} ${nonce}`;
    const signature = made.get(name) ?? signAs(signer.parameter, signer.key, message, nonce);
    made.set(name, signature);
    entries[nameOf(signer)] = signature;
  }
}
