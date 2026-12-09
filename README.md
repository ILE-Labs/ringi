# Ringi: the evidence

This branch holds the evidence behind Ringi's design. Ringi is a multisig wallet for groups on CKB; the [`main` branch](https://github.com/ILE-Labs/ringi/tree/main) describes it.

The question behind all of it: how does a proposed transaction, and each signature on it, get from one member of a multisig group to the next, so that no one has to collect and forward them by hand?

## How to read it

- **Every claim has a source:**
  - a link, pinned to a commit for code;
  - a forum post, written as `t/<topic>/<post>`;
  - or a measurement, with the exact query or command to run it again.
- **Anything without a source is labelled** **[ASSUMPTION]** or **[UNKNOWN]**, and conclusions are marked as such.
- **Numbers are given as found,** with the date they were read.
- [research/METHOD.md](research/METHOD.md) sets out the standard in full.

## What is shown, and where

### Research: the users, other chains, and every path for CKB

| File | What it shows |
|---|---|
| [research/A-users.md](research/A-users.md) | Who signs CKB multisigs today: the Spark committee, the Community Fund DAO treasury and contract deployers. Multisig use on mainnet, measured from the chain. How payouts and deployments are signed today, how long they take, and what goes wrong. Security incidents on other chains. 22 constraints that can be tested, each labelled MUST, SHOULD or NICE. |
| [research/B-other-chains.md](research/B-other-chains.md) | How Ethereum, Bitcoin, Solana, Cosmos, Polkadot, Cardano, Stellar, Tezos, NEAR, XRPL, Tron, Algorand and Zcash move a multisig proposal and its signatures: who runs what, what it costs, and what failed. A table of the mechanisms, and lessons stated as facts. |
| [research/C-paths.md](research/C-paths.md) | Every path found for CKB: servers, peer-to-peer networks, relays, CKB itself, files, QR codes and links, and other forms. Each path follows the same template, and combinations of paths are worked through. No ranking. |
| [research/stage2/](research/stage2/) | The comparison. [The confirmed constraints](research/stage2/constraints-confirmed.md), [the function map](research/stage2/functions.md), [the coverage matrix](research/stage2/matrix.md) of paths against constraints, [the combinations](research/stage2/combinations.md) judged against every MUST, [the red team](research/stage2/redteam.md), [the decisive claims](research/stage2/claims.md) traced in pinned source, and [the shortlist](research/stage2/shortlist.md). |

### Design: three designs, the wallets that can sign, and a benchmark

| File | What it shows |
|---|---|
| [design/designs-summary.md](design/designs-summary.md) | The three designs side by side: the MUST gate, points, steps per member, who runs what, running cost and the biggest risks. How they could merge. |
| [design/D1-app.md](design/D1-app.md) | D1, the merged app: flows for each function, signing with the member's own wallet, friction, the constraint check, security, costs and what gets built. |
| [design/D2-nostr.md](design/D2-nostr.md) | D2, a Nostr inbox, as a change from D1. |
| [design/D3-helper.md](design/D3-helper.md) | D3, a helper run by the group, as a change from D1. |
| [design/connectors.md](design/connectors.md) | Which CKB wallets can sign as one member of a multisig, and how. |
| [design/benchmark-cases.md](design/benchmark-cases.md) | The benchmark: real cases on CKB and on other chains, stress cases, personas and the rubric. |
| [design/benchmark-replay-real.md](design/benchmark-replay-real.md) | Each design replayed against the real cases. |
| [design/benchmark-replay-stress.md](design/benchmark-replay-stress.md) | Each design replayed against the stress cases. |
| [design/test-2024-signing.md](design/test-2024-signing.md) | An offline test: does ckb-cli's message signing give a member signature in the form the 2024 multisig lock needs? |

### Tests: on chain, delivery, and claims and security

Each folder holds the results, the raw outputs and the harness that produced them.

| Folder | What it shows |
|---|---|
| [tests/onchain/](tests/onchain/V1-onchain.md) | On CKB testnet, with every transaction hash: a member signature made with ckb-cli's message signing is accepted on all three multisig deployments, with 20- and 28-byte args, so each deployment has two tested signing paths. Wrong, missing and duplicate signatures are rejected, and the signing message matches two implementations that share no code with CCC. It also covers cancelling and the cancel race, spotting a stale proposal, a lost key and a sweep, and Neuron and UTXO Global's extension each signing as one member. USDI's type script and decimals are read from mainnet. |
| [tests/delivery/](tests/delivery/V2-delivery.md) | Proposals and signatures carried as encrypted Nostr messages, with the protocol and its measured sizes. Delivery over local relays when relays are down, drop events or limit rates, and by files when every relay fails. What public relays advertise against what they accept. A wiped device recovering its pending items, and a lost member key. A Discord webhook tested for real (rate limits, rotation and deletion), and reminders that aren't posted twice. |
| [tests/claims-and-security/](tests/claims-and-security/V3-claims-register.md) | Every claim in the draft proposal and in ILE Labs' draft requirements, with its evidence and how it is or will be proven, and the gaps that have none yet. The local page attacked from other pages in the member's browser ([localhost](tests/claims-and-security/V3-localhost.md)). What signing the downloads costs and what a member sees without it ([code signing](tests/claims-and-security/V3-codesign.md)). The requirements' unknowns, settled or assigned, with read-only mainnet measurements ([unknowns](tests/claims-and-security/V3-unknowns.md)). |

## Earlier work this builds on

- **The format,** in [ILE-Labs/Sigsheet](https://github.com/ILE-Labs/Sigsheet): its `research` branch holds the background notes, measurements and experiments that the research files cite at a pinned commit.
- **The earlier proposal's evidence,** in the `evidence` branch of [ILE-Labs/ckb-msig](https://github.com/ILE-Labs/ckb-msig/tree/evidence).

## How to re-check it

- **A claim:** follow its link. Code links are pinned to a commit, so they show what was read.
- **A measurement:** run the query or command given next to it. For example, the chain measurements in [research/A-users.md](research/A-users.md) list the RPC calls, the block range and the sample. The scripts behind the research numbers are in [tools/measure/](tools/measure/README.md).
- **A test:** each test lists its environment, its commands and their outputs.
- **That nothing private is published:** run `tools/ev-scrub.sh` from the repository. It needs git and Python 3.8 or later. It checks every file in the index for secrets, local paths and internal notes, and must print `0 hits`. The maintainers also run it with a private list of terms that they keep locally.
- **Everything at once:** `bash tools/run-all.sh`, described below.

### Everything at once: `bash tools/run-all.sh`

Run it from the repository. It needs Node.js 20.11 or later with npm, Python 3.8 or later, git and bash (on Windows, Git Bash); cargo and ckb-cli are not needed. The first run needs the network. A full run takes 4 to 6 minutes on a laptop. It publishes nothing: on the testnet and on public relays it only reads. It has been run on Windows 11 only; on Linux and macOS it is untested.

1. **Set-up:** `npm ci` in `tests/onchain/harness` and `tests/delivery/harness`, from their lockfiles. The delivery tests read three files from other projects: the NIP-44 test vectors, the NIPs README and the registry of kinds. They are fetched from pinned commits and checked against their SHA-256.
2. **A, the chain:** the 34 testnet transactions that the evidence cites, listed with what each one proves in [tools/one-run/manifest.json](tools/one-run/manifest.json), are read from a public testnet node: `https://testnet.ckb.dev/`, or the node in `RINGI_TESTNET_RPC`. Each must be committed, and its block is reported. For each of the 29 multisig spends:
   - the input's lock must be the expected deployment (genesis, 2024 or v2), with the recorded args;
   - the witness must carry the recorded members and threshold;
   - the signing message is computed twice, with CCC and from the bytes, and the two must agree;
   - every signature must recover to an expected member.

   G-03, the genesis lock's rule for member 10, is checked through its four committed controls. Transactions that were rejected, refused or lost a race never reached the chain, so they can't be read again: the 33 that the evidence records, G-03's two rejections among them, are listed in the manifest as recorded only.
3. **B, local:** the delivery tests in V2:
   - NIP-44 and NIP-59 wraps, sizes, chunking and the member binding;
   - files finishing the group when every relay fails;
   - the resend election;
   - reminders and notices not posted twice, compared row by row with the recorded runs, which used the same seeds;
   - delivery over three relays in virtual time.

   Then the local page's attack tests in V3.
4. **C, the scrub:** `tools/ev-scrub.sh` must print `0 hits`.

It prints PASS or FAIL for each check, then a summary table, and writes the details to `one-run-results.json`, which git ignores. It exits with 0 only if every required check passes.

| Flag | What it does |
|---|---|
| `--quick` | Only the 14 transactions that the proposal cites, and shorter simulations checked against their criteria. 1 to 2 minutes. |
| `--no-network` | B and C only. It needs one earlier run with the network, for the dependencies and the pinned files. |
| `--relays` | Also asks the five public relays that accepted the V2 test events for them again, by id, and reports which relays still serve them, and how long after publishing. |
| `--reproduce` | Prints how to re-run the testnet tests themselves, with throwaway keys and testnet CKB from the faucet. It runs nothing. |

With ckb-cli v2.0.0 installed, set `CKB_CLI` to its path and B also checks that ckb-cli's signature over the member binding is byte-identical to CCC's. Without ckb-cli, that one check is skipped.

Output of a full run on 2026-12-09, on a Windows 11 laptop with Node.js 24.11.1, before any dependencies were installed. With Node.js 20.11.0 the same run also passed, in 5 min 26 s:

```text
| Part | Check | Result | Time |
|---|---|---|---|
| Environment | Node.js 20.11 or later (v24.11.1) | PASS |  |
| Environment | Python 3.8 or later (python 3.14.0) | PASS |  |
| Environment | git (2.51.0.windows.1) | PASS |  |
| Environment | bash, for the scrub check | PASS |  |
| Environment | cargo, optional (cargo 1.97.1 (c980f4866 2026-06-30)) | PASS |  |
| Environment | npm ci in tests/onchain/harness | PASS | 3.8 s |
| Environment | npm ci in tests/delivery/harness | PASS | 3.5 s |
| A, chain | 34 testnet transactions, and the G-03 rule | 35 PASS, 0 FAIL | 8.4 s |
| B, local | NIP-44/59 wraps, sizes, chunking and the member binding (b1) | PASS | 10.3 s |
| B, local | Files finish the group when every relay is down or dropping (b2_files) | PASS | 19.4 s |
| B, local | The resend election re-sends only what is missing (b4_resend, 3-of-5) | PASS | 30.1 s |
| B, local | Reminders are not posted twice (b7_sim), 20000 seeded trials | PASS | 22.4 s |
| B, local | 'Ready' and 'dead' notices are not posted twice (b7_notices), 20000 seeded trials | PASS | 10.2 s |
| B, local | Delivery over three relays in virtual time (b2_virtual) | PASS | 1 min 30 s |
| B, local | The local page refuses other pages in the browser (V3 attack tests) | PASS | 11.5 s |
| C, scrub | Nothing private in the repository (tools/ev-scrub.sh) | PASS | 7.7 s |

Required: 49 PASS, 0 FAIL. Optional: 1 PASS, 0 FAIL, 0 SKIP.
Recorded only, not on chain: 33 transactions that were rejected, refused or lost a race, listed in tools/one-run/manifest.json.
Duration: 3 min 40 s. Results: one-run-results.json
```

## License

[MIT](LICENSE). Contact: contact@ilelabs.org
