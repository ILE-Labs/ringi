// What a signer is shown: `shown` in Sigsheet's vectors, and what each of its rules is there for.

import assert from "node:assert/strict";
import { test } from "node:test";

import { read, show } from "../src/engine/index.ts";
import { finishedSize } from "../src/engine/finish.ts";
import { check } from "../src/engine/reader.ts";
import { readSheet, type Hex } from "../src/engine/sheet.ts";
import { DAO_CODE_HASH, changed, repeat, singleKey, spentFrom } from "./build.ts";
import { compare } from "./damage/compare.ts";
import { shownFile } from "./shown/files.ts";
import { INDEX, chainOf, fileOf, valueOf, type Loose } from "./vectors.ts";

/** The view of a file that the engine must accept. */
function shownOf(file: Uint8Array, chain = {}): Loose {
  const result = read(file, chain);
  assert.equal(result.outcome, "accepted", JSON.stringify(result).slice(0, 200));
  return result.outcome === "accepted" ? show(result.payment) : null;
}

test("every vector is shown exactly as it expects", () => {
  let count = 0;
  for (const entry of INDEX) {
    if (entry.kind === "mainnet" || entry.id.startsWith("slh-dsa-")) continue;
    const expected = valueOf(entry.id, "expected.json");
    if (expected.outcome !== "accepted") continue;
    const name = entry.kind === "case" ? "merged.json" : "attack.json";
    const shown = shownOf(fileOf(entry, name), chainOf(entry));
    assert.deepEqual(shown, expected.shown, entry.id);
    count += 1;
  }
  assert.equal(count, 35);
});

test("random valid files are shown as Sigsheet's own reader shows them", (t) => {
  const counts = compare(new URL("./shown/answers.txt", import.meta.url), shownFile);
  t.diagnostic(`${counts.get("accepted")} files`);
  assert.deepEqual([...counts], [["accepted", 3000]]);
});

// The sample payment, after a change. Its input 0 is a single key's, input 1 a group's, which withdraws from the
// Nervos DAO, and input 2 has an unknown lock; each holds 1,000 CKB, and the withdrawal pays out 1,089.8 CKB. Output 0
// goes to another single key, output 1 to the group's lock, with some data; each takes 1,000 CKB.
const CKB = 100_000_000n;
const hex = (value: bigint): Hex => `0x${value.toString(16)}`;
const shownAfter = (change: (file: Loose) => void = () => {}): Loose =>
  shownOf(new TextEncoder().encode(changed(change)));
const warnings = (shown: Loose, id: string) => shown.warnings.filter((each: Loose) => each.id === id);

test("what goes back is only what the lock doesn't gain, in cells that hold nothing else", () => {
  const output = (change: (file: Loose) => void) => {
    const { label, capacity_gain } = shownAfter((file) => {
      file.transaction.outputs_data[1] = "0x";
      change(file);
    }).outputs[1];
    return [label, capacity_gain];
  };
  const back = ["back to the lock of input 1", null];
  assert.deepEqual(output(() => {}), back);
  assert.deepEqual(output((f) => (f.transaction.outputs_data[1] = "0x00")), ["payment", null]);
  assert.deepEqual(output((f) => (f.transaction.outputs[1].type = singleKey(9))), ["payment", null]);
  const takes = (capacity: bigint) => (f: Loose) => (f.transaction.outputs[1].capacity = hex(capacity));
  // As much as its withdrawal pays out, and one shannon more.
  assert.deepEqual(output(takes(108_980_000_000n)), back);
  assert.deepEqual(output(takes(108_980_000_001n)), ["payment", "1"]);
  // Without the proof only the capacity counts: a bound would let a payment pass as change.
  const unproved = (capacity: bigint) => (f: Loose) => {
    f.inclusion_proofs = {};
    takes(capacity)(f);
  };
  assert.deepEqual(output(unproved(1000n * CKB)), back);
  assert.deepEqual(output(unproved(1000n * CKB + 1n)), ["payment", "1"]);
  // What another output with the same lock takes counts too, even one with a type script.
  const twice = (f: Loose) => {
    f.transaction.outputs.push({ capacity: hex(90n * CKB), lock: f.transaction.outputs[1].lock, type: singleKey(9) });
    f.transaction.outputs_data.push("0x");
  };
  assert.deepEqual(output(twice), ["payment", "20000000"]);
  // Where every input has one lock, there's nobody it could take from.
  const alone = shownAfter((f) => {
    for (const input of [1, 2]) spentFrom(f, input).outputs[0].lock = singleKey(1);
    f.multisig_configs = {};
    f.transaction.witnesses[1] = "0x";
    f.transaction.outputs = [{ capacity: hex(9000n * CKB), lock: singleKey(1), type: null }];
    f.transaction.outputs_data = ["0x"];
  });
  assert.equal(alone.outputs[0].label, "back to the lock of input 0");
});

test("a fee is low below a shannon a byte, and high above 1 CKB", () => {
  // What's left for output 0 when output 1 takes 1,000 CKB.
  const ALL = 2089_80000000n;
  const withFee = (fee: bigint) => (file: Loose) => {
    // A size is known only without the unknown lock.
    spentFrom(file, 2).outputs[0].lock = singleKey(1);
    file.transaction.outputs[0].capacity = hex(ALL - fee);
  };
  const size = finishedSize(check(readSheet(changed(withFee(0n))), {}));
  assert.ok(size !== null && size > 500);
  const ids = (fee: bigint) => {
    const { fee: shown, warnings } = shownAfter(withFee(fee));
    assert.deepEqual([shown.kind, shown.shannons], ["exact", fee.toString()]);
    return warnings.map(({ id, needed }: Loose) => (needed ? [id, needed] : [id])).slice(1);
  };
  const low = [["low-fee", String(size)]];
  assert.deepEqual([ids(-1n), ids(0n), ids(BigInt(size) - 1n)], [low, low, low]);
  assert.deepEqual([ids(BigInt(size)), ids(CKB)], [[], []]);
  assert.deepEqual(ids(CKB + 1n), [["high-fee"]]);
  // With an unknown lock nobody knows the size, so nothing is said of a low fee.
  const unknown = shownAfter((f) => (f.transaction.outputs[0].capacity = hex(ALL)));
  assert.equal(unknown.fee.shannons, "0");
  assert.deepEqual([warnings(unknown, "low-fee"), warnings(unknown, "high-fee")], [[], []]);
  // Interest that no proof shows isn't counted: these 89.8 CKB would be a high fee.
  const unproved = shownAfter((f) => {
    f.inclusion_proofs = {};
    f.transaction.outputs[0].capacity = hex(2000n * CKB);
  });
  assert.deepEqual([unproved.fee.kind, unproved.fee.shannons], ["at most", "8980000000"]);
  assert.deepEqual(warnings(unproved, "high-fee"), []);
});

test("a withdrawal that the DAO's script would reject has no fee, and says why", () => {
  const reasons = {
    "no deposit header the DAO script can read": (f: Loose) => (f.transaction.witnesses[1] = "0x"),
    "the deposit header's number isn't the cell's": (f: Loose) =>
      (spentFrom(f, 1).outputs_data[0] = "0x6500000000000000"),
    "the withdrawing header isn't later": (f: Loose) =>
      (f.headers[f.transaction.header_deps[1]].epoch = "0x708000000000a"),
    "an amount the DAO script can't work out": (f: Loose) =>
      (spentFrom(f, 1).outputs[0].capacity = hex(102n * CKB - 1n)),
    "no header that could be the withdrawing one": (f: Loose) => {
      f.inclusion_proofs = {};
      delete f.headers[f.transaction.header_deps.pop()];
    },
  };
  for (const [reason, change] of Object.entries(reasons)) {
    const shown = shownAfter(change);
    assert.deepEqual(warnings(shown, "dao-rejected"), [{ id: "dao-rejected", input: 1, reason }]);
    assert.deepEqual([shown.fee.kind, shown.fee.shannons], ["none", null]);
    const [{ amount, exact, minimal_since }] = shown.fee.dao_inputs;
    assert.deepEqual([amount, exact, minimal_since], [null, false, null]);
    assert.deepEqual([warnings(shown, "low-fee"), warnings(shown, "high-fee")], [[], []]);
  }
  assert.deepEqual(warnings(shownAfter(), "dao-rejected"), []);
});

test("a type script that no output has leaves, and a token's amount with it", () => {
  const token = {
    code_hash: "0x25c29dc317811a6f6f3985a7a9ebc4838bd388d19d0feeecf0bcd60f6c0975bb",
    hash_type: "type",
    args: "0x07",
  };
  const spending = (change: (f: Loose) => void) =>
    shownAfter((f) => {
      spentFrom(f, 0).outputs[0].type = token;
      spentFrom(f, 0).outputs_data[0] = `0x2a01${"00".repeat(14)}ff`;
      change(f);
    });
  const [first, second] = warnings(spending(() => {}), "type-leaves");
  assert.deepEqual([first.input, first.token.kind, first.token.amount], [0, "xUDT", "298"]);
  assert.deepEqual([second.input, second.token], [1, null]);
  const kept = spending((f) => {
    f.transaction.outputs[0].type = token;
    f.transaction.outputs_data[0] = `0x2801${"00".repeat(14)}`;
  });
  assert.deepEqual(warnings(kept, "type-leaves").length, 1);
  assert.deepEqual(kept.tokens, [{ kind: "xUDT", type_hash: first.type_hash, in: "298", out: "296" }]);
  // Too little data for an amount: it's a token's cell, and how much is in it nobody can say.
  const short = spending((f) => (spentFrom(f, 0).outputs_data[0] = repeat("01", 15)));
  assert.deepEqual([short.inputs[0].token.amount, short.tokens], [null, []]);
});

test("a since is shown as what it waits for, and the group's lock may ask for one", () => {
  const since = (value: string) => shownAfter((f) => (f.transaction.inputs[1].since = value)).inputs[1].since;
  assert.equal(since("0x0"), null);
  for (const [value, ...shown] of [
    ["0x3e8", "block", false, "1000"],
    ["0x8000000000000001", "block", true, "1"],
    ["0x2003e80005000064", "epoch", false, "100 5/1000"],
    ["0xa000000000000002", "epoch", true, "2 0/0"],
    ["0x400000006553f100", "time", false, "1700000000"],
    ["0xc000000000000e10", "time", true, "3600"],
    ["0x2003e803e8000064", "invalid", false, null],
    ["0x6000000000000001", "invalid", false, null],
    ["0x8100000000000001", "invalid", true, null],
  ] as const) {
    const { unit, relative, value: written } = since(value);
    assert.deepEqual([unit, relative, written], shown, value);
  }
  assert.equal(warnings(shownAfter((f) => (f.transaction.inputs[0].since = "0x1")), "time-lock").length, 1);
});

test("a DAO deposit that stays, or a type script with other args, isn't a withdrawal", () => {
  const deposit = shownAfter((f) => {
    spentFrom(f, 1).outputs_data[0] = repeat("00", 8);
    f.inclusion_proofs = {};
  });
  assert.deepEqual([deposit.fee.kind, deposit.fee.dao_inputs], ["exact", []]);
  const other = shownAfter((f) => {
    spentFrom(f, 1).outputs[0].type = { code_hash: DAO_CODE_HASH, hash_type: "type", args: "0x00" };
    f.inclusion_proofs = {};
  });
  assert.deepEqual([other.fee.kind, other.fee.dao_inputs], ["exact", []]);
});

test("addresses are given for the payment's network, and for both when it's unknown", () => {
  const dep = (tx_hash: string) => ({ out_point: { tx_hash, index: "0x0" }, dep_type: "dep_group" });
  const mainnet = dep("0x71a7ba8fc96349fea0ed3a5c47992e3b4084b031a42264a018e0072e8172e46c");
  const testnet = dep("0xf8de3bb47d055cdf460d93a2a6e1b05f7432f9777c8c474abf4eec1d4aee5d37");
  const shown = (...deps: Loose[]) => {
    const view = shownAfter((f) => (f.transaction.cell_deps = deps));
    const { addresses } = view.outputs[0].lock;
    for (const [name, address] of Object.entries<string>(addresses)) {
      assert.ok(address.startsWith(name === "mainnet" ? "ckb1" : "ckt1"));
    }
    return [view.network, Object.keys(addresses), warnings(view, "network-conflict").length];
  };
  assert.deepEqual(shown(mainnet), ["mainnet", ["mainnet"], 0]);
  assert.deepEqual(shown(testnet), ["testnet", ["testnet"], 0]);
  assert.deepEqual(shown(), ["unknown", ["mainnet", "testnet"], 0]);
  assert.deepEqual(shown(mainnet, testnet), ["unknown", ["mainnet", "testnet"], 1]);
});
