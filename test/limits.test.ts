// Files made to keep the program busy, each filled to 4 MiB with whatever costs the most. The slowest of them cost 0.8
// seconds of a processor's time where it was measured first, 4.4 on a slow Mac and 5.1 on a crowded server. The bound is
// half of the time that `checker.ts` gives a file: whatever needs more is a fault, on any computer.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { scriptHash, transactionHash } from "../src/engine/hash.ts";
import { LIMITS } from "../src/engine/limits.ts";
import type { Hex, Script } from "../src/engine/sheet.ts";
import {
  UNKNOWN_LOCK,
  V2_CODE_HASH,
  addSignatures,
  config,
  configKey,
  keyHash,
  repeat,
  singleKey,
} from "./build.ts";
import { SETS, argsOf, quantumConfig, quantumLock, type Parameter } from "./quantum.ts";
import { encoded, textFrom, type Loose } from "./vectors.ts";

const SECONDS = 15;

/** What the engine answers, in a process with a heap of so many MiB. */
function answerOf(file: Uint8Array, heap = 200, copies = 1) {
  // On Windows a URL's own path isn't a file's name.
  const program = fileURLToPath(new URL("./hostile.ts", import.meta.url));
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [`--max-old-space-size=${heap}`, program, String(copies)],
    { input: file, encoding: "utf8" },
  );
  assert.equal(status, 0, stderr.slice(0, 2000));
  return JSON.parse(stdout) as { answer: string; seconds: number };
}

const list = <T>(count: number, make: (i: number) => T): T[] =>
  Array.from({ length: count }, (_, i) => make(i));
const number = (i: number, size: number): Hex =>
  `0x${i.toString(16).padStart(2 * size, "0")}`;

/** A payment that spends one output of an earlier transaction for each of these locks. */
function spending(locks: readonly Script[], witnesses: Hex[]): Loose {
  const from = {
    version: "0x0",
    cell_deps: [],
    header_deps: [],
    inputs: [],
    outputs: locks.map((lock) => ({ capacity: "0x0", lock, type: null }) as const),
    outputs_data: locks.map((): Hex => "0x"),
  } as const;
  const tx_hash = transactionHash(from);
  const transaction = {
    ...from,
    inputs: locks.map((_, i) => ({
      since: "0x0",
      previous_output: { tx_hash, index: `0x${i.toString(16)}` },
    })),
    outputs: [],
    outputs_data: [],
    witnesses,
  };
  return {
    version: "0x1",
    transaction,
    context: { [tx_hash]: from },
    headers: {},
    inclusion_proofs: {},
    multisig_configs: {},
    signatures: {},
  };
}

/** One of these files that nearly fills this size: a file grows nearly as its number of parts does. */
function filled(size: number, guess: number, make: (count: number) => Loose): Loose {
  let count = guess;
  for (;;) {
    const file = make(count);
    const { length } = textFrom(file);
    if (length <= size && length > 0.98 * size) return file;
    count = Math.floor((count * 0.99 * size) / length);
  }
}

const v2 = (args: Hex): Script => ({
  code_hash: V2_CODE_HASH,
  hash_type: "data1",
  args,
});

/** The group of input 0 has 128 members, each other one. All of them together have the most to sign. */
function groups(count: number): Loose {
  const large = config(0, 1, list(LIMITS.signatures, (i) => keyHash(i + 1)));
  const rules = [large, ...list(count, (i) => config(0, 1, [number(i, 20)]))];
  const keys = rules.map(configKey);
  // Each message holds the transaction's hash, a length, a WitnessArgs with its lock, and what's beyond the inputs.
  const own = 32 + 8 + (20 + 4 + 20 + 65) + 8;
  const beyond = Math.floor(LIMITS.messageBytes / count) - own - 4;
  const witnesses = [...rules.map((): Hex => "0x"), repeat("ab", beyond)];
  const file = spending(keys.map(v2), witnesses);
  rules.forEach((rule, i) => (file.multisig_configs[keys[i] ?? ""] = rule));
  return file;
}

/** So many members of the quantum-resistant lock: each has a key that nobody made. */
const people = (parameter: Parameter, count: number, from = 0): Hex[] =>
  list(count, (i) => `${parameter}${number(from + i, SETS[parameter].key).slice(2)}` as Hex);

/** One group with this lock, and what stands for the signatures of so many of its members. Each has to be checked. */
function signedBy(parameter: Parameter, count: number): Loose {
  const members = people(parameter, count);
  const settings = quantumConfig(0, 1, members);
  const file = spending([quantumLock(settings)], ["0x"]);
  file.multisig_configs[argsOf(settings)] = settings;
  const signature = repeat("5a", SETS[parameter].signature);
  file.signatures[scriptHash(quantumLock(settings))] = Object.fromEntries(members.map((member) => [member, signature]));
  return file;
}

const { fileBytes, signatures } = LIMITS;

const text = (written: string) => new TextEncoder().encode(written);

const FILES: Record<string, [make: () => Uint8Array, answer: string]> = {
  "lists in lists": [
    () => text("[".repeat(fileBytes / 2) + "]".repeat(fileBytes / 2)),
    "canonical.json",
  ],
  "lists as deep as they may be": [
    () => {
      const deep = "[".repeat(63) + "]".repeat(63);
      return text(`[${`${deep},`.repeat(fileBytes / 127 - 1)}${deep}]`);
    },
    "schema.fields",
  ],
  "tiny values": [
    () => text(`[${"0,".repeat(fileBytes / 2 - 2)}0]`),
    "schema.fields",
  ],
  "empty witnesses": [
    () => {
      const make = (count: number) => list(count, (): Hex => "0x");
      const spend = (count: number) => spending([singleKey(1)], make(count));
      return encoded(filled(fileBytes, 830_000, spend));
    },
    "limit.messages",
  ],
  "group settings that one lock's args name": [
    () => {
      const make = (count: number) => {
        const rules = list(count, (i) => config(0, 1, [number(i, 20)]));
        const keys = rules.map(configKey);
        const args: Hex = `0x${keys.map((key) => key.slice(2)).join("")}`;
        const file = spending([{ ...UNKNOWN_LOCK, args }], []);
        rules.forEach((rule, i) => (file.multisig_configs[keys[i] ?? ""] = rule));
        return file;
      };
      return encoded(filled(fileBytes, 22_000, make));
    },
    "accepted",
  ],
  "groups with the most to sign, and the most signatures": [
    () => {
      const file = filled(fileBytes - 200 * signatures, 8_400, groups);
      addSignatures(file, 0, ...list(signatures, (i) => i + 1));
      return encoded(file);
    },
    "accepted",
  ],
  // Of the twelve parameter sets this one takes the longest for its size: 122 signatures are all that fit.
  "the quantum-resistant lock's slowest signatures": [
    () => encoded(filled(fileBytes, 122, (count) => signedBy("0x6c", count))),
    "accepted",
  ],
  "the quantum-resistant lock's shortest signatures, more than are checked": [
    () => encoded(signedBy("0x6e", 255)),
    "limit.signatures",
  ],
  "groups with that lock, whose messages all cover one large witness": [
    () => {
      const all = list(100, (i) => quantumConfig(0, 1, people("0x62", 1, i)));
      const make = (count: number) => {
        const file = spending(all.map(quantumLock), [...all.map((): Hex => "0x"), repeat("ab", count)]);
        for (const settings of all) file.multisig_configs[argsOf(settings)] = settings;
        return file;
      };
      return encoded(filled(fileBytes, 2_000_000, make));
    },
    "limit.messages",
  ],
  "groups with that lock, whose members all sign one large cell": [
    () => {
      const make = (count: number) => {
        const all = list(count, (i) => quantumConfig(0, 255, people("0x62", 255, 255 * i)));
        const file = spending([...all.map(quantumLock), UNKNOWN_LOCK], all.map((): Hex => "0x"));
        const [[name, from]] = Object.entries<Loose>(file.context) as [[Hex, Loose]];
        from.outputs_data[count] = repeat("ab", 1_000_000);
        const hash = transactionHash(from);
        file.context = { [hash]: from };
        for (const { previous_output } of file.transaction.inputs) if (previous_output.tx_hash === name) previous_output.tx_hash = hash;
        for (const settings of all) file.multisig_configs[argsOf(settings)] = settings;
        return file;
      };
      return encoded(filled(fileBytes, 110, make));
    },
    "accepted",
  ],
};

for (const [what, [make, expected]] of Object.entries(FILES)) {
  test(`4 MiB of ${what}: answered in seconds, with little memory`, (t) => {
    const file = make();
    assert.ok(file.length <= fileBytes && file.length > 0.95 * fileBytes);
    const { answer, seconds } = answerOf(file);
    t.diagnostic(`${answer} after ${seconds.toFixed(2)} s`);
    assert.equal(answer, expected);
    assert.ok(seconds < SECONDS);
  });
}

test("a join holds only one of its files whole", () => {
  const file = encoded(filled(fileBytes / 2, 4_200, groups));
  assert.equal(answerOf(file, 100, 10).answer, "joined");
});
