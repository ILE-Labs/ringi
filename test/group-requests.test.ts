// Which requests count, and which of them are versions of one another.

import assert from "node:assert/strict";
import { test } from "node:test";

import { encodeAddress } from "../src/engine/address.ts";
import type { Item, Newer } from "../src/group/items.ts";
import { membersOf } from "../src/group/members.ts";
import { requestsOf } from "../src/group/requests.ts";
import type { Contents } from "../src/group/types.ts";
import { singleKey } from "./build.ts";
import { CKB, PAYEE, addressOf, groupOf } from "./chain.ts";
import { GROUP, groupContent, idOf, itemAs, messageKey, requestContent } from "./group/items.ts";
import { Random } from "./random.ts";

const START = [
  itemAs(GROUP, 1, "group", groupContent()),
  ...[0, 1, 2].map((seat) => itemAs(0xd0 + seat, 1, "joined", { seat, key: messageKey(seat + 1) })),
];
const request = (id: number, by: number, earlier: readonly number[] = [], changes: Partial<Contents["request"]> = {}) =>
  itemAs(id, by, "request", requestContent({ earlier: earlier.map(idOf), ...changes }));

const found = (...items: (Item | Newer)[]) => {
  const group = membersOf([...START, ...items], GROUP);
  assert(group !== null);
  return requestsOf(group);
};
/** The families as the numbers of their versions, with a star for each that was corrected. */
const families = (...items: (Item | Newer)[]) =>
  found(...items).families.map((family) =>
    family.map(({ id, isCorrected }) => `${Number(`0x${id}`)}${isCorrected ? "*" : ""}`).join(" "),
  );
const ignored = (...items: (Item | Newer)[]) =>
  Object.fromEntries([...found(...items).ignored].map(([id, { reason }]) => [Number(`0x${id}`), reason]));

test("a request stands alone until its own program corrects it", () => {
  assert.deepEqual(families(request(1, 2), request(2, 2), request(3, 3)), ["1", "2", "3"]);
  assert.deepEqual(families(request(1, 2), request(2, 2, [1]), request(3, 3)), ["1* 2", "3"]);
  assert.deepEqual(families(request(1, 2), request(2, 2, [1]), request(3, 2, [1, 2])), ["1* 2* 3"]);
  // Two corrections that don't know of each other: both are the latest.
  assert.deepEqual(families(request(1, 2), request(2, 2, [1]), request(3, 2, [1])), ["1* 2 3"]);
  // Whichever has the lower id.
  assert.deepEqual(families(request(9, 2), request(2, 2, [9])), ["2 9*"]);
});

test("versions belong together also when one in between is lost", () => {
  assert.deepEqual(families(request(1, 2), request(3, 2, [1, 2])), ["1* 3"]);
  assert.deepEqual(families(request(2, 2, [1]), request(3, 2, [1])), ["2 3"]);
  assert.deepEqual(families(request(4, 2, [1, 2]), request(5, 2, [2, 3]), request(6, 2, [3])), ["4 5 6"]);
  // The same missing one, named by two programs: at most one of them can have made it.
  assert.deepEqual(families(request(2, 2, [1]), request(3, 3, [1])), ["2", "3"]);
});

test("nobody corrects somebody else's request", () => {
  const [ben, zoe] = [request(1, 2), request(2, 3, [1])];
  assert.deepEqual(families(ben, zoe), ["1"]);
  assert.deepEqual(ignored(ben, zoe), { 2: "counts.not-own" });
  // Before the one that it names has come, nobody can know.
  assert.deepEqual(families(zoe), ["2"]);
  // Not from another program of the same seat either.
  const second = itemAs(0xd5, 1, "joined", { seat: 1, key: messageKey(8) });
  assert.deepEqual(ignored(second, ben, request(2, 8, [1])), { 2: "counts.not-own" });
  // Together with one of its own it counts for nothing as well.
  assert.deepEqual(ignored(ben, request(3, 3), request(4, 3, [1, 3])), { 4: "counts.not-own" });
  assert.deepEqual(families(ben, request(3, 3), request(4, 3, [1, 3])), ["1", "3"]);
});

test("only a request can be corrected", () => {
  const refused = itemAs(1, 2, "refused", { request: idOf(9) });
  assert.deepEqual(ignored(refused, request(2, 2, [1])), { 2: "counts.not-own" });
  const elsewhere = { ...request(1, 3), group: idOf(0xb0) };
  assert.deepEqual(ignored(elsewhere, request(2, 2, [1])), { 2: "counts.not-own" });
  // One that a newer Ringi made may be a request. Somebody else's isn't this program's in any case.
  const newer = (by: number): Newer => ({ id: idOf(1), key: messageKey(by), time: 0, group: GROUP, type: "newer" });
  assert.deepEqual(families(newer(2), request(2, 2, [1])), ["2"]);
  assert.deepEqual(ignored(newer(3), request(2, 2, [1])), { 2: "counts.not-own" });
});

test("a correction that doesn't count corrects nothing", () => {
  const removed = itemAs(0xd6, 1, "removed", { key: messageKey(2), items: [idOf(1)] });
  assert.deepEqual(families(request(1, 2), request(2, 2, [1]), removed), ["1"]);
  assert.deepEqual(families(request(1, 2), request(2, 2, [1], { payee: addressOf(groupOf().lock) })), ["1"]);
  // The later one of two may be the one that still counts.
  const other = itemAs(0xd6, 1, "removed", { key: messageKey(2), items: [idOf(2)] });
  assert.deepEqual(families(request(1, 2), request(2, 2, [1]), other), ["2"]);
});

test("a request that nobody could ever pay counts for nothing, with the engine's own reason", () => {
  const changes: readonly [string, Partial<Contents["request"]>][] = [
    ["payee.own", { payee: addressOf(groupOf().lock) }],
    ["payee.not-address", { payee: "ckt1rubbish" }],
    ["payee.mainnet", { payee: encodeAddress(PAYEE, "mainnet") }],
    ["payee.args-length", { payee: addressOf({ ...PAYEE, args: "0x12" }) }],
    ["amount.too-small", { amount: 60n * CKB }],
  ];
  for (const [reason, change] of changes) {
    assert.deepEqual(families(request(1, 2, [], change)), [], reason);
    assert.deepEqual(ignored(request(1, 2, [], change)), { 1: reason });
  }
  // More than there is can come in some day.
  assert.deepEqual(families(request(1, 2, [], { amount: 2n ** 64n - 1n })), ["1"]);
});

test("a version knows who asked, which lock it pays, and how much", () => {
  const [[version] = []] = found(request(1, 3, [], { payee: addressOf(singleKey(9)), amount: 77n * CKB })).families;
  assert.deepEqual([version?.seat, version?.payee, version?.amount], [2, singleKey(9), 77n * CKB]);
  // The engine takes one spelling of each address, so nobody can write one in another way.
  assert.deepEqual(ignored(request(1, 3, [], { payee: addressOf(PAYEE).toUpperCase() })), { 1: "payee.not-address" });
});

test("the order of the items changes nothing", () => {
  const items = [
    ...START,
    request(1, 2),
    request(2, 2, [1]),
    request(3, 2, [1, 2]),
    request(5, 2, [4]),
    request(6, 2, [4]),
    request(7, 3, [1]),
    request(8, 3),
    request(9, 3, [8, 0x0a]),
    request(0x0b, 3, [0x0a]),
    itemAs(0xd6, 1, "removed", { key: messageKey(3), items: [8, 9, 0x0b].map(idOf) }),
  ];
  const textOf = (given: readonly Item[]): string => {
    const group = membersOf(given, GROUP);
    assert(group !== null);
    const { families: all, ignored: not } = requestsOf(group);
    return JSON.stringify([all, [...not]], (_, value) => (typeof value === "bigint" ? `${value}` : value));
  };
  const expected = textOf(items);
  const random = new Random(9);
  for (let i = 0; i < 300; i++) assert.equal(textOf(random.shuffled([...items, ...items.slice(5, 9)])), expected);
});
