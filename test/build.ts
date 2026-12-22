// Files for the tests: a payment with every part a file can have, which a test changes as it likes and seals again.

import { secp256k1 } from "@noble/curves/secp256k1.js";

import {
  blake160,
  ckbHash,
  headerHash,
  scriptHash,
  transactionHash,
} from "../src/engine/hash.ts";
import { encodeWitnessArgs, toBytes, toHex } from "../src/engine/molecule.ts";
import { check } from "../src/engine/reader.ts";
import { readSheet, type Hex, type Script } from "../src/engine/sheet.ts";
import { textFrom, type Loose } from "./vectors.ts";

export const DAO_CODE_HASH =
  "0x82d76d1b75fe2fd9a27dfbaa65a039221a380d76c926f378d3f81cf3e7e13f2e";
export const SINGLE_KEY_CODE_HASH =
  "0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8";
export const GENESIS_CODE_HASH =
  "0x5c5069eb0857efc65e1bca0c07df34c31663b3622fd3876c876320fc9634e2a8";
export const V2_CODE_HASH =
  "0x36c971b8d41fbd94aabca77dc75e826729ac98447b46f91e00796155dddb0d29";
export const QUANTUM_CODE_HASHES = {
  "0x302d35982f865ebcbedb9a9360e40530ed32adb8e10b42fbbe70d8312ff7cedf": "type",
  "0x49417a0ed39196e8d90d0088ca98bf6b881966ba1c2ea12160ca42141787565e": "data2",
  "0x147ecbb5c5127d982ee1362d2c2bb4267803da2eb006d150e88af6caaa0a7eaf": "data2",
} as const;

export const repeat = (byte: string, size: number): Hex =>
  `0x${byte.repeat(size)}`;

/** The key that a number stands for in the tests, 1 to 254: more than that isn't a key. */
const secret = (key: number) => new Uint8Array(32).fill(key);
const hashes = new Map<number, Hex>();
export function keyHash(key: number): Hex {
  const known = hashes.get(key);
  if (known !== undefined) return known;
  const publicKey = toHex(secp256k1.getPublicKey(secret(key), true));
  const hash = blake160((to) => to.bytes(publicKey));
  hashes.set(key, hash);
  return hash;
}

/** A key's signature over a message, as CKB has it: r || s || recovery id. Another `nonce` makes another signature. */
export function sign(message: Hex, key: number, nonce = 0): Hex {
  const [recovery = 0, ...rs] = secp256k1.sign(toBytes(message), secret(key), {
    prehash: false,
    format: "recovered",
    extraEntropy: nonce === 0 ? false : new Uint8Array(32).fill(nonce),
  });
  return toHex(Uint8Array.of(...rs, recovery));
}

const { ORDER } = secp256k1.Point.Fn;

/** A signature from its parts. */
export function signatureOf(r: bigint, s: bigint, recovery: number): Hex {
  const part = (value: bigint, size: number) =>
    value.toString(16).padStart(size, "0");
  return `0x${part(r, 64)}${part(s, 64)}${part(BigInt(recovery), 2)}`;
}

/** The other valid form of a signature. */
export function twin(signature: Hex): Hex {
  const r = BigInt(signature.slice(0, 66));
  const s = BigInt(`0x${signature.slice(66, 130)}`);
  return signatureOf(r, ORDER - s, Number(`0x${signature.slice(130)}`) ^ 1);
}

export const singleKey = (key: number): Script => ({
  code_hash: SINGLE_KEY_CODE_HASH,
  hash_type: "type",
  args: keyHash(key),
});

export const config = (first: number, threshold: number, keys: Hex[]) => ({
  public_key_hashes: keys,
  require_first_n: first,
  threshold,
});

export function configKey(value: Loose): Hex {
  const { public_key_hashes: keys, require_first_n, threshold } = value;
  const head = Uint8Array.of(0, require_first_n, threshold, keys.length);
  return blake160((to) => {
    to.bytes(toHex(head));
    for (const key of keys) to.bytes(key);
  });
}

export const cell = (lock: Script, type: Script | null = null): Loose => ({
  capacity: "0x174876e800",
  lock,
  type,
});

export const earlier = (seed: number, output: Loose, data: Hex = "0x") => ({
  version: "0x0",
  cell_deps: [],
  header_deps: [],
  inputs: [
    {
      since: "0x0",
      previous_output: {
        tx_hash: `${repeat("00", 30)}${seed.toString(16).padStart(4, "0")}`,
        index: "0x0",
      },
    },
  ],
  outputs: [output],
  outputs_data: [data],
});

const header = (number: number, rate: number, epoch: number): Loose => ({
  compact_target: "0x1a08a97e",
  dao: `${repeat("00", 8)}${toHex(rateBytes(rate)).slice(2)}${"00".repeat(16)}`,
  epoch: `0x${((1800n << 40n) + BigInt(epoch)).toString(16)}`,
  extra_hash: repeat("00", 32),
  nonce: "0x1",
  number: `0x${number.toString(16)}`,
  parent_hash: repeat("0a", 32),
  proposals_hash: repeat("00", 32),
  timestamp: "0x1",
  transactions_root: repeat("0b", 32),
  version: "0x0",
});
const rateBytes = (rate: number) => {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigUint64(0, BigInt(rate), true);
  return bytes;
};

const DAO: Script = { code_hash: DAO_CODE_HASH, hash_type: "type", args: "0x" };
export const UNKNOWN_LOCK: Script = {
  code_hash: repeat("77", 32),
  hash_type: "data1",
  args: "0x0102",
};

/**
 * Seals a file again after its parts were changed: every transaction and header is filed under its own hash, and
 * whatever named it before names the new hash. Each proof's block holds that one transaction.
 */
export function seal(file: Loose): Loose {
  const rename = (from: string, to: string) => {
    if (from === to) return;
    file = JSON.parse(JSON.stringify(file).replaceAll(from, to));
  };
  for (const [name, tx] of Object.entries<Loose>(file.context)) {
    rename(name, transactionHash(tx));
  }
  for (const [name, proof] of Object.entries<Loose>(file.inclusion_proofs)) {
    const block = file.headers[proof.block_hash];
    if (block === undefined) continue;
    block.transactions_root = ckbHash((to) => {
      to.bytes(name as Hex);
      to.bytes(proof.witnesses_root);
    });
  }
  for (const [name, block] of Object.entries<Loose>(file.headers)) {
    rename(name, headerHash(block));
  }
  return file;
}

export const COSIGNERS = [11, 12, 13] as const;

/**
 * Input 0 is a single key's (key 1); input 1 is a multisig's, 2 of keys 11 to 13, and withdraws from the Nervos DAO,
 * with a proof; input 2 has a lock nobody here knows. One witness more than inputs. No signatures yet.
 */
export function sample(): Loose {
  const multisig = config(0, 2, COSIGNERS.map(keyHash));
  const multisigLock: Script = {
    code_hash: V2_CODE_HASH,
    hash_type: "data1",
    args: configKey(multisig),
  };
  const names = [1, 2, 3].map((n) => repeat(`e${n}`, 32));
  const blocks = [1, 2].map((n) => repeat(`b${n}`, 32));
  return seal({
    version: "0x1",
    transaction: {
      version: "0x0",
      cell_deps: [
        {
          out_point: { tx_hash: repeat("cd", 32), index: "0x0" },
          dep_type: "dep_group",
        },
      ],
      header_deps: blocks,
      inputs: names.map((tx_hash) => ({
        since: "0x0",
        previous_output: { tx_hash, index: "0x0" },
      })),
      outputs: [cell(singleKey(2)), cell(multisigLock)],
      outputs_data: ["0x", "0x1234"],
      witnesses: [
        "0x",
        encodeWitnessArgs({
          lock: null,
          input_type: repeat("00", 8),
          output_type: null,
        }),
        "0x5555",
        "0xe0",
      ],
    },
    context: {
      [names[0] as string]: earlier(1, cell(singleKey(1))),
      [names[1] as string]: earlier(
        2,
        cell(multisigLock, DAO),
        "0x6400000000000000",
      ),
      [names[2] as string]: earlier(3, cell(UNKNOWN_LOCK)),
    },
    headers: {
      [blocks[0] as string]: header(100, 1_000_000, 10),
      [blocks[1] as string]: header(200, 1_100_000, 200),
    },
    inclusion_proofs: {
      [names[1] as string]: {
        block_hash: blocks[1],
        proof: { indices: ["0x0"], lemmas: [] },
        witnesses_root: repeat("0c", 32),
      },
    },
    multisig_configs: { [configKey(multisig)]: multisig },
    signatures: {},
  });
}

/** The entry of the earlier transaction that an input spends from. */
export const spentFrom = (file: Loose, input: number): Loose =>
  file.context[file.transaction.inputs[input].previous_output.tx_hash];

export const lockOf = (file: Loose, input: number): Script => {
  const { index } = file.transaction.inputs[input].previous_output;
  return spentFrom(file, input).outputs[Number(index)].lock;
};

export const groupOf = (file: Loose, input: number): Hex =>
  scriptHash(lockOf(file, input));

/** The file's text after a change, sealed again. */
export function changed(change: (file: Loose) => void): string {
  const file = sample();
  change(file);
  return textFrom(seal(file));
}

/** Files the signatures of these keys, over the right message, in the group of an input. */
export function addSignatures(file: Loose, input: number, ...keys: number[]) {
  const group = groupOf(file, input);
  const message = check(readSheet(textFrom(file)), {}).messages.get(group);
  if (message === undefined) throw new Error("not a group that's signed here");
  const entries = (file.signatures[group] ??= {});
  for (const key of keys) entries[keyHash(key)] = sign(message, key);
}
