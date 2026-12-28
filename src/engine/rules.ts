// What CKB asks of a payment, in numbers, each with the place that says so. Links to its code are to v0.210.0.

import { sizeOf } from "./molecule.ts";
import type { Script } from "./sheet.ts";

/**
 * How many blocks have to lie on top of a cell's own before the cell is spent. The chain can still drop its newest
 * blocks, and a payment that spends a cell of theirs would go with them. CKB's documents give 24 for a network that
 * loses 2.5% of its blocks, which is what CKB itself aims at:
 * https://github.com/nervosnetwork/docs.nervos.org/blob/6a6152f4e424353032eac41864350b948efad913/website/docs/tech-explanation/glossary.md#L3031-L3037
 * and so does its wallet, which counts the cell's block as the first:
 * https://github.com/nervosnetwork/neuron/blob/d3a7467d218e4b6f777326682a83fec802669c00/packages/neuron-ui/src/utils/const.ts#L11
 */
export const DEPTH = 24n;

/**
 * The same for a cell that pays a miner: nobody can spend it for 4 epochs.
 * https://github.com/nervosnetwork/ckb/blob/2592ddf0502cd4adfe886db893cccc866db3c60f/spec/src/consensus.rs#L49-L53
 * https://github.com/nervosnetwork/ckb/blob/2592ddf0502cd4adfe886db893cccc866db3c60f/verification/src/transaction_verifier.rs#L436-L448
 * A list of cells says nothing of epochs, but none has more than 1,800 blocks (consensus.rs, L77 and L806). So 4 of
 * them take 7,200 blocks at most, from any place in an epoch to the same place in the fourth one after it. Testnet's
 * own settings change neither number (resource/specs/testnet.toml).
 */
export const REWARD_DEPTH = 7_200n;

/**
 * The most bytes that a node takes for a transaction, with the 4 for its place in a block.
 * https://github.com/nervosnetwork/ckb/blob/2592ddf0502cd4adfe886db893cccc866db3c60f/util/types/src/core/tx_pool.rs#L305-L309
 * https://github.com/nervosnetwork/ckb/blob/2592ddf0502cd4adfe886db893cccc866db3c60f/tx-pool/src/util.rs#L66-L75
 */
export const TRANSACTION_BYTES = 512_000;

/**
 * The most bytes that a group's lock can take in a payment, with the signatures in it. Beside it there has to be room
 * for a payment of one cell, to an address with any lock that this program knows, and for what comes back.
 */
export const LOCK_BYTES = TRANSACTION_BYTES - 423;

/**
 * The most cells that one payment spends. That's a rule of this program, not of CKB: a member's signature goes to the
 * others in an encrypted message, together with the names of these cells. Many relays take none of more than 65,536
 * bytes, and that's room for 40,960 bytes of text. The names of 100 cells, 103 bytes each, and the smallest signature
 * of CKB's quantum-resistant lock, 7,856 bytes (specification, section 6.3), fit in there with room to spare.
 * https://github.com/hoytech/strfry/blob/16c00df04e264f4d68db5e10a48127f015c7824b/strfry.conf#L20-L21
 * https://github.com/nostr-protocol/nips/blob/733a0471804116e1e3958a895435c2f08ce800fa/44.md?plain=1#L188-L198
 */
export const MOST_CELLS = 100;

/**
 * The fee for a transaction of so many bytes, in shannons: the least that a node takes, 1,000 for 1,000 bytes. A node
 * counts the bytes as above, and nothing else, however much work the signatures are.
 * https://github.com/nervosnetwork/ckb/blob/2592ddf0502cd4adfe886db893cccc866db3c60f/tx-pool/src/util.rs#L31-L57
 * https://github.com/nervosnetwork/ckb/blob/2592ddf0502cd4adfe886db893cccc866db3c60f/resource/ckb.toml#L212
 */
export const feeFor = (bytes: number): bigint => BigInt(bytes);

/**
 * The least that a cell with this lock and nothing else has to hold, in shannons: 1 CKB for each of its bytes, 8 for
 * the amount, 33 for the lock's code hash and hash type, and the lock's args.
 * https://github.com/nervosnetwork/ckb/blob/2592ddf0502cd4adfe886db893cccc866db3c60f/util/gen-types/src/extension/capacity.rs#L14-L49
 * https://github.com/nervosnetwork/ckb/blob/2592ddf0502cd4adfe886db893cccc866db3c60f/verification/src/transaction_verifier.rs#L546-L560
 */
export const leastFor = (lock: Script): bigint =>
  BigInt(8 + 33 + sizeOf(lock.args)) * 100_000_000n;
