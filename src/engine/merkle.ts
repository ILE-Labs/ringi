// The proof that a transaction is in a block (specification, section 2.5): a CKB Merkle Tree with one leaf to prove
// (RFC 0006), under a header's transactions root (RFC 0027).

import { ckbHash } from "./hash.ts";
import type { Hex, TransactionProof } from "./sheet.ts";

const merge = (left: Hex, right: Hex): Hex =>
  ckbHash((to) => {
    to.bytes(left);
    to.bytes(right);
  });

/**
 * The tree's nodes are numbered from the root, 0, to the leaves, left to right: node i has the children 2i + 1 and
 * 2i + 2. The proof names the transaction's node, and its lemmas are the siblings on the way up, every one used once.
 */
export function provesTransaction(
  transaction: Hex,
  { proof, witnesses_root }: TransactionProof,
  transactionsRoot: Hex,
): boolean {
  const [index, ...others] = proof.indices;
  if (index === undefined || others.length > 0) return false;
  let node = Number(index);
  let hash = transaction;
  for (const lemma of proof.lemmas) {
    if (node === 0) return false;
    hash = node % 2 === 1 ? merge(hash, lemma) : merge(lemma, hash);
    node = Math.floor((node - 1) / 2);
  }
  return node === 0 && merge(hash, witnesses_root) === transactionsRoot;
}
