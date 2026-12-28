// Damaged files of groups with CKB's quantum-resistant lock, like those in `files.ts`: each number makes one file,
// always the same. A good one, and then something done to a parameter byte, a key, a signature, the group's settings, or
// the payment that was signed.

import { encodeWitnessArgs, toBytes, toHex } from "../../src/engine/molecule.ts";
import type { Hex } from "../../src/engine/sheet.ts";
import { QUANTUM_CODE_HASHES, UNKNOWN_LOCK, addSignatures, groupOf, keyHash, lockOf, repeat, seal, spentFrom } from "../build.ts";
import {
  KEVIN,
  MARY,
  PARAMETERS,
  SETS,
  TOM,
  addQuantum,
  argsOf,
  groupOfThese,
  nobodyIn,
  quantumConfig,
  quantumLock,
  quantumSample,
  type Parameter,
} from "../quantum.ts";
import { Random, randomPayment } from "../random.ts";
import { INDEX, encoded, fileOf, namesOf, type Loose } from "../vectors.ts";
import type { Made } from "./compare.ts";

interface Base {
  readonly name: string;
  readonly file: Loose;
}

const VECTORS: readonly Base[] = INDEX.filter(({ id, kind }) => kind !== "mainnet" && id.startsWith("slh-dsa-")).flatMap((entry) =>
  namesOf(entry)
    .filter((name) => /^(attack|file|merged|partial\/.*)\.json$/.test(name))
    .map((name) => ({ name: `${entry.id}/${name}`, file: JSON.parse(new TextDecoder().decode(fileOf(entry, name))) })),
);

/** Two of three sets have signed, or all of them, and some of the older group. */
const SAMPLES: readonly Base[] = [[KEVIN, MARY], [KEVIN, TOM, MARY]].map((signers) => {
  const file = quantumSample(groupOfThese(1, 2));
  addQuantum(file, 0, signers);
  addSignatures(file, 1, 11, 12);
  return { name: `the sample, signed by ${signers.length}`, file };
});

function baseFor(random: Random): Base {
  const kind = random.int(0, 9);
  if (kind < 5) return random.pick(VECTORS);
  if (kind < 9) return random.pick(SAMPLES);
  const { file, keys } = randomPayment(random, 0.6);
  // Nobody signs these: whatever stands under their members is wrong.
  for (const [input, signers] of keys) {
    if (signers.length > 0) {
      addSignatures(file, input, ...signers.slice(0, 2));
      continue;
    }
    const { args } = lockOf(file, input);
    const member: Hex = file.multisig_configs[args].public_keys[0];
    const { signature } = SETS[member.slice(0, 4) as Parameter];
    if (signature < 20_000) file.signatures[groupOf(file, input)] = { [member]: repeat("42", signature) };
  }
  return { name: "a random payment", file };
}

interface Group {
  readonly input: number;
  /** The name under which its settings lie in the file. */
  readonly args: Hex;
  readonly settings: Loose;
  /** Its entries. A change can make some where there are none. */
  readonly entries: Loose;
}

/** The groups with this lock whose settings the file has, and in them a member. */
const groupsIn = (file: Loose): Group[] => {
  const found = new Map<Hex, Group>();
  for (const input of file.transaction.inputs.keys()) {
    const { args } = lockOf(file, input);
    const settings = file.multisig_configs[args];
    if (!(settings?.public_keys?.length > 0) || found.has(args)) continue;
    found.set(args, { input, args, settings, entries: file.signatures[groupOf(file, input)] ?? {} });
  }
  return [...found.values()];
};

/** Files a group's settings under their right hash again, with the locks that name it. */
function refile(file: Loose, from: Hex): void {
  const settings = file.multisig_configs[from];
  if (!Array.isArray(settings.public_keys) || settings.public_keys.some((member: Hex) => member.length % 2 !== 0)) return;
  Object.assign(file, JSON.parse(JSON.stringify(file).replaceAll(from, argsOf(settings))));
}

const renamed = (entries: Loose, from: string, to: string): void => {
  const value = entries[from];
  if (value === undefined) return;
  delete entries[from];
  entries[to] = value;
};

const byteOf = (value: number): Hex => `0x${value.toString(16).padStart(2, "0")}`;

/** The same key as a member of the other set with these sizes: the SHAKE sets' bytes are 12 above those of SHA2. */
function twinOf(member: Hex): Hex {
  const parameter = Number(member.slice(0, 4));
  return `${byteOf(parameter < 0x6c ? parameter + 0x0c : parameter - 0x0c)}${member.slice(4)}`;
}

/** Another name for a member, in most cases one that no member can have. */
function oddName(random: Random, member: Hex): [string, Hex] {
  const parameter = Number(member.slice(0, 4));
  const key = member.slice(4);
  const names: [string, Hex][] = [
    ["its parameter byte's lowest bit set", `${byteOf(parameter | 1)}${key}`],
    ["an unknown parameter byte", `${byteOf(random.pick([0, 1, 0x5e, 0x5f, 0x78, 0x79, 0x80, 0xe0, 0xff]))}${key}`],
    ["another set's byte", `${random.pick(PARAMETERS)}${key}`],
    ["the byte of the set with the same sizes", twinOf(member)],
    ["a shorter key", member.slice(0, -2) as Hex],
    ["a longer key", `${member}${random.pick(["00", "11"])}`],
    ["a key of another size", `${member.slice(0, 4)}${random.bytes(random.pick([20, 32, 48, 64])).slice(2)}` as Hex],
    ["no parameter byte", `0x${key}`],
    ["a key hash", keyHash(random.int(1, 9))],
    ["one bit of its key changed", flipped(random, member)],
  ];
  return random.pick(names);
}

/** The same bytes with one bit changed, but not in the first of them. */
function flipped(random: Random, value: Hex): Hex {
  const bytes = toBytes(value);
  const at = random.int(1, bytes.length - 1);
  bytes[at] = (bytes[at] ?? 0) ^ (1 << random.int(0, 7));
  return toHex(bytes);
}

type Change = (random: Random, file: Loose, group: Group) => string | null;

const signerIn = (random: Random, { entries }: Group): Hex | null => {
  const all = Object.keys(entries).filter((signer) => signer.length > 42) as Hex[];
  return all.length === 0 ? null : random.pick(all);
};

const CHANGES: readonly Change[] = [
  (random, _, group) => {
    const signer = signerIn(random, group);
    if (signer === null) return null;
    const [what, name] = oddName(random, signer);
    renamed(group.entries, signer, name);
    return `a signature under ${what}`;
  },
  (random, file, { settings, entries, args }) => {
    const at = random.int(0, settings.public_keys.length - 1);
    const member = settings.public_keys[at];
    const [what, name] = oddName(random, member);
    settings.public_keys[at] = name;
    // With the signature under the same name, and with the settings under their right hash: or not.
    if (random.chance(0.5)) renamed(entries, member, name);
    if (random.chance(0.7)) refile(file, args);
    return `a member with ${what}`;
  },
  (random, _, group) => {
    const signer = signerIn(random, group);
    if (signer === null) return null;
    const { entries } = group;
    const signature = entries[signer];
    const [what, value] = random.pick([
      ["cut by one byte", signature.slice(0, -2)],
      ["cut in half", signature.slice(0, 2 + (signature.length - 2) / 2)],
      ["with one byte more", `${signature}00`],
      ["of the older kind", repeat("00", 65)],
      ["of nothing", "0x"],
      ["of zeros", repeat("00", (signature.length - 2) / 2)],
      ["in capitals", `0x${signature.slice(2).toUpperCase()}`],
    ] as const);
    entries[signer] = value;
    return `a signature ${what}`;
  },
  (random, _, group) => {
    const signer = signerIn(random, group);
    if (signer === null) return null;
    group.entries[signer] = flipped(random, group.entries[signer]);
    return "one bit of a signature changed";
  },
  (random, file, group) => {
    const signer = signerIn(random, group);
    if (signer === null) return null;
    const { entries, settings } = group;
    const { [signer]: signature } = entries;
    const others = settings.public_keys.filter((member: Hex) => member !== signer);
    const to = random.pick([...others, twinOf(signer)]);
    entries[to] = signature;
    if (random.chance(0.5)) delete entries[signer];
    const [where] = random.shuffled(groupsIn(file).filter(({ args }) => args !== group.args));
    if (where !== undefined && random.chance(0.4)) where.entries[random.pick<Hex>(where.settings.public_keys)] = signature;
    return "a signature under another member";
  },
  (random, file, group) => {
    const signer = signerIn(random, group);
    if (signer === null) return null;
    const { [signer]: signature } = group.entries;
    const input = random.int(0, file.transaction.inputs.length - 1);
    const to = random.pick([groupOf(file, input), repeat("77", 32)]);
    (file.signatures[to] ??= {})[signer] = signature;
    return "a signature in another group";
  },
  (random, file, { settings, args }) => {
    const { public_keys: members } = settings;
    const { length } = members;
    const [what, change] = random.pick<[string, () => void]>([
      ["a member twice", () => members.push(random.pick(members))],
      ["the members the other way round", () => members.reverse()],
      ["one member less", () => members.pop()],
      ["no members", () => (settings.public_keys = [])],
      ["256 members", () => (settings.public_keys = Array.from({ length: 256 }, () => nobodyIn(random, "0x62")))],
      ["another M", () => (settings.threshold = random.pick([0, 1, length, length + 1, 255]))],
      ["another R", () => (settings.require_first_n = random.pick([0, 1, settings.threshold, settings.threshold + 1]))],
      ["one more field", () => (settings.note = "0x")],
      ["the older field's name", () => renamed(settings, "public_keys", "public_key_hashes")],
    ]);
    change();
    if (random.chance(0.6) && settings.public_keys !== undefined) refile(file, args);
    return `settings with ${what}`;
  },
  (random, file, { args, settings }) => {
    const { [args]: _, ...others } = file.multisig_configs;
    const name = random.pick([args.slice(0, 42), random.bytes(32), random.bytes(20), `${args}00`]);
    file.multisig_configs = random.chance(0.5) ? others : { ...others, [name]: settings };
    return "settings left out, or under another name";
  },
  (random, file, { settings }) => {
    // A second group with one of the same members, or with none: at what another input spends.
    const member: Hex = random.pick(settings.public_keys);
    const shared = random.pick([member, member, twinOf(member), nobodyIn(random)]);
    const other = quantumConfig(0, 1, random.shuffled([shared, nobodyIn(random)]));
    file.multisig_configs[argsOf(other)] = other;
    const input = random.int(0, file.transaction.inputs.length - 1);
    const { index } = file.transaction.inputs[input].previous_output;
    spentFrom(file, input).outputs[Number(index)].lock = quantumLock(other);
    return `a second group${shared === member ? " with the same member" : ""}`;
  },
  (random, file, { input }) => {
    const { index } = file.transaction.inputs[input].previous_output;
    const { lock } = spentFrom(file, input).outputs[Number(index)];
    const hash_type = random.pick(["type", "data", "data1", "data2"]);
    const [code_hash, right] = random.pick(Object.entries(QUANTUM_CODE_HASHES));
    const args = random.pick([lock.args, lock.args, `${lock.args}00`, `${lock.args}${"00".repeat(8)}`, lock.args.slice(0, 42)]);
    Object.assign(lock, random.pick([{ hash_type }, { code_hash, hash_type: right }, { args }, { ...UNKNOWN_LOCK, args: lock.args }]));
    return "another form of the lock";
  },
  (random, file, { input }) => {
    // What was signed isn't what's there: all of this is covered by every member's signature.
    const { transaction } = file;
    const spent = random.int(0, transaction.inputs.length - 1);
    const { index } = transaction.inputs[spent].previous_output;
    const from = spentFrom(file, spent);
    const part = () => random.pick([null, "0x", random.bytes(random.int(1, 9))] as const);
    const [what, change] = random.pick<[string, () => void]>([
      ["amount in the payment", () => (transaction.outputs[0] ??= {}).capacity = `0x${random.int(1, 2 ** 40).toString(16)}`],
      ["since", () => (transaction.inputs[spent].since = "0x1")],
      ["amount in what's spent", () => (from.outputs[Number(index)].capacity = "0x5")],
      ["data in what's spent", () => (from.outputs_data[Number(index)] = random.bytes(random.int(0, 5)))],
      ["template", () => (transaction.witnesses[input] = encodeWitnessArgs({ lock: random.pick([null, null, "0x"]), input_type: part(), output_type: part() }))],
      ["witness at the end", () => transaction.witnesses.push(random.bytes(random.int(0, 9)))],
      ["number of witnesses", () => (transaction.witnesses.length = random.int(0, transaction.witnesses.length))],
      ["witness somewhere", () => (transaction.witnesses[random.int(0, transaction.witnesses.length - 1)] = random.bytes(3))],
    ]);
    change();
    return `another ${what}`;
  },
  (random, file, { settings, input }) => {
    // Signatures of people who aren't members, more than anybody would check.
    const entries = (file.signatures[groupOf(file, input)] ??= {});
    const count = random.pick([1, 3, 130]);
    const parameter = random.pick(["0x62", "0x6e"] as const);
    for (let i = 0; i < count; i++) entries[nobodyIn(random, parameter)] = repeat("00", SETS[parameter].signature);
    return `${count} signatures of people who aren't among the ${settings.public_keys.length}`;
  },
];

/** Sealed again, unless a part has lost the form that can be hashed: then the file stays as it is. */
function sealed(file: Loose): Loose {
  try {
    return seal(structuredClone(file));
  } catch {
    return file;
  }
}

export interface DamagedGroup extends Made {
  /** The good file that it was made from. */
  readonly before: Loose;
}

export function damagedGroup(seed: number): DamagedGroup {
  const random = new Random(seed);
  const { name, file: before } = baseFor(random);
  let file: Loose = structuredClone(before);
  const done: string[] = [];
  for (let i = random.pick([1, 1, 1, 2, 3]); i > 0; i--) {
    const [group] = random.shuffled(groupsIn(file));
    done.push(group === undefined ? "no group left" : (random.pick(CHANGES)(random, file, group) ?? "nothing to change"));
  }
  if (random.chance(0.85)) file = sealed(file);
  return { story: `${name}: ${done.join("; ")}`, bytes: encoded(file), chain: {}, before };
}
