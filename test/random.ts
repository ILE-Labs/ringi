// Random payments with a seed: every kind of group, in any order, with any witnesses the specification allows.

import { encodeWitnessArgs } from "../src/engine/molecule.ts";
import type { Hex, Script } from "../src/engine/sheet.ts";
import {
  GENESIS_CODE_HASH,
  UNKNOWN_LOCK,
  V2_CODE_HASH,
  cell,
  config,
  configKey,
  keyHash,
  repeat,
  seal,
  singleKey,
} from "./build.ts";
import { argsOf, nobodyIn, quantumConfig, quantumLock } from "./quantum.ts";
import type { Loose } from "./vectors.ts";

/** Numbers that look random and are the same for the same seed (mulberry32). */
export class Random {
  #state: number;

  constructor(seed: number) {
    this.#state = seed;
  }

  /** A number from 0 up to, not including, 1. */
  next(): number {
    this.#state = (this.#state + 0x6d2b79f5) | 0;
    let t = Math.imul(this.#state ^ (this.#state >>> 15), 1 | this.#state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  }

  /** An integer from `low` to `high`, both included. */
  int(low: number, high: number): number {
    return low + Math.floor(this.next() * (high - low + 1));
  }

  chance(probability: number): boolean {
    return this.next() < probability;
  }

  pick<T>(items: readonly T[]): T {
    return items[this.int(0, items.length - 1)] as T;
  }

  shuffled<T>(items: readonly T[]): T[] {
    const left = [...items];
    const out: T[] = [];
    while (left.length > 0) {
      out.push(...left.splice(this.int(0, left.length - 1), 1));
    }
    return out;
  }

  bytes(size: number): Hex {
    const bytes = Array.from({ length: size }, () => this.int(0, 255));
    return `0x${bytes.map((b) => b.toString(16).padStart(2, "0")).join("")}`;
  }
}

const MULTISIGS: readonly Omit<Script, "args">[] = [
  { code_hash: GENESIS_CODE_HASH, hash_type: "type" },
  {
    code_hash:
      "0xd1a9f877aed3f5e07cb9c52b61ab96d06f250ae6883cc7f0a2423db0976fc821",
    hash_type: "type",
  },
  {
    code_hash:
      "0x765b3ed6ae264b335d07e73ac332bf2c0f38f8d3340ed521cb447b4c42dd5f09",
    hash_type: "type",
  },
  { code_hash: V2_CODE_HASH, hash_type: "data1" },
];

/** Eight bytes for a multisig's args: mostly a since as a wallet writes one, sometimes any bytes. */
function randomSince(random: Random): string {
  if (random.chance(0.2)) return random.bytes(8).slice(2);
  const flags = random.pick(["00", "20", "40", "80", "a0", "c0"]);
  return `${random.bytes(7).slice(2)}${flags}`;
}

const KEYS = Array.from({ length: 24 }, (_, i) => i + 1);

export interface RandomPayment {
  /** The file, without signatures. */
  readonly file: Loose;
  /** Every signed group's keys, in member order, by the position of its first input. */
  readonly keys: ReadonlyMap<number, readonly number[]>;
}

/** `quantum` is the share of groups on the quantum-resistant lock. Nobody has their members' keys. */
export function randomPayment(random: Random, quantum = 0): RandomPayment {
  const configs: Record<string, Loose> = {};
  const locks: { lock: Script; keys: readonly number[] | null }[] = [];
  for (let i = random.int(1, 4); i > 0; i--) {
    if (quantum > 0 && random.chance(quantum)) {
      const n = random.chance(0.1) ? random.int(11, 24) : random.int(1, 5);
      const m = random.int(1, n);
      const rule = quantumConfig(random.int(0, m), m, Array.from({ length: n }, () => nobodyIn(random)));
      configs[argsOf(rule)] = rule;
      locks.push({ lock: quantumLock(rule), keys: [] });
      continue;
    }
    const kind = random.int(0, 9);
    if (kind < 2) {
      const key = random.pick(KEYS);
      locks.push({ lock: singleKey(key), keys: [key] });
    } else if (kind < 9) {
      const n = random.chance(0.1) ? random.int(11, 24) : random.int(1, 5);
      const m = random.int(1, Math.min(n, 12));
      const keys = random.shuffled(KEYS).slice(0, n);
      const rule = config(random.int(0, m), m, keys.map(keyHash));
      const key = configKey(rule);
      configs[key] = rule;
      const since = random.chance(0.3) ? randomSince(random) : "";
      const lock = { ...random.pick(MULTISIGS), args: `${key}${since}` as Hex };
      locks.push({ lock, keys });
      // The same members under another deployment, or with another since.
      if (random.chance(0.2)) {
        locks.push({
          lock: { ...random.pick(MULTISIGS), args: `${key}${"00".repeat(8)}` },
          keys,
        });
      }
    } else {
      const args = random.bytes(random.int(0, 30));
      locks.push({ lock: { ...UNKNOWN_LOCK, args }, keys: null });
    }
  }

  // Each group's cells, over earlier transactions that hold some cells nobody spends here.
  const spends = random.shuffled(
    locks.flatMap((lock) => Array(random.int(1, 3)).fill(lock) as typeof locks),
  );
  const context: Record<string, Loose> = {};
  const inputs: Loose[] = [];
  let seed = 0;
  let from: Loose = null;
  let name: Hex = "0x";
  for (const { lock } of spends) {
    if (from === null || random.chance(0.5)) {
      seed += 1;
      name = `${repeat("ab", 31)}${seed.toString(16).padStart(2, "0")}` as Hex;
      from = {
        version: "0x0",
        cell_deps: [],
        header_deps: random.chance(0.2) ? [random.bytes(32)] : [],
        inputs: [
          {
            since: `0x${random.int(0, 9).toString(16)}`,
            previous_output: { tx_hash: random.bytes(32), index: "0x3" },
          },
        ],
        outputs: [],
        outputs_data: [],
      };
      context[name] = from;
    }
    while (random.chance(0.3)) {
      from.outputs.push(cell(UNKNOWN_LOCK));
      from.outputs_data.push(random.bytes(random.int(0, 9)));
    }
    inputs.push({
      since: random.chance(0.2) ? "0x40000000674f3b00" : "0x0",
      previous_output: {
        tx_hash: name,
        index: `0x${from.outputs.length.toString(16)}`,
      },
    });
    const type = random.chance(0.2)
      ? ({ code_hash: random.bytes(32), hash_type: "data2", args: "0x" } as const)
      : null;
    from.outputs.push(cell(lock, type));
    from.outputs_data.push(random.bytes(random.int(0, 20)));
  }

  // Witnesses: each signed group's first has a template; the last few inputs may have none.
  const firsts = new Map<string, number>();
  const keys = new Map<number, readonly number[]>();
  spends.forEach(({ lock, keys: signers }, input) => {
    const id = JSON.stringify(lock);
    if (firsts.has(id) || signers === null) return;
    firsts.set(id, input);
    keys.set(input, signers);
  });
  const needed = Math.max(-1, ...keys.keys()) + 1;
  const count = random.chance(0.5)
    ? spends.length + random.int(0, 3)
    : random.int(needed, spends.length);
  const witnesses = Array.from({ length: count }, (_, input): Hex => {
    if (!keys.has(input)) return random.bytes(random.int(0, 40));
    if (random.chance(0.4)) return "0x";
    const part = () =>
      random.chance(0.5) ? random.bytes(random.int(0, 12)) : null;
    const args = { lock: null, input_type: part(), output_type: part() };
    return args.input_type === null && args.output_type === null
      ? "0x"
      : encodeWitnessArgs(args);
  });

  const outputs = Array.from({ length: random.int(1, 3) }, () =>
    cell(singleKey(random.pick(KEYS))),
  );
  const file = seal({
    version: "0x1",
    transaction: {
      version: "0x0",
      cell_deps: Array.from({ length: random.int(0, 2) }, () => ({
        out_point: { tx_hash: random.bytes(32), index: "0x1" },
        dep_type: random.pick(["code", "dep_group"]),
      })),
      header_deps: [],
      inputs,
      outputs,
      outputs_data: outputs.map(() => random.bytes(random.int(0, 9))),
      witnesses,
    },
    context,
    headers: {},
    inclusion_proofs: {},
    multisig_configs: configs,
    signatures: {},
  });
  return { file, keys };
}
