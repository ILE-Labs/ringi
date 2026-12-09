# T11: Neuron signs as one member of a testnet multisig (instructions for ILE Labs)

Prepared 2026-12-08 by track V1. Testnet only. Everything here is throwaway: the wallet seed, the multisig and the
CKB are testnet test material and are deleted afterwards. This tests the harness and Neuron, not Ringi (Ringi isn't
built yet).

**What it shows:** whether Neuron v0.204.1, given a transaction file in its own offline-signing format, produces a
member signature the v2 (and, optionally, genesis) multisig lock accepts on testnet, and what Neuron shows the member
before signing. It closes the open points "28-byte args and file exchange for v2" and "P4 works as released" in
`../../design/connectors.md` §4 and `../../design/D1-app.md` §3.9 for 20-byte args.

**Time needed:** about 20 minutes. **Files:** all in `tests/onchain/raw/T11/` and `harness/`.

## The test material (prepared, funded on testnet)

| Item | Value |
|---|---|
| Neuron member N | first receiving address of the throwaway seed: `ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsq2ywpp8pel7u8vneh7etkdqgqrxsgtqg3q92t88h` (path m/44'/309'/0'/0/0) |
| The seed (12 words) | the `N.mnemonic` file you were given (it isn't in this repository) (throwaway; never reuse) |
| The group | 2-of-3, R = 0, members in this order: N, A, B (A and B are harness keys that sign with ckb-cli) |
| v2 multisig address | `ckt1qqmvjudc6s0mm992hjnhm367sfnjntycg3a5d7g7qpukz4wamvxjjqsjsucxrzyjc7cngl5ya8pljr0yl84j5lc000wg8` (two cells of 300 CKB) |
| genesis multisig address (optional test) | `ckt1qpw9q60tppt7l3j7r09qcp7lxnp3vcanvgha8pmvsa3jplykxn32sqgjsucxrzyjc7cngl5ya8pljr0yl84j5lcrrcffy` (one cell of 300 CKB) |
| Config import file | `tests/onchain/raw/T11/neuron-multisig-configs.json` (Neuron's own export format) |
| Test 1 file (A has signed) | `T11-v2-presigned.json`, transaction `0x3cb4293014a01bfd1250b85aed93b2f0f94a3bef836e3944d0b6a7b6de9d8f22` |
| Test 2 file (nobody has signed) | `T11-v2-unsigned.json`, transaction `0xcb3d360a9ba43ab5a1f6e48b7ed2f95fdb3e3e62a202578b01872301e98691ee` |
| Test 3 file (optional, genesis, A has signed) | `T11-genesis-presigned.json`, transaction `0xd19f56bc9a60f3aea58e81f0d8bcc57d1325e131268bb2550c9b36cd5afe299b` |

Each transaction pays 100 testnet CKB to the throwaway address `ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqvd5mtpxh5hvkv9gkfj9gmcrdg32fswrrc3cj4xs` and returns the rest, minus a fee under 0.00001 CKB, to the same multisig.

**Pass criterion (stated before the session):** the transaction commits on testnet and one of its two signatures
recovers to N over the message CCC computes for the lock. Anything else is a fail, recorded with Neuron's exact words.

## Steps

1. **Install Neuron v0.204.1** from `https://github.com/nervosnetwork/neuron/releases/tag/v0.204.1`, and check the
   installer's SHA-256 against the one the release page lists. Use a Neuron data folder with no real wallet in it, or
   a separate computer account.
2. **Choose testnet.** Settings → Network: pick the testnet network (the built-in testnet light client, or add a
   remote node with the URL `https://testnet.ckb.dev/`). Wait until Neuron shows it is connected.
3. **Import the throwaway seed.** Settings → Wallets → Import Wallet Seed (or "Import Wallet Seed" on the first
   screen). Paste the 12 words from `N.mnemonic`, name the wallet `Ringi T11 (throwaway)`, set any password.
4. **Check the key.** Receive: the first address must be the N address in the table above. If it differs, stop and
   report it (the derivation path would differ from m/44'/309'/0'/0/0).
5. **Import the multisig configs.** Open the "Multisig Addresses" window (Neuron's menu, or the wallet's Tools/More
   menu, depending on the version). Press **Import**, choose `neuron-multisig-configs.json`. Neuron should report
   2 imported. If it reports the genesis one as a duplicate, skip test 3.
   - Check the v2 row's address equals the v2 address above, and the genesis row's address equals the genesis
     address above. (Alternative to importing: **Create**, m = 2, n = 3, then the three addresses N, A, B in that
     order, from `tests/onchain/raw/T11/prepared.json`.)
6. **Test 1, v2, A has already signed.** On the v2 row, Actions → **Approve** → choose `T11-v2-presigned.json`.
   - The dialog "Approve with multisig address" opens. Take a screenshot of it, with "Concise data" and with
     "Raw data". Note exactly what it shows for each output (address, amount, any token, any change label).
   - Status should read "Lack of 1 signer approval(s)".
   - Press **Sign & Broadcast**, type the password. Note the time from opening the dialog to the end.
   - In a terminal: `cd tests/onchain/harness` then `node t11-finish.mjs check T11-v2-presigned`. It looks up the
     transaction on testnet and checks both signatures. Expected: `"pass": true`.
7. **Test 2, v2, Neuron signs first and exports.** On the v2 row, Actions → **Approve** → choose
   `T11-v2-unsigned.json`.
   - Status should read "Lack of 2 signer approval(s)". Screenshot the dialog.
   - Press **Sign & Export**, type the password, save the file (for example
     `tests/onchain/raw/T11/T11-v2-unsigned-neuron-signed.json`).
   - In a terminal: `node t11-finish.mjs import T11-v2-unsigned <the saved file>`. It checks Neuron's signature over
     the lock's message, adds A's signature with ckb-cli, sends, and waits for commit. Expected: `"pass": true`.
8. **Test 3 (optional), genesis.** On the genesis row, Approve → `T11-genesis-presigned.json` → **Sign & Broadcast**
   → `node t11-finish.mjs check T11-genesis-presigned`.
9. **Clean up.** Settings → Wallets → delete `Ringi T11 (throwaway)`. Delete the two multisig configs.
10. **Send back:** the screenshots, the times, any message Neuron showed (word for word), and the three
    `raw/T11/result-*.json` files the scripts wrote.

## What could go wrong, and what it would mean

- **Neuron refuses the file** ("invalid json", or a lock hash mismatch): the file format differs from what v0.204.1
  reads. Report the message; the harness file is built from Neuron's code at `d3a7467` (the v0.204.1 tag).
- **Neuron signs, but `t11-finish.mjs` says the signature doesn't recover to N:** Neuron hashed a different
  transaction (its own hash of the file differs) or a different witness layout. The script prints what it recovered
  to; keep the exported file.
- **Broadcast fails in Neuron:** copy the exact error. The node's answer is what matters for the report.
- Code reading already says Neuron v0.204.1 leaves witnesses beyond the inputs out of its message
  (`../../design/connectors.md` §4). These files have none, so that limit isn't tested here.

## Why the harness can't do this itself

Neuron is a desktop app with a password dialog. The harness only prepared the files and checked its own import path
with a simulated Neuron export (a port of Neuron's signing function, `t11-simulate-neuron.mjs`, then
`t11-finish.mjs import ... --dry`, which passed `test_tx_pool_accept`). That shows the harness side works; it says
nothing about Neuron itself.
