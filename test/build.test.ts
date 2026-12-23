// The payment's file: exactly what was asked for, from exactly those cells, and nothing on a node's word alone.

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  build,
  choose,
  finish,
  read,
  rebuild,
  show,
  type CellOutput,
  type Hex,
  type LiveCell,
  type PaymentRequest,
  type RawTransaction,
  type Script,
} from "../src/engine/index.ts";
import { transactionHash } from "../src/engine/hash.ts";
import { LIMITS } from "../src/engine/limits.ts";
import { UNKNOWN_LOCK, keyHash, repeat, sign, singleKey } from "./build.ts";
import { CKB, KINDS, Ledger, PAYEE, addressOf, groupOf, requestOf, type Output } from "./chain.ts";
import { encoded, textFrom, type Loose } from "./vectors.ts";

const { lock } = groupOf();
const money = (ckb: number): Output => ({ lock, shannons: BigInt(ckb) * CKB });
const textOf = (file: Uint8Array): string => new TextDecoder().decode(file);

/** Chooses and builds, and gives the file. */
function pay(ledger: Ledger, changes: Partial<PaymentRequest> = {}, tip = 1000) {
  const request = requestOf(changes);
  const chosen = choose(request, [ledger.at(tip), ledger.at(tip)]);
  assert.ok(chosen.outcome === "chosen", JSON.stringify(chosen, (_, value: unknown) => (typeof value === "bigint" ? `${value}` : value)));
  const built = build(request, chosen.cells, ledger.transactions);
  assert.ok(built.outcome === "built", built.outcome === "can't" ? built.reason : "");
  return { request, cells: chosen.cells, ...built };
}

test("the file of a payment, all of it", () => {
  const ledger = new Ledger();
  ledger.add(100, 1, { lock: PAYEE, shannons: 70n * CKB }, money(150));
  ledger.add(200, 1, money(200));
  const { file, cells, payment } = pay(ledger);
  const [one, two] = cells.map(({ out_point }) => out_point);
  assert.ok(one && two);
  const { args } = lock;
  const cell = (capacity: Hex, to: Script) => ({ capacity, lock: to, type: null });
  const earlier = (number: Hex, ...outputs: Loose[]) => ({
    version: "0x0",
    cell_deps: [],
    header_deps: [],
    inputs: [{ since: "0x0", previous_output: { tx_hash: repeat("ee", 32), index: number } }],
    outputs,
    outputs_data: outputs.map(() => "0x"),
  });
  const wanted = {
    version: "0x1",
    transaction: {
      version: "0x0",
      // The program of the 2025 multisig on testnet, as CCC has it.
      cell_deps: [{ out_point: { tx_hash: "0x2eefdeb21f3a3edf697c28a52601b4419806ed60bb427420455cc29a090b26d5", index: "0x0" }, dep_type: "dep_group" }],
      header_deps: [],
      inputs: [
        { since: "0x0", previous_output: { tx_hash: one.tx_hash, index: "0x1" } },
        { since: "0x0", previous_output: { tx_hash: two.tx_hash, index: "0x0" } },
      ],
      // 100 CKB, and what's left of 350 CKB without a fee of 645 shannons: 249.99999355 CKB.
      outputs: [cell("0x2540be400", PAYEE), cell("0x5d21db77b", lock)],
      outputs_data: ["0x", "0x"],
      witnesses: ["0x", "0x"],
    },
    context: {
      [one.tx_hash]: earlier("0x1", cell("0x1a13b8600", PAYEE), cell("0x37e11d600", lock)),
      [two.tx_hash]: earlier("0x2", cell("0x4a817c800", lock)),
    },
    headers: {},
    inclusion_proofs: {},
    multisig_configs: { [args]: { public_key_hashes: [11, 12, 13].map(keyHash), require_first_n: 0, threshold: 2 } },
    signatures: {},
  };
  assert.equal(textOf(file), textFrom(wanted));
  // What's handed out beside the file is what anybody else reads in it.
  const again = read(file);
  assert.ok(again.outcome === "accepted");
  assert.deepEqual(payment, again.payment);
  assert.deepEqual(show(payment), show(again.payment));
  assert.equal(show(payment).fee.shannons, "645");
  assert.deepEqual(show(payment).warnings, []);
  assert.deepEqual(finish(payment), { outcome: "not ready", missing: [payment.groups[0]?.lockHash] });
});

test("all three locks, each with its own program", () => {
  const PROGRAMS = {
    "multisig-genesis": ["0xf8de3bb47d055cdf460d93a2a6e1b05f7432f9777c8c474abf4eec1d4aee5d37", "0x1"],
    "multisig-2024": ["0xf2013f123b2cb745e3fdf5c935a3925647496f88090503eef58332a9245b4172", "0x0"],
    "multisig-v2": ["0x2eefdeb21f3a3edf697c28a52601b4419806ed60bb427420455cc29a090b26d5", "0x0"],
  };
  for (const kind of KINDS) {
    const group = groupOf(kind);
    const ledger = new Ledger();
    ledger.add(100, 1, { lock: group.lock, shannons: 1000n * CKB });
    const { payment, file } = pay(ledger, { group });
    const [tx_hash, index] = PROGRAMS[kind];
    assert.deepEqual(JSON.parse(textOf(file)).transaction.cell_deps, [{ dep_type: "dep_group", out_point: { index, tx_hash } }]);
    assert.equal(payment.groups[0]?.kind, kind);
    assert.equal(show(payment).network, "testnet");
  }
});

test("the order of what's handed in changes nothing, and neither does anything more", () => {
  const ledger = new Ledger();
  for (const block of [100, 200, 300]) ledger.add(block, 1, money(100));
  ledger.add(400, 1, { lock: PAYEE, shannons: 100n * CKB });
  const { request, cells, file } = pay(ledger, { amount: 200n * CKB });
  assert.equal(cells.length, 3);
  // A node's own answer has more fields than a file: its witnesses, its hash, and the block it's in.
  const more = [...ledger.transactions].map(([hash, tx]) => [hash, { ...tx, witnesses: ["0x1234"], hash }] as const);
  for (const earlier of [ledger.transactions, new Map(more.toReversed())]) {
    for (const given of [cells, cells.toReversed()]) {
      const again = build(request, given, earlier);
      assert.ok(again.outcome === "built");
      assert.equal(textOf(again.file), textOf(file));
    }
  }
});

test("an earlier transaction that's missing, or was changed", () => {
  const ledger = new Ledger();
  ledger.add(100, 1, money(150));
  ledger.add(200, 1, money(200));
  const { request, cells } = pay(ledger, { amount: 200n * CKB });
  const [[hash, tx], [otherHash, other]] = [...ledger.transactions] as [[Hex, RawTransaction], [Hex, RawTransaction]];
  const [output] = tx.outputs;
  assert.ok(output);
  const changed: [string, RawTransaction | undefined][] = [
    ["missing", undefined],
    ["another one", other],
    ["more money", { ...tx, outputs: [{ ...output, capacity: "0x37e11d601" }] }],
    ["another lock", { ...tx, outputs: [{ ...output, lock: PAYEE }] }],
    ["one output more", { ...tx, outputs: [output, output], outputs_data: ["0x", "0x"] }],
    ["another input", { ...tx, inputs: other.inputs }],
    ["another version", { ...tx, version: "0x1" }],
  ];
  for (const [what, instead] of changed) {
    const earlier = new Map([[otherHash, other], ...(instead === undefined ? [] : [[hash, instead] as const])]);
    const result = build(request, cells, earlier);
    assert.ok(result.outcome === "can't", what);
    assert.equal(result.reason, "earlier.missing", what);
  }
});

test("an earlier transaction with its own hash, but written in another way", () => {
  // Two members would get different files from it. There's one way to write each number.
  const ledger = new Ledger();
  // The last byte of the second amount is 0x2a, for the last case below.
  ledger.add(100, 1, money(1000), { lock, shannons: 200n * CKB + 0x2an });
  const { request, cells } = pay(ledger);
  const [[hash, tx]] = [...ledger.transactions] as [[Hex, RawTransaction]];
  const [input] = tx.inputs;
  const [output, other] = tx.outputs;
  assert.ok(input && output && other);
  const longer = (value: Hex): Hex => `0x0${value.slice(2)}`;
  const { previous_output: point } = input;
  const written: [string, RawTransaction][] = [
    ["the version", { ...tx, version: "0x00" }],
    ["a waiting time", { ...tx, inputs: [{ ...input, since: "0x00" }] }],
    ["an index", { ...tx, inputs: [{ ...input, previous_output: { ...point, index: longer(point.index) } }] }],
    ["an amount", { ...tx, outputs: [output, { ...other, capacity: longer(other.capacity) }] }],
    ["something more", { ...tx, outputs: [output, { ...other, more: "0x" } as CellOutput] }],
    // What works the hash out takes small letters for granted. With this large one it gets the same bytes, and the
    // amount says 0x4a, which is more.
    ["another amount", { ...tx, outputs: [output, { ...other, capacity: `${other.capacity.slice(0, -2)}4A` as Hex }] }],
  ];
  for (const [what, instead] of written) {
    assert.equal(transactionHash(instead), hash, what);
    const result = build(request, cells, new Map([[hash, instead]]));
    assert.ok(result.outcome === "can't", what);
    assert.equal(result.reason, "earlier.missing", what);
  }
});

test("something that isn't a transaction at all", () => {
  const ledger = new Ledger();
  ledger.add(100, 1, money(1000));
  const { request, cells } = pay(ledger);
  const [[hash, tx]] = [...ledger.transactions] as [[Hex, RawTransaction]];
  const { outputs, ...less } = tx;
  const others: [string, unknown][] = [
    ["nothing", null],
    ["a text", hash],
    ["a list", outputs],
    ["an empty object", {}],
    ["a transaction without outputs", less],
    ["null for its outputs", { ...tx, outputs: null }],
    ["null for one output", { ...tx, outputs: [null] }],
    ["a number that JSON doesn't have", { ...tx, version: 0n }],
  ];
  for (const [what, instead] of others) {
    const result = build(request, cells, new Map([[hash, instead as RawTransaction]]));
    assert.ok(result.outcome === "can't", what);
    assert.equal(result.reason, "earlier.missing", what);
  }
});

test("a cell that isn't what both nodes say", () => {
  const token: Script = { code_hash: repeat("50", 32), hash_type: "data1", args: "0x" };
  // What the chain has, and what the nodes make of it.
  const truths: [string, number, Output, Partial<LiveCell>, Hex?][] = [
    ["more money than there is", 1, money(150), {}, "0x37e11d601"],
    ["less money than there is, and the rest would be a fee", 1, money(1500), {}, "0x37e11d600"],
    ["somebody else's cell", 1, { ...money(150), lock: singleKey(12) }, {}],
    ["a cell with a token", 1, { ...money(150), type: token }, {}],
    ["a cell with data", 1, { ...money(150), data: "0x00" }, {}],
    ["an output that isn't there", 1, money(150), { out_point: { tx_hash: "0x", index: "0x1" } }],
    ["a miner's reward as an ordinary cell", 0, money(150), { place: 1 }],
    ["an ordinary cell as a miner's reward", 1, money(150), { place: 0 }],
  ];
  for (const [what, place, truth, lie, capacity] of truths) {
    const ledger = new Ledger();
    const [cell] = ledger.add(100, place, truth);
    assert.ok(cell);
    const claimed: LiveCell = {
      ...cell,
      output: { capacity: capacity ?? cell.output.capacity, lock, type: null },
      data: "0x",
      ...lie,
      out_point: { tx_hash: cell.out_point.tx_hash, index: lie.out_point?.index ?? "0x0" },
    };
    const node = { tip: 10_000n, cells: [claimed] };
    const chosen = choose(requestOf({ amount: 61n * CKB }), [node, node]);
    assert.ok(chosen.outcome === "chosen", what);
    const result = build(requestOf({ amount: 61n * CKB }), chosen.cells, ledger.transactions);
    assert.ok(result.outcome === "can't", what);
    assert.equal(result.reason, "earlier.other", what);
  }
  // A real reward, and a cell of the very first block's first transaction.
  for (const [block, tip] of [[100, 7300], [0, 24]] as const) {
    const ledger = new Ledger();
    ledger.add(block, 0, money(1000));
    pay(ledger, {}, tip);
  }
});

test("cells that don't fit the request", () => {
  const ledger = new Ledger();
  ledger.add(100, 1, money(150), money(150), { lock: PAYEE, shannons: 1000n * CKB });
  ledger.add(200, 1, { ...money(1000), data: "0x00" });
  const [one, two, foreign, withData] = ledger.at(1000).cells as [LiveCell, LiveCell, LiveCell, LiveCell];
  const attempt = (cells: readonly LiveCell[], changes: Partial<PaymentRequest> = {}) => {
    const result = build(requestOf({ amount: 80n * CKB, ...changes }), cells, ledger.transactions);
    return result.outcome === "can't" ? result.reason : result.outcome;
  };
  assert.equal(attempt([one]), "built");
  assert.equal(attempt([one, two]), "built");
  const wrong: [string, readonly LiveCell[], Partial<PaymentRequest>?][] = [
    ["none", []],
    ["the same one twice", [one, two, one]],
    ["somebody else's", [one, foreign]],
    ["one with data", [one, withData]],
    ["too little money", [one], { amount: 150n * CKB }],
    ["too little left for a cell", [one], { amount: 100n * CKB }],
    ["without the cell that the request names", [two], { first: one.out_point }],
  ];
  for (const [what, cells, changes] of wrong) assert.equal(attempt(cells, changes), "cells.wrong", what);
  for (const { out_point: first } of [one, two]) assert.equal(attempt([two, one], { first }), "built");
});

test("a hundred cells and no more, in all three functions", () => {
  const ledger = new Ledger();
  const cells = ledger.add(100, 1, ...Array.from({ length: 101 }, () => money(100)));
  const names = cells.map(({ out_point }) => out_point);
  const node = ledger.at(1000);
  // 593 bytes with one cell and 52 for each other: see test/choose.test.ts.
  const fee = 593n + 99n * 52n;
  const most = 10_000n * CKB - 61n * CKB - fee;
  const asking = (amount: bigint) => requestOf({ amount, first: names[0] ?? null });

  const chosen = choose(asking(most), [node, node]);
  assert.ok(chosen.outcome === "chosen" && chosen.cells.length === 100);
  const built = build(asking(most), chosen.cells, ledger.transactions);
  assert.ok(built.outcome === "built");
  assert.deepEqual(rebuild(asking(most), names.slice(0, 100), ledger.transactions), built);
  assert.deepEqual([show(built.payment).fee.shannons, show(built.payment).warnings], [`${fee}`, []]);

  // A shannon more takes all 101. They'd be enough, and there are still too many of them.
  const more = asking(most + 1n);
  const none = choose(more, [node, node]);
  assert.ok(none.outcome === "can't" && none.reason === "money.many-cells" && none.amounts?.most === most);
  for (const result of [build(more, cells, ledger.transactions), rebuild(more, names, ledger.transactions)]) {
    assert.ok(result.outcome === "can't");
    assert.equal(result.reason, "cells.wrong");
  }
});

test("fewer cells, where the payee's lock is so long that a node takes no more", () => {
  // The node's limit is 512,000 bytes. With 510,000 bytes of args, instead of 20, there's room for 28 cells.
  const payee = addressOf({ ...UNKNOWN_LOCK, args: repeat("5a", 510_000) });
  const fee = 593n + 509_980n + 27n * 52n;
  assert.ok(fee <= 512_000n && fee + 52n > 512_000n);
  const ledger = new Ledger();
  const cells = ledger.add(100, 1, ...Array.from({ length: 200 }, () => money(20_000)));
  const node = ledger.at(1000);
  const most = 28n * 20_000n * CKB - 61n * CKB - fee;
  const { payment, cells: chosen } = pay(ledger, { payee, amount: most });
  assert.equal(chosen.length, 28);
  // The fee is the size, and that's worked out from one input's size and another's.
  assert.deepEqual([show(payment).fee.shannons, show(payment).warnings], [`${fee}`, []]);
  const more = requestOf({ payee, amount: most + 1n });
  const none = choose(more, [node, node]);
  assert.ok(none.outcome === "can't" && none.reason === "money.many-cells" && none.amounts?.most === most);
  const result = build(more, cells.slice(0, 29), ledger.transactions);
  assert.ok(result.outcome === "can't" && result.reason === "cells.wrong");
  // And no cell at all if the payee alone is more than a node takes.
  const longer = requestOf({ payee: addressOf({ ...UNKNOWN_LOCK, args: repeat("5a", 520_000) }), amount: 521_000n * CKB });
  assert.equal(choose(longer, [node, node]).outcome, "can't");
});

test("a file that's too large to read, and the amounts that work", () => {
  const ledger = new Ledger();
  // Each cell comes from a transaction of 500,000 bytes, which a node takes: 1,000,000 characters of text. Four of them
  // fit into a file of 4 MiB, and five don't.
  const data = repeat("00", 500_000);
  for (const block of [100, 200, 300, 400, 500]) ledger.add(block, 1, money(1000), { lock: PAYEE, shannons: 1000n * CKB, data });
  const attempt = (amount: bigint) => {
    const request = requestOf({ amount });
    const chosen = choose(request, [ledger.at(1000), ledger.at(1000)]);
    assert.ok(chosen.outcome === "chosen");
    return { cells: chosen.cells.length, result: build(request, chosen.cells, ledger.transactions) };
  };
  // Four cells take 593 bytes and three times 52: see test/choose.test.ts.
  const amounts = { least: 61n * CKB, most: 3939n * CKB - 749n, exactly: 4000n * CKB - 640n };
  for (const amount of [amounts.most + 1n, amounts.exactly + 1n, 4500n * CKB]) {
    const { cells, result } = attempt(amount);
    assert.equal(cells, 5);
    assert.ok(result.outcome === "can't");
    assert.equal(result.reason, "money.large-file");
    assert.deepEqual(result.amounts, amounts);
  }
  for (const amount of [amounts.least, amounts.most, amounts.exactly]) assert.equal(attempt(amount).result.outcome, "built");
});

test("whatever is built can still be read when everybody has signed", () => {
  for (const members of [3, 200]) {
    const keys = Array.from({ length: members }, (_, i) => i + 1);
    const group = groupOf("multisig-v2", 0, 2, keys);
    /** The payment that spends a cell from a transaction with so many bytes of data. */
    const buildWith = (bytes: number) => {
      const ledger = new Ledger();
      ledger.add(100, 1, { lock: group.lock, shannons: 1000n * CKB }, { lock: PAYEE, shannons: 1000n * CKB, data: repeat("00", bytes) });
      return build(requestOf({ group }), ledger.at(1000).cells.slice(0, 1), ledger.transactions);
    };
    /** Its file, signed by as many members as a file can hold. */
    const signedBytes = (bytes: number): Uint8Array => {
      const built = buildWith(bytes);
      assert.ok(built.outcome === "built");
      const [signed] = built.payment.groups;
      assert.ok(signed?.kind);
      const file = JSON.parse(textOf(built.file));
      const signers = keys.slice(0, LIMITS.signatures);
      file.signatures[signed.lockHash] = Object.fromEntries(signers.map((key) => [keyHash(key), sign(signed.message, key)]));
      return encoded(file);
    };
    // Two characters for each byte. `build` counts 6 characters more than there are, for the commas between the parts.
    const room = Math.floor((LIMITS.fileBytes - signedBytes(0).length) / 2);
    const result = read(signedBytes(room - 3));
    assert.ok(result.outcome === "accepted");
    const [first] = result.payment.groups;
    assert.equal(first?.kind && first.signed.length, Math.min(members, LIMITS.signatures));
    const larger = buildWith(room + 1);
    assert.ok(larger.outcome === "can't");
    assert.equal(larger.reason, "money.large-file");
  }
});
