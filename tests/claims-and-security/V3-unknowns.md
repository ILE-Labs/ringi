# V3 D2: the PRD's unknowns, settled or assigned

2026-12-08. **The PRD** is ILE Labs' draft requirements for Ringi's first phase, which aren't published. FR-nn, DR-nn, Q-nn and section numbers such as "PRD 7.1" point into it; where a result depends on one, the text quotes it. It had 88 `[UNKNOWN]` marks on about 80 lines. They reduce to the distinct questions below. Each is one of: **Settled now** (with evidence), **V1/V2 test** (named), **Phase 1 test**, **Survey** (only people can answer; stays a stated limit), or **Moot** (the design no longer depends on it).

Measurements used read-only public RPC: `https://mainnet.ckb.dev/rpc` (CKB node 0.210.0), generic user agent, no transaction sent. Script: `harness/d2-measure.js`; run `node d2-measure.js`; output `raw/d2-mainnet-20261208T084512Z.json` (tip block 21,208,527, 2026-12-08 08:45 UTC).

## 1. Settled now

| Id | PRD unknown | Result | Evidence |
| :-- | :-- | :-- | :-- |
| K-01 | Q-10 and U-07: USDI's type script and decimals | Type script: `code_hash 0xbfa35a9c38a676682b65ade8f02be164d48632281477e36f8dc2f41f79e56bfc`, `hash_type type`, `args 0xd591ebdc69626647e056e13345fd830c8b876bb06aa07ba610479eb77153ea9f` (type hash `0x7f3fba3f...0664`). Decimals: **6** in the Nervos explorer API and in the xudtlogos token list. **One conflict to resolve before the table is shipped:** Fiber's `network-nodes.md` says `10000000` is "0.1 USDI", which implies 8 decimals. Decimals are not on chain for xUDT; they are metadata, so the wallet's table must cite its source per token. | V1's D1 files `raw/V1/D1-usdi-*.json` (read, not duplicated). The USDI answer is V1's; this file only records that V3's polish answer defers to it. |
| K-02 | P-18 / R-04: capacities of the three deployments | At block 21,208,527: **2024** 93 live cells, **4,703,329.54064486 CKB**, 55 distinct args, all 20-byte args. **Genesis** 1,732 cells, 1,222,530,748.34986281 CKB, 101 distinct args (53 of 20 bytes, **47 of 28 bytes**, 1 empty). **v2** 13 cells, 1,097,370.99897144 CKB, 7 args, all 20 bytes. The PRD figures (block 21,190,409) still hold for 2024 and v2 to the shannon, and genesis grew by 3 cells. **The proposal's "4,935,609.54 CKB in 93 live cells at block 21,098,567 (2026-11-24)" is an earlier figure, not an error; but the PRD and the proposal now disagree. Use the new figure and block.** | `raw/d2-mainnet-...json` |
| K-03 | U-01: do 28-byte args occur on all three deployments? | On mainnet only on **genesis** (47 args). 2024 and v2 have none live. Whether the 2024 and v2 locks accept 28 bytes is V1-T1's reading of the lock source (V1 log: all three read 20- or 28-byte args); whether any 28-byte config exists to test against on those is no. | Same file; V1 log 08:30Z |
| K-04 | Q-30 (a): does a public node offer `test_tx_pool_accept`? | Yes. Called with no parameters it answers a parameter error, not "method not found". | `raw/d2-mainnet-...json` field `test_tx_pool_accept` |
| K-05 | Q-30 (b): does the light client offer it? | No, not in its RPC list: `set_scripts`, `get_scripts`, `send_transaction`, `estimate_cycles`, `get_tip_header`, `get_genesis_block`, `get_header`, `get_transaction`, `fetch_header`, `fetch_transaction`, `get_peers`, `local_node_info`, `get_cells`, `get_transactions`, `get_cells_capacity`. Latest release v0.5.4 (2026-01-02). So genesis groups with N > 10 must send through a node, as the PRD already says. | `ckb-light-client` README on `develop`, read 2026-12-08 (copy in scratch) |
| K-06 | Q-19: does NIP-44 cap plaintext at 65,535 bytes? | At the pinned NIPs commit `7b2b4633a3` no: plaintext up to 4,294,967,295 bytes, with a 2-byte length prefix below 65,536 and a 6-byte prefix above. Older libraries may keep the old cap: that part stays a test (V2-B1 uses the library version it pins). | `nostr-protocol/nips@7b2b4633a3/44.md` lines 87-92, 137 |
| K-07 | R-34: "15 copies per item exceed NIP-17's advice of 10" | Confirmed, in NIP-17 itself: "Group chats with more than 10 participants should find a more suitable messaging scheme." A 9-of-15 group is outside NIP-17's stated range. NIP-17 also says relays SHOULD serve `kind:1059` only to the p-tagged user (NIP-42 AUTH) and clients SHOULD keep `kind:10050` lists to 1-3 relays. | `nips@7b2b4633a3/17.md` lines 81, 83, 106 |
| K-08 | Q-29: do wallet extensions work on a page served from `127.0.0.1`? | By code: the UTXO Global extension's content script matches `<all_urls>` and injects into HTTP pages (not frames). Whether CCC's `signOnlyTransaction` then yields a valid multisig signature is V1-T12. | V3-localhost.md section 4 |
| K-09 | Q-31: Apple and Windows signing prices | Apple $99 a year (not printed on the pages read; see V3-codesign.md); Microsoft Artifact Signing Basic $9.99 a month; SignPath Foundation free, but not before a release exists. | V3-codesign.md |
| K-10 | Q-47: the crate name | `ringi` on crates.io is taken (103 downloads, a "deliberation dossier" tool, last update 2026-10-08). `ringi-check` is free on crates.io (HTTP 404) and on npm. npm `ringi` is free (HTTP 404). | `raw/d2-names.txt` |
| K-11 | Payout address in the proposal | Valid: bech32 checksum passes; legacy short format (codec 0x01), code hash index 0 (the default single-key lock), args `1b21207bf620c017ae6a8306cdbc67d4c32167de`. The short format is deprecated; a full-format address would be safer to publish. | `harness/V3/addr-check.js`, `raw/d2-payout-address.txt` |
| K-12 | P-60 and P-62: the proposal's claims about the repository | Milestone 9 "MVP": closed 2026-11-20 11:23 UTC, 8 issues closed, 0 open. Vectors at commit `fdba834...`: `attacks` 18, `cases` 24, `mainnet` 2 = **44**. Fiber PR #34: opened 2026-11-02 07:22:37 UTC, merged 2026-11-09 03:17:20 UTC (the PRD's commit time 03:16:08 is the chain's). ccc#646 exists, closed, opened 2026-11-20. "31 reader checks" was not counted in this run. | GitHub API, read-only, `raw/d2-vectors.txt` |
| K-13 | R-02: "UTXO Global's repositories have no commit after July 2025" | Last push: website 2025-07-24, API 2025-07-31, **extension 2026-03-10**. Matches the PRD. | `raw/d2-utxoglobal-pushed.txt` |
| K-14 | RBF parameters (T7, FR-49) | `get_consensus` on the public node returned no `min_fee_rate` or RFC 44 field through this script (the keys were not found), so the rate is **not** settled here. V1-T7 reads it from the testnet node. | `raw/d2-mainnet-...json` field `rbf` is empty |

## 2. Assigned to a V1 or V2 test

| Id | Unknown | Test |
| :-- | :-- | :-- |
| K-20 | Q-01, P1, 1117, 819: the extension's multisig signature on each deployment and on 28-byte args | V1-T12 (person-run). Read first: the extension's `signCkbTransaction` has two paths (V3-localhost.md 4.1 item 5). |
| K-21 | Q-08, P2: ckb-cli's message signing through the real lock, all three deployments | V1-T3 (done by V1 on all six variants, per its log). Update P-33 when V1-onchain.md is written. |
| K-22 | Q-09, 821, 937: do `sign-inputs` and Neuron accept 28-byte args | Neuron: V1-T11 if the person runs a 28-byte genesis multisig (add it to the instructions). ckb-cli `sign-inputs`: phase 2 path P3. Ledger: phase 2. |
| K-23 | Q-13, 638: how long relays keep gift wraps; rate limits for 15 wraps per item and 210 to 300 events | V2-B3 reads `retention` and limits from NIP-11 (read-only); V2-B2 measures local relays. Actual public retention and rate limits cannot be measured until publishing is allowed. Stays a stated limit. |
| K-24 | Q-16 | V2-B1 chooses the inner kind. |
| K-25 | Q-18, 717, F5: how a new binding reaches wallets after a lost key | V2-B4: paste the signed binding text. |
| K-26 | Q-12, 1135: can Ledger or OneKey sign the binding text | Phase 2 (hardware not in phase 1). Stays unknown, not relied on. |
| K-27 | Q-22, 928: Discord and Telegram retention of files; whether git hosts notify watchers of a push | V2-B6 for Discord and WeCom (docs). Telegram and git are phase 2. |
| K-28 | 795: other chat platforms' webhooks | Phase 1 supports Discord and WeCom only; others are out. State it as the limit. |
| K-29 | Q-43: 33 days for real or with a shifted clock | V1-T9 (72 hours or more, real) plus the clock-shift acceptance test. A shifted clock proves nothing about relays (see gap G-01). |
| K-30 | 1521: price of a paid relay | V2-B3: NIP-11 `payments_url` and `fees` fields give the price where a relay publishes it. |
| K-31 | U-12 | V1-T3: ask V1 to keep signing keys unfunded and record it (gap G-04). |

## 3. Phase 1 or later tests

| Id | Unknown | Where |
| :-- | :-- | :-- |
| K-40 | Q-23, 947: QR density and animated sequence scan times | Phase 2 |
| K-41 | Q-34, 962: 10 ms of CPU for a signature check on a free function plan | Phase 3 (helper) |
| K-42 | Q-14, 794: Damus and Amethyst push for keys the member does not follow | Phase 2, optional alerts |
| K-43 | Q-37, F1 and F2 (helper gaps) | Phase 3 |
| K-44 | 837, 1121, 1122: Rei and Keystone | Not read; stated limit in the proposal. A follow-up code reading, not a test. |
| K-45 | 1453: Omnilock multisig wallets | Phase 3 |
| K-46 | 1120: Khie tokens and change | Not planned |

## 4. Only a survey or the groups can answer: they stay stated limits

Q-02 (are groups content with blind signing), Q-11, 568, 619 (do signers use Ledgers or phones), Q-15 (Nostr apps), Q-28 and 617 (will committee signers install an app), Q-38 and 189, 605 (the acceptable delay; is 33 days right), Q-39 and 145, 146 (who the two large groups are), Q-42 and 588, 615 (privacy needs), Q-44 (has a fake multisig proposal occurred), Q-45 (did the Fiber holder wait on purpose), 162 (signing time inside Spark's review), 33 and 35 (do project wallets exist yet), Q-24 (why Smart Vaults stopped), 1678 (adoption). None gates a phase 1 deliverable. The proposal should present each as "we do not know" where it appears, and none should be used as a premise. The proposal already avoids most of them.

## 5. Moot: the design no longer depends on them

246 and 1459 (who writes a new approval script: it is a non-goal), 442, 971, 1467 (Khie's relay), 467 (D2 alone), 1432 (Matrix), 1447 (OTX transport), 1470 (Waku retention), 1178 (benchmark rule text), 82 (the definition of the label).

## 6. Answers to smaller review points

### 6.1 USDI (Q-10, U-07, FR-34)

Review: "Resolve Q-10 now". **Agreed, and it is settled** (K-01): the type script is known, the decimals are 6 in two registries. The review's "two minutes" is right for the script and not for the decimals: decimals are not stored in an xUDT cell, so the wallet needs a token table with a named source, and one source (Fiber's docs) disagrees by implication. V1's D1 resolves the conflict (V1 owns that answer; this file does not repeat it). Text change for the PRD: remove the `[UNKNOWN]` from lines 640, 807, 1047, and Q-10; keep one sentence: "an unknown token shows its type script hash and raw amount".

### 6.2 Webhook rotation in phase 1 (FR-16, FR-58)

Review: pull "Update webhook URL and export the updated group card" into phase 1. **Agreed, with two conditions.** The URL sits on every member's disk from day one (R-02 risk, section 8.6), the PRD says "the group rotates it" (FR-16) and no flow exists, and FR-58 (lost device) is outside phase 1. A rotation flow is small: one field, one new card version, one item type.

Proposed text for FR-16 and deliverable 3:

1. "Change notice link": a member pastes the new URL; the wallet checks it looks like a Discord or WeCom webhook, sends one test post, and writes group card version N+1 (a counter and the new URL).
2. The new card goes to every member by the Nostr inbox and as an exported file, like any item. It is an item signed by the sender's messaging key (bound to a CKB key).
3. **Condition 1: no silent change.** Every receiving wallet asks the member: "Member X changed the notice link. Accept?" and posts nothing to the new URL until a member accepts. Any bound member could otherwise point everyone's notices at a server of that member's own, and notices (fingerprints, who has signed, when) would go there.
4. **Condition 2: the leaver case is not covered by this flow.** If a member leaves, the multisig config changes (phase 2, FR-55); rotating the URL then is part of that wizard (FR-56 already says so). In phase 1 a group that wants to drop a member must create a new multisig anyway. What phase 1 does cover is a leaked link or a changed channel.
5. Acceptance test (to add to deliverable 3): "A member changes the link; the other four wallets show the prompt; after two accept, notices go to the new link and none go to the old one."
6. V2-B6 specifies and tests this against the local mock; real Discord only with a link ILE Labs provides.

## Changes from the internal version

One question is left out of this public copy, and so is the list of the PRD's line numbers, since the PRD isn't published. The claims register's R- rows are cited with their public numbers.
