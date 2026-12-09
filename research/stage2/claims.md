# Stage 2, step 6: the decisive claims

Gate results that rest on a conclusion or on [UNKNOWN] in C, traced in pinned source. ILE Labs traced them, and every quote below was checked by script against its file and line at the pinned commit. No experiment was needed: each step is in code or a spec.

## CL-1: CKB's own P2P relay and tx pool cannot carry a partly signed multisig transaction.

**Why it decides:** C 3.3 part 1 and 5.7 part 8 rest on it, and C 5.7 part 10 left the deciding steps [UNKNOWN]: "`_process_tx` (script verification and pool entry), the RPC `send_transaction` handler, and the multisig script's M-signature rejection check are outside these excerpts".

**Verdict: confirmed (pinned source).**

1. The multisig lock requires exactly M signatures: the lock field must be the config plus 65 bytes per threshold signature, else the script fails. [`size_t signatures_len = SIGNATURE_SIZE * threshold;`](https://github.com/nervosnetwork/ckb-system-scripts/blob/72eb92fca090700dcb398cd8cad8fbd8bad40355/c/secp256k1_blake160_multisig_all.c#L185); [`if (lock_bytes_len != required_lock_len) {`](https://github.com/nervosnetwork/ckb-system-scripts/blob/72eb92fca090700dcb398cd8cad8fbd8bad40355/c/secp256k1_blake160_multisig_all.c#L187); [`return ERROR_WITNESS_SIZE;`](https://github.com/nervosnetwork/ckb-system-scripts/blob/72eb92fca090700dcb398cd8cad8fbd8bad40355/c/secp256k1_blake160_multisig_all.c#L188)
2. Each of the M signatures must recover to an unused member key, else the script fails. [`if (secp256k1_ecdsa_recover(&context, &pubkey, &signature, message) != 1) {`](https://github.com/nervosnetwork/ckb-system-scripts/blob/72eb92fca090700dcb398cd8cad8fbd8bad40355/c/secp256k1_blake160_multisig_all.c#L314); [`return ERROR_VERIFICATION;`](https://github.com/nervosnetwork/ckb-system-scripts/blob/72eb92fca090700dcb398cd8cad8fbd8bad40355/c/secp256k1_blake160_multisig_all.c#L349)
3. The pool runs script verification on every incoming transaction in `_process_tx`. [`let verified_ret = verify_rtx(`](https://github.com/nervosnetwork/ckb/blob/2592ddf0502cd4adfe886db893cccc866db3c60f/tx-pool/src/process.rs#L729)
4. Only a transaction that verifies is passed to the relayer as Ok; a failed one is passed as Reject. [`self.send_result_to_relayer(TxVerificationResult::Ok {`](https://github.com/nervosnetwork/ckb/blob/2592ddf0502cd4adfe886db893cccc866db3c60f/tx-pool/src/process.rs#L500); [`self.send_result_to_relayer(TxVerificationResult::Reject {`](https://github.com/nervosnetwork/ckb/blob/2592ddf0502cd4adfe886db893cccc866db3c60f/tx-pool/src/process.rs#L522)
5. The relayer broadcasts only Ok results; a Reject only removes the hash from its known set. [`// broadcast tx hash to all connected peers except original peer`](https://github.com/nervosnetwork/ckb/blob/2592ddf0502cd4adfe886db893cccc866db3c60f/sync/src/relayer/mod.rs#L667); [`self.shared.state().remove_from_known_txs(&tx_hash);`](https://github.com/nervosnetwork/ckb/blob/2592ddf0502cd4adfe886db893cccc866db3c60f/sync/src/relayer/mod.rs#L687)

**Limits:** The script VM inside `verify_rtx` was not read line by line; the C file read is the genesis deployment's lock (the 2024 and v2 binaries share its witness layout and message rule, per Sigsheet's background.md L47). The RPC `send_transaction` handler was not read; it uses the same pool path *(conclusion)*.

**If it were false:** Paths 3.3 and 5.7 could carry proposals and signatures, raising their (b), (d) and (e) cells. No combination on the shortlist uses either path, so no gate result there changes.

## CL-2: Once any input of a pending proposal is spent, no signature made for that proposal can complete a transaction that commits; and the cancelling spend itself needs M signatures.

**Why it decides:** U-23 is a MUST and every combination's gate on it rests on this rule.

**Verdict: confirmed (pinned source; for the 2024 and v2 deployments through background.md L47).**

1. A transaction can use only live cells as inputs; resolving a spent out point fails as Dead, and the pool rejects it. [`A transaction can only use live cells as inputs`](https://github.com/nervosnetwork/rfcs/blob/0c945451c24194f4d34d81195c0159df0a67581a/rfcs/0022-transaction-structure/0022-transaction-structure.md#L57); [`return Err(OutPointError::Dead(out_point.clone()));`](https://github.com/nervosnetwork/ckb/blob/2592ddf0502cd4adfe886db893cccc866db3c60f/util/types/src/core/cell.rs#L700); [`Err(Reject::RBFRejected(..) | Reject::Resolve(OutPointError::Dead(_)))`](https://github.com/nervosnetwork/ckb/blob/2592ddf0502cd4adfe886db893cccc866db3c60f/tx-pool/src/process.rs#L485)
2. Signatures sign the transaction hash, which covers the inputs' out points, so a proposal can't be re-pointed at other cells without new signatures. [`the transaction hash covers the inputs' out points`](https://github.com/ILE-Labs/Sigsheet/blob/e4896d399799786b8bf10dc9254c9b515aa48d18/background.md#L22)
3. Spending any input locked by the multisig needs the lock to pass, i.e. M valid signatures. [`size_t signatures_len = SIGNATURE_SIZE * threshold;`](https://github.com/nervosnetwork/ckb-system-scripts/blob/72eb92fca090700dcb398cd8cad8fbd8bad40355/c/secp256k1_blake160_multisig_all.c#L185); [`return ERROR_WITNESS_SIZE;`](https://github.com/nervosnetwork/ckb-system-scripts/blob/72eb92fca090700dcb398cd8cad8fbd8bad40355/c/secp256k1_blake160_multisig_all.c#L188); [`return ERROR_VERIFICATION;`](https://github.com/nervosnetwork/ckb-system-scripts/blob/72eb92fca090700dcb398cd8cad8fbd8bad40355/c/secp256k1_blake160_multisig_all.c#L349)
4. The three deployments share the witness layout and message rule. [`All three use the same witness layout and the same message rule;`](https://github.com/ILE-Labs/Sigsheet/blob/e4896d399799786b8bf10dc9254c9b515aa48d18/background.md#L47)

**Limits:** A race remains: until the cancel commits, M members could still complete the old proposal; that is within the group's own M-of-N authority. The rule voids signatures only once the cancel commits.

**If it were false:** No transport could make old partial signatures useless, U-23 would fail for every combination, and no combination would pass the gates.

## CL-3: A cancelling spend can replace a broadcast but unconfirmed transaction in a node's pool (replace-by-fee), if it pays enough.

**Why it decides:** It decides whether U-23 still works after a finished transaction was sent but before it commits.

**Verdict: confirmed for the default configuration (pinned source).**

1. RBF is on when `min_rbf_rate` exceeds `min_fee_rate`, as in the default `ckb.toml`. [`# min_rbf_rate > min_fee_rate means RBF is enabled`](https://github.com/nervosnetwork/ckb/blob/2592ddf0502cd4adfe886db893cccc866db3c60f/resource/ckb.toml#L213); [`min_rbf_rate = 1_500`](https://github.com/nervosnetwork/ckb/blob/2592ddf0502cd4adfe886db893cccc866db3c60f/resource/ckb.toml#L214); [`self.config.min_rbf_rate > self.config.min_fee_rate`](https://github.com/nervosnetwork/ckb/blob/2592ddf0502cd4adfe886db893cccc866db3c60f/tx-pool/src/pool.rs#L82)
2. The replacement must pay the replaced transactions' fees plus `min_rbf_rate` times its size. [`/// min_replace_fee = sum(replaced_txs.fee) + extra_rbf_fee`](https://github.com/nervosnetwork/ckb/blob/2592ddf0502cd4adfe886db893cccc866db3c60f/tx-pool/src/pool.rs#L101)

**Limits:** Node operators can change the config; a node that already relayed or a miner that already proposed the original may still commit it (blocks average 10.19 s, C §1.3). The cancel needs its own M signatures (CL-2), so it is a race the group can lose.

**If it were false:** A sent transaction could only be raced, not replaced; U-23 would still hold for proposals not yet sent, which is the case the constraint names.

## Open items no source here settles

These conditions carry gate results on the shortlist and stay open; each names what would change.

- **Relay and platform retention for 33 days (U-05).** Nostr relays' retention of `kind:1059` events, Matrix homeservers' media retention, mail and chat providers' retention: C marks them [UNKNOWN] or operator-set. Combinations that keep a local file copy (6.1) don't depend on them for U-05.
- **Phone push for Matrix (U-06 in N4).** C 4.2 marks Matrix phone push [UNKNOWN]; if absent, N4 fails U-06 unless push (7.5) is added.
- **Who runs the push sender (U-06 in N1 and N5).** C 7.5 part 2: an application server must POST the notices, and APNs needs the app's token or certificate on it; C names no operator for a group, and provider costs are [UNKNOWN].
- **Bots that tie member keys to chat handles (U-06 in K01b, K09, N2).** The matrix's U-06 condition on 2.5 has the bot map multisig keys to chat handles to ping non-signers. C 2.5 part 1 describes a bot that posts proposals and collects replies; C names no CKB tool that does the mapping *(conclusion)*.
- **A reminder sender for email (U-06 in N3).** The matrix's U-06 condition on 2.6 asks for automated reminders to members who haven't signed; C 2.6 names no sender, so someone has to run one *(conclusion)*.
