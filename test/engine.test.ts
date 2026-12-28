// The engine as the rest of the program sees it.

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

import { CHECKS } from "../src/engine/checks.ts";
import * as engine from "../src/engine/index.ts";
import { LIMITS } from "../src/engine/limits.ts";
import { REASONS } from "../src/engine/reasons.ts";
import { COSIGNERS, addSignatures, repeat, sample } from "./build.ts";
import { CKB, Ledger, groupOf, requestOf } from "./chain.ts";
import { encoded, textFrom, type Loose } from "./vectors.ts";

const { build, choose, finish, join, mayFollow, read, rebuild, show } = engine;

const FOLDER = new URL("../src/engine/", import.meta.url);
const SOURCES = readdirSync(FOLDER).map((name) => ({
  name,
  // Without its comments: only what runs is looked at.
  code: readFileSync(new URL(name, FOLDER), "utf8")
    .replace(/\/\*[^]*?\*\//g, "")
    .replace(/(^|\s)\/\/.*$/gm, ""),
}));

test("the engine offers eight things and nothing else", () => {
  const names = ["build", "choose", "finish", "join", "mayFollow", "read", "rebuild", "show"];
  assert.deepEqual(Object.keys(engine).toSorted(), names);
});

test("the engine imports only itself and four libraries, one of them in one place only", () => {
  const libraries = new Map<string, string[]>();
  for (const { name, code } of SOURCES) {
    assert.match(name, /^[a-z]+\.ts$/);
    assert.doesNotMatch(code, /\bimport\s*\(|\brequire\b|\bimport\.meta\b/, name);
    const from = [...code.matchAll(/\bfrom\s+"([^"]+)"|\bimport\s+"([^"]+)"/g)];
    for (const [, module = "", bare = ""] of from) {
      const path = module || bare;
      if (path.startsWith("./")) {
        assert.ok(SOURCES.some((source) => `./${source.name}` === path), path);
      } else {
        libraries.set(path, [...(libraries.get(path) ?? []), name]);
      }
    }
  }
  assert.deepEqual([...libraries.keys()].toSorted(), [
    "@noble/curves/secp256k1.js",
    "@noble/hashes/blake2.js",
    "@noble/hashes/utils.js",
    "@noble/post-quantum/slh-dsa.js",
    "@scure/base",
  ]);
  // Nobody independent has audited this one yet, so nothing else may come to lean on it.
  assert.deepEqual(libraries.get("@noble/post-quantum/slh-dsa.js"), ["slhdsa.ts"]);
});

test("the engine's code has no clock, no chance, no network, no disk and no `any`", () => {
  const outside =
    /\b(any|Date|performance|random\w*|crypto|process|globalThis|window|self|fetch|WebSocket|XMLHttpRequest|setTimeout|setInterval|setImmediate|queueMicrotask|console|eval|Function|Buffer|localStorage|navigator|Intl|toLocale\w*|localeCompare)\b/;
  for (const { name, code } of SOURCES) {
    const strings = code.replace(/"(?:[^"\\]|\\.)*"/g, '""');
    assert.equal(strings.match(outside)?.[0], undefined, name);
    assert.doesNotMatch(code, /@ts-(ignore|expect-error|nocheck)/, name);
  }
});

/** Everything that can be reached from a value. */
function* reach(value: unknown): Generator<object> {
  if (typeof value !== "object" || value === null) return;
  yield value;
  for (const key of Reflect.ownKeys(value)) {
    yield* reach((value as Record<PropertyKey, unknown>)[key]);
  }
}

/** Checks that nothing in these values can be changed, and that there's nothing in them but data. */
function assertPlain(...values: unknown[]): Set<object> {
  const reached = new Set(values.flatMap((value) => [...reach(value)]));
  for (const each of reached) {
    assert.ok(Object.isFrozen(each));
    const plain = [Object.prototype, Array.prototype];
    assert.ok(plain.includes(Object.getPrototypeOf(each)));
  }
  return reached;
}

test("nothing of a payment can be changed, and it's plain data", () => {
  const file = sample();
  addSignatures(file, 0, 1);
  addSignatures(file, 1, ...COSIGNERS);
  file.signatures[repeat("99", 32)] = { [repeat("11", 20)]: repeat("00", 65) };
  const result = read(encoded(file));
  assert.ok(result.outcome === "accepted");
  const { payment } = result;
  const finished = finish(payment);
  assert.ok(finished.outcome === "finished");
  const shown = show(payment);
  const reached = assertPlain(result, finished, shown);
  const [output] = finished.transaction.outputs;
  const { balance } = shown.groups[1] ?? {};
  for (const deep of [
    ...[payment.groups[1]?.inputs, payment.dropped[0], output?.lock],
    ...[shown.outputs[0]?.lock.addresses, shown.fee.dao_inputs[0], balance?.[0], shown.warnings[0]],
  ]) {
    assert.ok(deep !== undefined && reached.has(deep));
  }
});

test("nothing of an answer about a new payment can be changed, and it's plain data", () => {
  const { lock } = groupOf();
  const ledger = new Ledger();
  ledger.add(100, 1, { lock, shannons: 1000n * CKB });
  ledger.add(990, 1, { lock, shannons: 1000n * CKB });
  const node = ledger.at(1000);
  const [chosen, wait, cannot] = [100n, 1500n, 2000n].map((amount) => choose(requestOf({ amount: amount * CKB }), [node, node]));
  assert.ok(chosen?.outcome === "chosen" && wait?.outcome === "wait" && cannot?.outcome === "can't");
  const built = build(requestOf(), chosen.cells, ledger.transactions);
  assert.ok(built.outcome === "built" && Object.isFrozen(built));
  const { payment } = built;
  const allowed = mayFollow(payment, []);
  assert.equal(allowed.outcome, "allowed");
  const names = chosen.cells.map(({ out_point }) => out_point);
  const again = rebuild(requestOf({ first: names[0] ?? null }), names, ledger.transactions);
  assert.ok(again.outcome === "built" && Object.isFrozen(again));
  const nothing = [build(requestOf(), [], new Map()), rebuild(requestOf(), [], new Map())];
  const reached = assertPlain(chosen, wait, cannot, payment, show(payment), allowed, again.payment, ...nothing);
  for (const deep of [chosen.cells[0]?.output.lock, chosen.cells[0]?.out_point, cannot.amounts, payment.groups[0]]) {
    assert.ok(deep !== undefined && reached.has(deep));
  }
  // The file is the caller's. What the engine holds isn't tied to it.
  const before = JSON.stringify([payment, show(payment), finish(payment)]);
  built.file.fill(0);
  assert.equal(JSON.stringify([payment, show(payment), finish(payment)]), before);
});

test("a refusal says why, and nothing of what's in the file", () => {
  const file = sample();
  file.transaction.outputs[0].lock.args = "0x5ec2e7";
  file.transaction.outputs_data.pop();
  const why = {
    outcome: "refused",
    check: "transaction.outputs-data",
    sentence: CHECKS["transaction.outputs-data"],
  };
  const refusals = [read(encoded(file)), join([encoded(sample()), encoded(file)])];
  assert.deepEqual(refusals, [why, { ...why, file: 1 }]);
  assert.ok(refusals.every((refusal) => Object.isFrozen(refusal)));
});

test("every check and every other reason has one plain sentence of its own", () => {
  const sentences = [...Object.values(CHECKS), ...Object.values(REASONS)];
  assert.equal(new Set(sentences).size, sentences.length);
  for (const sentence of sentences) {
    assert.match(sentence, /^[A-Z][^\n]{10,140}\.$/);
  }
});

test("only a payment that the engine accepted can be finished or shown", () => {
  const file = sample();
  addSignatures(file, 0, 1);
  addSignatures(file, 1, 11, 12);
  const result = read(encoded(file));
  assert.ok(result.outcome === "accepted");
  const { payment } = result;
  assert.equal(finish(payment).outcome, "finished");
  for (const forged of [
    { ...payment },
    structuredClone(payment),
    Object.create(payment),
    { ...payment, ready: true, unsignedId: repeat("00", 32) },
    {},
    result,
  ]) {
    for (const use of [finish, show]) {
      assert.throws(() => use(forged as Loose), {
        name: "TypeError",
        message: "this isn't a payment that the engine accepted",
      });
    }
  }
});

test("a file changed after it was read changes nothing", () => {
  const file = sample();
  addSignatures(file, 0, 1);
  addSignatures(file, 1, 11, 12);
  const bytes = encoded(file);
  const result = read(bytes);
  assert.ok(result.outcome === "accepted");
  const before = JSON.stringify([result, finish(result.payment)]);
  bytes.fill(0);
  assert.equal(JSON.stringify([result, finish(result.payment)]), before);
  // The bytes that a join hands out are the caller's; the payment beside them isn't tied to them either.
  const joined = join([encoded(file)]);
  assert.ok(joined.outcome === "joined");
  joined.file.fill(0);
  assert.equal(JSON.stringify(finish(joined.payment)), JSON.stringify(finish(result.payment)));
});

test("a failure inside the engine is a refusal, not an exception", () => {
  const broken = new Proxy(encoded(sample()), {
    get(target, key) {
      if (key === "subarray") throw new RangeError("Maximum call stack size exceeded");
      return Reflect.get(target, key, target);
    },
  });
  for (const result of [read(broken), join([broken])]) {
    assert.ok(result.outcome === "refused");
    assert.equal(result.check, "reader.failed");
    assert.ok(!JSON.stringify(result).includes("stack"));
  }
});

test("a file of exactly 4 MiB is read, and one byte more isn't", () => {
  // The last witness takes the room that's left. Bytes are two digits each, so a version of one digit more or less
  // makes the size even or odd.
  const outcomeAt = (size: number) => {
    const file = sample();
    file.transaction.witnesses[3] = "0x";
    if ((size - textFrom(file).length) % 2 !== 0) file.transaction.version = "0x10";
    const room = size - textFrom(file).length;
    file.transaction.witnesses[3] = repeat("ab", room / 2);
    const bytes = encoded(file);
    assert.equal(bytes.length, size);
    const result = read(bytes);
    return result.outcome === "refused" ? result.check : result.outcome;
  };
  assert.equal(outcomeAt(LIMITS.fileBytes), "accepted");
  assert.equal(outcomeAt(LIMITS.fileBytes + 1), "limit.file-size");
});
