// Who's in the group, and whose items count.

import assert from "node:assert/strict";
import { test } from "node:test";

import type { Item, Newer } from "../src/group/items.ts";
import { membersOf, type Membership } from "../src/group/members.ts";
import { keyHash, repeat } from "./build.ts";
import { groupOf } from "./chain.ts";
import { GROUP, cellAt, groupContent, idOf, itemAs, messageKey, requestContent } from "./group/items.ts";
import { Random } from "./random.ts";

const FIRST = groupContent();
const first = itemAs(GROUP, 1, "group", FIRST);
/** The creator has seat 0, and one program each has seats 1 and 2. */
const joined = [0, 1, 2].map((seat) => itemAs(10 + seat, 1, "joined", { seat, key: messageKey(seat + 1) }));
const START: readonly Item[] = [first, ...joined];
const request = (id: number, by: number) => itemAs(id, by, "request", requestContent());

function groupWith(...more: (Item | Newer)[]): Membership {
  const group = membersOf([...START, ...more], GROUP);
  assert(group !== null);
  return group;
}
const why = (group: Membership, id: number) => group.ignored.get(idOf(id));
const counted = (group: Membership) => group.items.map(({ id }) => id);

test("without its first item, nobody can say what a group is", () => {
  assert.equal(membersOf([], GROUP), null);
  assert.equal(membersOf(joined, GROUP), null);
  assert.equal(membersOf([request(0xa0, 1)], GROUP), null);
  assert.equal(membersOf([{ ...first, type: "newer" }] as unknown as Newer[], GROUP), null);
  const alone = membersOf([first], GROUP);
  assert.deepEqual(alone?.members.map(({ keys }) => keys), [[], [], []]);
  // Whoever sets a group up speaks for a seat only once an item says so.
  assert.equal(membersOf([first, request(1, 1)], GROUP)?.ignored.get(idOf(1)), "counts.stranger");
});

test("only the program that set the group up lets in and takes out", () => {
  const group = groupWith(
    itemAs(1, 2, "joined", { seat: 1, key: messageKey(8) }),
    itemAs(2, 2, "removed", { key: messageKey(3), items: [] }),
    itemAs(3, 2, "group", { ...FIRST, version: 2, name: "Ben's" }),
    itemAs(4, 9, "joined", { seat: 1, key: messageKey(9) }),
    request(5, 8),
    request(6, 3),
  );
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((id) => why(group, id)), [
    "counts.creator",
    "counts.creator",
    "counts.creator",
    "counts.creator",
    "counts.stranger",
    undefined,
  ]);
  assert.equal(group.group.name, "Orchard");
  assert.equal(group.creator, messageKey(1));
  assert.deepEqual(group.members.map(({ keys }) => keys), [[messageKey(1)], [messageKey(2)], [messageKey(3)]]);
  assert.deepEqual(group.removed, []);
});

test("items of another group, and those of a newer Ringi, count for nothing", () => {
  const group = groupWith(
    { ...request(1, 2), group: idOf(0xb0) },
    { id: idOf(2), key: messageKey(2), time: 0, group: GROUP, type: "newer" },
    { ...itemAs(3, 1, "joined", { seat: 1, key: messageKey(8) }), group: idOf(0xb0) },
  );
  assert.deepEqual([1, 2, 3].map((id) => why(group, id)), ["counts.other-group", "counts.newer", "counts.other-group"]);
  assert.equal(group.seats.has(messageKey(8)), false);
});

test("the newest version of the group says what it's called, and who sits where", () => {
  const [ada, ben, zoe] = FIRST.seats;
  assert(ada && ben && zoe);
  const renamed = { ...FIRST, version: 2, name: "Orchard 2", seats: [ada, { ...ben, name: "Ben B.", chat: "ben" }, zoe] };
  const larger = { ...FIRST, version: 3, name: "Orchard 3", seats: [...renamed.seats, { name: "Helper" }], relays: [] };
  const group = groupWith(itemAs(1, 1, "group", larger), itemAs(2, 1, "group", renamed));
  assert.equal(group.group.name, "Orchard 3");
  assert.deepEqual(group.members.map(({ name }) => name), ["Member 1", "Ben B.", "Member 3", "Helper"]);
  assert.deepEqual(group.members[1], { seat: 1, name: "Ben B.", before: ["Member 2"], signer: keyHash(12), chat: "ben", keys: [messageKey(2)] });
  assert.deepEqual(group.members[3], { seat: 3, name: "Helper", signer: null, chat: null, keys: [] });
  // Two with the same number: the lower id, whichever came first.
  const other = itemAs(7, 1, "group", { ...renamed, name: "Seven" });
  const lower = itemAs(6, 1, "group", { ...renamed, name: "Six" });
  assert.equal(groupWith(other, lower).group.name, "Six");
  assert.equal(groupWith(lower, other).group.name, "Six");
});

test("no version of the group changes its lock, or who signs from which seat", () => {
  const [ada, ben, zoe] = FIRST.seats;
  assert(ada && ben && zoe);
  const elsewhere = groupContent(groupOf("multisig-genesis"), { version: 9, name: "Elsewhere" });
  const swapped = { ...FIRST, version: 9, name: "Swapped", seats: [ben, ada, zoe] };
  const others = groupContent(groupOf("multisig-v2", 0, 2, [11, 12, 14]), { version: 9, name: "Others" });
  const moved = { ...FIRST, version: 9, name: "Moved", seats: [ada, ben, { name: "Helper" }, zoe] };
  const group = groupWith(...[elsewhere, swapped, others, moved].map((content, i) => itemAs(i + 1, 1, "group", content)));
  assert.deepEqual([1, 2, 3, 4].map((id) => why(group, id)), Array(4).fill("counts.lock"));
  assert.equal(group.group.name, "Orchard");
});

test("a seat that a later version leaves out takes nobody out", () => {
  const larger = { ...FIRST, version: 2, seats: [...FIRST.seats, { name: "Helper" }] };
  const without = { ...FIRST, version: 3, name: "Orchard 3" };
  const join = itemAs(3, 1, "joined", { seat: 3, key: messageKey(4) });
  const group = groupWith(itemAs(1, 1, "group", larger), itemAs(2, 1, "group", without), join, request(4, 4));
  assert.equal(group.group.name, "Orchard 3");
  assert.deepEqual(group.members[3], { seat: 3, name: "Helper", signer: null, chat: null, keys: [messageKey(4)] });
  assert.equal(why(group, 4), undefined);
  // As long as no version has that seat, nobody can have it.
  const early = groupWith(join, request(4, 4));
  assert.deepEqual([3, 4].map((id) => why(early, id)), ["counts.no-seat", "counts.stranger"]);
});

test("a seat can have several programs, and a program one seat", () => {
  const group = groupWith(
    itemAs(1, 1, "joined", { seat: 1, key: messageKey(8) }),
    itemAs(2, 1, "joined", { seat: 1, key: messageKey(8) }),
    itemAs(3, 1, "joined", { seat: 2, key: messageKey(8) }),
    itemAs(4, 1, "joined", { seat: 0, key: messageKey(9) }),
    itemAs(0xff, 1, "joined", { seat: 2, key: messageKey(9) }),
    // The first of its seats, whichever item has the lower id.
    itemAs(5, 1, "joined", { seat: 2, key: messageKey(7) }),
    itemAs(6, 1, "joined", { seat: 1, key: messageKey(7) }),
  );
  assert.deepEqual(group.members[1]?.keys, [messageKey(2), messageKey(7), messageKey(8)].sort());
  assert.deepEqual(group.members[0]?.keys, [messageKey(1), messageKey(9)].sort());
  assert.deepEqual(group.members[2]?.keys, [messageKey(3)]);
  const later = "counts.other-seat";
  assert.deepEqual([1, 2, 3, 4, 0xff, 5, 6].map((id) => why(group, id)), [
    undefined,
    undefined,
    later,
    undefined,
    later,
    later,
    undefined,
  ]);
});

test("of a program that was taken out, only the named items count", () => {
  const signature = {
    request: idOf(1),
    cells: [cellAt(1)],
    payment: repeat("cd", 32),
    signer: keyHash(12),
    signature: repeat("5a", 65),
  };
  const group = groupWith(
    request(1, 2),
    request(2, 2),
    request(3, 2),
    itemAs(4, 2, "refused", { request: idOf(1) }),
    // It can only come from the one who signed, whoever passes it on.
    itemAs(5, 2, "signature", signature),
    itemAs(6, 77, "signature", signature),
    itemAs(7, 1, "removed", { key: messageKey(2), items: [idOf(1)] }),
    itemAs(8, 1, "removed", { key: messageKey(2), items: [idOf(3)] }),
    // Letting the same program in once more doesn't bring it back.
    itemAs(9, 1, "joined", { seat: 1, key: messageKey(2) }),
    itemAs(20, 1, "joined", { seat: 1, key: messageKey(8) }),
    request(21, 8),
  );
  assert.deepEqual([1, 2, 3, 4, 5, 6, 21].map((id) => why(group, id)), [
    undefined,
    "counts.removed",
    undefined,
    "counts.removed",
    undefined,
    undefined,
    undefined,
  ]);
  assert.deepEqual(group.removed, [messageKey(2)]);
  assert.deepEqual(group.members[1]?.keys, [messageKey(8)]);
  assert.equal(group.seats.get(messageKey(2)), 1);
});

test("whoever set the group up can't be taken out", () => {
  const group = groupWith(itemAs(1, 1, "removed", { key: messageKey(1), items: [] }), request(2, 1));
  assert.deepEqual([1, 2].map((id) => why(group, id)), ["counts.creator-stays", undefined]);
  assert.deepEqual(group.removed, []);
});

test("a program with 2,000 items is full, and nothing of it is dropped", () => {
  const many = Array.from({ length: 1_999 }, (_, i) => request(1_000 + i, 2));
  assert.deepEqual(groupWith(...many).full, []);
  const group = groupWith(...many, { id: idOf(5), key: messageKey(2), time: 0, group: GROUP, type: "newer" }, ...many);
  assert.deepEqual(group.full, [messageKey(2)]);
  assert.equal(group.items.length, START.length + 1_999);
  // What it wrote for other groups isn't this one's business.
  const elsewhere = many.map((item) => ({ ...item, group: idOf(0xb0) }));
  assert.deepEqual(groupWith(...elsewhere, request(1, 2)).full, []);
});

test("the order of the items, and how often each came, changes nothing", () => {
  const items = [
    ...START,
    itemAs(1, 1, "group", { ...FIRST, version: 2, name: "Two" }),
    itemAs(2, 1, "group", { ...FIRST, version: 2, name: "Two as well" }),
    itemAs(3, 1, "group", { ...FIRST, version: 2, seats: [...FIRST.seats, { name: "Helper" }] }),
    itemAs(4, 1, "joined", { seat: 3, key: messageKey(5) }),
    itemAs(5, 1, "joined", { seat: 2, key: messageKey(5) }),
    itemAs(6, 1, "removed", { key: messageKey(3), items: [idOf(8)] }),
    itemAs(7, 1, "removed", { key: messageKey(3), items: [idOf(9)] }),
    ...[8, 9, 13, 14].map((id) => request(id, 3)),
    ...[15, 16].map((id) => request(id, 5)),
    request(17, 9),
  ];
  const textOf = (given: readonly Item[]): string => {
    const group = membersOf(given, GROUP);
    // As they come out: a map's order is the order in which it was filled.
    const { seats = [], ignored = [], all = [] } = group ?? {};
    const maps = { seats: [...seats], ignored: [...ignored], all: [...all] };
    return JSON.stringify({ ...group, ...maps }, (_, value) => (typeof value === "bigint" ? `${value}` : value));
  };
  const expected = textOf(items);
  const random = new Random(5);
  for (let i = 0; i < 300; i++) {
    const some = items.filter(() => random.chance(0.2));
    assert.equal(textOf(random.shuffled([...items, ...some])), expected, `${i}`);
  }
  assert.equal(counted(groupWith()).length, START.length);
});
