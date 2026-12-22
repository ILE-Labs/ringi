import assert from "node:assert/strict";
import { test } from "node:test";

import { bech32m } from "@scure/base";

import { decodeAddress, encodeAddress } from "../src/engine/address.ts";
import {
  blake160,
  ckbHash,
  headerHash,
  scriptHash,
  transactionHash,
} from "../src/engine/hash.ts";
import { textOf } from "../src/engine/json.ts";
import {
  decodeWitnessArgs,
  encodeWitnessArgs,
  sizeOf,
  toBytes,
  toHex,
  uint,
} from "../src/engine/molecule.ts";
import { readSheet, type Hex, type Script } from "../src/engine/sheet.ts";
import { INDEX, fileOf, valueOf } from "./vectors.ts";

const NONE = new Uint8Array();

// RFC 0021, "Examples and Demo Code":
// https://github.com/nervosnetwork/rfcs/blob/0c945451c24194f4d34d81195c0159df0a67581a/rfcs/0021-ckb-address-format/0021-ckb-address-format.md
const RFC_SCRIPT: Script = {
  code_hash:
    "0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8",
  hash_type: "type",
  args: "0xb39bbc0b3673c7d36450bc14cfcdad2d559c6c64",
};
const RFC_ADDRESS =
  "ckb1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqdnnw7qkdnnclfkg59uzn8umtfd2kwxceqxwquc4";
const DEPRECATED = [
  "ckb1qyqt8xaupvm8837nv3gtc9x0ekkj64vud3jqfwyw5v",
  "ckb1qyq5lv479ewscx3ms620sv34pgeuz6zagaaqklhtgg",
  "ckb1qjda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xw3vumhs9nvu786dj9p0q5elx66t24n3kxgj53qks",
];

const sheets = INDEX.filter(
  ({ id, kind }) => kind !== "mainnet" && !id.startsWith("slh-dsa-"),
).flatMap((entry) =>
  Object.keys(entry.files)
    .filter((name) => /^(attack|file|merged)\.json$/.test(name))
    .filter(() => entry.id !== "display-field")
    .map((name) => ({ entry, sheet: readSheet(textOf(fileOf(entry, name))) })),
);

test("every transaction and header in the vectors hashes to its key", () => {
  let transactions = 0;
  let headers = 0;
  for (const { entry, sheet } of sheets) {
    for (const [hash, tx] of sheet.context) {
      // One attack changes an earlier transaction, which is what this hash is there to find.
      const same = entry.id !== "falsified-input-cell";
      assert.equal(transactionHash(tx) === hash, same, entry.id);
      transactions += 1;
    }
    for (const [hash, header] of sheet.headers) {
      assert.equal(headerHash(header), hash);
      headers += 1;
    }
  }
  assert.deepEqual([transactions, headers], [72, 28]);
});

test("hashes and addresses are those the vectors expect", () => {
  let cells = 0;
  for (const entry of INDEX) {
    const expected = valueOf(entry.id, "expected.json");
    if (expected.shown === undefined) continue;
    const name = entry.kind === "case" ? "merged.json" : "attack.json";
    const { transaction, context } = valueOf(entry.id, name);
    if (entry.kind === "case") {
      assert.equal(transactionHash(transaction), expected.transaction_hash);
    }
    for (const group of expected.shown.groups) {
      const { previous_output } = transaction.inputs[group.inputs[0]];
      const { outputs } = context[previous_output.tx_hash];
      const { lock } = outputs[Number(previous_output.index)];
      assert.equal(scriptHash(lock), group.lock_hash);
    }
    for (const [i, cell] of expected.shown.outputs.entries()) {
      const data = toBytes(transaction.outputs_data[i]);
      assert.equal(ckbHash(data), cell.data_hash);
      assert.equal(data.length, cell.data_bytes);
      for (const [network, address] of Object.entries(cell.lock.addresses)) {
        const script = cell.lock.script;
        assert.equal(encodeAddress(script, network as "mainnet"), address);
        const decoded = decodeAddress(address as string);
        assert.deepEqual(decoded, { network, script });
        cells += 1;
      }
    }
  }
  assert.equal(cells, 116);
});

test("ckbhash and blake160", () => {
  // The hash of nothing, as CKB's own code has it (BLAKE2B_256 of an empty input, "BLANK_HASH").
  assert.equal(
    ckbHash(),
    "0x44f4c69744d5f8c55d642062949dcae49bc4e7ef43d388c5a12f42b5633d163e",
  );
  const [a, b] = [Uint8Array.of(1, 2), Uint8Array.of(3)];
  assert.equal(ckbHash(a, b), ckbHash(Uint8Array.of(1, 2, 3)));
  assert.equal(blake160(a), ckbHash(a).slice(0, 42));
});

test("integers are little-endian and must fit", () => {
  assert.deepEqual(uint("0x1", 4), Uint8Array.of(1, 0, 0, 0));
  assert.deepEqual(uint(0x01020304, 4), Uint8Array.of(4, 3, 2, 1));
  assert.deepEqual(uint("0xffffffffffffffff", 8), new Uint8Array(8).fill(255));
  assert.deepEqual(
    uint("0x20000000000001", 8), // 2^53 + 1, which no double holds
    Uint8Array.of(1, 0, 0, 0, 0, 0, 0x20, 0),
  );
  for (const [value, size] of [["0x100000000", 4], ["0x1000000000", 4], ["0x100", 1], [256, 1]] as const) {
    assert.throws(() => uint(value, size), /doesn't fit/, `${value}`);
  }
});

test("the address of RFC 0021", () => {
  assert.equal(encodeAddress(RFC_SCRIPT, "mainnet"), RFC_ADDRESS);
  assert.deepEqual(decodeAddress(RFC_ADDRESS), {
    network: "mainnet",
    script: RFC_SCRIPT,
  });
  const testnet = encodeAddress(RFC_SCRIPT, "testnet");
  assert.ok(testnet.startsWith("ckt1"));
  assert.equal(decodeAddress(testnet)?.network, "testnet");
});

test("scripts of any size and hash type go to an address and back", () => {
  for (const hash_type of ["data", "type", "data1", "data2"] as const) {
    for (const size of [0, 1, 20, 28, 32, 53, 1000]) {
      const args: Hex = `0x${"5a".repeat(size)}`;
      const script: Script = { ...RFC_SCRIPT, hash_type, args };
      const address = encodeAddress(script, "testnet");
      assert.deepEqual(decodeAddress(address), { network: "testnet", script });
    }
  }
});

test("an address with any one character changed, left out or doubled is refused", () => {
  const letters = "qpzry9x8gf2tvdw0s3jn54khce6mua7l1bioA ";
  for (let i = 0; i < RFC_ADDRESS.length; i++) {
    const [before, after] = [RFC_ADDRESS.slice(0, i), RFC_ADDRESS.slice(i + 1)];
    for (const letter of letters) {
      if (letter === RFC_ADDRESS[i]) continue;
      const changed = before + letter + after;
      assert.equal(decodeAddress(changed), null, changed);
    }
    assert.equal(decodeAddress(before + after), null);
    assert.equal(decodeAddress(before + RFC_ADDRESS[i] + RFC_ADDRESS.slice(i)), null);
  }
});

test("only a full-format CKB address is one", () => {
  const words = (...bytes: number[]) => bech32m.toWords(Uint8Array.from(bytes));
  const payload = [0, ...toBytes(RFC_SCRIPT.code_hash), 1, 7, 7];
  const encode = (prefix: string, bytes: number[]) =>
    bech32m.encode(prefix, words(...bytes), false);
  assert.notEqual(decodeAddress(encode("ckb", payload)), null);
  for (const [why, address] of Object.entries({
    "another chain": encode("bc", payload),
    "another version": encode("ckb", [1, ...payload.slice(1)]),
    "an unknown hash type": encode("ckb", payload.with(33, 3)),
    "no hash type": encode("ckb", payload.slice(0, 33)),
    "nothing in it": encode("ckb", []),
    "bits left over": bech32m.encode("ckb", [...words(...payload), 1], false),
    uppercase: RFC_ADDRESS.toUpperCase(),
    "with a space": ` ${RFC_ADDRESS}`,
    empty: "",
  })) {
    assert.equal(decodeAddress(address), null, why);
  }
  for (const address of DEPRECATED) assert.equal(decodeAddress(address), null);
});

test("a WitnessArgs is read back as it was written", () => {
  const some = [null, NONE, Uint8Array.of(1), new Uint8Array(300).fill(2)];
  for (const lock of some) {
    for (const input_type of some) {
      for (const output_type of some) {
        const args = { lock, input_type, output_type };
        assert.deepEqual(decodeWitnessArgs(encodeWitnessArgs(args)), args);
      }
    }
  }
});

test("bytes that aren't exactly one WitnessArgs aren't read as one", () => {
  const good = encodeWitnessArgs({
    lock: null,
    input_type: Uint8Array.of(9, 9),
    output_type: null,
  });
  assert.equal(toHex(good), "0x160000001000000010000000160000000200000009" + "09");
  assert.notEqual(decodeWitnessArgs(good), null);
  const changed = (at: number, value: number) => good.with(at, value);
  const table = (...numbers: number[]) =>
    Uint8Array.of(...numbers.flatMap((number) => [number, 0, 0, 0]));
  for (const [why, bytes] of Object.entries({
    empty: NONE,
    "cut short": good.subarray(0, 15),
    "one byte less": good.subarray(0, -1),
    "one byte more": Uint8Array.of(...good, 0),
    "another size": changed(0, 23),
    "a first offset for two fields": changed(4, 12),
    "a first offset for four fields": changed(4, 20),
    "an offset past the next": changed(8, 23),
    "an offset past the end": changed(12, 255),
    "offsets out of order": changed(12, 15),
    "a part longer than its place": changed(16, 3),
    "a part shorter than its place": changed(16, 1),
    "a part too short for its length": Uint8Array.of(
      18, 0, 0, 0, 16, 0, 0, 0, 16, 0, 0, 0, 18, 0, 0, 0, 0, 0,
    ),
    "four fields, all absent": table(20, 20, 20, 20, 20),
    "four fields, the third there": table(24, 20, 20, 20, 24, 0),
    "four fields, the last there": table(24, 20, 20, 20, 20, 0),
    "two fields": table(16, 12, 12, 0),
    "a table of nothing": Uint8Array.of(4, 0, 0, 0),
  })) {
    assert.equal(decodeWitnessArgs(bytes), null, why);
  }
  // The same bytes at an offset in a larger buffer are read the same way.
  const larger = Uint8Array.of(7, 7, 7, ...good, 7);
  const inside = larger.subarray(3, 3 + good.length);
  assert.deepEqual(decodeWitnessArgs(inside), decodeWitnessArgs(good));
  assert.equal(sizeOf("0x0102"), 2);
});
