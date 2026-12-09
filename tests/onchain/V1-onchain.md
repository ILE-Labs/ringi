# V1: on-chain proof on CKB testnet (stage 4)

Written for ILE Labs, 2026-12-08; T11 and T12 added 2026-12-09. Status: T1 to T12 and D1 done; T9
was sent early, after a 26.51-hour hold instead of 72 (section 10); gap runs G-02 (by T11 and T12), G-03, G-04, G-06,
G-13 and G-14 pass (section 14). T11 and T12 were run by ILE Labs on 2026-12-08/09 from the instructions here.

**What was tested.** Ringi isn't built yet. Every result here is **shown with the harness**: prototype code built
from CCC, ckb-cli, Sigsheet's own code and the CKB JSON-RPC ([harness/](harness/)). Members sign with
`ckb-cli util sign-message --recoverable`, the blind path P2 (`../../design/D1-app.md` §3.9). Testnet only; mainnet was used
for read-only queries (T1 comparison, D1). Throwaway keys only, kept outside the repository.

Every transaction below is on testnet: `https://testnet.explorer.nervos.org/transaction/<hash>`. Raw outputs are in
[raw/](raw/), and the code in [harness/](harness/).

## 1. Summary

| Test | Criterion (stated before the run) | Result |
|---|---|---|
| T1 deployments | each code hash resolves on testnet to a live code cell through its dep group | **Pass**: all three; each binary is byte-identical to its mainnet deployment |
| T2 keys, funds | ≥ 5 throwaway keys funded without a login | **Pass**: faucet needed no login or captcha; 5 keys × 10,000 CKB |
| T3 the main proof | a 2-of-3 spend, signed by ckb-cli P2, commits on each deployment, 20- and 28-byte args | **Pass, 6 of 6** (section 4) |
| T4 negatives | wrong message, M−1 and duplicates rejected; merge order gives the same final transaction | **Pass** on all three deployments; exact errors in section 5 |
| T5 second implementation | the signed message equals one computed without CCC | **Pass**: Sigsheet's Python agrees 15/15 and reproduces every committed transaction byte for byte; ckb-sdk 5.0.0 agrees 15/15; ckb-cli's own code agrees 14/15 (the 15th explained: section 6) |
| T6 cancel | cancel commits; the old proposal, completed later, is rejected | **Pass**: error `-301 ... Resolve failed Unknown(OutPoint(...))` |
| T7 cancel race | record which commits and when | 5 rounds: the cancel won 3, lost 2 (section 8) |
| T8 stale detection | every method reports the dead proposal; the spender is named | **Pass**: 1 to 3 RPC calls, 0.4 to 1.3 s |
| T9 72-hour hold | the same signed bytes commit ≥ 72 h after signing | **Not met as stated**: sent early, after 26.51 h; the same bytes committed in block 23,329,924 (section 10) |
| T10 lost key, sweep | key file deleted; the other two sweep everything; it commits | **Pass** |
| T11 Neuron (run by ILE Labs) | Neuron's signature, with a ckb-cli one, makes the spend commit | **Pass, 3 of 3**: v2 twice (one exported, one broadcast by Neuron), genesis once (section 12) |
| T12 UTXO Global extension (run by ILE Labs) | the extension's signature, with a ckb-cli one, makes the spend commit | **2024: pass** (commits). **Genesis, v2: fail**: the extension errors after its approval window (a bug in the extension) |
| D1 USDI | type script and decimals from a Spark payout, with sources | **Done**: xUDT, decimals 6 (two sources agree; one doc disagrees) |
| G-03 genesis N > 10 | genesis sets with member 10 rejected; same sets pass on 2024 and v2 | **Pass**: −52 on genesis 2-of-11 and 9-of-15; 2024 and v2 commit |
| G-04 unfunded members | members' addresses at 0 CKB before and after; spend commits | **Pass** |
| G-13 keystore account | `--from-account` signature commits | **Pass** (on the Linux server; Windows refuses a piped password) |
| G-14 ckb-cli tx files on 2024; sign-data | refusal recorded; sign-data rejected | **Pass**: ckb-cli refuses 2024 at config and add-input; sign-data −52 (T4) |
| G-06 testnet token | token payment and change decoded; commits | **Pass**; token-change labelling differs from Sigsheet's rule |

**On 2024 signing:** a member signature made by
`ckb-cli util sign-message --recoverable` over the message the harness computes is accepted by the deployed 2024 lock
on testnet, with 20-byte and 28-byte args (`0x4f94a9a8...`, `0x3d883858...`), and the same holds on genesis and v2.
The browser path P1 works on 2024: UTXO Global's extension 0.1.3.19, asked through CCC as UTXO Global's own site asks
it, signed as a member and the spend committed (`0x515280a9...`, T12). The testnet 2024 binary is byte-identical to
mainnet's 2024 binary (T1), so the results carry to mainnet's code; nothing was sent on mainnet.

**Every deployment has two tested signing paths** (each path made a member signature that committed on testnet):

| Deployment | Path 1 | Path 2 | Tested and not working |
|---|---|---|---|
| 2024 | ckb-cli `util sign-message` (P2): T3 [`0x4f94a9a8...`](https://testnet.explorer.nervos.org/transaction/0x4f94a9a86ce087d8635c9a5fc394a854f4969641914b137dbdd8b6a5b69158cf), [`0x3d883858...`](https://testnet.explorer.nervos.org/transaction/0x3d883858e89e629859685c1d79e6bdeae31026f3839626d1dd0e6d5535e53536); keystore account: G-13 [`0x5c4aa315...`](https://testnet.explorer.nervos.org/transaction/0x5c4aa315d9211bded43a08d78585e9f49e0800733e4d426804c161698fc25f63) | UTXO Global extension 0.1.3.19 through CCC (P1): T12 [`0x515280a9...`](https://testnet.explorer.nervos.org/transaction/0x515280a9af52403db7d5f496c3ce45074f1295b5ae048eb05287f19a1b960a4c) | ckb-cli transaction files (P3): refused (G-14) |
| genesis | ckb-cli (P2): T3 [`0x220a4dba...`](https://testnet.explorer.nervos.org/transaction/0x220a4dbaf9efd346994067e58bec88698fd60a6d5829c82d09d8e204e1713cf7), [`0x7d9d817a...`](https://testnet.explorer.nervos.org/transaction/0x7d9d817a8c09a65a4ed37a3a1545db8a6fb79425de9f8d0045a2f05b8d8bcc76) | Neuron 0.204.1 offline-sign file (P4): T11 test C [`0xd19f56bc...`](https://testnet.explorer.nervos.org/transaction/0xd19f56bc9a60f3aea58e81f0d8bcc57d1325e131268bb2550c9b36cd5afe299b) | UTXO Global extension: internal error (T12) |
| v2 | ckb-cli (P2): T3 [`0x729e07cf...`](https://testnet.explorer.nervos.org/transaction/0x729e07cfa244362581cad87cd208d98158004bde738ab893405f9896d9aa39a1), [`0xfe274f18...`](https://testnet.explorer.nervos.org/transaction/0xfe274f18407f902334751aa8c67e1623486e421661a126b01e3311aab866644b) | Neuron 0.204.1 (P4): T11 tests A and B [`0xcb3d360a...`](https://testnet.explorer.nervos.org/transaction/0xcb3d360a9ba43ab5a1f6e48b7ed2f95fdb3e3e62a202578b01872301e98691ee), [`0x3cb42930...`](https://testnet.explorer.nervos.org/transaction/0x3cb4293014a01bfd1250b85aed93b2f0f94a3bef836e3944d0b6a7b6de9d8f22) | UTXO Global extension: internal error (T12) |

Every T11 and T12 transaction pairs two tools on one transaction (Neuron with ckb-cli, or the extension with ckb-cli),
which closes G-02. Not tested here: Neuron and ckb-cli on 2024 (their code rejects the 2024 code hash:
`../../design/connectors.md` §4, §5; G-14 shows it for ckb-cli); hardware wallets.

## 2. Environment, versions, commands

| Item | Version or value |
|---|---|
| Harness | `harness/`, Node v24.11.1; `@ckb-ccc/core` 1.24.0, `@ckb-ccc/utxo-global` 1.2.8, `@noble/curves` 2.5.0, `@noble/hashes` 2.5.0, `@scure/bip39` 2.4.0, `@scure/bip32` 2.4.0, `esbuild` 0.28.2 (exact versions in `package.json` and `package-lock.json`) |
| ckb-cli | 2.0.0 (`80efc21 2025-12-03`), `ckb-cli_v2.0.0_x86_64-pc-windows-msvc.zip` SHA-256 `74977644ac84652c8d2c7ecf983091b3ca9425c34a429eff25ebf8b01f51d2d1` (equals GitHub's digest), `ckb-cli.exe` SHA-256 `26d23bef29e397618696cdcf6a1e7c81dcbcc2132f3b284ace76bdd746547574`. Always run with `CKB_CLI_HOME` in a throwaway folder and `--local-only` |
| Testnet nodes | `https://testnet.ckb.dev/rpc` (node 1) and `https://testnet.ckbapp.dev/rpc` (node 2), both `0.210.0 (2592ddf 2026-09-17)`, `min_fee_rate` 1,000 and `min_rbf_rate` 1,500 shannons/KB (`tx_pool_info`) |
| Mainnet (read-only) | `https://mainnet.ckb.dev/rpc` |
| Second implementations | Sigsheet at `1663d6c` (`generator/`, Python 3.14.0, run with `python -I`); ckb-sdk 5.0.0 and ckb-cli v2.0.0's `build_signature` (from Sigsheet's `check/ckb-sdk`, MIT), rustc 1.97.1 in WSL Ubuntu 24.04.1 (binary SHA-256 `811f71d6958b525dc47f863e955974d79ca3d1498d71e550c70e21741ffc72aa`) |
| Fee rate used | 1,000 shannons/KB (the node minimum) unless stated |
| Testnet block interval | 8.2 s average over the session (block 23,317,947 at 08:38:14Z to 23,318,189 at 09:11:25Z) |

Each member signature is made by exactly this command (key file and message vary; `raw/*/ckb-cli*.jsonl` record
every call with its UTC time and output):

```
CKB_CLI_HOME=<scratch>/ckb-cli-home ckb-cli util sign-message --privkey-path <scratch>/keys/A.key \
  --message 0xdf8f132c73514e0594d77520a1bbc71a94d0f17c2fbe1c172b76f30457c329c3 --recoverable --output-format json --local-only
```

To rerun: `cd tests/onchain/harness && npm ci --ignore-scripts`, then the script named in each section. Spending
scripts need fresh cells from `fund.mjs` (the cells used here are spent).

## 3. T1: the three deployments on testnet

`node t1-deployments.mjs` (2026-12-08T08:34Z; testnet tip 23,317,916; `raw/T1-deployments.json`). For each
deployment the script reads the dep group, decodes its out points, reads each cell, and finds the cell whose type
script hash (hash type `type`) or data hash (`data1`) equals the code hash.

| Deployment | Code hash, hash type | Cell dep (dep group) | Code cell (block), size, data hash | Same binary as mainnet? |
|---|---|---|---|---|
| genesis | `0x5c5069eb0857efc65e1bca0c07df34c31663b3622fd3876c876320fc9634e2a8`, `type` | `0xf8de3bb47d055cdf460d93a2a6e1b05f7432f9777c8c474abf4eec1d4aee5d37` index 1 (genesis block) | `0x8f8c79eb...635c9f:4` (block 0), 52,424 B, `0x43400de1...63bfb` | Yes |
| 2024 | `0x765b3ed6ae264b335d07e73ac332bf2c0f38f8d3340ed521cb447b4c42dd5f09`, `type` | `0xf2013f123b2cb745e3fdf5c935a3925647496f88090503eef58332a9245b4172` index 0 (block 16,126,239, 2025-02-05) | `0xe6774580...c1ad71:0` (block 14,236,278), 52,424 B, `0x50c8623e...991145` | Yes: mainnet's 2024 code cell (`0x0a13d8d9...:0`, code hash `0xd1a9f877...`) has the same data hash |
| v2 | `0x36c971b8d41fbd94aabca77dc75e826729ac98447b46f91e00796155dddb0d29`, `data1` | `0x2eefdeb21f3a3edf697c28a52601b4419806ed60bb427420455cc29a090b26d5` index 0 (block 16,675,755, 2025-03-28) | `0x732857f7...b68685:0` (block 16,668,158), 52,344 B, data hash = code hash | Yes |

Each dep group also holds the secp256k1 data cell (`0x8f8c79eb...:3`, 1,048,576 B). These are the values CCC 1.24.0
lists (`clientPublicTestnet.advanced.ts`); the harness uses them.

**28-byte args (with `since`) apply to all three deployments.** Source (ckb-system-scripts, at the commits linked):

- genesis (`fd2616660098a46fdb963ccb9f4c509cc8d2ec70`): args must be 20 or 28 bytes (L78-L80); the last 8 bytes are
  read as the since (L82-L84); `check_since(since)` runs always, against 0 with 20-byte args (L158);
- 2024 (`934166406fafb33e299f5688a904cadb99b7d518`): the same, L112-L119 and L199;
- v2 (`72eb92fca090700dcb398cd8cad8fbd8bad40355`): `check_since` runs only with 28-byte args (L116-L123).
- Shown on chain in T3: the three `-28` spends commit with args `0xbebbf5f0...1d92da` + `fc37000000010020` (since
  `0x20000100000037fc`, absolute epoch 14,332 at fraction 0/1, already reached), with each input's since set to it.

## 4. T3: a real 2-of-3 on each deployment (the main proof)

`node t3.mjs` (`raw/T3/<label>/`). Group: 2-of-3 of A, B, C, R = 0, config hash
`0xbebbf5f04a4117627d56a11a7bcff08d841d92da`. Each multisig cell held 500 CKB (funding tx
`0x49e4255ba99ca7b2eef2270dc25881d993d87b53eb670b4939e456bbe08af44f`). Each spend pays 100 CKB to F's address and
returns the change to the same multisig. Steps per spend: CCC builds it and computes the message
(`SignerMultisigCkbReadonly.getSignInfo`); A and B sign with ckb-cli P2; both signatures are checked to recover to their
members (`@noble/curves`, independent of CCC); the harness writes them in member order; CCC counts 2 valid signatures;
`test_tx_pool_accept`; `send_transaction`; poll until committed.

| Deployment, args | Transaction | Block | Sent (UTC) | Size / witness / lock (bytes) | Fee (shannons) | Send to commit seen / to block time | Cycles |
|---|---|---|---|---|---|---|---|
| genesis, 20 | [`0x220a4dbaf9efd346994067e58bec88698fd60a6d5829c82d09d8e204e1713cf7`](https://testnet.explorer.nervos.org/transaction/0x220a4dbaf9efd346994067e58bec88698fd60a6d5829c82d09d8e204e1713cf7) | 23,317,963 | 08:40:19.619 | 589 / 214 / 194 | 593 | 25.3 s / 21.1 s | 2,982,285 |
| genesis, 28 | [`0x7d9d817a8c09a65a4ed37a3a1545db8a6fb79425de9f8d0045a2f05b8d8bcc76`](https://testnet.explorer.nervos.org/transaction/0x7d9d817a8c09a65a4ed37a3a1545db8a6fb79425de9f8d0045a2f05b8d8bcc76) | 23,317,966 | 08:40:46.054 | 597 / 214 / 194 | 601 | 25.8 s / 18.9 s | 2,983,194 |
| **2024, 20** | [`0x4f94a9a86ce087d8635c9a5fc394a854f4969641914b137dbdd8b6a5b69158cf`](https://testnet.explorer.nervos.org/transaction/0x4f94a9a86ce087d8635c9a5fc394a854f4969641914b137dbdd8b6a5b69158cf) | 23,317,957 | 08:39:09.141 | 589 / 214 / 194 | 593 | 48.4 s / 45.6 s | 3,007,698 |
| **2024, 28** | [`0x3d883858e89e629859685c1d79e6bdeae31026f3839626d1dd0e6d5535e53536`](https://testnet.explorer.nervos.org/transaction/0x3d883858e89e629859685c1d79e6bdeae31026f3839626d1dd0e6d5535e53536) | 23,317,960 | 08:40:03.649 | 597 / 214 / 194 | 601 | 14.8 s / 9.1 s | 3,017,690 |
| v2, 20 | [`0x729e07cfa244362581cad87cd208d98158004bde738ab893405f9896d9aa39a1`](https://testnet.explorer.nervos.org/transaction/0x729e07cfa244362581cad87cd208d98158004bde738ab893405f9896d9aa39a1) | 23,317,969 | 08:41:13.192 | 589 / 214 / 194 | 593 | 30.2 s / 19.0 s | 3,117,014 |
| v2, 28 | [`0xfe274f18407f902334751aa8c67e1623486e421661a126b01e3311aab866644b`](https://testnet.explorer.nervos.org/transaction/0xfe274f18407f902334751aa8c67e1623486e421661a126b01e3311aab866644b) | 23,317,976 | 08:41:47.647 | 597 / 214 / 194 | 601 | 62.1 s / 17.1 s | 3,116,730 |

- **Result: pass, 6 of 6.** All 12 ckb-cli signatures are 65 bytes, low-s, recovery byte 0 or 1, and recover to the
  member over the harness's message. Messages, for T5: genesis-20 `0x0975c250...7d394`, genesis-28
  `0x0bdd5195...bd5e1`, 2024-20 `0xdf8f132c...329c3`, 2024-28 `0xebbfbce9...464bd`, v2-20 `0xf1823677...52322`,
  v2-28 `0x70f62fe7...6e56d` (full values in `raw/T3/*/result.json`).
- **Sizes.** The 2-of-3 witness is 214 bytes: a 194-byte lock (4 + 20×3 + 65×2) in a WitnessArgs. 28-byte args add
  8 bytes to each output that carries them. Fees at the minimum rate: 593 to 601 shannons (0.000006 CKB).
- **Time to commit:** 9 to 46 s from sending to the block's timestamp (2 to 6 blocks).
- **Funding:** the members' own addresses held 10,000 CKB each from the faucet (not needed for signing; G-04 in
  section 14 repeats T3 with unfunded members).

## 5. T4: negative tests

`node t4.mjs` (run 2, `raw/T4/<deployment>/result-run2.json`), on each deployment's T3 change cell. Every negative
case went through `test_tx_pool_accept` and `send_transaction`; both gave the same error. Nothing was relayed.

| Case | genesis | 2024 | v2 | Meaning |
|---|---|---|---|---|
| a. B signed another proposal's message (101 CKB instead of 100) | rejected −52 | rejected −52 | rejected −52 | `ERROR_VERIFICATION`: the signature recovers to a key not in the config |
| a2. B signed with `ckb-cli util sign-data --binary-hex <message> --recoverable` | rejected −52 | rejected −52 | rejected −52 | the same: sign-data hashes and prefixes, so it signs another message |
| b(i). one signature (lock 129 bytes instead of 194) | rejected −22 | rejected −22 | rejected −22 | `ERROR_WITNESS_SIZE`: lock length ≠ 4 + 20N + 65M |
| b(ii). one signature plus 65 zero bytes (an unfinished file) | rejected −11 | rejected −11 | rejected −11 | `ERROR_SECP_RECOVER_PUBKEY` on the zero slot |
| c(i). A's signature twice | rejected −52 | rejected −52 | rejected −52 | a key is used at most once (`used_signatures`) |
| c(ii). A's signature and its high-s twin | rejected −52 | rejected −52 | rejected −52 | the same; the twin recovers to A |
| c. merge of duplicates | CCC counts 1; the harness keeps 1 | same | same | duplicates are ignored before sending |
| d. merge A+B and B+A, harness (member order) | identical bytes | identical bytes | identical bytes | committed below |
| d. merge A+B and B+A, CCC `aggregateTransactions` | same tx hash, different witness bytes | same | same | both orders pass `test_tx_pool_accept`; CCC writes signatures in arrival order |

The exact error (2024; the other deployments differ only in the page link):

```
{"code":-302,"message":"TransactionFailedToVerify: Verification failed Script(TransactionScriptError { source: Inputs[0].Lock,
 cause: ValidationFailure: see error code -52 on page https://nervosnetwork.github.io/ckb-script-error-codes/by-type-hash/765b3ed6ae264b335d07e73ac332bf2c0f38f8d3340ed521cb447b4c42dd5f09.html#-52 })"}
```

Error codes: `common.h` L15 (−11), L21 (−22); −52 is `ERROR_VERIFICATION` in each lock (genesis L280, 2024 L351,
v2 L349).

The canonical merges committed: 2024
[`0x5401c4a035f4f867e97db6612ef43a85e31a28f8195bf65dbfa0b162743086f9`](https://testnet.explorer.nervos.org/transaction/0x5401c4a035f4f867e97db6612ef43a85e31a28f8195bf65dbfa0b162743086f9)
(block 23,318,060), genesis
[`0xb0e6936ec1039d57400d3452e4c157acde1bebe5da11cbd7f3affd43eb154f11`](https://testnet.explorer.nervos.org/transaction/0xb0e6936ec1039d57400d3452e4c157acde1bebe5da11cbd7f3affd43eb154f11)
(23,318,066), v2
[`0xeed5341e64ecbd3972fcc81f491586d7e84a37cb4e4e4699088a0f74607f8163`](https://testnet.explorer.nervos.org/transaction/0xeed5341e64ecbd3972fcc81f491586d7e84a37cb4e4e4699088a0f74607f8163)
(23,318,069). The other CCC ordering, sent after the canonical one committed, was refused:
`-301 TransactionFailedToResolve: Resolve failed Unknown(OutPoint(...))`.

**Result: pass on all three deployments.** Two findings for the design:
- **Merge order.** "Merging in different orders gives the same final transaction" holds for the harness's rule
  (signatures in member order, Sigsheet spec §8.3), not for CCC's `aggregateTransactions`, which keeps arrival order.
  The transaction hash is the same either way (witnesses aren't in it), so two members sending different orderings
  can't double-spend; but the witness hashes differ. Ringi should finalize in member order.
- **Harness bug, fixed and disclosed.** Run 1 (2024) compared merge orderings on one shared object (CCC's
  `Transaction.from` returns its argument), so its merge result was void; the negative cases were sent before any
  mutation and were valid. Fixed with `clone()`; run 2 is the one reported (`raw/T4/d2024/result-run1.json` kept).

## 6. T5: the signing message computed independently of CCC

`node t5-collect.mjs` fetched, from the testnet node, each committed multisig transaction and the transactions its
inputs spend (`raw/T5/chain-data.json`). Then:
- **Sigsheet** (`python -I t5_sigsheet.py <Sigsheet>/generator chain-data.json sigsheet-results.json`): builds a
  Sigsheet file from the chain data alone (config read from the committed witness), runs Sigsheet's reader, computes
  each group's message (`messages.message`), files each committed signature under the member it recovers to
  (Sigsheet's own secp256k1), verifies, and finalizes. Standard-library Python only: no CCC code.
- **ckb-sdk 5.0.0** (`SecpMultisigScriptSigner` through `ScriptSigner::sign_tx`) and **ckb-cli v2.0.0's
  `build_signature`**, from Sigsheet's `check/ckb-sdk`, in `t5-rust/` (`raw/T5/rust-results.json`).

| Transaction | CCC message (what ckb-cli signed) | Sigsheet | ckb-sdk | ckb-cli `build_signature` | Sigsheet's finalize = committed bytes |
|---|---|---|---|---|---|
| T3 × 6 (all deployments, both args) | as in section 4 | equal | equal | equal | yes, 6/6 |
| T4 canonical × 3 | `0x406de757...`, `0x8a3126f2...`, `0x7134321d...` | equal | equal | equal | yes |
| T6 cancel | `0xa91f29f9...` | equal | equal | equal | yes |
| T7 winners × 3, T8 P2 | (not recorded by the round scripts) | computed | equal to Sigsheet | equal to Sigsheet | yes; both signatures verify over Sigsheet's message |
| T10 sweep (one group, 3 inputs, 1 witness) | `0x23b7a3a8...` | equal | equal | **`0x81f64f8f...`, differs** | yes |
| T9 signed file (checked before it was sent) | `0x74d358a0...` | equal | (not run) | (not run) | yes, equal to the signed file |

**Result: pass.** Sigsheet's code agrees with CCC on all 15 committed transactions and the T9 file, verifies every
signature, and rebuilds every committed transaction byte for byte; ckb-sdk agrees on all 15. This stands in for the
phase 1 Rust checker.

**The T10 difference is ckb-cli's, and is explained.** ckb-cli pads the witnesses to the number of inputs before
signing (`TxHelper::init_witnesses`). The sweep had 3 inputs and 1 witness, so ckb-cli hashes two extra empty
witnesses; the lock stops at the first group input without a witness, as CCC, ckb-sdk and Sigsheet do. CCC's message
for the same transaction with two empty witnesses added is exactly ckb-cli's value (`t5-t10-padding.mjs`,
`raw/T5/T10-padding-check.json`). Consequence: **a proposal must fix its witness layout before anyone signs.** A
member signing through ckb-cli's transaction files (P3) signs the padded layout, so Ringi should pad witnesses to the
input count before computing messages, or not offer P3 for groups with several inputs. P2 (this test) is unaffected:
the member signs the message the app computes.

Build note: ckb-sdk 5.0.0 doesn't build on Windows MSVC here (ckb-vm's build script calls gcc), so the Rust tool was
built and run in WSL Ubuntu.

## 7. T6: cancelling

`node t6.mjs` (`raw/T6/result.json`), 2024 2-of-3, two cells of 200 CKB.

1. **Proposal** `0x2cc98ef8e98fde834ff606458098732ccbe7484c2df7f9d3338616f59a4ac9ce` spends both cells (300 CKB to F),
   message `0xaeb39dda...0784f`, signed by A only (M−1). Held, not sent.
2. **Cancel** spends one of the two cells back to the same multisig, signed by A and B:
   [`0x46ca9b91b7367da1cb093797cca75ef7952016e30e3eff57ae1dac0e96838a5e`](https://testnet.explorer.nervos.org/transaction/0x46ca9b91b7367da1cb093797cca75ef7952016e30e3eff57ae1dac0e96838a5e),
   sent 08:54:52.480Z, block 23,318,087 (08:55:19.649Z), 480 bytes, fee 484 shannons.
3. **Late M-th signature:** B signed the old proposal's message at 08:55:28Z; the proposal, now with 2 valid
   signatures (CCC counts 2), was sent and refused:

```
{"code":-301,"message":"TransactionFailedToResolve: Resolve failed Unknown(OutPoint(0x80c3186ae2871761e13ff256ae72cce57d705f4bd7c661c8e6e78aa5074161b000000000))",
 "data":"Resolve(Unknown(OutPoint(0x80c3186ae2871761e13ff256ae72cce57d705f4bd7c661c8e6e78aa5074161b000000000)))"}
```

**Result: pass.** The other input stayed live (spendable by a new proposal). Note: once the cancel is committed the
node reports the spent input as **`Unknown`**, not `Dead` (`stage2/claims.md` CL-2 quoted `Dead`); `Dead` appears
only while the spender is still in the pool (T7 r5). Both mean "can't be resolved"; Ringi should treat both as dead.

## 8. T7: the cancel race

`node t7.mjs r1` ... `r5` (`raw/T7/<round>/result.json`). A pays 100 CKB at 1,000 shannons/KB (fee 593); B is a
cancel of the same cell back to the multisig at 3,000 shannons/KB (fee 1,452), above the replacement minimum
`sum(replaced fees) + min_rbf_rate × size` = 1,319 (ckb 0.210 `tx-pool/src/pool.rs` L101-L115, L662-L675). Both
fully signed before the round started.

| Round | When B was sent | A | B | Committed |
|---|---|---|---|---|
| r1 | 0.41 s after A, same node | replaced: `RBFRejected: replaced by tx 0x62df0127...` | accepted | **B** [`0x62df0127558306247428721dddb4d0e373b34adf5b3d1a28ca8003623f5895a0`](https://testnet.explorer.nervos.org/transaction/0x62df0127558306247428721dddb4d0e373b34adf5b3d1a28ca8003623f5895a0), block 23,318,095, 15.7 s after A was sent |
| r2 | after A committed (the 200 ms status poll never saw "proposed") | committed | refused: `-301 Resolve failed Unknown(OutPoint(...))` | **A** [`0x2e2f428df61ebefcfa9f05ad34989b546b575cd3a9287125c50d1a730f4534b0`](https://testnet.explorer.nervos.org/transaction/0x2e2f428df61ebefcfa9f05ad34989b546b575cd3a9287125c50d1a730f4534b0), block 23,318,102, 19.0 s after A |
| r3 | 0.56 s after A, to the other public node | replaced on both nodes | accepted | **B** [`0x1a056908381229b01edb2ac9d53add595bb5427c4103406f09e8b4d79d75735e`](https://testnet.explorer.nervos.org/transaction/0x1a056908381229b01edb2ac9d53add595bb5427c4103406f09e8b4d79d75735e), block 23,318,107, 44.8 s after A |
| r4 | 6.1 s after the block that proposed A (28.2 s after A) | replaced on both nodes | accepted | **B** [`0xf72d6af4aa0ac8f0452e08bc7feacf15459d3e90a5b4d2561c4cc29a03413e40`](https://testnet.explorer.nervos.org/transaction/0xf72d6af4aa0ac8f0452e08bc7feacf15459d3e90a5b4d2561c4cc29a03413e40), block 23,318,203, 52.8 s after A |
| r5 | one block after A's proposal block (24.8 s after A) | replaced on both nodes, then **committed anyway** | accepted, then `Resolve failed Dead(OutPoint(...))` | **A** [`0xda7de9697b9ea788c6a82f9eed0a28c583858d4d4c91f1c69dcb538bef765ade`](https://testnet.explorer.nervos.org/transaction/0xda7de9697b9ea788c6a82f9eed0a28c583858d4d4c91f1c69dcb538bef765ade), block 23,318,209, 0.66 s after B was sent |

**The race window, plainly.** A cancel can beat a proposal that has already been sent only until the block that
commits the proposal is mined. A transaction is proposed in one block and can be committed from the second block
after it (two-step confirmation). Here A was proposed 19 to 22 s after it was sent and, when not replaced, committed
19 to 26 s after it was sent (blocks every 8.2 s). So on testnet the window is **about 20 seconds from broadcast**,
and nothing inside it is guaranteed: in r5 both public nodes accepted the cancel, yet the miner had already built its
block with A. ckb 0.210 has no rule that stops replacing a proposed transaction (r4 replaced one), so the window ends
at the commit, not at the proposal. Any member can start the cancel, but it needs M signatures prepared in time;
after the window the sent proposal stands. Mainnet wasn't tested; its blocks are slower (`stage2/claims.md` CL-3 cites
10.19 s) and its two-step rule is the same.

## 9. T8: spotting a stale proposal

`node t8.mjs` (`raw/T8/result.json`), v2 2-of-3, one 200 CKB cell, two fully signed proposals: P1
`0x2b1912607ebf7eb291a532729b9060fbcbcfa5b1e2f28d966c2c235286542e08` (100 CKB to F; held) and P2 (61 CKB to D;
sent):
[`0x2e64c34462ba21cd6e2a8e7d51b82d3d4a4201f0f3072e12de30e4d9abb5e96b`](https://testnet.explorer.nervos.org/transaction/0x2e64c34462ba21cd6e2a8e7d51b82d3d4a4201f0f3072e12de30e4d9abb5e96b),
block 23,318,114. Then each way a wallet could learn that P1 is dead, timed from this laptop to node 1:

| Method | RPC calls | Time | Answer |
|---|---|---|---|
| m1. `get_live_cell(P1's input)` | 1 | 622 ms | `unknown` (not live) |
| m2. `test_tx_pool_accept(P1)` | 1 | 410 ms | `-301 Resolve failed Unknown(OutPoint(...))` |
| m3. indexer `get_transactions` on the multisig lock, then the candidates' inputs | 3 | 1,331 ms | spent by P2, block 23,318,114 (the 2nd of 11 indexer entries) |
| m4. `get_transaction(input's tx)` + `get_live_cell` | 2 | 909 ms | "the cell existed and is no longer live": spent |

**Result: pass.** One call per proposal is enough to stop showing it as signable (m1 or m2). m1 alone can't tell
"spent" from "never existed" (the node answers `unknown` for both), so m4 adds one call. Naming the spender (m3)
costs one indexer page plus one call per candidate, and grows with the lock's history.

**What goes undetected while no member's wallet is open.** Nothing on chain notifies anyone; the watcher runs only
inside an open wallet. While every member's wallet is closed:
1. a proposal that became dead (its input spent by a cancel, another proposal, or a spend made outside Ringi) still
   looks valid in every saved file, chat message and relay copy;
2. a fully signed proposal sent by anyone who holds the file (a member, or anyone the file reached) commits without
   anyone being told;
3. a cancel race can't be run at all (section 8: about 20 seconds, and M signers are needed);
4. signatures on pending proposals stay valid indefinitely (T9: the lock has no time check), so an old proposal with
   M−1 signatures needs only one more signer, whenever that comes;
5. deposits to and spends from the group's addresses go unrecorded until a wallet syncs.

The first wallet to open sees all of it within a few seconds at the cost above (m1 or m2 per pending proposal; m3 to
name the spender). Until then, the only protection is on-chain: cancel by spending an input (T6).

## 10. T9: the long hold (sent early)

`node t9-sign.mjs` (`raw/T9/sign-record.json`). 2024 2-of-3, cell `0x49e4255b...af44f:6` (300 CKB). Fully signed
by A and B with ckb-cli at **2026-12-08T08:43:08.436Z**; transaction
`0xd75df5cb4e3be079a5783e4c437add3d8b54aeee32d66905e7434998f3744c11`, message `0x74d358a0...160c7`. The signed file
`raw/T9/signed-tx.json` (a copy is kept outside the repository) has SHA-256
`910d6bd351c60fdddfc575f1db4d8abd6e4c0b5d91f0343320ebdf97cbf751cd`. At signing, `test_tx_pool_accept` gave
`cycles 0x2dd15f, fee 0x251` (it checks without adding to the pool or relaying). Sigsheet verifies the file (section
6). At 20:07Z the input was still live.

**Criterion:** the same bytes, sent on or after **2026-12-11T08:43:08Z**, commit. `node t9-broadcast.mjs` refuses
earlier (checked: exit 2) unless it is given `--early`, which records the real hold, checks the file's SHA-256 and the input's liveness, sends, and waits.

**Why it holds for 33 days and longer (source).** The lock reads only its own script (args), the witnesses, the
transaction hash, the secp256k1 table from its cell dep and, through `check_since`, each input's `since` field
(syscalls at genesis L61, L90, L158, L166, L187, L206; 2024 L93, L126, L199, L207, L237, L266; v2 L93, L120, L130,
L205, L235, L264; `check_since` in `common.h` L91-L125). It never loads a header, a block number or a time. `since` is
a lower bound only: each input's since must have the constraint's flags and a value at least the constraint's
(`common.h` L87-L90 comment and L109-L121), never at most. The message covers no time either. So a signature never
expires: it stays valid until an input is spent. 26.51 hours is tested; longer holds rest on this reading.

**Result (2026-12-09): the bytes committed, but the 72-hour criterion was not met.** The proposal went out on 2026-12-09, so the file was sent early with `node t9-broadcast.mjs --early`, after a hold of **26.51 hours** (signed 2026-12-08T08:43:08.436Z, sent 2026-12-09T11:13:55.995Z). Before sending, the file's SHA-256 matched the signing record and the input was still live. The same bytes **committed** in block **23,329,924**, 52 seconds after they were sent: [`0xd75df5cb...4c11`](https://testnet.explorer.nervos.org/transaction/0xd75df5cb4e3be079a5783e4c437add3d8b54aeee32d66905e7434998f3744c11) (`raw/T9/broadcast-record.json`). What is shown is a 26.51-hour hold, not 72.

## 11. T10: a lost member key, then a sweep

`node t10.mjs` (`raw/T10/result.json`). Old group: 2024 2-of-3 of A, B, L, three cells of 150 CKB
(`ckt1qpm9k0kk...4gpaeldf`). L's key file was deleted at 08:59:45.781Z (checked absent). A and B signed one sweep of
all three cells to the new 2024 2-of-3 of A, B, D (`ckt1qpm9k0kk...ctemaac`):
[`0x25f0efb8b8a259cac518f06c73346be83f099022f480a361205bcd568840113b`](https://testnet.explorer.nervos.org/transaction/0x25f0efb8b8a259cac518f06c73346be83f099022f480a361205bcd568840113b),
sent 08:59:48.729Z, block 23,318,118 (09:00:21.566Z), 568 bytes, fee 572 shannons. Old address after: 0 CKB; new
address: 449.99999428 CKB.

**Result: pass.** With one of three keys lost, the other two still move everything. The general rule: funds
are stuck only when more than N − M keys are lost.

## 12. T11 and T12: Neuron and UTXO Global's extension (run by ILE Labs)

Both need a person: Neuron's password dialog, and the extension's approval window. ILE Labs ran them on 2026-12-08/09
from [V1-T11-neuron-instructions.md](V1-T11-neuron-instructions.md) and [V1-T12-extension-instructions.md](V1-T12-extension-instructions.md), with the
throwaway keys N and U. Funding tx for both:
`0xf5771d0eb9340ba40a7c9234161f803355d87eaf0f31587c0b7f628e40ea7524` (block 23,318,189). Raw: `raw/T11/`
(`result-*.json`, Neuron's exported file, screenshots) and `raw/T12/session/` (one file per page step),
`raw/T12/screenshots/`.

### T11: Neuron v0.204.1 signs as a member

Group: 2-of-3 of N (Neuron's first receiving key, m/44'/309'/0'/0/0 of a throwaway seed), A, B. Neuron v0.204.1, its
installer's SHA-256 checked against the release page. Criterion (stated before the session): the transaction commits
and one of its two signatures recovers to N over the message CCC computes for the lock.

| Test | What Neuron did | Transaction | Block (UTC) | Signers recovered | Result |
|---|---|---|---|---|---|
| A, v2, nobody had signed | "Sign & Export" on `T11-v2-unsigned.json`; the harness checked Neuron's signature, added A's with ckb-cli and sent (`t11-finish.mjs import`) | [`0xcb3d360a9ba43ab5a1f6e48b7ed2f95fdb3e3e62a202578b01872301e98691ee`](https://testnet.explorer.nervos.org/transaction/0xcb3d360a9ba43ab5a1f6e48b7ed2f95fdb3e3e62a202578b01872301e98691ee) | 23,324,984 (00:21:18Z) | N, A | **Pass** |
| B, v2, A had signed | "Sign & Broadcast" on `T11-v2-presigned.json` | [`0x3cb4293014a01bfd1250b85aed93b2f0f94a3bef836e3944d0b6a7b6de9d8f22`](https://testnet.explorer.nervos.org/transaction/0x3cb4293014a01bfd1250b85aed93b2f0f94a3bef836e3944d0b6a7b6de9d8f22) | 23,325,014 (00:25:19Z) | A, N | **Pass** |
| C, genesis, A had signed | "Sign & Broadcast" on `T11-genesis-presigned.json` | [`0xd19f56bc9a60f3aea58e81f0d8bcc57d1325e131268bb2550c9b36cd5afe299b`](https://testnet.explorer.nervos.org/transaction/0xd19f56bc9a60f3aea58e81f0d8bcc57d1325e131268bb2550c9b36cd5afe299b) | 23,325,025 (00:27:33Z) | A, N | **Pass** |

- Each is the transaction the harness prepared (same hash): Neuron kept the file's transaction as it was. Each is
  589 bytes with a 214-byte witness.
- Neuron read Neuron-format files the harness wrote from Neuron's own code (config import and offline-sign JSON), and
  its exported file came back as `PartiallySigned`, type `SendFromMultisigOnlySig`, with the witness lock as the
  multisig script followed by its signature.
- **Neuron's real signature in test A is byte-identical** to the one the harness's port of Neuron's signing function
  produced in the dry run (`0xd06d030c...e09400`; ECDSA signatures here are deterministic). So Neuron computes the lock's
  message exactly as the harness and CCC do, for this layout.
- Neuron warned: "CKB node is not compatible with Neuron (v0.204.1), please check before further operation" (the
  remote node `https://testnet.ckb.dev/` runs CKB 0.210.0; Neuron v0.204.1's list covers full nodes 0.109 to 0.204).
  Signing and broadcasting worked anyway (screenshot `raw/T11/screenshots/T11-neuron-node-version-warning.png`).
- **Harness fix, disclosed.** The first `import` run for test A failed inside the harness: `t11-finish.mjs` read the
  group from `state.groups.G11`, and the G-03 run (section 14) had reused that key for its 2-of-11, so Neuron's
  witness was parsed with the wrong script length and no signature was found. Nothing was sent. The script
  was changed to build T11's own group, `config2of3(["N", "A", "B"])`, and the
  re-run passed. The G-03 results are unaffected (they ran with their own 2-of-11).

### T12: UTXO Global's extension signs as a member

Group: 2-of-3 of U (imported into the extension as a hex private key), A, B; A had signed each proposal with ckb-cli.
UTXO Global Wallet **0.1.3.19#20251016-145800** (Chrome Web Store id `lnamkkidoonpeknminiadpgjiofpdmle`), in a
throwaway Chrome profile; the page on `http://127.0.0.1:8765/`. The connected account matched U. Criterion (stated
before the session), per deployment: the extension returns a signature that recovers to U over the message CCC
computes for the multisig lock, and the transaction with A's signature added commits.

| Deployment | What the extension did | Result |
|---|---|---|
| **2024** | approval window, then returned the transaction with the witness lock set to one 65-byte signature (as UTXO Global's site expects), in 17.2 s including the approval; the signature recovers to U over the multisig message; the page added A's and sent | **Pass**: [`0x515280a9af52403db7d5f496c3ce45074f1295b5ae048eb05287f19a1b960a4c`](https://testnet.explorer.nervos.org/transaction/0x515280a9af52403db7d5f496c3ce45074f1295b5ae048eb05287f19a1b960a4c), sent 23:48:44Z, block 23,324,749 (23:49:02Z); CCC counted 2 valid signatures |
| genesis | approval window, then the error `Cannot read properties of undefined (reading 'message')` | **Fail**: no signature; nothing sent; the cell stays live |
| v2 | the same error (twice) | **Fail**: no signature; nothing sent; the cell stays live |

- **ILE Labs' classification: a bug in UTXO Global's extension.** CCC's `signOnlyTransaction` only passes the
  transaction to `provider.signTransaction` and reads the result back, so the error comes from the extension. The text
  is what the extension's signing code throws when it finds no signing entry for the input's lock: it reads
  `txSkeleton.get("signingEntries").get(0)!.message` (`keyring/index.ts` L268, L292 at `02f1584`).
- **The code-reading prediction was wrong** about which deployment works: from the repository's lumos 0.23 config,
  genesis looked supported and 2024 not; the published 0.1.3.19 does the opposite. The published build evidently
  recognises the 2024 code hash, which the repository at `02f1584` doesn't show.
- **What the member sees:** the approval window shows the raw transaction JSON under "Only sign this message if you
  fully understand the content and trust the requesting site", with no decoded amounts or addresses (screenshots
  `raw/T12/screenshots/T12-2024-approval-window.png`, `T12-genesis-approval-window.png`). A member must read the
  payment on Ringi's own screen (U-07).
- Three connect attempts (23:39:14Z, 23:47:53Z, 23:47:56Z) found no `window.utxoGlobal.ckbSigner`; the extension
  was installed at 23:47:37Z, after the page was first opened. The fourth attempt (23:48:04Z) connected.

## 13. D1: USDI on mainnet (read-only)

`node d1-usdi-find.mjs`, `node d1-usdi-script.mjs <tx>` (`raw/D1-*.json`).

- **The payout.** `0x6c0c5c01549d5130720ee721c7189176f20350ed8e8aba0ce660f7fdf4671d35` (mainnet block 20,148,980,
  2026-08-13T16:21:48Z) spends from one of the Spark committee's 2024-deployment multisigs
  ([A-users.md](../../research/A-users.md) §2.5). Output 0: 144 CKB to a JoyID address with **600,000,000 USDI base units** (cell data
  `0x0046c323000000000000000000000000`, a little-endian u128) = **600 USDI**. Output 1: change, 3,427,084.95384271 CKB,
  back to the multisig. Its two inputs are the multisig's USDI cell (exactly 600,000,000 base units, 142 CKB) and a
  plain CKB cell, so there is no token change. The same scan found two more Spark payouts carrying USDI
  (`raw/D1-usdi-candidates.json`).
- **The type script.** code hash `0xbfa35a9c38a676682b65ade8f02be164d48632281477e36f8dc2f41f79e56bfc`, hash type
  `type`, args `0xd591ebdc69626647e056e13345fd830c8b876bb06aa07ba610479eb77153ea9f`; script hash (type hash)
  `0x7f3fba3fb8d6e000176f7e1ae22e8cd02841dec6a8341dc69aeef46387a20664`. Its code cell
  (`0xf6a5eef65101899db9709c8de1cc28f23c1bee90d857ebe176f6647ef109e20d:0`, `code` dep) holds a 33,696-byte binary
  whose data hash is `0x50bd8d6680b8b9cf98b73f3c08faf8b2a21914311954118ad6609be6e78a1b95`, the xUDT script's own code
  hash (CCC's mainnet `KnownScript.XUdt`). So **USDI is an xUDT token** under its own type id, and its amount is the
  u128 at the start of the data (RFC 0052).
- **Decimals: 6.** Sources:
  - the CKB Explorer's token registry, `GET https://mainnet-api.explorer.nervos.org/api/v1/udts/0x7f3fba3f...0664`
    (headers `Accept`/`Content-Type: application/vnd.api+json`): `"decimal": "6"`, `"symbol": "USDI"`,
    `"udt_type": "xudt_compatible"`, operator site `https://www.interpaystellar.com/`, `"published": true`;
  - the CKBFansDAO token list that Fiber's mainnet config cites
    ([`config/mainnet/config.yml` L131-L137 at `2a9b02b`](https://github.com/nervosnetwork/fiber/blob/2a9b02b319a9e88deacd4ea077beafb30c30d93a/config/mainnet/config.yml#L131-L137)
    → [`token_list.json` L544-L560 at `f255783`](https://github.com/CKBFansDAO/xudtlogos/blob/f2557839ecde0409ba674516a62ae6752bc0daa9/public/tokens/token_list.json#L544-L560)):
    `"decimals": 6`, `"symbol": "USDI"`;
  - UTXO Global's multisig site reads the decimal from an explorer-style `/v1/xudts/<type hash>` API
    ([`useToken.ts` L19-L36 at `7f248e6`](https://github.com/UTXO-Global/utxo-global-multi-sig-website/blob/7f248e6d668c8bd17ba66e9bb6f6f72092088f5b/hooks/useToken.ts#L19-L36)).
  - **One source disagrees:** Fiber's
    [`docs/network-nodes.md` L17 at `2a9b02b`](https://github.com/nervosnetwork/fiber/blob/2a9b02b319a9e88deacd4ea077beafb30c30d93a/docs/network-nodes.md#L17)
    labels 10,000,000 base units "≥ 0.1 USDI", which implies 8 decimals. With 6 it is 10 USDI.
  - The issuer's own site returned HTTP 522 at 2026-12-08T08:47Z, so the issuer wasn't read directly. xUDT itself
    stores no decimals on chain; the registries are the source.
- So Ringi's token table can hold USDI with this type script and 6 decimals, citing the two registries and noting
  the Fiber doc's inconsistency.

## 14. Gap runs from the claims register (V3, §D)

Run on 2026-12-08 from 20:13Z, after ILE Labs topped up F. Funding tx for all of them:
[`0x5f240a587d77c93d8d24ec228a5bf8e3f8abeae7bae46ea4e0f8d196835c5527`](https://testnet.explorer.nervos.org/transaction/0x5f240a587d77c93d8d24ec228a5bf8e3f8abeae7bae46ea4e0f8d196835c5527)
(block 23,323,169). Raw: `raw/G03/`, `G04/`, `G13/`, `G14/`, `G06/`.

### G-03: genesis with more than 10 members

`node g03.mjs`. Criterion, from Sigsheet spec §8.2 ("a set fails exactly when the member at position 10 (the 11th)
signs and M <= 10"; "the 2024 and v2 binaries accept every set"): genesis sets that include position 10 are
rejected; the same sets commit on 2024 and v2; genesis sets without position 10 commit. Members G3K0 to G3K14 sign
with ckb-cli P2.

| Group | Signers (member positions) | Result | Size / lock (bytes), fee, cycles |
|---|---|---|---|
| genesis 2-of-11 | 0, 10 | **rejected** −52 (exact error below) | |
| genesis 2-of-11 | 0, 1 | committed [`0x0c723be1854396f1c4a5d2bea914a75b3364a78e6b6e9bd427b6d9e5337633c9`](https://testnet.explorer.nervos.org/transaction/0x0c723be1854396f1c4a5d2bea914a75b3364a78e6b6e9bd427b6d9e5337633c9), block 23,323,176 | 749 / 354, 753, 2,983,877 |
| 2024 2-of-11 (control) | 0, 10 | committed [`0x293d5d06e5a86529ca14d95aefc20fe31f91e8ac8227e82d064ad3c905ebadcb`](https://testnet.explorer.nervos.org/transaction/0x293d5d06e5a86529ca14d95aefc20fe31f91e8ac8227e82d064ad3c905ebadcb), block 23,323,180 | 749 / 354, 753, 3,000,848 |
| genesis 9-of-15 | 0 to 7, and 10 | **rejected** −52 | |
| genesis 9-of-15 | 0 to 8 | committed [`0xf5a7a6acaee041b7a71f7dc2f83532830f6945b3c8c11a4c12796f166a59e2f0`](https://testnet.explorer.nervos.org/transaction/0xf5a7a6acaee041b7a71f7dc2f83532830f6945b3c8c11a4c12796f166a59e2f0), block 23,323,183 | 1,284 / 889, 1,288, 12,470,293 |
| v2 9-of-15 (control) | 0 to 7, and 10 | committed [`0x3511b07df24cd41c300d7dafab85a1dde1afbeeef55ef4dc0905195afb240d99`](https://testnet.explorer.nervos.org/transaction/0x3511b07df24cd41c300d7dafab85a1dde1afbeeef55ef4dc0905195afb240d99), block 23,323,187 | 1,284 / 889, 1,288, 13,006,091 |

```
{"code":-302,"message":"TransactionFailedToVerify: Verification failed Script(TransactionScriptError { source: Inputs[0].Lock,
 cause: ValidationFailure: see error code -52 on page https://nervosnetwork.github.io/ckb-script-error-codes/by-type-hash/5c5069eb0857efc65e1bca0c07df34c31663b3622fd3876c876320fc9634e2a8.html#-52 })"}
```

**Result: pass; the genesis rule holds on chain.** Two points for the design:
- CCC counted the rejected sets as complete (2 of 2, 9 of 9 valid signatures): a CCC-based readiness check would
  call them ready. Ringi must apply the genesis rule itself (treat position 10 as unusable when M ≤ 10, as Sigsheet
  §8.2 does) and run `test_tx_pool_accept` before sending a genesis group with N > 10.
- Cause, in source: the genesis binary sizes its "used" array by the threshold but indexes it by member position
  (`uint8_t used_signatures[threshold]`, genesis L226, written at L275); 2024 and v2 size it by the member count
  (2024 L288, v2 L286).
- A 9-of-15 lock is 889 bytes (4 + 20×15 + 65×9), as the PRD computes; the spend cost 12.5 to 13.0 million cycles.

### G-04: members approve with 0 CKB

`node g04.mjs`. 2024 2-of-3 of Z1, Z2, Z3, keys never funded (`ckt1qpm9k0kk...2au`). Criterion: the spend commits,
and the indexer (`get_cells_capacity`, `get_cells`) shows 0 CKB and no cells at each member's own address before
signing and after the commit.

- Before: Z1, Z2, Z3 each 0 CKB, 0 cells. Z1 and Z2 signed with ckb-cli P2; the multisig paid the fee.
- Spend [`0x8a30f0e013e920c6325d12e9c060a7376fae08b314134d22fd3843ddf1d238e4`](https://testnet.explorer.nervos.org/transaction/0x8a30f0e013e920c6325d12e9c060a7376fae08b314134d22fd3843ddf1d238e4),
  sent 20:16:24.861Z, block 23,323,191 (20:16:32.975Z), 589 bytes, fee 593 shannons.
- After: Z1, Z2, Z3 each 0 CKB, 0 cells. **Result: pass.** A member needs a key, not a balance.

### G-13: signing from a ckb-cli keystore account

`node g13.mjs` (with `g13_pty.py` on the server). Criterion: the signature made with
`ckb-cli util sign-message --from-account <lock arg>` recovers to the member over CCC's message, and the 2024 spend
commits.

- **On Windows, the harness can't hand ckb-cli the password.** ckb-cli v2.0.0 reads it with rpassword 3.0.2
  (`src/utils/other.rs` L41-L53 at `80efc21`), which needs a console. A piped password gives:
  `Password: The handle is invalid. (os error 6)`; `winpty` without a terminal fails too. A member types the password
  in a console window that ckb-cli owns; Ringi can show the command or open that window, but can't type it.
- **So the keystore step ran on a Linux server** (in a throwaway folder), with ckb-cli v2.0.0 for Linux (`ckb-cli_v2.0.0_x86_64-unknown-linux-gnu.tar.gz`, SHA-256
  `f61ea734a50f4ce91c058b92175950bcb2042847304480123f487d64214d3082`, equal to GitHub's digest) and `CKB_CLI_HOME`
  inside that folder.
  1. `ckb-cli account import --privkey-path K13.key --local-only --no-color`: one `Password:` prompt; the key file was
     deleted right after; the keystore holds the encrypted key (lock arg `0xd84fcf3ab5c44ed86d354cef7b85ac7973e614b0`).
  2. `ckb-cli util sign-message --from-account 0xd84fcf3ab5c44ed86d354cef7b85ac7973e614b0 --message
     0x650791f67a7fc4089cca9e04138fa343e34ead97c2dcde5eb81cf8c85849d4d8 --recoverable --output-format json --local-only --no-color`.
  - **How the password was entered:** typed at ckb-cli's own `Password:` prompt on a terminal: a pseudo-terminal
    (Python `pty`) stood in for the person and typed it when the prompt appeared (16 ms later). On Linux a piped
    password also works (exit 0, same signature). A wrong password gives `Check password failed` (exit 1).
- The keystore signature recovers to K13; A signed with a key file on the laptop. Spend
  [`0x5c4aa315d9211bded43a08d78585e9f49e0800733e4d426804c161698fc25f63`](https://testnet.explorer.nervos.org/transaction/0x5c4aa315d9211bded43a08d78585e9f49e0800733e4d426804c161698fc25f63),
  sent 20:19:31.134Z, block 23,323,212 (20:19:36.783Z), 589 bytes, fee 593. **Result: pass.** The server folder was
  deleted at 20:21Z.

### G-14: ckb-cli's transaction signing on 2024, and `sign-data`

`node g14.mjs` (`raw/G14/result.json`), ckb-cli v2.0.0, `CKB_CLI_HOME` in a throwaway folder, node `https://testnet.ckb.dev/`.
Criterion: ckb-cli's transaction-file path (P3) refuses or fails for a 2024 cell, with its exact words; a v2 cell
passes the same steps. Nothing was sent.

| Step | 2024 cell (`0x46ca9b91...8a5e:0`) | v2 control (`0xeed5341e...8163:1`) |
|---|---|---|
| `tx add-multisig-config ... --multisig-code-hash 0x765b3ed6...` | exit 2: `error: '0x765b3ed6ae264b335d07e73ac332bf2c0f38f8d3340ed521cb447b4c42dd5f09' isn't a valid value for '--multisig-code-hash <multisig-code-hash>' [possible values: 0x36c971b8..., 0x5c5069eb..., legacy, v2]` | (v2) exit 0 |
| `tx add-input` with a v2 config | exit 1: `invalid lock script code_hash: 0x765b3ed6ae264b335d07e73ac332bf2c0f38f8d3340ed521cb447b4c42dd5f09, hash_type: type, args.length: 20` | exit 0 |
| `tx add-output`, `tx info`, `tx sign-inputs --privkey-path A.key` | not reached | exit 0; `tx info` shows `lock-kind: multisig without since`; `sign-inputs` returns A's signature |

**Result: pass (the refusal is shown).** ckb-cli can't build or sign a 2024 transaction file; 2024 members use P2
(T3) or another wallet. **G-14 (b)**, a `sign-data` signature failing the lock, is T4 case a2: rejected −52 on all
three deployments (section 5).

### G-06: a token on a 2024 multisig, decoded

`node g06.mjs`; Sigsheet's decoder: `node g06-collect.mjs`, then
`python -I g06_sigsheet_show.py <Sigsheet>/generator raw/G06/chain-data.json raw/G06/sigsheet-show.json`.
Criterion: the spend commits; the decoded view shows 250,000 RTEST paid to D and 750,000 RTEST back to the multisig;
tokens in equal tokens out.

- **The token.** A throwaway testnet xUDT issued by F (owner mode: the xUDT args are F's lock hash,
  `0xf385db38...a5c8`), type hash `0x19d5b83c90ce4ef8e7cdc10c9582ff54a334a954b0925eafa39823b8b74f1570`. The harness's
  token table calls it RTEST with 6 decimals (test data only). Mint: 1,000,000 RTEST to the 2024 2-of-3 of A, B, C,
  [`0xb0f71a050b6256972c16434783f6ac23e6a85f2634a6fc684917482337476a8d`](https://testnet.explorer.nervos.org/transaction/0xb0f71a050b6256972c16434783f6ac23e6a85f2634a6fc684917482337476a8d)
  (block 23,323,231).
- **The spend**, signed by A and B with ckb-cli P2:
  [`0x9346a167b02273e5d1c849c22efd75d5a1481f8ac55304136cf372c42674146a`](https://testnet.explorer.nervos.org/transaction/0x9346a167b02273e5d1c849c22efd75d5a1481f8ac55304136cf372c42674146a),
  sent 20:22:19.132Z, block 23,323,235 (20:22:35.237Z), 981 bytes, witness 214 bytes, fee 985 shannons. Inputs: the
  token cell (200 CKB, 1,000,000 RTEST) and a plain cell (1,000 CKB), both the multisig's.
- **What the harness decoded before signing** (`raw/G06/result.json`, `decodedView`):

| Output | Address | CKB | Token | Harness label |
|---|---|---|---|---|
| 0 | D `ckt1qzda0cr0...ea2gsz` | 150 | 250,000 RTEST | payment |
| 1 | the multisig `ckt1qpm9k0kk...3lr0r2` | 150 | 750,000 RTEST | change (back to this multisig) |
| 2 | the multisig | 899.99999015 | none | change (back to this multisig) |

  Token totals: 1,000,000 in, 1,000,000 out (balanced). Fee 0.00000985 CKB.
- **Sigsheet's own decoder agrees on every amount** (xUDT recognised by code hash; 250,000,000,000 and
  750,000,000,000 base units; totals in = out; fee exactly 985 shannons) **but labels differently**: only output 2 is
  "back to the lock of input 0"; output 1, the token change, is "payment", because Sigsheet labels an output as change
  only when it has no type script and no data (spec §9.1, and §13.2 "A type script hiding in 'change'").

**Result: pass.** The harness reads token amounts and change. One decision for the PRD (U-07): how to show token
change. The lock-only rule (the harness) is friendlier; Sigsheet's rule is stricter, since a type script can change
what a cell does, and shows token change as a payment to the group's own address with its amount. Either way the
amount and the address are on the screen.

## 15. Limits of this track

- Everything ran on testnet through public nodes. Mainnet runs the same binaries (T1) but was not used for any
  transaction.
- Members signed with ckb-cli key files (P2), except G-13 (a keystore account, on the Linux server). Neuron and the
  extension: T11 and T12, run by a person.
- Timings are from this laptop to public nodes; they include network latency and the nodes' own block production.
- The race (T7) ran five rounds on testnet; its window is a measurement of this network on this day, not a bound.
- Keys: A, B, C, D, F, N, U (and the gap keys K13, Z1-Z3, G3K0-G3K14) stay outside the repository; T9 was sent on 2026-12-09,
  and T11/T12 are processed; L was deleted in T10. Nothing is left on the server.

## Changes from the internal version

This public copy leaves out internal folder paths, a server name and references to internal reviews. The D1 candidates file keeps only the fields the D1 result uses, and the harness reads its work folder and its ssh host from environment variables ([harness/README.md](harness/README.md)). No result changed.
