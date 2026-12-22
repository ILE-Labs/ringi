import assert from "node:assert/strict";
import { test } from "node:test";

import { ckbHash } from "../src/engine/hash.ts";
import { provesTransaction } from "../src/engine/merkle.ts";
import type { Hex } from "../src/engine/sheet.ts";
import { INDEX, valueOf, type Loose } from "./vectors.ts";

const join = (left: Hex, right: Hex) =>
  ckbHash((to) => {
    to.bytes(left);
    to.bytes(right);
  });
const leaf = (i: number) => ckbHash((to) => to.count(i, 4));
const WITNESSES = leaf(1000);

/**
 * A block with this many transactions, and the proof of each. The tree is built from RFC 0006's text: 2n - 1 nodes in
 * an array, the items last, every other node the hash of its two children.
 */
function block(size: number) {
  const nodes: Hex[] = Array(2 * size - 1);
  for (let i = 0; i < size; i++) nodes[size - 1 + i] = leaf(i);
  for (let i = size - 2; i >= 0; i--) {
    nodes[i] = join(nodes[2 * i + 1] as Hex, nodes[2 * i + 2] as Hex);
  }
  const root = join(nodes[0] as Hex, WITNESSES);
  const proof = (item: number) => {
    const lemmas: Hex[] = [];
    let node = size - 1 + item;
    const index = node;
    while (node > 0) {
      lemmas.push(nodes[node % 2 === 1 ? node + 1 : node - 1] as Hex);
      node = (node - 1) >> 1;
    }
    return proofOf([index], lemmas);
  };
  return { root, proof };
}

const proofOf = (indices: number[], lemmas: Hex[], witnesses_root = WITNESSES) => ({
  block_hash: leaf(2000),
  proof: { indices: indices.map((i): Hex => `0x${i.toString(16)}`), lemmas },
  witnesses_root,
});

test("every transaction of a block of 1 to 20 is proved, and no other", () => {
  for (let size = 1; size <= 20; size++) {
    const { root, proof } = block(size);
    for (let item = 0; item < size; item++) {
      const right = proof(item);
      assert.ok(provesTransaction(leaf(item), right, root), `${item} of ${size}`);
      assert.ok(!provesTransaction(leaf(item + 1), right, root));
      assert.ok(!provesTransaction(leaf(item), right, leaf(3000)));
      const { indices, lemmas } = right.proof;
      const index = Number(indices[0]);
      for (const [why, wrong] of Object.entries({
        "another node": proofOf([index + 1], lemmas),
        "a node further up": proofOf([Math.floor((index - 1) / 2)], lemmas),
        "no node": proofOf([], lemmas),
        "the node twice": proofOf([index, index], lemmas),
        "a hash too many": proofOf([index], [...lemmas, leaf(0)]),
        "a hash too many, first": proofOf([index], [leaf(0), ...lemmas]),
        "another witnesses root": proofOf([index], lemmas, leaf(1001)),
      })) {
        assert.ok(!provesTransaction(leaf(item), wrong, root), why);
      }
      if (lemmas.length === 0) continue;
      const fewer = proofOf([index], lemmas.slice(1));
      assert.ok(!provesTransaction(leaf(item), fewer, root));
      const changed = proofOf([index], lemmas.with(0, leaf(4000)));
      assert.ok(!provesTransaction(leaf(item), changed, root));
      if (lemmas.length === 1) continue;
      const swapped = proofOf([index], lemmas.toReversed());
      assert.ok(!provesTransaction(leaf(item), swapped, root));
    }
  }
});

test("the largest node number a file can hold is no trouble", () => {
  const many = proofOf([0xffffffff], Array(50_000).fill(leaf(0)));
  assert.ok(!provesTransaction(leaf(0), many, leaf(1)));
});

test("the vectors' proofs, from a node, verify against their headers", () => {
  const { inclusion_proofs: real } = valueOf("dao-two-deposits", "file.json");
  let right = 0;
  let wrong = 0;
  for (const { id, kind } of INDEX) {
    if (kind !== "case" || !id.startsWith("dao-")) continue;
    const { headers, inclusion_proofs } = valueOf(id, "file.json");
    for (const [hash, proof] of Object.entries<Loose>(inclusion_proofs)) {
      const root = headers[proof.block_hash].transactions_root;
      const proved = provesTransaction(hash as Hex, proof, root);
      assert.equal(proved, proof.block_hash === real[hash].block_hash, id);
      if (proved) right += 1;
      else wrong += 1;
    }
  }
  assert.deepEqual({ right, wrong }, { right: 5, wrong: 1 });
});
