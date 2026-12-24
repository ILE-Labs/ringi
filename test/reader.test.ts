import assert from "node:assert/strict";
import { test } from "node:test";

import { Refused, type CheckId } from "../src/engine/checks.ts";
import { textOf } from "../src/engine/json.ts";
import { LIMITS } from "../src/engine/limits.ts";
import type { Chain } from "../src/engine/locks.ts";
import { encodeWitnessArgs } from "../src/engine/molecule.ts";
import { check, type Checked } from "../src/engine/reader.ts";
import { readSheet, type Hex, type Script } from "../src/engine/sheet.ts";
import {
  COSIGNERS,
  GENESIS_CODE_HASH,
  QUANTUM_CODE_HASHES,
  UNKNOWN_LOCK,
  cell,
  changed,
  config,
  configKey,
  earlier,
  groupOf,
  keyHash,
  lockOf,
  repeat,
  sample,
  seal,
  singleKey,
  spentFrom,
} from "./build.ts";
import {
  INDEX,
  chainOf,
  fileOf,
  namesOf,
  textFrom,
  valueOf,
  type Loose,
} from "./vectors.ts";

/** What the reader makes of a file: the check that refuses it, or what it derived. */
function outcome(file: Uint8Array | string, chain: Chain = {}) {
  try {
    const text = typeof file === "string" ? file : textOf(file);
    return check(readSheet(text), chain);
  } catch (error) {
    if (error instanceof Refused) return error.check;
    throw error;
  }
}

function accepted(file: Uint8Array | string, chain: Chain = {}): Checked {
  const result = outcome(file, chain);
  if (typeof result === "string") throw new Error(`refused: ${result}`);
  return result;
}

const verdict = (file: Uint8Array | string, chain: Chain = {}): string => {
  const result = outcome(file, chain);
  return typeof result === "string" ? result : "accepted";
};

const first = (map: Loose): Loose => Object.values(map)[0];

test("every vector is accepted or refused as it expects", () => {
  const counts = { accepted: 0, refused: 0, quantum: 0 };
  for (const entry of INDEX) {
    if (entry.kind === "mainnet") continue;
    const expected = valueOf(entry.id, "expected.json");
    for (const name of namesOf(entry)) {
      if (!/^(attack|file|merged|partial\/.*)\.json$/.test(name)) continue;
      let wanted = "accepted";
      if (entry.id === "slh-dsa-signature-in-a-carried-group") {
        // Section 6.3, for a reader that leaves the quantum-resistant lock out.
        wanted = "schema.signatures";
        counts.quantum += 1;
      } else if (entry.id.startsWith("slh-dsa-")) {
        wanted = "schema.multisig-configs";
        counts.quantum += 1;
      } else if (expected.outcome === "refused") {
        wanted = expected.check;
        counts.refused += 1;
      } else {
        counts.accepted += 1;
      }
      const got = verdict(fileOf(entry, name), chainOf(entry));
      assert.equal(got, wanted, `${entry.id}/${name}`);
    }
  }
  assert.deepEqual(counts, { accepted: 127, refused: 10, quantum: 30 });
});

test("ids, hashes and each group's message are those the vectors expect", () => {
  let messages = 0;
  for (const entry of INDEX) {
    if (entry.kind !== "case" || entry.id.startsWith("slh-dsa-")) continue;
    const expected = valueOf(entry.id, "expected.json");
    if (expected.outcome !== "accepted") continue;
    for (const name of ["file.json", "merged.json"]) {
      const file = accepted(fileOf(entry, name), chainOf(entry));
      assert.equal(file.unsignedId, expected.unsigned_id);
      assert.equal(file.transactionHash, expected.transaction_hash);
      const found = Object.fromEntries(file.messages);
      assert.deepEqual(found, expected.messages, entry.id);
      messages += file.messages.size;
    }
  }
  assert.equal(messages, 2 * 27);
});

test("the sample file is accepted, with its three groups in order", () => {
  const file = accepted(textFrom(sample()));
  const groups = [...file.groups.values()];
  assert.deepEqual(
    groups.map(({ kind, inputs }) => [kind, inputs]),
    [["single-key", [0]], ["multisig-v2", [1]], [null, [2]]],
  );
});

interface Fault {
  readonly check: CheckId;
  /** What's wrong in it, before it's sealed. */
  readonly inside?: (file: Loose) => void;
  /** What's wrong with the sealed file. */
  readonly after?: (file: Loose) => void;
}

/** One fault for each check, each in a part of its own, in the specification's order. */
const FAULTS: readonly Fault[] = [
  {
    check: "transaction.outputs-data",
    after: (f) => f.transaction.outputs_data.push("0x"),
  },
  {
    check: "transaction.duplicate-input",
    after: (f) => {
      const { inputs, witnesses } = f.transaction;
      inputs.push({ ...inputs[0], since: "0x1" });
      witnesses.push("0x");
    },
  },
  {
    check: "context.hash",
    after: (f) => (f.context[repeat("f0", 32)] = earlier(9, cell(UNKNOWN_LOCK))),
  },
  {
    check: "context.missing",
    after: (f) => {
      const tx_hash = repeat("f1", 32);
      const previous_output = { tx_hash, index: "0x0" };
      f.transaction.inputs.push({ since: "0x0", previous_output });
      f.transaction.witnesses.push("0x");
    },
  },
  {
    check: "context.unused",
    inside: (f) => (f.context[repeat("f2", 32)] = earlier(8, cell(UNKNOWN_LOCK))),
  },
  {
    check: "headers.hash",
    after: (f) => {
      f.headers[repeat("f3", 32)] = first(f.headers);
      f.transaction.header_deps.push(repeat("f3", 32));
    },
  },
  {
    check: "headers.missing",
    after: (f) => f.transaction.header_deps.push(repeat("f4", 32)),
  },
  {
    check: "headers.unused",
    inside: (f) =>
      (f.headers[repeat("f5", 32)] = { ...first(f.headers), nonce: "0x5" }),
  },
  {
    check: "lock.hash-type",
    inside: (f) =>
      addInput(f, 21, {
        code_hash: Object.keys(QUANTUM_CODE_HASHES)[0] as Hex,
        hash_type: "data1",
        args: repeat("21", 32),
      }),
  },
  {
    check: "lock.single-key-args",
    inside: (f) => addInput(f, 22, { ...singleKey(1), args: "0x22" }),
  },
  {
    check: "lock.multisig-args",
    inside: (f) =>
      addInput(f, 23, {
        code_hash: GENESIS_CODE_HASH,
        hash_type: "type",
        args: "0x23",
      }),
  },
  {
    check: "multisig-configs.values",
    inside: (f) => addConfig(f, config(0, 0, [keyHash(24)])),
  },
  {
    check: "multisig-configs.repeated-key",
    inside: (f) => addConfig(f, config(0, 1, [keyHash(25), keyHash(25)])),
  },
  {
    check: "multisig-configs.hash",
    inside: (f) => {
      const key = repeat("26", 20);
      f.multisig_configs[key] = config(0, 1, [keyHash(26)]);
      addInput(f, 26, { ...UNKNOWN_LOCK, args: key });
    },
  },
  {
    check: "multisig-configs.unused",
    inside: (f) => {
      const unused = config(0, 1, [keyHash(27)]);
      f.multisig_configs[configKey(unused)] = unused;
    },
  },
  {
    check: "multisig-configs.missing",
    inside: (f) =>
      addInput(f, 28, {
        code_hash: GENESIS_CODE_HASH,
        hash_type: "type",
        args: repeat("28", 20),
      }),
  },
  {
    // The first input of a last group has no witness. Without the witness beyond the inputs there's one too few.
    check: "template.missing",
    inside: (f) => {
      addInput(f, 29, singleKey(29));
      f.transaction.witnesses.length = f.transaction.inputs.length - 1;
    },
  },
  {
    check: "template.form",
    inside: (f) => (f.transaction.witnesses[0] = "0x00"),
  },
  {
    check: "inclusion-proofs.target",
    after: (f) =>
      (f.inclusion_proofs[repeat("f6", 32)] = first(f.inclusion_proofs)),
  },
  {
    // A second withdrawing input, whose proof names a block that isn't carried.
    check: "inclusion-proofs.header",
    inside: (f) => {
      const name = addInput(f, 31, UNKNOWN_LOCK);
      f.context[name].outputs[0].type = spentFrom(f, 1).outputs[0].type;
      f.context[name].outputs_data[0] = "0x0100000000000000";
      f.inclusion_proofs[name] = {
        ...first(f.inclusion_proofs),
        block_hash: repeat("f7", 32),
      };
    },
  },
  {
    check: "inclusion-proofs.verify",
    after: (f) => (first(f.inclusion_proofs).witnesses_root = repeat("f8", 32)),
  },
  {
    check: "signatures.carried-limit",
    after: (f) => (f.signatures[groupOf(f, 2)] = entries(256)),
  },
];

/** Adds an input that spends a cell with this lock, and gives the name of its earlier transaction. */
function addInput(file: Loose, seed: number, lock: Script): Hex {
  const { inputs, witnesses } = file.transaction;
  const tx_hash: Hex = `${repeat("ab", 30)}${seed.toString(16).padStart(4, "0")}`;
  file.context[tx_hash] = earlier(seed, cell(lock));
  witnesses.splice(inputs.length, 0, "0x");
  inputs.push({ since: "0x0", previous_output: { tx_hash, index: "0x0" } });
  return tx_hash;
}

/** Adds a config under its right key, and an input whose lock's args hold that key. */
function addConfig(file: Loose, value: Loose) {
  const key = configKey(value);
  file.multisig_configs[key] = value;
  addInput(file, 0x60 + value.public_key_hashes.length, {
    ...UNKNOWN_LOCK,
    args: key,
  });
}

/** The hash of a key nobody has. */
const keyOf = (i: number): Hex => `0x${i.toString(16).padStart(40, "0")}`;

/** This many entries of a group that's carried; what they say isn't looked at. */
const entries = (count: number): Loose =>
  Object.fromEntries(
    Array.from({ length: count }, (_, i) => [keyOf(i), repeat("00", 65)]),
  );

function damaged(...faults: readonly Fault[]): string {
  const file = sample();
  for (const { inside } of faults) inside?.(file);
  const sealed = seal(file);
  for (const { after } of faults) after?.(sealed);
  return textFrom(sealed);
}

test("each check from 11 to 33 refuses a file with its fault alone", () => {
  for (const fault of FAULTS) {
    assert.equal(verdict(damaged(fault)), fault.check);
  }
  // All but `multisig-configs.shared-key`, which needs two configs of the quantum-resistant lock.
  assert.equal(FAULTS.length, 33 - 10 - 1);
});

test("of any two faults, the check that comes first refuses the file", () => {
  let pairs = 0;
  for (const [i, earlierFault] of FAULTS.entries()) {
    for (const laterFault of FAULTS.slice(i + 1)) {
      const both = [laterFault.check, earlierFault.check].join(" and ");
      const got = verdict(damaged(laterFault, earlierFault));
      assert.equal(got, earlierFault.check, both);
      pairs += 1;
    }
  }
  assert.equal(pairs, (22 * 21) / 2);
  assert.equal(verdict(damaged(...FAULTS)), FAULTS[0]?.check);
});

// The boundaries of each check, one at a time.

const HASH_TYPES = ["data", "type", "data1", "data2"] as const;
/** The file with one more input, which spends a cell with this lock. */
const withLock = (lock: Script, chain: Chain = {}): string =>
  verdict(
    changed((f) => void addInput(f, 40, lock)),
    chain,
  );

test("two inputs may spend from one transaction, but not one cell", () => {
  const twoCells = (index: string) =>
    changed((f) => {
      const from = spentFrom(f, 0);
      from.outputs.push(cell(singleKey(1)));
      from.outputs_data.push("0x");
      const { tx_hash } = f.transaction.inputs[0].previous_output;
      f.transaction.inputs.push({
        since: "0x0",
        previous_output: { tx_hash, index },
      });
    });
  assert.equal(verdict(twoCells("0x1")), "accepted");
  assert.equal(verdict(twoCells("0x0")), "transaction.duplicate-input");
  assert.equal(verdict(twoCells("0x2")), "context.missing");
  assert.equal(verdict(twoCells("0xffffffff")), "context.missing");
});

test("an earlier transaction can't differ from its hash in anything", () => {
  const fields: ((tx: Loose) => void)[] = [
    (tx) => (tx.version = "0x1"),
    (tx) => (tx.inputs[0].since = "0x1"),
    (tx) => (tx.outputs[0].capacity = "0x174876e801"),
    (tx) => (tx.outputs[0].lock.args = "0x01"),
    (tx) => (tx.outputs[0].type = UNKNOWN_LOCK),
    (tx) => (tx.outputs_data[0] = "0x01"),
    (tx) => tx.header_deps.push(repeat("aa", 32)),
    (tx) => tx.cell_deps.push({ ...sample().transaction.cell_deps[0] }),
  ];
  for (const change of fields) {
    const file = sample();
    change(spentFrom(file, 0));
    assert.equal(verdict(textFrom(file)), "context.hash", String(change));
  }
});

test("a cell without its data can't be spent", () => {
  const text = changed((f) => (spentFrom(f, 2).outputs_data = []));
  assert.equal(verdict(text), "context.missing");
});

test("outputs and their data are as many", () => {
  const fewer = changed((f) => f.transaction.outputs_data.pop());
  assert.equal(verdict(fewer), "transaction.outputs-data");
  const none = changed((f) => {
    f.transaction.outputs = [];
    f.transaction.outputs_data = [];
  });
  assert.equal(verdict(none), "accepted");
});

test("a header can't differ from its hash in anything, and may be named twice", () => {
  for (const name of Object.keys(first(sample().headers))) {
    const file = sample();
    const block = first(file.headers);
    const { length } = block[name];
    block[name] = length > 60 ? repeat("77", 32) : "0x77";
    assert.equal(verdict(textFrom(file)), "headers.hash", name);
  }
  const twice = changed((f) =>
    f.transaction.header_deps.push(f.transaction.header_deps[0]),
  );
  assert.equal(verdict(twice), "accepted");
});

test("a lock's kind needs both its code hash and its hash type", () => {
  const kinds: Record<string, string> = {};
  const codes = {
    "0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8": "type",
    "0x5c5069eb0857efc65e1bca0c07df34c31663b3622fd3876c876320fc9634e2a8": "type",
    "0xd1a9f877aed3f5e07cb9c52b61ab96d06f250ae6883cc7f0a2423db0976fc821": "type",
    "0x765b3ed6ae264b335d07e73ac332bf2c0f38f8d3340ed521cb447b4c42dd5f09": "type",
    "0x36c971b8d41fbd94aabca77dc75e826729ac98447b46f91e00796155dddb0d29": "data1",
    ...QUANTUM_CODE_HASHES,
  } as const;
  for (const [code_hash, right] of Object.entries(codes)) {
    for (const hash_type of HASH_TYPES) {
      // Args that fit no signed kind, so a recognized lock is refused and an unknown one is carried.
      const lock: Script = { code_hash: code_hash as Hex, hash_type, args: "0x" };
      const got = withLock(lock);
      if (hash_type === right) {
        kinds[code_hash.slice(0, 6)] = got;
      } else {
        const wanted =
          code_hash in QUANTUM_CODE_HASHES ? "lock.hash-type" : "accepted";
        assert.equal(got, wanted, `${code_hash} ${hash_type}`);
      }
    }
  }
  assert.deepEqual(kinds, {
    "0x9bd7": "lock.single-key-args",
    "0x5c50": "lock.multisig-args",
    "0xd1a9": "lock.multisig-args",
    "0x765b": "lock.multisig-args",
    "0x36c9": "lock.multisig-args",
    "0x302d": "lock.multisig-args",
    "0x4941": "lock.multisig-args",
    "0x147e": "lock.multisig-args",
  });
});

test("a development chain's own code hash counts only for a reader that was told", () => {
  const multisig2024 = repeat("62", 32);
  const lock: Script = { code_hash: multisig2024, hash_type: "type", args: "0x" };
  assert.equal(withLock(lock), "accepted");
  assert.equal(withLock(lock, { multisig2024 }), "lock.multisig-args");
  for (const hash_type of ["data", "data1", "data2"] as const) {
    assert.equal(withLock({ ...lock, hash_type }, { multisig2024 }), "accepted");
  }
});

test("each signed lock takes args of its own sizes only", () => {
  const [quantum] = Object.keys(QUANTUM_CODE_HASHES) as [Hex];
  const sizes = [0, 1, 19, 20, 21, 27, 28, 29, 31, 32, 33, 40];
  const allowed = { single: [20], multisig: [20, 28], quantum: [32] };
  for (const size of sizes) {
    const args = repeat("41", size);
    const single = withLock({ ...singleKey(1), args });
    assert.equal(
      single,
      allowed.single.includes(size) ? "accepted" : "lock.single-key-args",
    );
    // With the right size, what's missing is the config the args name.
    for (const [kind, code_hash] of [
      ["multisig", GENESIS_CODE_HASH],
      ["quantum", quantum],
    ] as const) {
      const got = withLock({ code_hash, hash_type: "type", args });
      const fits = allowed[kind].includes(size);
      const wanted = fits ? "multisig-configs.missing" : "lock.multisig-args";
      assert.equal(got, wanted, `${kind} ${size}`);
    }
  }
});

test("a config's numbers must make sense", () => {
  const keys = (count: number): Hex[] =>
    Array.from({ length: count }, (_, i) => keyOf(i));
  const verdictOf = (r: number, m: number, n: number) =>
    verdict(changed((f) => addConfig(f, config(r, m, keys(n)))));
  for (const [r, m, n] of [[0, 1, 1], [1, 1, 1], [0, 1, 255], [255, 255, 255], [2, 2, 3]] as const) {
    assert.equal(verdictOf(r, m, n), "accepted", `${r} ${m} ${n}`);
  }
  for (const [r, m, n] of [[0, 0, 1], [0, 0, 0], [0, 1, 0], [0, 2, 1], [2, 1, 2], [0, 1, 256], [0, 1, 257]] as const) {
    assert.equal(verdictOf(r, m, n), "multisig-configs.values", `${r} ${m} ${n}`);
  }
});

test("a config must be filed under the hash of its own script", () => {
  const multisig = config(0, 2, COSIGNERS.map(keyHash));
  const key = configKey(multisig);
  const others = [
    { ...multisig, require_first_n: 1 },
    { ...multisig, threshold: 3 },
    { ...multisig, public_key_hashes: multisig.public_key_hashes.toReversed() },
    { ...multisig, public_key_hashes: multisig.public_key_hashes.slice(1) },
  ];
  for (const other of others) {
    const text = changed((f) => (f.multisig_configs[key] = other));
    assert.equal(verdict(text), "multisig-configs.hash");
  }
});

test("a config's key must be in some input's args, at any whole byte", () => {
  const rule = config(1, 1, [keyHash(9)]);
  const key = configKey(rule).slice(2);
  const verdictOf = (args: Hex) =>
    verdict(
      changed((f) => {
        f.multisig_configs[`0x${key}`] = rule;
        addInput(f, 45, { ...UNKNOWN_LOCK, args });
      }),
    );
  for (const args of [key, `01${key}`, `${key}01`, `010203${key}0405`]) {
    assert.equal(verdictOf(`0x${args}`), "accepted", args);
  }
  for (const args of ["", key.slice(2), key.slice(0, -2), `0${key}0`, `aa${key.slice(0, 38)}`]) {
    assert.equal(verdictOf(`0x${args}`), "multisig-configs.unused", args);
  }
});

test("a template is empty, or a WitnessArgs with something in it but no lock", () => {
  const verdictOf = (witness: string) =>
    verdict(changed((f) => (f.transaction.witnesses[0] = witness)));
  const some = [null, "0x", "0x00", repeat("01", 8)] as const;
  for (const input_type of some) {
    for (const output_type of some) {
      const there = input_type !== null || output_type !== null;
      const without = encodeWitnessArgs({ lock: null, input_type, output_type });
      assert.equal(verdictOf(without), there ? "accepted" : "template.form");
      for (const lock of ["0x", repeat("00", 65)] as const) {
        const withOne = encodeWitnessArgs({ lock, input_type, output_type });
        assert.equal(verdictOf(withOne), "template.form");
      }
    }
  }
  const good = encodeWitnessArgs({ lock: null, input_type: "0x01", output_type: null });
  assert.equal(verdictOf(good), "accepted");
  assert.equal(verdictOf(`${good}00`), "template.form");
  assert.equal(verdictOf(good.slice(0, -2)), "template.form");
  assert.equal(verdictOf("0x00"), "template.form");
});

test("only the first witness of a signed group is a template", () => {
  // Input 2 is carried, and another input of the single key's group comes last: both may have any witness.
  const text = changed((f) => {
    addInput(f, 46, singleKey(1));
    f.transaction.witnesses = ["0x", "0x", "0xff", "0xee"];
  });
  assert.equal(verdict(text), "accepted");
  // Without witnesses for them it's still a file; without one for the multisig's input it isn't.
  const witnesses = (count: number) =>
    changed((f) => (f.transaction.witnesses.length = count));
  assert.equal(verdict(witnesses(2)), "accepted");
  assert.equal(verdict(witnesses(1)), "template.missing");
  assert.equal(verdict(witnesses(0)), "template.missing");
});

test("thousands of configs are sought in one pass, and not one after the other", () => {
  // All of them in the args of one lock.
  const rules = Array.from({ length: 12_000 }, (_, i) => config(0, 1, [keyOf(i)]));
  const keys = rules.map(configKey);
  const file = sample();
  file.multisig_configs = {};
  rules.forEach((rule, i) => (file.multisig_configs[keys[i] ?? ""] = rule));
  const lock = { ...UNKNOWN_LOCK, args: `0x${keys.map((key) => key.slice(2)).join("")}` };
  for (const input of [0, 1, 2]) spentFrom(file, input).outputs[0].lock = lock;
  const sheet = readSheet(textFrom(seal(file)));
  // Only the time in which this program really works: on a busy computer it waits, too.
  const timeOf = (work: () => void) => {
    const start = process.cpuUsage();
    work();
    return process.cpuUsage(start).user / 1000;
  };
  // Computers differ. So the measure is what it takes this one to seek every tenth of them.
  const some = keys.filter((_, i) => i % 10 === 0).map((key) => key.slice(2));
  const rounds = [1, 2, 3].map(() => ({
    all: timeOf(() => check(sheet, {})),
    tenth: timeOf(() => assert.ok(some.every((key) => lock.args.includes(key)))),
  }));
  const all = Math.min(...rounds.map((round) => round.all));
  const oneByOne = 10 * Math.min(...rounds.map((round) => round.tenth));
  assert.ok(all < oneByOne / 2, `${all} ms for everything, ${oneByOne} ms to seek one after the other`);
});

test("a proof is only for the transaction of an input that withdraws from the DAO", () => {
  const DAO = spentFrom(sample(), 1).outputs[0].type;
  const verdictOf = (type: Script | null, data: string) =>
    verdict(
      changed((f) => {
        spentFrom(f, 1).outputs[0].type = type;
        spentFrom(f, 1).outputs_data[0] = data;
      }),
    );
  assert.equal(verdictOf(DAO, "0x6400000000000000"), "accepted");
  assert.equal(verdictOf(DAO, "0x0000000000000001"), "accepted");
  for (const [why, type, data] of [
    ["a deposit", DAO, "0x0000000000000000"],
    ["seven bytes", DAO, "0x64000000000000"],
    ["nine bytes", DAO, "0x640000000000000000"],
    ["no type", null, "0x6400000000000000"],
    ["another type", { ...DAO, code_hash: repeat("11", 32) }, "0x6400000000000000"],
    ["another hash type", { ...DAO, hash_type: "data1" }, "0x6400000000000000"],
    ["with args", { ...DAO, args: "0x00" }, "0x6400000000000000"],
  ] as const) {
    assert.equal(verdictOf(type, data), "inclusion-proofs.target", why);
  }
});

test("groups that together have too much to sign are refused", () => {
  // Every group signs all the witnesses beyond the inputs, so their size counts once for each of the two groups here.
  const beyond = (sizes: number[]) =>
    verdict(
      changed((f) => {
        const { witnesses } = f.transaction;
        const more = sizes.map((size) => repeat("00", size));
        f.transaction.witnesses = witnesses.slice(0, 3).concat(more);
      }),
    );
  const half = LIMITS.messageBytes / 2;
  assert.equal(beyond([half - 1000]), "accepted");
  assert.equal(beyond([half]), "limit.messages");
  assert.equal(beyond([half / 2, half / 2 - 1000]), "accepted");
  // Witnesses of no bytes are work too: each has its length hashed.
  assert.equal(beyond(Array(half / 8 - 1000).fill(0)), "accepted");
  assert.equal(beyond(Array(half / 8).fill(0)), "limit.messages");
});

test("a group's own lock counts too in what it has to sign", () => {
  // One set of 255 members, all needed, serves any number of groups, each with another since in its args. Each message
  // holds 32 + 8 + 20 + 4 + 255 * 20 + 255 * 65 bytes, so 192 of them fit in 4 MiB.
  const rule = config(0, 255, Array.from({ length: 255 }, (_, i) => repeat((i + 1).toString(16).padStart(2, "0"), 20)));
  const key = configKey(rule);
  const groups = (count: number) =>
    verdict(
      changed((f) => {
        f.multisig_configs[key] = rule;
        for (let i = 0; i < count; i++) {
          const args: Hex = `${key}${i.toString(16).padStart(16, "0")}`;
          const lock = { ...lockOf(f, 1), args };
          addInput(f, 100 + i, lock);
        }
      }),
    );
  assert.equal(groups(192), "accepted");
  assert.equal(groups(193), "limit.messages");
});

test("a carried group keeps at most 255 signatures; elsewhere there's no such limit", () => {
  const file = sample();
  const verdictOf = (group: Hex, count: number) =>
    verdict(textFrom({ ...file, signatures: { [group]: entries(count) } }));
  assert.equal(verdictOf(groupOf(file, 2), 255), "accepted");
  assert.equal(verdictOf(groupOf(file, 2), 256), "signatures.carried-limit");
  assert.equal(verdictOf(groupOf(file, 1), 256), "accepted");
  assert.equal(verdictOf(repeat("99", 32), 256), "accepted");
});
