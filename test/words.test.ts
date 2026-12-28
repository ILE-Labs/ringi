// What Ringi says about a payment: every sentence in full, and the rules that hold for any file.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { read, show, type Payment, type Shown } from "../src/engine/index.ts";
import { wordsFor, type PaymentWords } from "../src/words/index.ts";
import { ckb, count, dateOf, duration, grouped, listed } from "../src/words/numbers.ts";
import { beforeWhat } from "../src/words/waits.ts";
import { shownFile } from "./shown/files.ts";
import { REAL, files } from "./words/files.ts";
import { NOW, allText } from "./words/text.ts";

test("amounts and moments are never rounded", () => {
  assert.equal(ckb(0n), "0 CKB");
  assert.equal(ckb(1n), "0.00000001 CKB");
  assert.equal(ckb("123456789012345678"), "1,234,567,890.12345678 CKB");
  assert.equal(ckb(100_000_000_000n), "1,000 CKB");
  assert.equal(ckb(-150_000_000n), "-1.5 CKB");
  assert.equal(grouped("340282366920938463463374607431768211455").length, 51);
  assert.equal(count(1, "byte", "bytes"), "1 byte");
  assert.equal(count(1000, "byte", "bytes"), "1,000 bytes");
  assert.equal(listed(["a"]), "a");
  assert.equal(listed(["a", "b", "c"]), "a, b and c");
  assert.equal(dateOf(1_830_297_600n), "1 January 2028, 00:00 UTC");
  assert.equal(dateOf(1_830_297_599n), "31 December 2027, 23:59:59 UTC");
  assert.equal(duration(0n), "0 seconds");
  assert.equal(duration(2_592_000n), "30 days");
  assert.equal(duration(176_461n), "2 days, 1 hour, 1 minute and 1 second");

  const HERE = "before its money has been where it is now for";
  const after = (unit: "block" | "epoch", value: string) => beforeWhat({ unit, relative: true, value });
  assert.equal(after("block", "1"), `${HERE} 1 block`);
  assert.equal(after("block", "1000"), `${HERE} 1,000 blocks`);
  assert.equal(after("epoch", "1 0/1"), `${HERE} 1 epoch (an epoch is about 4 hours)`);
  assert.equal(after("epoch", "180 1/2"), `${HERE} 180 epochs (an epoch is about 4 hours)`);
});

test("every sentence is exactly the one that was read and approved", () => {
  const all = (text: string) => new Map(text.split(/^== /m).slice(1).map((part) => {
    const at = part.indexOf("\n");
    return [part.slice(0, at), part.slice(at + 1).trimEnd()] as const;
  }));
  const wanted = all(readFileSync(new URL("./words/answers.txt", import.meta.url), "utf8"));
  const found = all(allText());
  for (const [name, text] of found) assert.equal(text, wanted.get(name), name);
  assert.deepEqual([...found.keys()], [...wanted.keys()]);
  assert.ok(found.size > 130);
});

test("a payment is called plain only when it's one group's money for one payee, and nothing else is to be said", () => {
  let count = 0;
  for (const [name, file] of files()) {
    const words = wordsFor(file, NOW);
    if (words.outcome !== "shown") continue;
    const answer = read(file);
    assert.ok(answer.outcome === "accepted");
    const { network, groups, inputs, outputs, fee } = show(answer.payment);
    if (words.plain !== undefined) {
      count += 1;
      assert.equal(network, "testnet", name);
      assert.equal(groups.length, 1, name);
      assert.ok(groups[0]?.kind.startsWith("multisig"), name);
      assert.ok([...inputs, ...outputs].every(({ type, data_bytes }) => type === null && data_bytes === 0), name);
      assert.equal(outputs.filter(({ label }) => label === "payment").length, 1, name);
      assert.deepEqual([words.lines.length, words.payees.length, fee.kind], [0, 1, "exact"], name);
      const paid = words.plain.outputs.filter(({ isBack }) => !isBack);
      assert.deepEqual(paid.map(({ address }) => address), words.payees[0]?.addresses.map(({ text }) => text), name);
      assert.equal(words.payees[0]?.title, `${paid[0]?.amount} to this address`, name);
      assert.equal(words.plain.payment, answer.payment.transactionHash, name);
      assert.ok(words.plain.rest.includes(ckb(fee.shannons ?? "")), name);
    } else {
      // Whatever has a warning, more than one source or more than one payee isn't.
      assert.ok(words.lines.length > 0 || words.payees.length !== 1 || words.own.length !== 1 || groups[0]?.kind.startsWith("multisig") !== true || inputs.some(({ type }) => type !== null) || outputs.some(({ type, data_bytes }) => type !== null || data_bytes > 0) || outputs.filter(({ label }) => label === "payment").length > 1, name);
    }
  }
  assert.ok(count >= 14);
});

test("a real payment on testnet: one sentence, the address, the amount, the fee and who signed", () => {
  // https://testnet.explorer.nervos.org/transaction/0x220a4dbaf9efd346994067e58bec88698fd60a6d5829c82d09d8e204e1713cf7
  const words = wordsFor(REAL, NOW);
  assert.ok(words.outcome === "shown");
  assert.equal(words.title, "This pays 100 CKB to one address, from the group's money.");
  assert.deepEqual(words.lines, []);
  assert.deepEqual(
    words.payees.map(({ title, addresses }) => [title, addresses.map(({ text }) => text)]),
    [
      [
        "100 CKB to this address",
        ["ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqvd5mtpxh5hvkv9gkfj9gmcrdg32fswrrc3cj4xs"],
      ],
    ],
  );
  assert.deepEqual(words.money.rows, [
    ["The group had", "500 CKB"],
    ["The payee gets", "100 CKB"],
    ["The fee, for a miner", "0.00000593 CKB"],
    ["The group has left", "399.99999407 CKB"],
  ]);
  assert.deepEqual(
    words.signers.map(({ title, state, members }) => [title, state, members.map(({ state: each }) => each)]),
    [["The group: 2 of 3 members have to sign", "2 have signed. That's enough.", ["Signed", "Signed", "Not signed yet"]]],
  );
  const [[, hash]] = words.details[0]?.rows as [[string, string]];
  assert.equal(hash, "0x220a4dbaf9efd346994067e58bec88698fd60a6d5829c82d09d8e204e1713cf7");
});

/** Whether one sentence can say all of a payment. Worked out here from the engine's view alone. */
function isPlain({ dropped, size }: Payment, shown: Shown): boolean {
  const { inputs, outputs, groups, network, tokens, warnings } = shown;
  const payments = outputs.filter(({ label }) => label === "payment");
  const payees = new Set(payments.map(({ lock }) => JSON.stringify(lock.script)));
  return (
    network === "testnet" &&
    groups.length === 1 &&
    groups[0]?.kind !== "carried" &&
    Number(size?.most) <= 512_000 &&
    [warnings, tokens, dropped].every((each) => each.length === 0) &&
    payees.size < 2 &&
    payments.every(({ lock, capacity_gain }) => capacity_gain === null && !isWaiting(lock.script)) &&
    outputs.every(({ type, data_bytes }) => type === null && data_bytes === 0) &&
    inputs.every(({ type, data_bytes }) => type === null && data_bytes === 0)
  );
}

/** A multisig's address with a moment in it: whatever it gets has to wait. */
const isWaiting = ({ args }: { args: string }): boolean =>
  args.length === 2 + 2 * 28 && !args.endsWith("0".repeat(16));

const shannons = (text: string): bigint => {
  const [, whole = "", part = ""] = /^([\d,]+)(?:\.(\d+))? CKB/.exec(text) ?? [];
  return BigInt(whole.replaceAll(",", "") + part.padEnd(8, "0"));
};

const STOPS = ["since-rejected", "dao-rejected", "network-conflict", "lock-form"];

const counts = { mainnet: 0, shown: 0, plain: 0, sums: 0 };

function obeysTheRules(file: Uint8Array, name: string) {
  const result = read(file);
  const words = wordsFor(file, NOW);
  if (result.outcome === "refused") return assert.equal(words.outcome, "refused", name);
  const { payment } = result;
  const shown = show(payment);
  const text = JSON.stringify(words);
  const about = `${name}: ${text.slice(0, 600)}`;
  if (shown.network === "mainnet") {
    counts.mainnet += 1;
    return assert.deepEqual(words, {
      outcome: "refused",
      title: "Ringi refuses this file.",
      text: "This payment is for mainnet. This version of Ringi works on testnet only.",
      advice: "",
      id: "network.mainnet",
    });
  }
  assert.ok(words.outcome === "shown", about);
  counts.shown += 1;
  assert.doesNotMatch(text, /undefined|NaN|\[object|null/, about);

  const plain = isPlain(payment, shown);
  assert.equal(words.lines.length === 0, plain, about);
  assert.equal(words.title.startsWith("This pays "), plain, about);
  if (plain) counts.plain += 1;

  // Every warning of the engine has its line.
  const ids = new Set(words.lines.map(({ id }) => id));
  const isStop = words.title === "Don't sign this payment.";
  const paidOut = new Set(shown.fee.dao_inputs.map(({ input }) => input));
  for (const warning of shown.warnings) {
    const isInterest = warning.id === "type-leaves" && paidOut.has(warning.input);
    const isMoot = warning.id === "time-lock" && isStop;
    if (isInterest || isMoot) continue;
    assert.ok(ids.has(warning.id), `${warning.id} in ${about}`);
    if (STOPS.includes(warning.id)) assert.ok(isStop, about);
  }
  assert.equal(ids.has("too-large"), Number(payment.size?.most) > 512_000, about);
  if (shown.network === "unknown") assert.ok(ids.has("network-unknown") || ids.has("network-conflict"), about);

  // Every output goes to an address on the screen: a payee's, or one that the money comes from.
  const textsOf = (all: PaymentWords["own"]) => all.flatMap(({ addresses }) => addresses.map((each) => each.text));
  const payees = new Set(textsOf(words.payees));
  const own = new Set(textsOf(words.own));
  for (const { lock, label } of shown.outputs) {
    const its = Object.values(lock.addresses);
    const isOwn = its.some((each) => own.has(each));
    assert.ok(isOwn || (label === "payment" && its.some((each) => payees.has(each))), about);
  }

  // The rows of the table add up.
  if (shown.fee.kind !== "exact" || BigInt(shown.fee.shannons ?? 0) < 0n) return;
  const sum = (isBefore: boolean) =>
    words.money.rows.reduce(
      (all, [label, value]) => (label.endsWith(" had") === isBefore ? all + shannons(value) : all),
      0n,
    );
  assert.equal(sum(true), sum(false), about);
  counts.sums += 1;
}

test("rules that hold for any payment", (t) => {
  for (const [name, file] of files()) obeysTheRules(file, name);
  for (let seed = 0; seed < 1000; seed++) obeysTheRules(shownFile(seed).bytes, `file ${seed}`);
  t.diagnostic(JSON.stringify(counts));
  const { mainnet, shown, plain, sums } = counts;
  assert.ok(mainnet > 200 && shown > 800 && plain > 15 && sums > 400, JSON.stringify(counts));
});
