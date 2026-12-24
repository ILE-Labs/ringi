// Whose signature counts, and when there are enough: always by the engine, never by what an item says.

import assert from "node:assert/strict";
import { test } from "node:test";

import type { GroupSettings, Hex, KnownGroup, RawTransaction } from "../src/engine/index.ts";
import { read, rebuild } from "../src/engine/index.ts";
import { bytesOf, canonicalText, readCanonical } from "../src/engine/json.ts";
import type { Item } from "../src/group/items.ts";
import { membersOf, type Membership } from "../src/group/members.ts";
import { chainOf } from "../src/group/path.ts";
import { paymentRequestOf } from "../src/group/requests.ts";
import { ENGINE, signaturesOf, type Checked, type Engine } from "../src/group/signatures.ts";
import { signersOf } from "../src/group/signers.ts";
import type { Contents } from "../src/group/types.ts";
import { keyHash, repeat, sign, twin } from "./build.ts";
import { CKB, KINDS, groupOf, keyOf } from "./chain.ts";
import { GROUP, groupContent, idOf, itemAs, messageKey, requestContent } from "./group/items.ts";
import { TestChain } from "./group/ledger.ts";
import { makePayment, signatureItem, signatureOn, signerAt } from "./group/signing.ts";
import { Random } from "./random.ts";

const REQUEST = 1;

function groupWith(settings: GroupSettings, ...items: Item[]): Membership {
  const start = itemAs(GROUP, 1, "group", groupContent(settings));
  const joined = settings.config.public_key_hashes.map((_, seat) =>
    itemAs(0xd000 + seat, 1, "joined", { seat, key: messageKey(seat + 1) }),
  );
  const group = membersOf([start, ...joined, ...items], GROUP);
  assert(group !== null);
  return group;
}

/** A group with some money, one request, and the payment for it. */
function scene(settings: GroupSettings = groupOf(), cells = 2, shannons = 90n * CKB) {
  const chain = new TestChain();
  for (let i = 0; i < cells; i++) chain.pay({ lock: settings.lock, shannons });
  chain.mine(30);
  const [first] = chain.says(settings.lock).there;
  assert(first !== undefined);
  const request = itemAs(REQUEST, 2, "request", requestContent({ first }));
  const group = groupWith(settings, request);
  const made = makePayment(paymentRequestOf(request, group, first), chain);
  return { chain, first, request, group, made, settings };
}

interface Given {
  readonly transactions?: ReadonlyMap<Hex, RawTransaction>;
  readonly checked?: Map<string, Checked>;
  readonly engine?: Engine;
}
const checkerOf = ({ chain, group }: Pick<ReturnType<typeof scene>, "chain" | "group">, given: Given = {}) =>
  signaturesOf(group, { transactions: chain.transactions, ...given }, chainOf([chain.says(group.group.lock), null]));

/** An engine that counts how often it's asked. */
function counting() {
  const asked = { rebuild: 0, signerOf: 0 };
  const engine: Engine = {
    ...ENGINE,
    rebuild: (...args) => ((asked.rebuild += 1), rebuild(...args)),
    signerOf: (...args) => ((asked.signerOf += 1), ENGINE.signerOf(...args)),
  };
  return { asked, engine };
}

test("the message that every member signs is the engine's own, for every lock and any number of cells", () => {
  const random = new Random(3);
  for (const kind of KINDS) {
    for (const cells of [1, 2, 3, 40, 100]) {
      const keys = random.shuffled([11, 12, 13, 14, 15]).slice(0, random.int(2, 5));
      const threshold = random.int(1, keys.length);
      const settings = groupOf(kind, random.int(0, threshold), threshold, keys);
      // All of the money, so that every cell is needed.
      const chain = new TestChain();
      for (let i = 0; i < cells; i++) chain.pay({ lock: settings.lock, shannons: 200n * CKB });
      chain.mine(30);
      const amount = 200n * CKB * BigInt(cells) - 70n * CKB;
      const request = { group: settings, payee: requestContent().payee, amount, first: null };
      const { payment, message, cells: spent } = makePayment(request, chain);
      assert.equal(spent.length, cells);
      assert.equal(ENGINE.messageOf(settings, payment, cells), message, `${kind} ${cells}`);
      assert.notEqual(ENGINE.messageOf(settings, payment, cells + 1), message);
    }
  }
});

test("a member's signature on the request's own payment is right", () => {
  for (const kind of KINDS) {
    const all = scene(groupOf(kind));
    const checker = checkerOf(all);
    for (const position of [0, 1, 2]) {
      const item = signatureItem(10 + position, all.made, idOf(REQUEST), all.settings, position);
      assert.equal(checker.isMembers(item), true, kind);
      assert.equal(checker.isRight(item, all.request), true, kind);
    }
    assert.equal(checker.wanted.size, 0);
  }
});

test("a signature that isn't theirs counts for nothing, whatever the item says", () => {
  const all = scene();
  const { made, settings, request } = all;
  const good = signatureOn(made, idOf(REQUEST), signerAt(settings, 0));
  const lastByte = good.signature.slice(-2);
  const forged: Record<string, Partial<Contents["signature"]>> = {
    "somebody else's name": { signer: signerAt(settings, 1) },
    "nobody's name": { signer: keyHash(99) },
    "a stranger's signature": { signer: keyHash(99), signature: sign(made.message, 99) },
    "a signature over something else": { signature: sign(repeat("11", 32), keyOf(good.signer)) },
    "rubbish": { signature: repeat("ff", 65) },
    "nothing": { signature: repeat("00", 65) },
    "another recovery number": { signature: `${good.signature.slice(0, -2)}${lastByte === "00" ? "01" : "00"}` as Hex },
    "a recovery number that there isn't": { signature: `${good.signature.slice(0, -2)}09` as Hex },
    "another payment's hash": { payment: repeat("cd", 32) },
    "a cell less": { cells: good.cells.slice(1) },
    "no cells": { cells: [] },
  };
  const { engine, asked } = counting();
  const checker = checkerOf(all, { engine });
  for (const [i, [name, changes]] of Object.entries(forged).entries()) {
    const item = itemAs(20 + i, 1, "signature", { ...good, ...changes });
    assert.equal(checker.isMembers(item), false, name);
    assert.equal(checker.isRight(item, request), false, name);
  }
  // A member can sign anything with their own key, also a payment out of nothing. It's for no request.
  const empty = { ...good, cells: [], signature: sign(ENGINE.messageOf(settings, made.payment, 0), keyOf(good.signer)) };
  assert.equal(checker.isRight(itemAs(41, 1, "signature", empty), request), false);
  // Nobody can make others build payments with signatures that they made up.
  assert.equal(asked.rebuild, 0);
  // The other valid form of a signature comes from the same key: the engine writes it into the file in its one form.
  const other = itemAs(40, 1, "signature", { ...good, signature: twin(good.signature) });
  assert.equal(checker.isRight(other, request), true);
});

test("a member's signature on another payment than the request's isn't right", () => {
  const all = scene(groupOf(), 3);
  const { chain, group, first, made, settings } = all;
  const others: Record<string, Partial<Contents["request"]>> = {
    "a shannon more": { amount: 100n * CKB + 1n },
    "another payee": { payee: requestContent().payee, amount: 80n * CKB },
  };
  for (const [name, changes] of Object.entries(others)) {
    // They signed a payment, and say that it's for this request.
    const request = itemAs(REQUEST, 2, "request", requestContent({ first, ...changes }));
    const item = signatureItem(10, made, idOf(REQUEST), settings, 0);
    const checker = checkerOf(all);
    assert.equal(checker.isMembers(item), true, name);
    assert.equal(checker.isRight(item, request), false, name);
    assert.equal(checker.isMembers(item), true, "it's theirs all the same");
  }
  // The same cells in another order make another payment: the hash can't fit both.
  const reversed = { ...signatureOn(made, idOf(REQUEST), signerAt(settings, 0)) };
  const item = itemAs(11, 1, "signature", { ...reversed, cells: reversed.cells.toReversed() });
  const checker = checkerOf({ chain, group });
  assert.equal(checker.isMembers(item), true);
  assert.equal(checker.isRight(item, all.request), false);
  // Not for a request that it doesn't name, though the payment would be the same.
  const twinRequest = itemAs(2, 2, "request", requestContent({ first }));
  const right = signatureItem(12, made, idOf(REQUEST), settings, 0);
  assert.equal(checker.isRight(right, twinRequest), false);
  assert.equal(checker.isRight(right, all.request), true, "and that look spoils nothing");
});

test("without an earlier transaction nothing is said, and the answer names it", () => {
  const all = scene();
  const { made, settings, request, chain } = all;
  const item = signatureItem(10, made, idOf(REQUEST), settings, 0);
  const [one, two] = made.cells.map(({ out_point }) => out_point.tx_hash) as [Hex, Hex];
  const only = (...hashes: Hex[]) => new Map([...chain.transactions].filter(([hash]) => hashes.includes(hash)));
  const checked = new Map<string, Checked>();
  const none = checkerOf(all, { transactions: new Map(), checked });
  assert.equal(none.isRight(item, request), null);
  assert.deepEqual([...none.wanted].sort(), [one, two].sort());
  const half = checkerOf(all, { transactions: only(one), checked });
  assert.equal(half.isRight(item, request), null);
  assert.deepEqual([...half.wanted], [two]);
  // One that isn't what its hash says is as good as missing. Nobody knows which it is, so all of them are fetched.
  const wrong = new Map(chain.transactions);
  wrong.set(one, wrong.get(two) as RawTransaction);
  const damaged = checkerOf(all, { transactions: wrong, checked });
  assert.equal(damaged.isRight(item, request), null);
  assert.deepEqual([...damaged.wanted].sort(), [one, two].sort());
  const whole = checkerOf(all, { checked });
  assert.equal(whole.isRight(item, request), true);
  assert.equal(whole.wanted.size, 0);
});

test("the group's own past needs no fetching", () => {
  const all = scene(groupOf(), 1, 300n * CKB);
  const { chain, group, made, settings, request } = all;
  const built = rebuild(paymentRequestOf(request, group, all.first), made.cells.map(({ out_point }) => out_point), chain.transactions);
  assert(built.outcome === "built");
  chain.block(JSON.parse(new TextDecoder().decode(built.file)).transaction);
  chain.mine(30);
  const next = itemAs(2, 2, "request", requestContent({ first: all.first, amount: 61n * CKB }));
  const later = groupWith(settings, next);
  const { cells } = chain.says(settings.lock);
  const [back] = cells;
  assert(back !== undefined);
  assert.equal(back.out_point.tx_hash, made.payment);
  const following = makePayment(paymentRequestOf(next, later, back.out_point), chain);
  const checker = checkerOf({ chain, group: later }, { transactions: new Map() });
  assert.equal(checker.isRight(signatureItem(10, following, idOf(2), settings, 0), next), true);
});

test("what was found out before is only quicker, never different", () => {
  const all = scene();
  const { made, settings, request } = all;
  const items = [0, 1, 2].map((position) => signatureItem(10 + position, made, idOf(REQUEST), settings, position));
  items.push(itemAs(20, 1, "signature", { ...signatureOn(made, idOf(REQUEST), signerAt(settings, 0)), signer: keyHash(12) }));
  const other = itemAs(REQUEST, 2, "request", requestContent({ first: all.first, amount: 99n * CKB }));
  for (const each of [request, other]) {
    const checked = new Map<string, Checked>();
    const { engine, asked } = counting();
    const look = () => {
      const checker = checkerOf(all, { checked, engine });
      return items.map((item) => [checker.isMembers(item), checker.isRight(item, each), checker.isMembers(item)]);
    };
    const first = look();
    // Three members signed one payment: it's made once.
    assert.deepEqual(asked, { rebuild: 1, signerOf: 4 });
    assert.deepEqual(look(), first);
    assert.deepEqual(asked, { rebuild: 1, signerOf: 4 });
    const fresh = checkerOf(all);
    assert.deepEqual(items.map((item) => [fresh.isMembers(item), fresh.isRight(item, each), fresh.isMembers(item)]), first);
  }
});

test("there are enough signatures exactly when the engine can finish the payment", () => {
  const random = new Random(8);
  let complete = 0;
  let rejected = 0;
  for (let i = 0; i < 24; i++) {
    // Some with 11 members and more: the first multisig lock doesn't take the signature at position 10, nor at 18.
    const keys = random.shuffled(Array.from({ length: 24 }, (_, k) => k + 1)).slice(0, random.pick([1, 2, 3, 4, 5, 11, 12, 19]));
    const threshold = random.int(1, Math.min(keys.length, 4));
    const settings = groupOf(random.pick(KINDS), random.int(0, threshold), threshold, keys);
    const signers = signersOf(settings);
    const chain = new TestChain();
    const [first = null] = chain.pay({ lock: settings.lock, shannons: 500n * CKB });
    chain.mine(30);
    const made = makePayment({ group: settings, payee: requestContent().payee, amount: 100n * CKB, first }, chain);
    const built = rebuild({ group: settings, payee: requestContent().payee, amount: 100n * CKB, first }, made.cells.map(({ out_point }) => out_point), chain.transactions);
    assert(built.outcome === "built");
    const [{ lockHash }] = built.payment.groups as [KnownGroup];
    const members = settings.config.public_key_hashes;
    for (let j = 0; j < 4; j++) {
      const signed = new Set(random.shuffled(members).slice(0, random.int(0, Math.min(members.length, threshold + 2))));
      const entries = new Map([...signed].map((key) => [key, sign(made.message, keyOf(key))]));
      const sheet = new Map(readCanonical(new TextDecoder().decode(built.file)) as ReadonlyMap<string, never>);
      sheet.set("signatures", (entries.size === 0 ? new Map() : new Map([[lockHash, entries]])) as never);
      const accepted = read(bytesOf(canonicalText(sheet)));
      assert(accepted.outcome === "accepted");
      const [found] = accepted.payment.groups as [KnownGroup];
      assert.equal(found.signed.length, signed.size);
      assert.equal(signers.isEnough(signed), found.ready);
      complete += Number(found.ready);
      rejected += found.rejected.length;
      // It takes exactly as many more as it says: the required ones first, then anybody.
      const missing = signers.missingWith(signed);
      assert.equal(missing === 0, found.ready);
      const order = [...signers.usable].sort((a, b) => Number(signers.required.has(b)) - Number(signers.required.has(a)));
      const left = order.filter((key) => !signed.has(key));
      assert(signers.isEnough(new Set([...signed, ...left.slice(0, missing)])));
      if (missing > 0) assert(!signers.isEnough(new Set([...signed, ...left.slice(0, missing - 1)])));
      for (const position of found.rejected) assert(!signers.usable.includes(members[position] as Hex));
    }
  }
  assert(complete > 20, `${complete}`);
  assert(rejected > 2, `${rejected}`);
});
