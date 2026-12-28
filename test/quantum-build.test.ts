// Payments out of groups with CKB's quantum-resistant lock: which groups can pay, what the fee is, and that a node
// takes whatever is built.

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  build,
  choose,
  finish,
  join,
  read,
  rebuild,
  show,
  type GroupConfig,
  type GroupSettings,
  type Hex,
  type PaymentRequest,
  type QuantumConfig,
  type Script,
} from "../src/engine/index.ts";
import { LIMITS } from "../src/engine/limits.ts";
import { wordsFor } from "../src/words/index.ts";
import { QUANTUM_CODE_HASHES, UNKNOWN_LOCK, repeat } from "./build.ts";
import { CKB, KINDS, Ledger, PAYEE, addressOf, groupOf, requestOf } from "./chain.ts";
import {
  KEVIN,
  MARY,
  PARAMETERS,
  SETS,
  TOM,
  groupOfThese,
  nameOf,
  nobodyIn,
  quantumConfig,
  quantumLock,
  signAs,
  type Parameter,
  type Signer,
} from "./quantum.ts";
import { Random } from "./random.ts";
import { encoded, textFrom } from "./vectors.ts";
import { NOW } from "./words/text.ts";

const settingsOf = (config: QuantumConfig): GroupSettings<GroupConfig> => ({ lock: quantumLock(config), config });
const setOf = (member: Hex) => SETS[member.slice(0, 4) as Parameter];
const sum = (numbers: readonly number[]): number => numbers.reduce((all, each) => all + each, 0);
const nobodies = (random: Random, parameter: Parameter, count: number): Hex[] =>
  Array.from({ length: count }, () => nobodyIn(random, parameter));

// ---- A count of our own, from CKB's layouts alone ----

/** The bytes of a group's lock with its signatures: as many as it can take, if nobody says who signs. */
function lockBytes({ public_keys, require_first_n: first, threshold }: QuantumConfig, signers?: readonly number[]): number {
  const sizes = public_keys.map((member) => setOf(member).signature);
  const others = sizes.slice(first).sort((a, b) => b - a);
  const signed = signers?.map((position) => sizes[position] ?? NaN) ?? [...sizes.slice(0, first), ...others.slice(0, threshold - first)];
  return 4 + sum(public_keys.map((member) => 1 + setOf(member).key)) + sum(signed);
}

/** What a node counts for a payment of so many cells: the transaction, and 4 bytes for its place in a block. */
function bytesWith(lock: number, cells: number, payeeArgs = 20, withChange = true): number {
  // A cell's table: its header, 8 bytes for the amount, a script with these args, and no type script.
  const outputs = [payeeArgs, ...(withChange ? [32] : [])].map((args) => 16 + 8 + (16 + 32 + 1 + 4 + args));
  const list = (items: readonly number[]) => 4 + sum(items.map((size) => 4 + size));
  const raw = 28 + 4 + (4 + 37) + 4 + (4 + 44 * cells) + list(outputs) + list(outputs.map(() => 4));
  // The first witness holds the lock in a table of three parts. The others are empty.
  const witnesses = list([4 + 16 + 4 + lock, ...Array<number>(cells - 1).fill(4)]);
  return 12 + raw + witnesses + 4;
}

const MOST = 512_000;
/** Room for a payment of one cell and its change, to another group with this lock. */
const MOST_LOCK = MOST - bytesWith(0, 1, 32);

test("the count by hand, once in full", () => {
  // Kevin's, Tom's and Mary's settings are 4 + 33 + 49 + 33 bytes. Tom's signature is the largest, then Kevin's.
  assert.equal(lockBytes(groupOfThese()), 119 + 35_664 + 17_088);
  assert.equal(lockBytes(groupOfThese(), [0, 2]), 119 + 17_088 + 17_088);
  // Where Kevin has to sign and nobody else, it's Kevin's alone, though Tom's is larger.
  assert.equal(lockBytes(groupOfThese(1, 1)), 119 + 17_088);
  assert.equal(bytesWith(0, 1, 20, false), 290);
  assert.equal(bytesWith(0, 2) - bytesWith(0, 1), 52);
  assert.equal(MOST_LOCK, 511_577);
});

test("the most that a group can sign with, against every choice of signers that there is", () => {
  const random = new Random(5);
  for (let i = 0; i < 100; i++) {
    const n = random.int(1, 7);
    const m = random.int(1, n);
    const first = random.int(0, m);
    const config = quantumConfig(first, m, Array.from({ length: n }, () => nobodyIn(random)));
    let most = 0;
    for (let chosen = 0; chosen < 2 ** n; chosen++) {
      const signers = Array.from({ length: n }, (_, position) => position).filter((position) => (chosen >> position) % 2 === 1);
      const isEnough = signers.length === m && signers.filter((position) => position < first).length === first;
      if (isEnough) most = Math.max(most, lockBytes(config, signers));
    }
    assert.equal(lockBytes(config), most);
  }
});

// ---- Which groups can pay ----

/** What `choose` says to a request of a group that has all the money it could need. `build` has to say the same. */
function answerTo(changes: Partial<PaymentRequest>) {
  const request = requestOf(changes);
  const ledger = new Ledger();
  ledger.add(1, 1, { lock: request.group.lock, shannons: 1_000_000n * CKB });
  const node = ledger.at(1000);
  const chosen = choose(request, [node, node]);
  if (chosen.outcome === "chosen") return build(request, chosen.cells, ledger.transactions);
  assert.deepEqual(build(request, node.cells, ledger.transactions), chosen);
  return chosen;
}

function refused(group: GroupSettings<GroupConfig>, reason: string, about = reason, changes: Partial<PaymentRequest> = {}) {
  const answer = answerTo({ ...changes, group });
  assert.ok(answer.outcome === "can't", `${about}: ${answer.outcome}`);
  assert.equal(answer.reason, reason, about);
  assert.match(answer.sentence, /^[A-Z][^\n]{10,140}\.$/);
}

function paid(group: GroupSettings<GroupConfig>, about?: string, changes: Partial<PaymentRequest> = {}) {
  const answer = answerTo({ ...changes, group });
  assert.ok(answer.outcome === "built", answer.outcome === "can't" ? `${about}: ${answer.reason}` : about);
  return answer;
}

test("a group with this lock pays every kind of address, and every kind of group pays one", () => {
  const group = settingsOf(groupOfThese());
  const other = quantumLock(groupOfThese(1, 1));
  for (const lock of [PAYEE, other, ...KINDS.map((kind) => groupOf(kind).lock)]) {
    const { payment } = paid(group, addressOf(lock), { payee: addressOf(lock) });
    assert.equal(payment.groups[0]?.kind, "multisig-slh-dsa");
    assert.equal(show(payment).network, "testnet");
    assert.deepEqual(show(payment).warnings, []);
  }
  for (const kind of KINDS) paid(groupOf(kind), kind, { payee: addressOf(other) });
  refused(group, "payee.own", "itself", { payee: addressOf(group.lock) });
  // A cell with this lock holds 12 CKB more than an ordinary one: its args are 32 bytes.
  refused(group, "amount.too-small", "72 CKB", { payee: addressOf(other), amount: 73n * CKB - 1n });
  paid(group, "73 CKB", { payee: addressOf(other), amount: 73n * CKB });
});

test("the file of a payment, all of it", () => {
  const config = groupOfThese(1, 2);
  const lock = quantumLock(config);
  const ledger = new Ledger();
  const [cell] = ledger.add(100, 1, { lock, shannons: 500n * CKB });
  assert.ok(cell);
  const request = requestOf({ group: settingsOf(config), first: cell.out_point });
  const built = build(request, [cell], ledger.transactions);
  assert.ok(built.outcome === "built");
  const { tx_hash } = cell.out_point;
  // 411 bytes, 119 for the settings, Kevin's signature and Tom's: 53,282 shannons.
  const wanted = {
    version: "0x1",
    transaction: {
      version: "0x0",
      // The lock's program on testnet, as its README has it.
      cell_deps: [{ out_point: { tx_hash: "0x631d9a6049fb1fc3790e89d9daf35abe535b5e754cd8c3404319319710f0b106", index: "0x0" }, dep_type: "code" }],
      header_deps: [],
      inputs: [{ since: "0x0", previous_output: { tx_hash, index: "0x0" } }],
      outputs: [
        { capacity: `0x${(100n * CKB).toString(16)}`, lock: PAYEE, type: null },
        { capacity: `0x${(400n * CKB - 53_282n).toString(16)}`, lock, type: null },
      ],
      outputs_data: ["0x", "0x"],
      witnesses: ["0x"],
    },
    context: { [tx_hash]: ledger.transactions.get(tx_hash) },
    headers: {},
    inclusion_proofs: {},
    multisig_configs: { [lock.args]: { public_keys: [KEVIN, TOM, MARY].map(nameOf), require_first_n: 1, threshold: 2 } },
    signatures: {},
  };
  assert.equal(new TextDecoder().decode(built.file), textFrom(wanted));
  assert.equal(show(built.payment).fee.shannons, "53282");
});

test("a lock or settings that aren't right", () => {
  const right = groupOfThese();
  const { lock, config } = settingsOf(right);
  const older = groupOf();
  // Settings of one form for a lock of the other.
  refused({ lock, config: older.config }, "schema.multisig-configs", "the older settings");
  refused({ lock: older.lock, config }, "schema.multisig-configs", "these settings for an older lock");

  const withLock = (changes: Partial<Script>): GroupSettings<GroupConfig> => ({ lock: { ...lock, ...changes }, config });
  for (const hash_type of ["data", "type", "data1"] as const) refused(withLock({ hash_type }), "group.form", hash_type);
  for (const args of [lock.args.slice(0, -2), `${lock.args}00`, older.lock.args] as Hex[]) refused(withLock({ args }), "group.form", args);
  const [byType, byData] = Object.keys(QUANTUM_CODE_HASHES) as Script["code_hash"][];
  assert.ok(byType && byData);
  refused(withLock({ code_hash: byType, hash_type: "type" }), "group.network", "by its owners' name on mainnet");
  refused(withLock({ code_hash: byData, hash_type: "data2" }), "group.network", "by its data hash on mainnet");

  const { public_keys } = right;
  const [kevin = "0x", tom = "0x"] = public_keys;
  for (const changes of [{ threshold: 1 }, { require_first_n: 1 }, { public_keys: public_keys.toReversed() }]) {
    refused({ lock, config: { ...right, ...changes } }, "multisig-configs.hash", JSON.stringify(changes));
  }
  const own = (changes: Partial<QuantumConfig>) => settingsOf({ ...right, ...changes });
  refused(own({ public_keys: [...public_keys, kevin] }), "multisig-configs.repeated-key");
  // One key under two sets' bytes makes two members: that's how the specification has it.
  paid(own({ public_keys: [kevin, `0x6c${kevin.slice(4)}`] }), "one key, two sets");
  const crowd = nobodies(new Random(1), "0x62", 256);
  for (const impossible of [{ threshold: 0 }, { threshold: 4 }, { require_first_n: 3 }, { public_keys: [] }, { public_keys: crowd }]) {
    refused(own(impossible), "multisig-configs.values");
  }
  paid(own({ public_keys: crowd.slice(1) }), "255 members");
  const strange = [
    ...["0x", "0x60", kevin.slice(0, -2), `${kevin}00`, `0x61${kevin.slice(4)}`, `0x5e${kevin.slice(4)}`, `0x78${kevin.slice(4)}`],
    ...[`0x64${kevin.slice(4)}`, `0x60${tom.slice(4)}`, kevin.toUpperCase(), repeat("11", 20), null, 7],
  ];
  for (const member of strange) {
    refused({ lock, config: { ...right, public_keys: [member as Hex, tom] } }, "schema.multisig-configs", `${member}`);
  }
  for (const nonsense of [{ threshold: "0x2" }, { require_first_n: 256 }, { require_first_n: -1 }, { threshold: NaN }, { public_keys: null }, { more: 1 }]) {
    refused({ lock, config: { ...right, ...nonsense } as never }, "schema.multisig-configs", JSON.stringify(nonsense));
  }
  // No file can hold such a number at all.
  refused({ lock, config: { ...right, threshold: 1.5 } }, "canonical.json");
});

test("a group whose signatures don't fit in a payment hears it before any money comes in", () => {
  const random = new Random(2);
  const members = (...counts: [Parameter, number][]) => counts.flatMap(([parameter, count]) => nobodies(random, parameter, count));
  const signers = members(["0x68", 4], ["0x6a", 7], ["0x60", 6]);
  // Seventeen of them have to sign. The others' keys make the difference: one byte.
  const largest = quantumConfig(0, 17, [...signers, ...members(["0x66", 2], ["0x62", 2])]);
  const larger = quantumConfig(0, 17, [...signers, ...members(["0x62", 5])]);
  assert.deepEqual([lockBytes(largest), lockBytes(larger)], [MOST_LOCK, MOST_LOCK + 1]);
  refused(settingsOf(larger), "group.too-large");
  // The largest group that fits can spend one cell, to whatever known lock, and get its change.
  const payee = addressOf(quantumLock(groupOfThese()));
  const { payment, file } = paid(settingsOf(largest), "the largest group", { payee });
  assert.deepEqual([show(payment).fee.shannons, payment.groups[0]?.inputs.length, payment.size?.most], [`${MOST}`, 1, MOST]);
  // Signers hear of a file from elsewhere that's a byte larger. Here the last six could be others, with less to send.
  const linesOf = (bytes: Uint8Array) => {
    const words = wordsFor(bytes, NOW);
    assert.ok(words.outcome === "shown");
    return words.lines.flatMap(({ id, tone }) => (id === "too-large" ? [tone] : []));
  };
  assert.deepEqual(linesOf(file), []);
  const longer = JSON.parse(new TextDecoder().decode(file));
  longer.transaction.outputs[0].lock = { ...UNKNOWN_LOCK, args: repeat("01", 33) };
  assert.deepEqual(linesOf(encoded(longer)), ["careful"]);
  longer.transaction.outputs[0].lock.args = repeat("01", 32 + MOST - (payment.size?.least ?? 0));
  assert.deepEqual(linesOf(encoded(longer)), ["careful"]);
  longer.transaction.outputs[0].lock.args += "01";
  assert.deepEqual(linesOf(encoded(longer)), ["stop"]);
  const ledger = new Ledger();
  ledger.add(1, 1, { lock: quantumLock(largest), shannons: 200n * CKB }, { lock: quantumLock(largest), shannons: 200n * CKB });
  const node = ledger.at(1000);
  const both = choose(requestOf({ group: settingsOf(largest), payee, amount: 250n * CKB }), [node, node]);
  assert.ok(both.outcome === "can't" && both.reason === "money.many-cells");

  // Up to 9 signatures always fit, of whatever size and with however many members. Eleven of the largest never do.
  const crowd = nobodies(random, "0x74", 255);
  paid(settingsOf(quantumConfig(0, 9, crowd)), "9 of 255");
  paid(settingsOf(quantumConfig(3, 10, crowd.slice(0, 10))), "10 of 10");
  refused(settingsOf(quantumConfig(0, 10, crowd)), "group.too-large", "10 of 255");
  refused(settingsOf(quantumConfig(0, 11, crowd.slice(0, 11))), "group.too-large", "11 of 11");
  // Those who have to sign count, and not the largest.
  const mixed = [...nobodies(random, "0x62", 11), ...crowd.slice(0, 11)];
  paid(settingsOf(quantumConfig(11, 11, mixed)), "eleven small ones");
  refused(settingsOf(quantumConfig(10, 21, mixed)), "group.too-large", "with eleven large ones after them");
  // The smallest signatures fit 64 times. What a file can hold is 128, and that's asked first.
  const small = nobodies(random, "0x6e", 200);
  paid(settingsOf(quantumConfig(0, 64, small.slice(0, 64))), "64 of 64");
  refused(settingsOf(quantumConfig(0, 65, small.slice(0, 65))), "group.too-large", "65 of 65");
  refused(settingsOf(quantumConfig(0, 128, small)), "group.too-large", "128 of 200");
  refused(settingsOf(quantumConfig(0, 129, small)), "group.signatures", "129 of 200");
});

// ---- The fee ----

test("300 random groups with mixed sets: the fee to the shannon, the same file again, and none that a node won't take", (t) => {
  const seen = { built: 0, tooLarge: 0, full: 0, exact: 0, most: 0 };
  for (let seed = 1; seen.built < 300; seed++) {
    const random = new Random(seed);
    const few = random.chance(0.6);
    const n = few ? random.int(1, 9) : random.int(10, random.pick([20, 60, 255]));
    const m = random.int(1, few ? n : Math.min(n, random.pick([9, 20, 64])));
    // Groups of all sizes, some of one set and some of many.
    const sets = random.shuffled(PARAMETERS).slice(0, random.int(1, 12));
    const config = quantumConfig(random.int(0, m), m, Array.from({ length: n }, () => nobodyIn(random, random.pick(sets))));
    const group = settingsOf(config);
    const { lock } = group;
    const size = lockBytes(config);
    const about = `group ${seed}: ${m} of ${n}, ${size} bytes`;
    const payeeLock = random.pick([PAYEE, groupOf().lock, quantumLock(groupOfThese())]);
    const args = (payeeLock.args.length - 2) / 2;
    const payee = addressOf(payeeLock);
    if (size > MOST_LOCK) {
      refused(group, "group.too-large", about);
      seen.tooLarge += 1;
      continue;
    }

    // Every cell holds 1,000 CKB, and less than that comes back: so it takes exactly so many.
    const room = Math.min(100, 1 + Math.floor((MOST - bytesWith(size, 1, args)) / 52));
    const cells = random.chance(0.2) ? room : random.int(1, room);
    const withChange = random.chance(0.85);
    const fee = bytesWith(size, cells, args, withChange);
    assert.ok(fee <= MOST);
    const change = withChange ? 73n * CKB + BigInt(random.int(0, 900)) * CKB + BigInt(random.int(0, 99_999_999)) : 0n;
    const ledger = new Ledger();
    const given = ledger.add(random.int(1, 900), 1, ...Array.from({ length: cells + random.int(0, 2) }, () => ({ lock, shannons: 1000n * CKB })));
    const node = ledger.at(1000);
    const request = { group, payee, amount: BigInt(cells) * 1000n * CKB - BigInt(fee) - change, first: null };
    const chosen = choose(request, [node, node]);
    assert.ok(chosen.outcome === "chosen", about);
    assert.deepEqual(chosen.cells, given.slice(0, cells), about);
    const built = build(request, chosen.cells, ledger.transactions);
    assert.ok(built.outcome === "built", about);
    const { fee: shown, outputs, groups } = show(built.payment);
    assert.equal(shown.shannons, `${fee}`, about);
    assert.equal(shown.kind, "exact", about);
    assert.deepEqual(outputs.map(({ capacity }) => BigInt(capacity)), withChange ? [request.amount, change] : [request.amount], about);
    assert.equal(groups[0]?.kind, "multisig-slh-dsa");
    // Anybody makes the same file from the cells' names, and reads the same in it.
    const names = chosen.cells.map(({ out_point }) => out_point);
    assert.deepEqual(rebuild({ ...request, first: random.pick(names) }, names, ledger.transactions), built, about);
    const again = read(built.file);
    assert.ok(again.outcome === "accepted", about);
    assert.deepEqual(again.payment, built.payment, about);

    seen.built += 1;
    seen.full += Number(cells === 100);
    seen.exact += Number(!withChange);
    seen.most = Math.max(seen.most, fee);
  }
  t.diagnostic(JSON.stringify(seen));
  assert.ok(seen.tooLarge > 10 && seen.full > 20 && seen.exact > 20 && seen.most > 400_000, JSON.stringify(seen));
});

test("from the request to the finished transaction: whoever signs, the fee is enough", () => {
  const config = groupOfThese();
  const lock = quantumLock(config);
  const ledger = new Ledger();
  ledger.add(100, 1, { lock, shannons: 90n * CKB }, { lock, shannons: 100n * CKB }, { lock, shannons: 70n * CKB });
  const node = ledger.at(1000);
  const request = requestOf({ group: settingsOf(config) });
  const chosen = choose(request, [node, node]);
  assert.ok(chosen.outcome === "chosen" && chosen.cells.length === 2);
  const built = build(request, chosen.cells, ledger.transactions);
  assert.ok(built.outcome === "built");
  const [group] = built.payment.groups;
  assert.ok(group?.kind);
  const fee = Number(show(built.payment).fee.shannons);
  assert.equal(fee, bytesWith(lockBytes(config), 2));

  /** The file as each of them sends it back, with nothing in it but their own signature. */
  const signedBy = (signer: Signer): Uint8Array => {
    const file = JSON.parse(new TextDecoder().decode(built.file));
    file.signatures[group.lockHash] = { [nameOf(signer)]: signAs(signer.parameter, signer.key, group.message) };
    return encoded(file);
  };
  const [kevins, toms, marys] = [KEVIN, TOM, MARY].map(signedBy);
  assert.ok(kevins && toms && marys);
  // Of three signatures the first two are taken, and Mary's isn't needed.
  const cases = [
    [[kevins, toms], [0, 1]],
    [[marys, toms], [1, 2]],
    [[marys, kevins], [0, 2]],
    [[marys, toms, kevins], [0, 1]],
  ] as const;
  for (const [files, taken] of cases) {
    const joined = join(files);
    assert.ok(joined.outcome === "joined");
    const finished = finish(joined.payment);
    assert.ok(finished.outcome === "finished");
    assert.equal(finished.transactionHash, built.payment.transactionHash);
    const [witness = "0x", ...others] = finished.transaction.witnesses;
    assert.deepEqual(others, ["0x"]);
    assert.equal((witness.length - 2) / 2, 16 + 4 + lockBytes(config, taken));
    assert.ok(bytesWith(lockBytes(config, taken), 2) <= fee);
  }
  assert.equal(finish(built.payment).outcome, "not ready");
});

test("whatever is built can still be read when everybody has signed, or twice as many as it takes", () => {
  const random = new Random(3);
  // One signature of this set and its member take 34,242 characters, and 10 for what stands around them.
  const BY = 2 * (33 + 17_088) + 10;
  const cases = [
    // Three members: there's room for all of them.
    [3, 3],
    // Two hundred: half of the file is for their signatures, and 61 of them fit in there.
    [200, Math.floor(LIMITS.fileBytes / 2 / BY)],
  ] as const;
  for (const [members, signatures] of cases) {
    const config = quantumConfig(0, 2, nobodies(random, "0x60", members));
    const lock = quantumLock(config);
    /** The payment that spends a cell from a transaction with so many bytes of data. */
    const buildWith = (bytes: number) => {
      const ledger = new Ledger();
      ledger.add(100, 1, { lock, shannons: 1000n * CKB }, { lock: PAYEE, shannons: 5_000_000n * CKB, data: repeat("00", bytes) });
      return build(requestOf({ group: settingsOf(config) }), ledger.at(1000).cells.slice(0, 1), ledger.transactions);
    };
    const signedBytes = (bytes: number): Uint8Array => {
      const built = buildWith(bytes);
      assert.ok(built.outcome === "built");
      const file = JSON.parse(new TextDecoder().decode(built.file));
      const signers = config.public_keys.slice(0, signatures);
      file.signatures[built.payment.groups[0]?.lockHash ?? ""] = Object.fromEntries(signers.map((member) => [member, repeat("5a", 17_088)]));
      return encoded(file);
    };
    // What's kept for the signatures is more than these ones take, but not by one more.
    const spare = members === 3 ? 0 : LIMITS.fileBytes / 2 - signatures * BY;
    assert.ok(spare < BY);
    // Two characters for each byte. `build` counts 6 characters more than there are, for the commas between the parts.
    const room = Math.floor((LIMITS.fileBytes - spare - signedBytes(0).length) / 2);
    const result = read(signedBytes(room - 3));
    assert.ok(result.outcome === "accepted");
    assert.equal(result.payment.dropped.length, signatures);
    const larger = buildWith(room + 1);
    assert.ok(larger.outcome === "can't");
    assert.equal(larger.reason, "money.large-file");
  }
  // The largest signatures that a payment can need take a quarter of a file, and so there's room for twice as many.
  assert.ok(2 * (2 * MOST_LOCK + 10 * 64) < LIMITS.fileBytes / 2);
});
