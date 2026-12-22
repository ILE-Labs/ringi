import assert from "node:assert/strict";
import { test } from "node:test";

import { Refused } from "../src/engine/checks.ts";
import { canonicalText, textOf } from "../src/engine/json.ts";
import { readSheet } from "../src/engine/sheet.ts";
import {
  INDEX,
  fileOf,
  textFrom,
  valueOf,
  vector,
  type Loose,
} from "./vectors.ts";

const DAO = "dao-two-deposits";
const HASH = `0x${"ab".repeat(32)}`;

/** The check that refuses a file's shape, or null. */
function refusal(text: string): string | null {
  try {
    readSheet(text);
    return null;
  } catch (error) {
    if (error instanceof Refused) return error.check;
    throw error;
  }
}

/** Every one of `values` in the place `set` puts it must give this check, or null for a right shape. */
function gives(
  check: string | null,
  values: readonly Loose[],
  set: (file: Loose, value: Loose) => void,
) {
  for (const value of values) {
    const file = valueOf(DAO, "merged.json");
    set(file, value);
    const text = textFrom(file);
    assert.equal(refusal(text), check, JSON.stringify(value)?.slice(0, 90));
  }
}

const first = (map: Loose): Loose => Object.values(map)[0];
const rename = (map: Loose, name: string) => {
  const [old] = Object.keys(map) as [string];
  const value = map[old];
  delete map[old];
  map[name] = value;
};

test("every file of a vector has the shape, except those with the quantum-resistant lock's forms", () => {
  let read = 0;
  let refused = 0;
  for (const entry of INDEX) {
    for (const name of Object.keys(entry.files)) {
      if (!/^(attack|file|merged|partial\/.*)\.json$/.test(name)) continue;
      if (entry.kind === "mainnet") continue;
      const text = textOf(fileOf(entry, name));
      const check = refusal(text);
      if (!entry.id.startsWith("slh-dsa-")) {
        const wanted = entry.id === "display-field" ? "schema.fields" : null;
        assert.equal(check, wanted, `${entry.id}/${name}`);
        if (check === null) assert.equal(canonicalText(readSheet(text)), text);
        read += 1;
      } else {
        // Section 6.3: a reader that leaves the lock out refuses its config, and its signature where no config is.
        const wanted =
          entry.id === "slh-dsa-signature-in-a-carried-group"
            ? "schema.signatures"
            : "schema.multisig-configs";
        assert.equal(check, wanted, `${entry.id}/${name}`);
        refused += 1;
      }
    }
  }
  assert.deepEqual([read, refused], [137, 30]);
});

test("the file has exactly seven fields", () => {
  gives("schema.fields", ["description", "Version", "__proto__"], (file, name) =>
    Object.defineProperty(file, name, { value: "x", enumerable: true }),
  );
  gives("schema.fields", Object.keys(valueOf(DAO, "file.json")), (file, name) => {
    delete file[name];
  });
  gives("schema.fields", Object.keys(valueOf(DAO, "file.json")), (file, name) => {
    delete file[name];
    file["context,headers"] = {};
  });
  for (const text of ["[]", "null", '"0x1"', "7", "{}", '{"version":"0x1"}']) {
    assert.equal(refusal(text), "schema.fields", text);
  }
});

test("the version is 0x1", () => {
  gives("schema.version", ["0x2", "0x01", "1", "", 1, null, ["0x1"]], (file, v) => {
    file.version = v;
  });
});

test("integers are lowercase hex without a leading zero, and fit their type", () => {
  const places: [string, number, (file: Loose, value: Loose) => void][] = [
    ["schema.transaction", 32, (f, v) => (f.transaction.version = v)],
    ["schema.transaction", 64, (f, v) => (f.transaction.inputs[1].since = v)],
    ["schema.transaction", 64, (f, v) => (f.transaction.outputs[0].capacity = v)],
    ["schema.transaction", 32, (f, v) => (f.transaction.inputs[0].previous_output.index = v)],
    ["schema.transaction", 32, (f, v) => (f.transaction.cell_deps[0].out_point.index = v)],
    ["schema.context", 32, (f, v) => (first(f.context).version = v)],
    ["schema.context", 64, (f, v) => (first(f.context).outputs[0].capacity = v)],
    ["schema.inclusion-proofs", 32, (f, v) => (first(f.inclusion_proofs).proof.indices[0] = v)],
    ...["compact_target", "version"].map(
      (name): [string, number, (file: Loose, value: Loose) => void] => [
        "schema.headers", 32, (f, v) => (first(f.headers)[name] = v),
      ]),
    ...["epoch", "number", "timestamp"].map(
      (name): [string, number, (file: Loose, value: Loose) => void] => [
        "schema.headers", 64, (f, v) => (first(f.headers)[name] = v),
      ]),
    ["schema.headers", 128, (f, v) => (first(f.headers).nonce = v)],
  ];
  assert.equal(places.length, 14);
  for (const [check, bits, set] of places) {
    const digits = bits / 4;
    gives(null, ["0x0", "0x1", "0xa0", `0x${"f".repeat(digits)}`], set);
    gives(
      check,
      [
        "0x", "0x00", "0x01", "0xA", "0xg", "0x-1", "0x 1", " 0x1", "0x1 ", "0x1\n", "0X1", "1", "", "0x1.0",
        `0x1${"0".repeat(digits)}`, `0x${"f".repeat(5000)}`,
        0, 1, null, true, [], {}, ["0x1"],
      ],
      set,
    );
  }
});

test("bytes are lowercase hex, two digits each, of the right number", () => {
  const wrong = [
    "", "0", "0x0", "0xABCD", "0xgg", "0x 0", "0x0\n", "0X00", "00",
    0, null, false, [], {}, ["0x"], ["0x", "0x"],
  ];
  const free: [string, (file: Loose, value: Loose) => void][] = [
    ["schema.transaction", (f, v) => (f.transaction.outputs_data[0] = v)],
    ["schema.transaction", (f, v) => (f.transaction.witnesses[1] = v)],
    ["schema.transaction", (f, v) => (f.transaction.outputs[0].lock.args = v)],
    ["schema.context", (f, v) => (first(f.context).outputs_data[0] = v)],
    ["schema.context", (f, v) => (first(f.context).outputs[0].type.args = v)],
  ];
  for (const [check, set] of free) {
    gives(null, ["0x", "0x00", "0xff00", `0x${"a0".repeat(300_000)}`], set);
    gives(check, wrong, set);
  }
  const sized: [string, number, (file: Loose, value: Loose) => void][] = [
    ["schema.transaction", 32, (f, v) => (f.transaction.header_deps[0] = v)],
    ["schema.transaction", 32, (f, v) => (f.transaction.outputs[0].lock.code_hash = v)],
    ["schema.transaction", 32, (f, v) => (f.transaction.inputs[0].previous_output.tx_hash = v)],
    ["schema.transaction", 32, (f, v) => (f.transaction.cell_deps[0].out_point.tx_hash = v)],
    ["schema.context", 32, (f, v) => rename(f.context, v)],
    ["schema.context", 32, (f, v) => (first(f.context).outputs[0].type.code_hash = v)],
    ["schema.headers", 32, (f, v) => rename(f.headers, v)],
    ...["dao", "extra_hash", "parent_hash", "proposals_hash", "transactions_root"].map(
      (name): [string, number, (file: Loose, value: Loose) => void] => [
        "schema.headers", 32, (f, v) => (first(f.headers)[name] = v),
      ]),
    ["schema.inclusion-proofs", 32, (f, v) => rename(f.inclusion_proofs, v)],
    ["schema.inclusion-proofs", 32, (f, v) => (first(f.inclusion_proofs).block_hash = v)],
    ["schema.inclusion-proofs", 32, (f, v) => (first(f.inclusion_proofs).witnesses_root = v)],
    ["schema.inclusion-proofs", 32, (f, v) => (first(f.inclusion_proofs).proof.lemmas[0] = v)],
    ["schema.multisig-configs", 20, (f, v) => rename(f.multisig_configs, v)],
    ["schema.multisig-configs", 20, (f, v) => (first(f.multisig_configs).public_key_hashes[2] = v)],
    ["schema.signatures", 32, (f, v) => rename(f.signatures, v)],
    ["schema.signatures", 20, (f, v) => rename(first(f.signatures), v)],
    ["schema.signatures", 65, (f, v) => (first(f.signatures)[Object.keys(first(f.signatures))[0] as string] = v)],
  ];
  assert.equal(sized.length, 21);
  for (const [check, size, set] of sized) {
    const digits = 2 * size;
    gives(null, [`0x${"0f".repeat(size)}`], set);
    gives(
      check,
      [
        ...wrong,
        "0x",
        `0x${"0".repeat(digits - 1)}`, `0x${"0".repeat(digits + 1)}`,
        `0x${"0".repeat(digits - 2)}`, `0x${"0".repeat(digits + 2)}`,
        `0x${"0F".repeat(size)}`, `0x${"0".repeat(digits - 1)}g`, `0x${"0".repeat(digits - 1)} `,
        `${"0".repeat(digits + 2)}`,
      ],
      set,
    );
  }
});

test("names and lists take exactly what the CKB RPC takes", () => {
  const others = ["", "Type", "data3", "dep-group", "__proto__", null, 0, [], {}, ["type"], ["code"]];
  gives(null, ["data", "type", "data1", "data2"], (f, v) => (f.transaction.outputs[0].lock.hash_type = v));
  gives("schema.transaction", others, (f, v) => (f.transaction.outputs[0].lock.hash_type = v));
  gives("schema.context", others, (f, v) => (first(f.context).outputs[0].lock.hash_type = v));
  gives(null, ["code", "dep_group"], (f, v) => (f.transaction.cell_deps[0].dep_type = v));
  gives("schema.transaction", others, (f, v) => (f.transaction.cell_deps[0].dep_type = v));
  for (const name of ["cell_deps", "header_deps", "inputs", "outputs", "outputs_data"]) {
    gives(null, [[]], (f, v) => (f.transaction[name] = f.transaction[name].concat(v)));
    gives("schema.transaction", [null, {}, "0x", [null], [[]], [{}]], (f, v) => (f.transaction[name] = v));
    gives("schema.context", [null, {}, "0x", [null], [[]], [{}]], (f, v) => (first(f.context)[name] = v));
  }
});

test("every object has exactly its fields", () => {
  const objects: [string, (file: Loose) => Loose][] = [
    ["schema.transaction", (f) => f.transaction],
    ["schema.transaction", (f) => f.transaction.inputs[0]],
    ["schema.transaction", (f) => f.transaction.inputs[0].previous_output],
    ["schema.transaction", (f) => f.transaction.outputs[0]],
    ["schema.transaction", (f) => f.transaction.outputs[0].lock],
    ["schema.transaction", (f) => f.transaction.cell_deps[0]],
    ["schema.context", (f) => first(f.context)],
    ["schema.context", (f) => first(f.context).outputs[0].type],
    ["schema.headers", (f) => first(f.headers)],
    ["schema.inclusion-proofs", (f) => first(f.inclusion_proofs)],
    ["schema.inclusion-proofs", (f) => first(f.inclusion_proofs).proof],
    ["schema.multisig-configs", (f) => first(f.multisig_configs)],
  ];
  for (const [check, find] of objects) {
    const names = Object.keys(find(valueOf(DAO, "merged.json")));
    gives(check, names, (file, name) => {
      delete find(file)[name];
    });
    gives(check, names, (file, name) => rename(find(file), `${name}s`));
    gives(check, ["hash", "", "__proto__", "label"], (file, name) =>
      Object.defineProperty(find(file), name, { value: HASH, enumerable: true }),
    );
  }
  // An absent type script is null, never left out.
  gives(null, [null], (f, v) => (f.transaction.outputs[0].type = v));
});

test("a config's R and M are integers from 0 to 255", () => {
  for (const name of ["require_first_n", "threshold"]) {
    const set = (f: Loose, v: Loose) => (first(f.multisig_configs)[name] = v);
    gives(null, [0, 1, 255], set);
    gives("schema.multisig-configs", [-1, 256, 9007199254740991, "0x2", "2", null, true, [2], {}], set);
  }
  gives(null, [[], Array(300).fill(`0x${"11".repeat(20)}`)], (f, v) => (first(f.multisig_configs).public_key_hashes = v));
});

test("signatures are maps that aren't empty, of 20-byte signers and 65-byte signatures", () => {
  gives("schema.signatures", [{}, [], null, "0x"], (f, v) => (f.signatures[HASH] = v));
  gives(null, [{}], (f, v) => (f.signatures = v));
  gives("schema.signatures", [[], null], (f, v) => (f.signatures = v));
  // A signer and a signature of the quantum-resistant lock (section 2.7), under any group.
  const signer = `0x62${"11".repeat(32)}`;
  gives("schema.signatures", [7856, 65], (f, size) => (f.signatures[HASH] = { [signer]: `0x${"00".repeat(size)}` }));
});

test("the checks run in the specification's order", () => {
  const faults: [string, (file: Loose) => void][] = [
    ["schema.version", (f) => (f.version = "0x2")],
    ["schema.transaction", (f) => (f.transaction.version = 0)],
    ["schema.context", (f) => (f.context.x = 0)],
    ["schema.headers", (f) => (f.headers.x = 0)],
    ["schema.inclusion-proofs", (f) => (f.inclusion_proofs.x = 0)],
    ["schema.multisig-configs", (f) => (f.multisig_configs.x = 0)],
    ["schema.signatures", (f) => (f.signatures.x = 0)],
  ];
  const file = valueOf(DAO, "merged.json");
  for (const [check, damage] of faults.reverse()) {
    damage(file);
    assert.equal(refusal(textFrom(file)), check);
  }
  file.extra = 0;
  assert.equal(refusal(textFrom(file)), "schema.fields");
  assert.equal(refusal(`${textFrom(file)}\n`), "canonical.form");
  assert.equal(refusal(`${textFrom(file)}x`), "canonical.json");
});

test("nothing that was read can be changed", () => {
  const sheet = readSheet(textOf(fileOf(vector(DAO), "merged.json")));
  const reach = (value: unknown): void => {
    if (typeof value !== "object" || value === null) return;
    if (value instanceof Map) {
      for (const each of value.values()) reach(each);
    } else {
      assert.ok(Object.isFrozen(value));
      Object.values(value).forEach(reach);
    }
  };
  reach(sheet);
});
