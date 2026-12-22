// Joining copies of one payment that different people signed (specification, section 8.1). In any order, and in any
// number of steps, it gives the same bytes.

import { Refused } from "./checks.ts";
import { canonicalText } from "./json.ts";
import type { PaymentRecord } from "./payment.ts";
import type { Entries } from "./signatures.ts";
import type {
  Hex,
  MultisigConfig,
  Sheet,
  TransactionProof,
} from "./sheet.ts";

/** What a file adds to the others of its payment. */
export interface Copy {
  readonly unsignedId: Hex;
  readonly proofs: Sheet["inclusion_proofs"];
  readonly configs: Sheet["multisig_configs"];
  readonly verified: Entries;
  readonly carried: Entries;
}

export const copyOf = ({ file, signatures }: PaymentRecord): Copy => ({
  unsignedId: file.unsignedId,
  proofs: file.sheet.inclusion_proofs,
  configs: file.sheet.multisig_configs,
  verified: signatures.verified,
  carried: signatures.carried,
});

/**
 * One file's contents from any one of the files, and what each of them adds. Throws `Refused` if they don't go
 * together.
 */
export function unite(sheet: Sheet, copies: readonly Copy[]): Sheet {
  // With one unsigned id, the transactions are the same, and so are the earlier transactions and headers: each file
  // holds exactly those its transaction needs, under their hashes.
  if (new Set(copies.map((copy) => copy.unsignedId)).size > 1) {
    throw new Refused("merge.unsigned-id");
  }
  const proofs = new Map<Hex, TransactionProof>();
  const configs = new Map<Hex, MultisigConfig>();
  const signatures = new Map<Hex, Map<Hex, Hex>>();
  const entriesOf = (group: Hex): Map<Hex, Hex> => {
    const entries = signatures.get(group) ?? new Map<Hex, Hex>();
    signatures.set(group, entries);
    return entries;
  };
  for (const copy of copies) {
    for (const [hash, proof] of copy.proofs) {
      const known = proofs.get(hash);
      if (
        known === undefined ||
        canonicalText(proof) < canonicalText(known)
      ) {
        proofs.set(hash, proof);
      }
    }
    for (const [key, config] of copy.configs) configs.set(key, config);
    for (const [group, entries] of copy.verified) {
      const kept = entriesOf(group);
      for (const [signer, signature] of entries) {
        const known = kept.get(signer);
        if (known === undefined || signature < known) {
          kept.set(signer, signature);
        }
      }
    }
    for (const [group, entries] of copy.carried) {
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
    ...sheet,
    inclusion_proofs: proofs,
    multisig_configs: configs,
    signatures,
  };
}
