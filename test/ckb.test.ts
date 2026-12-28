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
  Writer,
  decodeWitnessArgs,
  encodeWitnessArgs,
  sizeOf,
  toBytes,
  toHex,
} from "../src/engine/molecule.ts";
import {
  readSheet,
  type Hex,
  type RawTransaction,
  type Script,
} from "../src/engine/sheet.ts";
import { INDEX, fileOf, valueOf } from "./vectors.ts";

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

/** Two of the attacks have a form that no file may have. */
const UNREADABLE = ["display-field", "slh-dsa-wrong-signature-size"];
const sheets = INDEX.filter(({ kind }) => kind !== "mainnet").flatMap((entry) =>
  Object.keys(entry.files)
    .filter((name) => /^(attack|file|merged)\.json$/.test(name))
    .filter(() => !UNREADABLE.includes(entry.id))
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
  assert.deepEqual([transactions, headers], [92, 28]);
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
      const data = transaction.outputs_data[i];
      assert.equal(ckbHash((to) => to.bytes(data)), cell.data_hash);
      assert.equal(sizeOf(data), cell.data_bytes);
      for (const [network, address] of Object.entries(cell.lock.addresses)) {
        const script = cell.lock.script;
        assert.equal(encodeAddress(script, network as "mainnet"), address);
        const decoded = decodeAddress(address as string);
        assert.deepEqual(decoded, { network, script });
        cells += 1;
      }
    }
  }
  assert.equal(cells, 130);
});

test("ckbhash and blake160", () => {
  // The hash of nothing, as CKB's own code has it (BLAKE2B_256 of an empty input, "BLANK_HASH").
  assert.equal(
    ckbHash(() => {}),
    "0x44f4c69744d5f8c55d642062949dcae49bc4e7ef43d388c5a12f42b5633d163e",
  );
  const whole = ckbHash((to) => to.bytes("0x010203"));
  const parts = ckbHash((to) => {
    to.bytes("0x0102");
    to.count(3, 1);
  });
  assert.equal(parts, whole);
  assert.equal(blake160((to) => to.bytes("0x010203")), whole.slice(0, 42));
});

const written = (write: (to: Writer) => void): Hex => {
  const to = new Writer();
  write(to);
  return toHex(to.written);
};

test("integers are little-endian and must fit", () => {
  for (const [value, size, bytes] of [
    ["0x0", 4, "0x00000000"],
    ["0x1", 4, "0x01000000"],
    ["0xabc", 4, "0xbc0a0000"],
    ["0xffffffff", 4, "0xffffffff"],
    ["0x20000000000001", 8, "0x0100000000002000"], // 2^53 + 1, which no double holds
    ["0x123456789abcdef0", 8, "0xf0debc9a78563412"],
    ["0x1", 16, `0x01${"00".repeat(15)}`],
  ] as const) {
    assert.equal(written((to) => to.integer(value, size)), bytes);
  }
  for (const [value, size] of [["0x100000000", 4], ["0x1000000000", 4], ["0x100", 1]] as const) {
    assert.throws(() => written((to) => to.integer(value, size)), RangeError);
  }
  assert.equal(written((to) => to.count(0x01020304, 4)), "0x04030201");
  assert.equal(written((to) => to.count(0x01020304, 8)), "0x0403020100000000");
  assert.equal(written((to) => to.count(0x90000000, 4)), "0x00000090");
});

test("a transaction with as many items as a file can hold is hashed", () => {
  const none = { cell_deps: [], header_deps: [], inputs: [], outputs: [] };
  const outputs_data = Array<Hex>(800_000).fill("0x");
  const tx: RawTransaction = { version: "0x0", ...none, outputs_data };
  assert.match(transactionHash(tx), /^0x[0-9a-f]{64}$/);
  assert.notEqual(
    transactionHash(tx),
    transactionHash({ ...tx, outputs_data: outputs_data.slice(1) }),
  );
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
  const some: (Hex | null)[] = [null, "0x", "0x01", `0x${"02".repeat(300)}`];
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
  const input_type = "0x0909";
  const good = encodeWitnessArgs({ lock: null, input_type, output_type: null });
  assert.equal(good, "0x16000000100000001000000016000000020000000909");
  const bytes = toBytes(good);
  const changed = (at: number, value: number) => bytes.with(at, value);
  const table = (...numbers: number[]) =>
    Uint8Array.of(...numbers.flatMap((number) => [number, 0, 0, 0]));
  for (const [why, wrong] of Object.entries({
    empty: table(),
    "cut short": bytes.subarray(0, 15),
    "one byte less": bytes.subarray(0, -1),
    "one byte more": Uint8Array.of(...bytes, 0),
    "another size": changed(0, 23),
    "a first offset for two fields": changed(4, 12),
    "a first offset for four fields": changed(4, 20),
    "an offset past the next": changed(8, 23),
    "an offset past the end": changed(12, 255),
    "an offset past the end, and no room for a length": table(16, 16, 16, 99),
    "offsets out of order": changed(12, 15),
    "a part longer than its place": changed(16, 3),
    "a part shorter than its place": changed(16, 1),
    "a part too short for its length": Uint8Array.of(
      ...table(18, 16, 16, 18),
      ...[0, 0],
    ),
    "four fields, all absent": table(20, 20, 20, 20, 20),
    "four fields, the third there": table(24, 20, 20, 20, 24, 0),
    "four fields, the last there": table(24, 20, 20, 20, 20, 0),
    "two fields": table(16, 12, 12, 0),
    "no fields": table(4),
  })) {
    assert.equal(decodeWitnessArgs(toHex(wrong)), null, why);
  }
});

test("whatever is read as a WitnessArgs is written back as the same bytes", () => {
  // Every change of one byte, on a template that has all three parts.
  const bytes = toBytes(
    encodeWitnessArgs({ lock: "0x01", input_type: "0x", output_type: "0x02" }),
  );
  let read = 0;
  for (let at = 0; at < bytes.length; at++) {
    for (let value = 0; value < 256; value++) {
      const witness = toHex(bytes.with(at, value));
      const args = decodeWitnessArgs(witness);
      if (args === null) continue;
      assert.equal(encodeWitnessArgs(args), witness);
      read += 1;
    }
  }
  // The two content bytes can have any value; each other byte only its own.
  assert.equal(read, 2 * 256 + bytes.length - 2);
});
