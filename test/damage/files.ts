// Damaged payment files. Each number makes one file, always the same: a good file, and then something done to it, in
// one of five ways: to its bytes, to its text, to its structure, to its signatures, or to what it says. After the last,
// every hash is put right again, so that the later checks are reached too.

import { scriptHash } from "../../src/engine/hash.ts";
import type { Chain } from "../../src/engine/locks.ts";
import { encodeWitnessArgs } from "../../src/engine/molecule.ts";
import type { Hex } from "../../src/engine/sheet.ts";
import {
  GENESIS_CODE_HASH,
  QUANTUM_CODE_HASHES,
  SINGLE_KEY_CODE_HASH,
  V2_CODE_HASH,
  addSignatures,
  config,
  configKey,
  keyHash,
  repeat,
  sample,
  seal,
  signatureOf,
  twin,
} from "../build.ts";
import { Random, randomPayment } from "../random.ts";
import {
  INDEX,
  chainOf,
  fileOf,
  namesOf,
  textFrom,
  type Loose,
} from "../vectors.ts";

interface Damaged {
  /** The good file it's made from, and what was done to it. */
  readonly story: string;
  readonly bytes: Uint8Array;
  readonly chain: Chain;
}

interface Base {
  readonly name: string;
  readonly text: string;
  readonly chain: Chain;
}

/** The accepted files of the vectors, but those of the quantum-resistant lock, which this reader leaves out. */
const VECTORS: readonly Base[] = INDEX.filter(
  ({ id, kind }) => kind !== "mainnet" && !id.startsWith("slh-dsa-"),
).flatMap((entry) =>
  namesOf(entry)
    .filter((name) => /^(attack|file|merged|partial\/.*)\.json$/.test(name))
    .map((name) => ({
      name: `${entry.id}/${name}`,
      text: new TextDecoder().decode(fileOf(entry, name)),
      chain: chainOf(entry),
    })),
);

/** The keys that may have signed what `sample` and `randomPayment` make. */
const SAMPLE_KEYS = new Map([[0, [1]], [1, [11, 12, 13]]]);

function baseFor(random: Random): Base {
  const kind = random.int(0, 3);
  if (kind < 2) return random.pick(VECTORS);
  const { file, keys } =
    kind === 2
      ? randomPayment(random)
      : { file: sample(), keys: SAMPLE_KEYS };
  for (const [input, signers] of keys) {
    const some = signers.filter(() => random.chance(0.6)).slice(0, 4);
    if (some.length > 0) addSignatures(file, input, ...some);
  }
  const name = kind === 2 ? "a random payment" : "the sample";
  return { name, text: textFrom(file), chain: {} };
}

const HEX = "0123456789abcdef";

const ODD_VALUES: readonly Loose[] = [
  ...[null, true, false, 0, 1, -1, 2, 255, 256, 9007199254740991, 1.5, 1e21],
  ...["", "0", "0x", "0x0", "0x1", "0x00", "0x01", "0X1", "0xA", "0xg", "0x-1"],
  ...["0x100000000", "0x10000000000000000", `0x1${"0".repeat(32)}`],
  ...[repeat("00", 20), repeat("00", 32), repeat("ff", 32), repeat("00", 65)],
  ...["type", "data", "data1", "data2", "code", "dep_group", "é", "\ud800"],
  ...["\u0000", '"', "\\", "__proto__", "constructor", " 0x1", "0x1\n"],
  ...[[], {}, [[]], [null], { "": 0 }, ["0x"], { "0x": "0x" }],
];

interface Place {
  readonly parent: Loose;
  readonly key: string | number;
}

/** A random place in a value: a field first, so that long lists don't take all the damage. */
function placeIn(random: Random, value: Loose): Place | null {
  let place: Place | null = null;
  let at = value;
  while (typeof at === "object" && at !== null) {
    const keys = Array.isArray(at) ? [...at.keys()] : Object.keys(at);
    if (keys.length === 0 || (place !== null && random.chance(0.15))) break;
    place = { parent: at, key: random.pick<string | number>(keys) };
    at = at[place.key];
  }
  return place;
}

const remove = ({ parent, key }: Place) =>
  Array.isArray(parent) ? parent.splice(Number(key), 1) : delete parent[key];

function insert(random: Random, into: Loose, value: Loose, name: string) {
  if (Array.isArray(into)) into.splice(random.int(0, into.length), 0, value);
  else if (typeof into === "object" && into !== null) set(into, name, value);
}

/** Sets a field, also one with a name that JavaScript treats in its own way. */
const set = (object: Loose, name: string, value: Loose) =>
  Object.defineProperty(object, name, {
    value,
    enumerable: true,
    configurable: true,
    writable: true,
  });

/** A string changed a little. */
function changedText(random: Random, text: string): string {
  const at = random.int(0, text.length);
  const digit = HEX[random.int(0, 15)] ?? "0";
  const changes = [
    text.slice(0, at) + digit + text.slice(at + 1),
    text.slice(0, at) + digit + text.slice(at + 1),
    text.slice(0, at) + digit + text.slice(at + 1),
    text.slice(0, at) + digit + text.slice(at),
    text.slice(0, at) + text.slice(at + 1),
    text.slice(0, at) + text.slice(at + 2),
    `${text}00`,
    text.slice(0, -2),
    text.toUpperCase(),
    `0x0${text.slice(2)}`,
    text.slice(2),
  ];
  return random.pick(changes);
}

type Change = (random: Random, file: Loose) => string | null;

const inputsOf = (file: Loose): Loose[] => file.transaction.inputs;

// The curve's numbers: how many points it has, and how many values a coordinate.
const ORDER =
  0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const FIELD = 2n ** 256n - 2n ** 32n - 977n;

/** Every place in a value that has one of these names. */
function placesOf(value: Loose, names: readonly string[]): Place[] {
  if (typeof value !== "object" || value === null) return [];
  return Object.keys(value).flatMap((key) => [
    ...(names.includes(key) ? [{ parent: value, key }] : []),
    ...placesOf(value[key], names),
  ]);
}

const CHOSEN_FIELDS = [
  ...["hash_type", "dep_type", "index", "since", "capacity", "args", "type"],
  ...["threshold", "require_first_n", "nonce", "version", "lemmas", "indices"],
];

/** Puts a value of any kind where another was. */
function putOdd(random: Random, { parent, key }: Place): string {
  const value = structuredClone(random.pick(ODD_VALUES));
  set(parent, String(key), value);
  return `put ${JSON.stringify(value)} in ${key}`;
}

const STRUCTURE: readonly Change[] = [
  (random, file) => {
    const places = placesOf(file, CHOSEN_FIELDS);
    return places.length === 0 ? null : putOdd(random, random.pick(places));
  },
  (random, file) => {
    const place = placeIn(random, file);
    return place === null ? null : putOdd(random, place);
  },
  (random, file) => {
    const place = placeIn(random, file);
    if (place === null) return null;
    remove(place);
    return `left out ${place.key}`;
  },
  (random, file) => {
    const place = placeIn(random, file);
    if (place === null) return null;
    const copy = structuredClone(place.parent[place.key]);
    const name = random.pick([
      ...[`${place.key}x`, "__proto__"],
      ...[repeat("ab", 20), repeat("ab", 32)],
    ]);
    insert(random, place.parent, copy, name);
    return `doubled ${place.key}`;
  },
  (random, file) => {
    const [from, to] = [placeIn(random, file), placeIn(random, file)];
    if (from === null || to === null) return null;
    const value = structuredClone(from.parent[from.key]);
    remove(from);
    insert(random, to.parent, value, String(from.key));
    return `moved ${from.key}`;
  },
  (random, file) => {
    const [one, two] = [placeIn(random, file), placeIn(random, file)];
    if (one === null || two === null) return null;
    const [a, b] = [one, two].map(({ parent, key }) =>
      structuredClone(parent[key]),
    );
    set(one.parent, String(one.key), b);
    set(two.parent, String(two.key), a);
    return `swapped ${one.key} and ${two.key}`;
  },
  (random, file) => {
    const place = placeIn(random, file);
    if (place === null) return null;
    const value = place.parent[place.key];
    if (typeof value !== "string") return null;
    set(place.parent, String(place.key), changedText(random, value));
    return `changed ${place.key}`;
  },
  (random, file) => {
    const place = placeIn(random, file);
    if (place === null || Array.isArray(place.parent)) return null;
    const value = place.parent[place.key];
    remove(place);
    set(place.parent, changedText(random, String(place.key)), value);
    return `renamed ${place.key}`;
  },
];

/** All 65-byte signatures of a file, each with its place. */
const signaturesIn = (file: Loose) =>
  Object.entries<Loose>(file.signatures ?? {}).flatMap(([group, entries]) =>
    Object.keys(entries)
      .filter((signer) => entries[signer].length === 2 + 2 * 65)
      .map((signer) => ({ group, signer, entries })),
  );

/** The hashes of the locks that the inputs spend. */
const groupsIn = (file: Loose): Hex[] =>
  inputsOf(file).flatMap(({ previous_output: { tx_hash, index } }) => {
    const output = file.context[tx_hash]?.outputs[Number(index)];
    return output === undefined ? [] : [scriptHash(output.lock)];
  });

const SIGNATURES: readonly Change[] = [
  (random, file) => {
    const [one, two] = random.shuffled(signaturesIn(file));
    if (one === undefined || two === undefined) return null;
    const [a, b] = [one.entries[one.signer], two.entries[two.signer]];
    one.entries[one.signer] = b;
    two.entries[two.signer] = a;
    return "swapped two signatures";
  },
  (random, file) => {
    const all = signaturesIn(file);
    if (all.length === 0) return null;
    const { signer, entries } = random.pick(all);
    // An odd signature may have no other form.
    if (BigInt(`0x${entries[signer].slice(66, 130)}`) >= ORDER) return null;
    entries[signer] = twin(entries[signer]);
    return "the other form of a signature";
  },
  (random, file) => {
    const all = signaturesIn(file);
    if (all.length === 0) return null;
    const { signer, entries } = random.pick(all);
    entries[signer] = oddSignature(random, entries[signer]);
    return "an odd signature";
  },
  (random, file) => {
    const all = signaturesIn(file);
    if (all.length === 0) return null;
    const { group, signer, entries } = random.pick(all);
    const others = Object.keys(file.signatures);
    const to = random.pick([...others, repeat("77", 32)]);
    (file.signatures[to] ??= {})[signer] = entries[signer];
    if (random.chance(0.5) && to !== group) delete entries[signer];
    return "a signature in another group";
  },
  (random, file) => {
    const all = signaturesIn(file);
    if (all.length === 0) return null;
    const { signer, entries } = random.pick(all);
    entries[keyHash(random.int(1, 30))] = entries[signer];
    if (random.chance(0.5)) delete entries[signer];
    return "a signature under another signer";
  },
  (random, file) => {
    const group = random.pick([...groupsIn(file), repeat("66", 32)]);
    const entries = (file.signatures[group] ??= {});
    const count = random.pick([1, 5, 254, 255, 256]);
    for (let i = 0; i < count; i++) entries[random.bytes(20)] = random.bytes(65);
    return `${count} entries of nobody`;
  },
  (random, file) => {
    // As the quantum-resistant lock has them, of the right sizes or not.
    const group = random.pick([...groupsIn(file), repeat("66", 32)]);
    const parameter = random.pick(["60", "6a", "61", "00"]);
    const key = random.bytes(random.pick([32, 32, 64])).slice(2);
    const signer = `0x${parameter}${key}`;
    const size = random.pick([65, 7856, 17088]);
    (file.signatures[group] ??= {})[signer] = repeat("5a", size);
    return "a signer with a parameter byte";
  },
];

/** The same signature with other numbers in it, around every bound that they have. */
function oddSignature(random: Random, signature: Hex): Hex {
  const part = (hex: string) => BigInt(`0x${hex}`);
  const recovery = Number(part(signature.slice(130)));
  const odd = (value: bigint) =>
    random.pick([
      ...[value, value, value, 0n, 1n, 2n, 3n, 5n],
      ...[(ORDER - 1n) / 2n, (ORDER + 1n) / 2n],
      ...[ORDER - 1n, ORDER, ORDER + 1n, 2n ** 256n - 1n],
      ...[FIELD - ORDER, BigInt(random.bytes(32))],
    ]);
  return signatureOf(
    odd(part(signature.slice(2, 66))),
    odd(part(signature.slice(66, 130))),
    random.pick([recovery, 0, 1, 2, 3, 4, 27, 28, 255]),
  );
}

/** The output that some input spends, and the transaction it's in. */
function spentBy(random: Random, file: Loose) {
  const input = random.pick(inputsOf(file));
  if (input === undefined) return null;
  const { tx_hash, index } = input.previous_output;
  const tx = file.context[tx_hash];
  const output = tx?.outputs[Number(index)];
  return output === undefined ? null : { tx, output, index: Number(index) };
}
const anyOf = (random: Random, map: Loose): Loose =>
  random.pick(Object.values<Loose>(map));

const CODE_HASHES = [
  ...[SINGLE_KEY_CODE_HASH, GENESIS_CODE_HASH, V2_CODE_HASH],
  "0xd1a9f877aed3f5e07cb9c52b61ab96d06f250ae6883cc7f0a2423db0976fc821",
  ...Object.keys(QUANTUM_CODE_HASHES),
  repeat("88", 32),
];

/** What a witness that should be a template may be instead. */
function oddTemplate(random: Random): Hex {
  const part = () =>
    random.pick([null, "0x", repeat("00", 8), random.bytes(3)] as const);
  const args = encodeWitnessArgs({
    lock: random.pick([null, null, null, "0x", repeat("00", 65)]),
    input_type: part(),
    output_type: part(),
  });
  const at = 2 + 2 * random.int(0, (args.length - 4) / 2);
  return random.pick([
    ...["0x", "0x00", args, args, args, `${args}00`, args.slice(0, -2)],
    `${args.slice(0, at)}${random.bytes(1).slice(2)}${args.slice(at + 2)}`,
    "0x1400000014000000140000001400000014000000",
    "0x0c0000000c0000000c000000",
  ] as Hex[]);
}

function changeLock(random: Random, file: Loose): string | null {
  const spent = spentBy(random, file);
  if (spent === null) return null;
  const { lock } = spent.output;
  lock.code_hash = random.pick(CODE_HASHES);
  if (random.chance(0.5)) {
    lock.hash_type = random.pick(["type", "data", "data1", "data2"]);
  }
  return "another lock";
}

function changeArgs(random: Random, file: Loose): string | null {
  const spent = spentBy(random, file);
  if (spent === null) return null;
  const { lock } = spent.output;
  const size = random.pick([0, 1, 19, 20, 21, 27, 28, 29, 32]);
  lock.args = random.pick([
    random.bytes(size),
    `${lock.args}00`,
    `0x01${lock.args.slice(2)}`,
    `0x0${lock.args.slice(2)}0`,
    lock.args.slice(0, 2 + 2 * size),
  ]);
  return "other lock args";
}

function changeWitness(random: Random, file: Loose): string | null {
  const { witnesses } = file.transaction;
  if (witnesses.length === 0) return null;
  witnesses[random.int(0, witnesses.length - 1)] = oddTemplate(random);
  return "another witness";
}

const CONTENT: readonly Change[] = [
  changeLock,
  changeArgs,
  changeWitness,
  // Several groups at once: the first check that fails must be named, not the first group.
  (random, file) => {
    for (let i = random.int(2, 4); i > 0; i--) {
      random.pick([changeLock, changeArgs])(random, file);
    }
    return "several locks";
  },
  (random, file) => {
    for (let i = random.int(1, 3); i > 0; i--) changeWitness(random, file);
    const { witnesses } = file.transaction;
    witnesses.length = random.int(0, witnesses.length);
    return "several witnesses, and fewer";
  },
  (random, file) => {
    const keys = Array.from(
      { length: random.int(0, 3) },
      () => `0x${random.pick(["60", "6a", "00"])}${random.bytes(32).slice(2)}`,
    );
    const rule = { public_keys: keys, require_first_n: 0, threshold: 1 };
    const name = random.bytes(random.pick([20, 32, 32]));
    file.multisig_configs[name] = rule;
    const spent = spentBy(random, file);
    if (spent !== null && random.chance(0.5)) {
      const lock = random.pick(Object.entries(QUANTUM_CODE_HASHES));
      const [code_hash, hash_type] = lock;
      spent.output.lock = { code_hash, hash_type, args: name };
      if (random.chance(0.5)) delete file.multisig_configs[name];
    }
    return "the quantum-resistant lock";
  },
  (random, file) => {
    const [key] = Object.keys(file.multisig_configs);
    const rule = file.multisig_configs[key ?? ""];
    const keys = rule?.public_key_hashes;
    if (key === undefined || keys === undefined) return null;
    const { length } = keys;
    const { threshold } = rule;
    const many = () => Array.from({ length: 256 }, () => random.bytes(20));
    random.pick([
      () => (rule.threshold = random.pick([0, 1, length, length + 1, 255])),
      () =>
        (rule.require_first_n = random.pick([0, threshold, threshold + 1, 255])),
      () => keys.push(keys[0]),
      () => keys.reverse(),
      () => keys.pop(),
      () => (rule.public_key_hashes = []),
      () => (rule.public_key_hashes = many()),
    ])();
    if (random.chance(0.7)) {
      // Under its right key again, with the locks that name it.
      const name = configKey(rule);
      const text = JSON.stringify(file).replaceAll(key.slice(2), name.slice(2));
      Object.assign(file, JSON.parse(text));
    }
    return "other group settings";
  },
  (random, file) => {
    const rule = config(0, 1, [keyHash(random.int(1, 30))]);
    file.multisig_configs[configKey(rule)] = rule;
    return "settings of a group that isn't there";
  },
  (_, file) => {
    const [key] = Object.keys(file.multisig_configs);
    if (key === undefined) return null;
    delete file.multisig_configs[key];
    return "settings left out";
  },
  (random, file) => {
    const { witnesses } = file.transaction;
    if (random.chance(0.6)) witnesses.length = random.int(0, witnesses.length);
    else witnesses.push(random.bytes(random.int(0, 9)));
    return `${witnesses.length} witnesses`;
  },
  (random, file) => {
    const input = random.pick(inputsOf(file));
    if (input === undefined) return null;
    const indices = ["0x0", "0x1", "0x2", "0x7", "0xffffffff"];
    input.previous_output.index = random.pick(indices);
    return "another output spent";
  },
  (random, file) => {
    const input = random.pick(inputsOf(file));
    if (input === undefined) return null;
    inputsOf(file).push(structuredClone(input));
    return "an input twice";
  },
  (random, file) => {
    const { outputs, outputs_data } = file.transaction;
    if (random.chance(0.5)) outputs.pop();
    if (random.chance(0.5)) outputs_data.pop();
    if (random.chance(0.3)) outputs_data.push("0x");
    return "other outputs";
  },
  (random, file) => {
    const spent = spentBy(random, file);
    if (spent === null) return null;
    const { tx, index } = spent;
    const data = ["0x", repeat("00", 8), "0x6400000000000000", "0x64"];
    if (random.chance(0.3)) tx.outputs_data.length = index;
    else tx.outputs_data[index] = random.pick(data);
    return "other data in a cell";
  },
  (random, file) => {
    const block = anyOf(random, file.headers);
    if (block === undefined) return null;
    const name = random.pick(Object.keys(block));
    const hashes = [repeat("00", 32), repeat("01", 32)];
    block[name] = random.pick(["0x0", "0x64", "0x65", ...hashes]);
    return `another ${name} in a header`;
  },
  (random, file) => {
    const { header_deps } = file.transaction;
    random.pick([
      () => header_deps.pop(),
      () => header_deps.reverse(),
      () => header_deps.push(header_deps[0] ?? repeat("55", 32)),
      () => header_deps.push(random.bytes(32)),
    ])();
    return "other header deps";
  },
  (random, file) => {
    const proof = anyOf(random, file.inclusion_proofs);
    if (proof === undefined) return null;
    const { indices, lemmas } = proof.proof;
    const blocks = [...file.transaction.header_deps, random.bytes(32)];
    const places = ["0x0", "0x1", "0x2", "0x5", "0xffffffff"];
    random.pick([
      () => (indices[0] = random.pick(places)),
      () => indices.push("0x1"),
      () => indices.pop(),
      () => lemmas.push(random.bytes(32)),
      () => lemmas.pop(),
      () => lemmas.reverse(),
      () => (proof.block_hash = random.pick(blocks)),
      () => (proof.witnesses_root = random.bytes(32)),
    ])();
    return "another proof";
  },
  (random, file) => {
    const proof = anyOf(random, file.inclusion_proofs);
    const names = Object.keys(file.context);
    if (proof === undefined || names.length === 0) return null;
    file.inclusion_proofs[random.pick(names)] = proof;
    return "a proof for another transaction";
  },
];

/** The text with something put in behind one of the places that match. */
function insertAt(random: Random, text: string, where: RegExp, what: string) {
  const { index } = random.pick([...text.matchAll(where)]);
  return `${text.slice(0, index + 1)}${what}${text.slice(index + 1)}`;
}

const NUMBERS = [
  ...["1.0", "1e0", "1E0", "-0", "0.0", "01", "+1", ".5", "1.", "0x1", "-1"],
  ...["NaN", "Infinity", "1e400", "9007199254740991", "9007199254740992"],
  ...["9007199254740993", "1".repeat(4000), "1".repeat(5000)],
];
const SPACES = [" ", "\n", "\t", "\r", "\u00a0", "\ufeff", "//"];
const IN_STRINGS = [
  ...["é", "\u0000", "\u007f", "\\", "\\ud800", "\\udc00", "\\u00e9"],
  ...["\\/", "\\n", "\\x"],
];
const FOR_BYTES = [
  ...["'0x'", "0x", "", "undefined", "[", "]", "{", "}", '"0x', "nul"],
  ...["null", "true", "[[[[]]]]"],
];

/** Changes to the text, which a careless parser may take for the same value or for another. */
const TEXT: Record<string, (random: Random, text: string) => string> = {
  "white space inside": (random, text) =>
    insertAt(random, text, /[{[:,]/g, random.pick(SPACES)),
  "a line's end": (_, text) => `${text}\n`,
  "a space before": (_, text) => ` ${text}`,
  "a byte order mark": (_, text) => `\ufeff${text}`,
  "twice": (_, text) => `${text}${text}`,
  "in a list": (_, text) => `[${text}]`,
  "an escape": (random, text) => {
    const places = [...text.matchAll(/[a-z0-9]/g)].map(({ index }) => index);
    const at = random.pick(places);
    const code = text.charCodeAt(at).toString(16).padStart(4, "0");
    const written = random.pick([code, code.toUpperCase()]);
    return `${text.slice(0, at)}\\u${written}${text.slice(at + 1)}`;
  },
  "a field written twice": (random, text) => {
    const names = ["version", "headers", "threshold", "witnesses", "capacity"];
    const field = `"${random.pick(names)}":`;
    const at = Math.max(text.indexOf(field), 1);
    const value = random.pick(["0", '"0x1"', "{}"]);
    return `${text.slice(0, at)}${field}${value},${text.slice(at)}`;
  },
  "the last field first": (_, text) => {
    const [, version] = /,("version":"0x1")\}$/.exec(text) ?? [];
    if (version === undefined) return text;
    return `{${version},${text.slice(1, -version.length - 2)}}`;
  },
  "another number": (random, text) => {
    const number = random.pick(NUMBERS);
    return random.chance(0.7)
      ? text.replace(/"threshold":\d+/, `"threshold":${number}`)
      : text.replace(/"version":"0x1"\}$/, `"version":${number}}`);
  },
  "lists in lists": (random, text) => {
    const depth = random.pick([1, 60, 100_000]);
    const lists = "[".repeat(depth) + "]".repeat(depth);
    return random.pick([lists, text.replace("[]", lists), `{"a":${lists}}`]);
  },
  "something in a string": (random, text) =>
    insertAt(random, text, /"/g, random.pick(IN_STRINGS)),
  "something for no bytes": (random, text) =>
    text.replace(/"0x"/, random.pick(FOR_BYTES)),
};

function changedBytes(random: Random, bytes: Uint8Array): Uint8Array {
  const { length } = bytes;
  const [a = 0, b = 0] = [random.int(0, length), random.int(0, length)].sort(
    (one, other) => one - other,
  );
  const size = random.pick([1, 1, 2, 60, 500]);
  const [before, after] = [bytes.subarray(0, a), bytes.subarray(a + 1)];
  return Buffer.concat(
    random.pick([
      [before, Uint8Array.of(random.int(0, 255)), after],
      [before, Uint8Array.of(random.int(48, 57)), after],
      [before, after],
      [before, Uint8Array.of(random.int(32, 126)), bytes.subarray(a)],
      [before],
      [bytes.subarray(a)],
      [before, bytes.subarray(a, Math.min(b, a + size)), bytes.subarray(a)],
      [before, bytes.subarray(b)],
    ]),
  );
}

/** Sealed again, unless a part has lost the form that can be hashed: then the file stays as it is. */
function sealed(file: Loose): Loose {
  try {
    return seal(structuredClone(file));
  } catch {
    return file;
  }
}

const isPlain = (value: Loose): boolean =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const encode = (text: string) => new TextEncoder().encode(text);

export function damaged(seed: number): Damaged {
  const random = new Random(seed);
  const { name, text, chain } = baseFor(random);
  const way = random.int(0, 7);
  if (way === 0) {
    const bytes = changedBytes(random, encode(text));
    return { story: `${name}: other bytes`, bytes, chain };
  }
  if (way === 1) {
    const [what, change] = random.pick(Object.entries(TEXT));
    const bytes = encode(change(random, text));
    return { story: `${name}: ${what}`, bytes, chain };
  }
  let file: Loose = JSON.parse(text);
  const changes = way <= 3 ? STRUCTURE : way === 4 ? SIGNATURES : CONTENT;
  const done: string[] = [];
  for (let i = random.pick([1, 1, 2, 3]); i > 0; i--) {
    done.push(random.pick(changes)(random, file) ?? "nothing to change");
    // The first change may leave nothing for the next to work on.
    if (!isPlain(file.signatures) || !isPlain(file.transaction)) break;
  }
  if (changes === CONTENT) file = sealed(file);
  const bytes = encode(textFrom(file));
  return { story: `${name}: ${done.join("; ")}`, bytes, chain };
}
