// Where a request's path stands, by what the nodes say.

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  chainOf,
  isSamePlace,
  nameOf,
  pathFrom,
  sightingOf,
  viewOf,
  type NodeSays,
  type Path,
} from "../src/group/path.ts";
import { UNKNOWN_LOCK, singleKey } from "./build.ts";
import { CKB, PAYEE, groupOf } from "./chain.ts";
import { OWN, cellOf, hashOf, nodeSays, past } from "./group/past.ts";
import { Random } from "./random.ts";

const paid = { lock: PAYEE, shannons: 100n * CKB };
const back = { lock: OWN, shannons: 900n * CKB };
const FIRST = cellOf(1);
const from = (says: NodeSays, first = FIRST): Path => pathFrom(first, viewOf(says), OWN);
const hashes = ({ payments }: Path) => payments.map(({ hash }) => hash);
const place = ({ at, isThere }: Path) => [at === null ? null : nameOf(at), isThere];

test("a path stands at its first cell until something spends it", () => {
  const path = from(nodeSays(50, { there: [FIRST, cellOf(2)] }));
  assert.deepEqual([hashes(path), place(path)], [[], [nameOf(FIRST), true]]);
});

test("whatever spent the cell, the path goes on with the first plain cell that came back", () => {
  const token = { ...back, type: UNKNOWN_LOCK };
  const note = { ...back, data: "0x00" } as const;
  const other = { ...back, lock: groupOf("multisig-genesis").lock };
  const history = [
    past(10, 20, [cellOf(7), FIRST], [paid, token, note, other, back, back]),
    // The path doesn't go here: this spends the second cell that came back.
    past(11, 21, [cellOf(10, 5)], [paid, back]),
    past(12, 22, [cellOf(10, 4), cellOf(11, 1)], [back, paid]),
  ];
  const path = from(nodeSays(50, { there: [cellOf(12)], past: history }));
  assert.deepEqual(hashes(path), [hashOf(10), hashOf(12)]);
  assert.deepEqual(place(path), [nameOf(cellOf(12)), true]);
  assert.deepEqual(from(nodeSays(50, { there: [cellOf(10, 4)], past: history.slice(0, 1) })).at, cellOf(10, 4));
});

test("a path ends with the payment that gave nothing back", () => {
  for (const gives of [[paid], [], [{ ...back, data: "0x00" as const }], [{ ...back, type: UNKNOWN_LOCK }], [{ ...back, lock: singleKey(3) }]]) {
    const path = from(nodeSays(50, { past: [past(10, 20, [FIRST], gives)] }));
    assert.deepEqual([hashes(path), place(path)], [[hashOf(10)], [null, false]]);
  }
});

test("only the list of what's there says whether a cell is there", () => {
  // A node that leaves out of its cells what a waiting payment spends.
  const hidden = from(nodeSays(50, { there: [FIRST, cellOf(2)], cells: [cellOf(2)] }));
  assert.deepEqual(place(hidden), [nameOf(FIRST), true]);
  const gone = from(nodeSays(50, { there: [cellOf(2)], cells: [FIRST, cellOf(2)] }));
  assert.deepEqual([hashes(gone), place(gone)], [[], [nameOf(FIRST), false]]);
  const view = viewOf(nodeSays(50, { there: [FIRST, cellOf(2)], cells: [cellOf(2)] }));
  assert.deepEqual([view.there.has(nameOf(FIRST)), view.listed.has(nameOf(FIRST))], [true, false]);
});

test("the order in which a node tells its past changes nothing", () => {
  const history = Array.from({ length: 12 }, (_, i) =>
    past(10 + i, 20 + (i >> 1), [i === 0 ? FIRST : cellOf(9 + i, 1)], [paid, back], i % 2),
  );
  const expected = from(nodeSays(50, { there: [cellOf(21, 1)], past: history }));
  assert.equal(expected.payments.length, 12);
  const random = new Random(1);
  for (let i = 0; i < 50; i++) {
    const says = nodeSays(50, { there: [cellOf(21, 1)], past: random.shuffled([...history, ...history.slice(3, 6)]) });
    assert.deepEqual(from(says), expected);
  }
});

test("a node that contradicts itself gets an answer all the same, and the same one each time", () => {
  // The same cell spent twice: the one that comes first in the chain stays.
  const twice = [past(11, 21, [FIRST], [back]), past(10, 20, [FIRST], [paid, back])];
  for (const history of [twice, twice.toReversed()]) {
    assert.deepEqual(hashes(from(nodeSays(50, { past: history }))), [hashOf(10)]);
  }
  // The same payment in two blocks: the first one.
  const again = [past(10, 25, [FIRST], [paid, back]), past(10, 20, [FIRST], [paid, back])];
  for (const history of [again, again.toReversed()]) {
    assert.equal(sightingOf(hashOf(10), chainOf([nodeSays(50, { past: history }), null]))?.block.number, 20n);
  }
  // Hashes that nobody checked can lead in a circle.
  const circle = [past(10, 20, [FIRST, cellOf(11)], [back]), past(11, 21, [cellOf(10)], [back])];
  const path = from(nodeSays(50, { past: circle }));
  assert.deepEqual([hashes(path), place(path)], [[hashOf(10), hashOf(11)], [null, false]]);
  // An output without its data isn't a cell that can be told from others.
  const short = past(10, 20, [FIRST], [back]);
  const without = { ...short, transaction: { ...short.transaction, outputs_data: [] } };
  assert.equal(from(nodeSays(50, { past: [without] })).at, null);
});

test("two nodes have a path at the same place, or they don't", () => {
  const one = past(10, 20, [FIRST], [paid, back]);
  const end = past(11, 21, [cellOf(10, 1)], [paid]);
  const otherEnd = past(12, 21, [cellOf(10, 1)], [paid]);
  const standing = from(nodeSays(50, { there: [FIRST] }));
  const missing = from(nodeSays(50));
  const further = from(nodeSays(50, { there: [cellOf(10, 1)], past: [one] }));
  const ended = from(nodeSays(50, { past: [one, end] }));
  const endedOtherwise = from(nodeSays(50, { past: [one, otherEnd] }));
  const all = [standing, missing, further, ended, endedOtherwise];
  for (const [i, a] of all.entries()) for (const [j, b] of all.entries()) assert.equal(isSamePlace(a, b), i === j, `${i} ${j}`);
});

test("a payment is settled when both nodes have it in the same block, 24 deep by the one behind", () => {
  const history = [past(10, 20, [FIRST], [paid, back])];
  const at = (...nodes: (NodeSays | null)[]) => {
    const seen = sightingOf(hashOf(10), chainOf(nodes));
    if (seen === null) return null;
    const { past: told, ...sighting } = seen;
    assert.equal(told.block, sighting.block);
    return sighting;
  };
  const node = (tip: number, told = history) => nodeSays(tip, { past: told });
  const [{ block }] = history as [(typeof history)[0]];
  assert.deepEqual(at(node(44), node(44)), { block, depth: 24n, byBoth: true, isSettled: true });
  assert.deepEqual(at(node(43), node(99)), { block, depth: 23n, byBoth: true, isSettled: false });
  assert.deepEqual(at(node(99), node(43)), { block, depth: 23n, byBoth: true, isSettled: false });
  assert.deepEqual(at(node(99), null), { block, depth: 79n, byBoth: false, isSettled: false });
  assert.deepEqual(at(null, node(99)), { block, depth: 79n, byBoth: false, isSettled: false });
  assert.deepEqual(at(node(99), node(98, [])), { block, depth: 78n, byBoth: false, isSettled: false });
  assert.equal(at(null, null), null);
  assert.equal(at(node(99, []), node(99, [])), null);
  // The same payment, but not in the same block: nothing is settled, and the later block counts.
  const later = [past(10, 25, [FIRST], [paid, back])];
  const other = [{ ...past(10, 20, [FIRST], [paid, back]), block: { ...block, hash: hashOf(5) } }];
  for (const nodes of [[node(99), node(99, later)], [node(99, later), node(99)]]) {
    assert.deepEqual(at(...nodes), { block: later[0]?.block, depth: 74n, byBoth: false, isSettled: false });
  }
  assert.deepEqual(at(node(99), node(99, other)), at(node(99, other), node(99)));
  assert.equal(at(node(99), node(99, other))?.isSettled, false);
  // A node that has a payment above its own tip contradicts itself: it isn't less than nothing deep.
  assert.equal(at(node(10), node(10))?.depth, 0n);
});
