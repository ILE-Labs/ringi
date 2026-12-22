// Joining copies of one payment that different people signed (specification, section 8.1). In any order, and in any
// number of steps, it gives the same bytes.

import { Refused } from "./checks.ts";
import { canonicalText } from "./json.ts";
import type { PaymentRecord } from "./payment.ts";
import type {
  Hex,
  MultisigConfig,
  Sheet,
  TransactionProof,
} from "./sheet.ts";

/** One file's contents from those of its copies. Throws `Refused` if they don't go together. */
export function unite(
  copies: readonly [PaymentRecord, ...PaymentRecord[]],
): Sheet {
  const [{ file }] = copies;
  if (copies.some((copy) => copy.file.unsignedId !== file.unsignedId)) {
    throw new Refused("merge.unsigned-id");
  }
  // With one unsigned id, the transactions are the same, and so are the earlier transactions and headers: each file
  // holds exactly those its transaction needs, under their hashes.
  const proofs = new Map<Hex, TransactionProof>();
  const configs = new Map<Hex, MultisigConfig>();
  const signatures = new Map<Hex, Map<Hex, Hex>>();
  const entriesOf = (group: Hex): Map<Hex, Hex> => {
    const entries = signatures.get(group) ?? new Map<Hex, Hex>();
    signatures.set(group, entries);
    return entries;
  };
  for (const copy of copies) {
    const { inclusion_proofs, multisig_configs } = copy.file.sheet;
    for (const [hash, proof] of inclusion_proofs) {
      const known = proofs.get(hash);
      if (
        known === undefined ||
        canonicalText(proof) < canonicalText(known)
      ) {
        proofs.set(hash, proof);
      }
    }
    for (const [key, config] of multisig_configs) configs.set(key, config);
    for (const [group, entries] of copy.signatures.verified) {
      const kept = entriesOf(group);
      for (const [signer, signature] of entries) {
        const known = kept.get(signer);
        if (known === undefined || signature < known) {
          kept.set(signer, signature);
        }
      }
    }
    for (const [group, entries] of copy.signatures.carried) {
      const kept = entriesOf(group);
      for (const [signer, signature] of entries) {
        // Nobody here can tell which of two is right, and keeping either could throw away the only good one.
        if ((kept.get(signer) ?? signature) !== signature) {
          throw new Refused("merge.carried-conflict");
        }
        kept.set(signer, signature);
      }
    }
  }
  return {
    ...file.sheet,
    inclusion_proofs: proofs,
    multisig_configs: configs,
    signatures,
  };
}
