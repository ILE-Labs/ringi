import assert from "node:assert/strict";
import { test } from "node:test";

import { feeOf, type Fee } from "../src/engine/fee.ts";
import { textOf } from "../src/engine/json.ts";
import { encodeWitnessArgs, toHex } from "../src/engine/molecule.ts";
import { check } from "../src/engine/reader.ts";
import { readSheet, type Hex } from "../src/engine/sheet.ts";
import { repeat, sample, seal, spentFrom } from "./build.ts";
import {
  INDEX,
  chainOf,
  fileOf,
  textFrom,
  valueOf,
  type Loose,
} from "./vectors.ts";

const feeIn = (file: Uint8Array | string, chain = {}): Fee =>
  feeOf(
    check(readSheet(typeof file === "string" ? file : textOf(file)), chain),
  );

/** The sample payment's fee after a change. Only its input 1 withdraws from the DAO. */
function feeAfter(change: (file: Loose) => void = () => {}) {
  const file = sample();
  change(file);
  const { kind, shannons, withdrawals } = feeIn(textFrom(seal(file)));
  return { kind, shannons, withdrawal: withdrawals[0] };
}

test("the vectors' fees are those they expect", () => {
  const kinds: Record<string, number> = {};
  for (const entry of INDEX) {
    if (entry.kind === "mainnet" || entry.id.startsWith("slh-dsa-")) continue;
    const expected = valueOf(entry.id, "expected.json");
    if (expected.outcome !== "accepted") continue;
    const name = entry.kind === "case" ? "merged.json" : "attack.json";
    const fee = feeIn(fileOf(entry, name), chainOf(entry));
    const wanted = expected.shown.fee;
    assert.equal(fee.kind, wanted.kind);
    assert.equal(fee.shannons?.toString() ?? null, wanted.shannons, entry.id);
    assert.deepEqual(
      fee.withdrawals.map((each) => ({
        input: each.input,
        amount: each.amount?.toString() ?? null,
        deposit_header: each.depositHeader,
        withdraw_header: each.withdrawHeader,
        exact: each.withdrawHeader !== null,
        minimal_since:
          each.minimalSince === null
            ? null
            : `0x${each.minimalSince.toString(16)}`,
      })),
      wanted.dao_inputs,
    );
    const kind = fee.withdrawals.length > 0 ? `${fee.kind}, DAO` : fee.kind;
    kinds[kind] = (kinds[kind] ?? 0) + 1;
  }
  assert.deepEqual(kinds, { exact: 29, "exact, DAO": 2, "at most, DAO": 1 });
});

// The sample's DAO cell holds 1,000 CKB and occupies 102 bytes: 8 for the capacity, 53 for the lock, 33 for the type
// and 8 for the data. The rate rises by a tenth, so it pays out 102 + 898 * 1.1 = 1,089.8 CKB. Its two other inputs hold
// 1,000 CKB each, and its two outputs too.
const CKB = 100_000_000n;
const PAID = 108_980_000_000n;

test("a proved withdrawal counts at exactly what it pays out", () => {
  const { kind, shannons, withdrawal } = feeAfter();
  assert.equal(kind, "exact");
  assert.equal(withdrawal?.amount, PAID);
  assert.equal(shannons, 3000n * CKB - 1000n * CKB + PAID - 2000n * CKB);
});

test("a deposit that's only moved counts at its capacity", () => {
  const { kind, shannons, withdrawal } = feeAfter((f) => {
    spentFrom(f, 1).outputs_data[0] = repeat("00", 8);
    f.inclusion_proofs = {};
  });
  assert.deepEqual([kind, shannons, withdrawal], ["exact", 1000n * CKB, undefined]);
});

test("without its proof a withdrawal counts at the most any other header allows", () => {
  const { kind, withdrawal } = feeAfter((f) => (f.inclusion_proofs = {}));
  assert.equal(kind, "at most");
  assert.equal(withdrawal?.amount, PAID);
  assert.deepEqual([withdrawal?.withdrawHeader, withdrawal?.minimalSince], [null, null]);

  const [deposit, withdraw] = Object.values<Loose>(sample().headers).toSorted(
    (a, b) => Number(a.number) - Number(b.number),
  );
  const withRates = (depositRate: Hex, ...rates: Hex[]) =>
    feeAfter((f) => {
      f.inclusion_proofs = {};
      const blocks = [{ ...deposit, dao: rateOf(depositRate) }];
      rates.forEach((rate, i) =>
        blocks.push({ ...withdraw, dao: rateOf(rate), nonce: `0x${(i + 2).toString(16)}` }),
      );
      const names = blocks.map((_, i) => repeat(`b${i + 1}`, 32));
      f.headers = Object.fromEntries(blocks.map((block, i) => [names[i], block]));
      f.transaction.header_deps = names;
    });
  // Rates of 1.0, then 1.1, 1.3 and 1.2 millions: the highest counts, wherever it is among them.
  const orders = [["c8d0", "d6d1", "4f12"], ["d6d1", "c8d0", "4f12"], ["c8d0", "4f12", "d6d1"]];
  const RATE: Record<string, Hex> = { c8d0: "0x10c8e0", d6d1: "0x13d620", "4f12": "0x124f80" };
  for (const order of orders) {
    const got = withRates("0xf4240", ...order.map((name) => RATE[name] as Hex));
    assert.equal(got.withdrawal?.amount, 102n * CKB + (898n * CKB * 13n) / 10n);
  }
  // The deposit's own header never counts, though its rate be the highest.
  const high = withRates("0x13d620", "0xf4240");
  assert.equal(high.withdrawal?.amount, 102n * CKB + (898n * CKB * 1_000_000n) / 1_300_000n);
  assert.equal(high.kind, "at most");
  // With no other header there's none that could be the withdrawing one.
  assert.deepEqual(withRates("0xf4240").kind, "none");
});

/** A header's dao field with this accumulated rate. */
function rateOf(rate: Hex): Hex {
  const bytes = new Uint8Array(32);
  new DataView(bytes.buffer).setBigUint64(8, BigInt(rate), true);
  return toHex(bytes);
}

test("a withdrawal whose deposit header can't be read has no fee", () => {
  const withWitness = (witness: Hex) =>
    feeAfter((f) => (f.transaction.witnesses[1] = witness));
  const index = (input_type: Hex) =>
    withWitness(encodeWitnessArgs({ lock: null, input_type, output_type: null }));
  // Only the first byte counts, as in the DAO's script.
  assert.equal(index("0x00ffffffffffffff").kind, "exact");
  for (const [why, got] of Object.entries({
    "no witness content": withWitness("0x"),
    "seven bytes": index(repeat("00", 7)),
    "nine bytes": index(repeat("00", 9)),
    "no such header dep": index("0x0200000000000000"),
    "the wrong header": index("0x0100000000000000"),
    "in the output type": withWitness(
      encodeWitnessArgs({ lock: null, input_type: null, output_type: repeat("00", 8) }),
    ),
  })) {
    assert.deepEqual([got.kind, got.shannons, got.withdrawal?.amount], ["none", null, null], why);
  }
  const another = feeAfter((f) => (spentFrom(f, 1).outputs_data[0] = "0x6500000000000000"));
  assert.equal(another.kind, "none", "another deposit block than the header's");
});

test("a withdrawing input beyond the witnesses has no fee", () => {
  const { kind } = feeAfter((f) => {
    // The DAO cell goes to an unknown lock, so the reader asks for no template.
    spentFrom(f, 1).outputs[0].lock = spentFrom(f, 2).outputs[0].lock;
    f.multisig_configs = {};
    f.transaction.witnesses.length = 1;
  });
  assert.equal(kind, "none");
});

const epoch = (number: bigint, index: bigint, length: bigint): Hex =>
  `0x${((length << 40n) | (index << 24n) | number).toString(16)}`;
const setEpochs = (f: Loose, deposit: Hex, withdraw: Hex) => {
  const [from, to] = f.transaction.header_deps;
  f.headers[from].epoch = deposit;
  f.headers[to].epoch = withdraw;
};

test("the earliest since is whole periods of 180 epochs after the deposit", () => {
  const since = (deposit: Hex, withdraw: Hex) => {
    const got = feeAfter((f) => setEpochs(f, deposit, withdraw));
    const value = got.withdrawal?.minimalSince ?? null;
    if (value === null) assert.equal(got.kind, "none");
    return value === null ? null : `0x${value.toString(16)}`;
  };
  const after = (epochs: bigint) =>
    `0x${((0x20n << 56n) | BigInt(epoch(100n + epochs, 5n, 1000n))).toString(16)}`;
  const from = epoch(100n, 5n, 1000n);
  // A block later in the same epoch, even in an epoch of another length; then around whole periods.
  assert.equal(since(from, epoch(100n, 6n, 1000n)), after(180n));
  assert.equal(since(from, epoch(101n, 0n, 1000n)), after(180n));
  assert.equal(since(from, epoch(280n, 5n, 1000n)), after(180n));
  assert.equal(since(from, epoch(280n, 1n, 200n)), after(180n));
  assert.equal(since(from, epoch(280n, 6n, 1000n)), after(360n));
  assert.equal(since(from, epoch(281n, 4n, 1000n)), after(360n));
  assert.equal(since(from, epoch(460n, 5n, 1000n)), after(360n));
  // Not later, or not an epoch that a block can be in.
  assert.equal(since(from, from), null);
  assert.equal(since(from, epoch(100n, 4n, 1000n)), null);
  assert.equal(since(from, epoch(99n, 999n, 1000n)), null);
  assert.equal(since(from, epoch(200n, 1000n, 1000n)), null);
  assert.equal(since(from, epoch(200n, 0n, 0n)), null);
  assert.equal(since(epoch(100n, 0n, 0n), epoch(200n, 0n, 1000n)), null);
});

test("numbers that the DAO's script would stop at give no fee", () => {
  const { kind: small } = feeAfter((f) => {
    spentFrom(f, 1).outputs[0].capacity = `0x${(102n * CKB - 1n).toString(16)}`;
  });
  assert.equal(small, "none", "a cell with less than it occupies");
  const exact = feeAfter((f) => {
    spentFrom(f, 1).outputs[0].capacity = `0x${(102n * CKB).toString(16)}`;
  });
  assert.equal(exact.withdrawal?.amount, 102n * CKB);
  const withRates = (from: Hex, to: Hex) =>
    feeAfter((f) => {
      const [deposit, withdraw] = f.transaction.header_deps;
      f.headers[deposit].dao = rateOf(from);
      f.headers[withdraw].dao = rateOf(to);
    }).kind;
  assert.equal(withRates("0x0", "0x1"), "none", "a rate of zero");
  assert.equal(withRates("0x1", "0xffffffffffffffff"), "none", "over 2^64 shannons");
  assert.equal(withRates("0x1", "0x2"), "exact");
});
