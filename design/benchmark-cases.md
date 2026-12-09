# Stage 3, part A2: benchmark cases

Written without reading D1, D2, D3 or the designs summary. The cases hold only facts about people, groups and chains, and the constraints they test (U-01 to U-23: [A-users.md](../research/A-users.md) §7 and [constraints-confirmed.md](../research/stage2/constraints-confirmed.md)). They don't assume any design.

## 0. How to read this file

**Labels.**
- **Real (event):** a named group or incident, with dates and sources.
- **Real (rule):** a documented chain or tool rule that has bitten users, but no single dated event is the case.
- **Real (scale):** a group seen on chain with no known problem. It tests whether a design copes with what exists.
- **Stress:** built from facts, not an event that happened. Section 2.

**Sources.** Short forms: `A` = [research/A-users.md](../research/A-users.md); `B` = [research/B-other-chains.md](../research/B-other-chains.md); `C` = [research/C-paths.md](../research/C-paths.md); `claims` = [research/stage2/claims.md](../research/stage2/claims.md); `evid` = the timings in the earlier proposal's evidence ([timings.md](https://github.com/ILE-Labs/ckb-msig/blob/bf55bfd8038029236f6ebc86dbdc7f181eeb8ab4/timings.md)); t/T/P = Nervos Talk topic T, post P. Forum quotes were re-read on 2026-12-07 from `https://talk.nervos.org/raw/<topic>/<post>`. Post dates are taken from `A` (the Talk JSON endpoint rate-limited these reads on 2026-12-07). Fiber PR #34 was re-read with `gh api repos/nervosnetwork/fiber-scripts/pulls/34` and `.../issues/34/comments`.

**Test tag.** Each case ends with a line "Testnet:" saying how to replay it once the wallet is built.

**Wording.** Spark committee members are not named in the case text beyond the forum handles in cited quotes.

### 0.1 Seed list checked against the sources

| Seed item | Result |
|---|---|
| Spark payouts waited 14 to 33 days for signatures | **Corrected.** The sources don't say this about Spark. The 14 days is a Community Fund DAO treasury payout (started 2026-08-21, committed 2026-09-04; t/10583/20, `evid`). The 22 to 33 days is Fiber v0.6.0, 2025-12-12 to 2026-01-14 (`evid`). For Spark, the signing time is [UNKNOWN] (`A` §3.1); the grantee's post to the payout had a median of 36.7 h and a range of -20.0 to 177.7 h, which includes review. Cases R-02 and R-03 carry the real numbers. |
| Fiber v0.7.0 took 6 days 18 hours from enough signatures to commit | **Kept, confirmed.** Threshold (third signature) 2026-11-02 09:13:05 UTC; committed 2026-11-09 03:16:08 UTC; that is 6 d 18 h 3 min. From the PR opening it is 6 d 20 h. Case R-01. |
| PR #34's sheet is 733,078 bytes | **Kept.** Format C is 733,078 bytes, format A 367,378, the original ckb-cli deploy file 904,588; 81.27% of the deploy file is input transactions (`C` §1.1). Used in R-01 and S-10. |
| Neuron and ckb-cli can't sign 2024 multisigs; JoyID can't be a member | **Kept with a flag.** The Neuron and ckb-cli claim is second-hand: `A` §3.4 cites "research notes §3", which this file did not re-verify. JoyID is supported by code: UTXO Global's server refuses JoyID signers ([ckb.rs L173-L174](https://github.com/UTXO-Global/utxo-global-multi-sig-api/blob/b0f6dd60f34029042d9f3b7562245209451e6415/src/repositories/ckb.rs#L173-L174)) and JoyID's lock needs Secp256r1 ([smart-contract.mdx L19-L21](https://github.com/nervina-labs/joyid-docs/blob/5901fd5a7cc6f96cdb1e77596e7d80a197b2a61d/pages/guide/ckb/smart-contract.mdx#L19-L21)). Case R-05. |
| Unidentified 7-of-12 and 9-of-15 groups moved about 113.8M CKB | **Kept, checked.** From the decoded spends (`A` §2.2): 40,000,000 (2026-09-23) + 54,288,730 (2026-11-05) from the 9-of-15, and 19,548,546.31 (2026-10-12) from the 7-of-12; sum 113,837,276.31 CKB. No problem is known for them. Labelled Real (scale), case R-06. |
| UTXO Global repos silent since July 2025; unconfirmed whether it is the committee's tool | **Kept as a flag.** Last pushes 2025-07-24 (website) and 2025-07-31 (API) (`A` §1.1). The link to the committee is [ASSUMPTION] (`A` §1.1). Case R-07. |
| Bybit $1.5B, WazirX about $230M, Radiant: a compromised interface showed one transaction while members signed another | **Kept, figures set to the sources.** WazirX: Elliptic says "around $235 million"; WazirX's own report says "a loss of funds exceeding $230 million" (`A` §5.1). Radiant "about $50 million" is `A` §5.1's figure and this file did not re-verify it. Cases R-08 to R-10. |
| Drift ($285.3M, 2026): approvals stayed valid and were used later | **Kept.** BlockSec, 3 April 2026; no full post-mortem read [UNKNOWN] (`B` §3, §17). Case R-11. |
| Nunchuk on Matrix: members lost keys when switching devices; Nunchuk dropped Matrix in February 2025 | **Corrected.** Nunchuk's words: Matrix keys were "inconvenient and prone to issues when users switched devices or reinstalled the app" (blog, 2025-02-26). No source says members lost funds. Group Wallet on Nunchuk's own server replaced it from February 2025. Case R-12. |
| Smart Vaults (last commit 2024-04-11) and Round Table (2023-09-06): the project that carried the signatures stopped | **Kept, reworded.** The sources give last-commit dates and, for Smart Vaults, a failing site certificate on 2026-12-05; why either stopped is [UNKNOWN]. Smart Vaults is not archived. Its approved-proposal events expire after 7 days. Case R-13. |
| Lido's 4-of-8 Safe: median 118.6 h from submission to execution | **Kept, scoped.** It is one Safe, the LEGO Committee Safe, over its last 100 executed transactions (2023-02-10 to 2026-11-05); not a Lido-wide figure. The same query found a stale rival proposal, which becomes case R-14. |
| Cosmos, Tron, Algorand: signatures die | **Kept as Real (rule).** Cosmos: bound to account sequence; Tron: 24 h; Algorand: 1,000 rounds, about 47 min at 2.8 s per round; added XRPL (same sequence rule). Case R-15. |

**Added cases** the seed list didn't have: the DAO treasury 14-day payout (R-03), the volunteer notifier (R-04), Fiber v0.6.0 and nostr-binding (R-02), the exact-M trimming step (in R-01), the stale rival proposal on Lido's Safe (R-14), Radiant's re-sign prompt (in R-10).

## 1. Real cases

### 1A. On CKB

#### R-01 Fiber v0.7.0 mainnet upgrade (Real, event)

- **Who:** the Fiber scripts deployers, a 3-of-5 on the v2 deployment: quake, XuJiandong, tinnendo, Hanssen0, phroi (`A` §1.3). They use ckb-cli and GitHub.
- **Timeline** (UTC; PR from `gh api`, 2026-12-07):
  - 2026-11-02 07:22: [fiber-scripts#34](https://github.com/nervosnetwork/fiber-scripts/pull/34) opens with the first signature in the file.
  - 07:48: second signature (comment). 09:13: third signature; the threshold is met, 1 h 51 min after opening.
  - 15:53: fourth signature. 2026-11-03 14:08: fifth, 30 h 46 min after the threshold.
  - 2026-11-05 01:24: an outside team writes "Four signers have posted their signatures for the 3 of 5 deploy multisig. As of 2026-11-05 01:24 UTC it is not on chain yet." ([t/11089/13](https://talk.nervos.org/t/11089/13)). Its project M1 "still waits".
  - 2026-11-09 03:16:08: the transaction commits, 6 d 18 h 3 min after the threshold. 03:17:20: the PR is merged.
- **Root cause (conclusion):** signing took hours; the rest was one person gathering signatures from comments, cutting them to exactly M (`ckb-cli deploy apply-txs` "refuses anything but exactly M signatures", [t/11151/1](https://talk.nervos.org/t/11151/1)), and sending. Nothing told anyone "the threshold is met and this is ready" (`evid`, "What the records show"). Five signatures arrived for a 3-of-5, so the trim was needed. The sheet is 733,078 bytes (format C).
- **Constraints tested:** U-05, U-06, U-10, U-11, U-17, U-22; size (`C` §1.1).
- **End:** committed after 6 d 20 h from opening. The record is the repository. Why the wait was long isn't in the records: the v0.7.0 upgrade "may be held on purpose" (`evid`).
- **Question:** "Had the five signers used this wallet, how long between the third signature and a committed transaction, who would have had to act, and how would the other four and the waiting outside team have known?"
- **Testnet:** replay a 3-of-5 v2 deploy-size sheet with five signatures landing over 30 hours; time the third signature to commit; check that a fourth and fifth signature don't break finalizing.

#### R-02 Fiber v0.6.0 and the nostr-binding signer change (Real, event)

- **Who:** the same Fiber deployers; and the nostr-binding team (genesis 2-of-3).
- **Timeline** (`evid`):
  - Fiber v0.6.0 (PRs #25, #27, #28): first prepared 2025-12-12 03:13 UTC; prepared again 2025-12-23 02:35; on chain 2026-01-14 03:03 (tx `0x95006eee…`). That is 33 days after the first preparation and 22 after the second. The PRs have no comments, so who signed when is not on GitHub.
  - nostr-binding: PR "Prepare multisig upgrade deployment" 2025-12-24; "has been taking effect" by 2026-01-14 ([nostr-binding#51](https://github.com/nervosnetwork/nostr-binding/pull/51)); about 21 days. The change of signers meant a new deployment.
- **Root cause:** not shown. The waits span the holidays; the signing itself "was quick or simple" (`evid`). Signature gathering and the member change were by hand.
- **Constraints tested:** U-05 (33 days is the longest wait seen), U-14, U-06.
- **End:** both landed on chain after 21 to 33 days.
- **Question:** "Had this group used it, could a proposal prepared on 12 December still be signable and finalizable 33 days later, with every signature collected so far intact?" For nostr-binding: "how many steps to change the signers and move what the old config held?"
- **Testnet:** hold a proposal 33 days (or a clock-shifted equivalent) with 2 of 3 signatures; then finish. Run a signer replacement on a 2-of-3 genesis config.

#### R-03 A DAO treasury payout takes 14 days and a price gap (Real, event)

- **Who:** the Community Fund DAO treasury committee, a genesis 2-of-3 (Jan, Terry, Cipher; [t/8973/1](https://talk.nervos.org/t/8973/1)); the payee is Pocket Node iOS (`evid`).
- **Timeline:**
  - 2026-08-21: after the vote, one committee member started a 2,873,564 CKB payout (2500 / $0.00087) ([t/10583/20](https://talk.nervos.org/t/10583/20)).
  - 2026-09-04 08:50 UTC: the others "完成了多签" (completed the multisig); tx `0x63a7f3a5…baa4`, block 20,354,743 (`evid`). 14 days.
  - A community member asked why the payout was 2.87 million CKB ([t/10583/19](https://talk.nervos.org/t/10583/19)); the answer: "因为委员会成员分布在各地，发起打款到完成多签的过程难免有一定时间的间隔" (members are spread out, so a gap is unavoidable).
- **Root cause:** the proposer signed, then the other signer was reached later; who notified them isn't recorded. Signing time itself isn't on chain (`A` §3.1).
- **Constraints tested:** U-05, U-06, U-20.
- **End:** paid after 14 days, at a CKB amount fixed on day 0 while the price moved.
- **Question:** "Had the committee used it, how would the second signer have learned on 21 August that a payment waited, and what would the signer have seen on the signing screen (payee, 2,873,564 CKB, change)?"
- **Testnet:** member A proposes; member B is notified through the group channel with the app closed; B signs from a different time zone.

#### R-04 The volunteer notifier (Real, event, pattern)

- **Who:** the DAO treasury signers and "社区成员 Jacky".
- **Quote** ([t/8973/1](https://talk.nervos.org/t/8973/1), 2025-09-04): the duty of "通知多签人打款" (notifying the multisig signers to pay) "由社区成员 Jacky 以非正式、自发的形式承担" (was carried informally and voluntarily by Jacky), and "这种依赖个人而非机制的模式存在脆弱性和不可持续性" (this reliance on a person rather than a mechanism is fragile and unsustainable).
- **Root cause:** the signal that "a proposal waits" is a person.
- **Constraints tested:** U-06, U-21.
- **End:** the DAO v1.1 proposal itself flags it; no dated failure.
- **Question:** "Had the signers used it, who tells a signer a proposal waits, with no volunteer and no open app?"
- **Testnet:** a proposal with the app closed on all but the proposer's machine; time and count the notices reaching the other members.

#### R-05 Members who can't sign with their own wallet (Real, rule)

- **Who:** Spark and DAO members using browser wallets; deployers using ckb-cli and Neuron; payees on JoyID (27 of 122 payments in 365 days).
- **Facts:**
  - "Tools can't co-sign across deployments or formats: ckb-cli and Neuron can't sign the 2024 deployment that the Spark wallets use; Neuron and ckb-cli store partial signatures differently" (`A` §3.4; second-hand, not re-verified here).
  - JoyID can't be a member of a secp256k1 multisig: the lock needs Secp256r1 and UTXO Global's server refuses JoyID signers (links in section 0.1).
  - Deployers paste ckb-cli output into PR comments; the DAO tells participants "No app download required" ([wallet-setup.mdx](https://github.com/CCF-DAO1-1/ccfdao-v1.1-docs/blob/12a6e8e15c0ebfdfbe42215cae40badde6b1e5c7/content/docs/en/user-guide/getting-started/wallet-setup.mdx#L12-L39)).
- **Root cause:** each wallet makes and reads its own partial-signature file, and key types differ.
- **Constraints tested:** U-01, U-17, U-22, U-04.
- **End:** no member can use a wallet they already have across all deployments; whether any committee member has tried is [UNKNOWN].
- **Question:** "Had one member held a ckb-cli key, one a Neuron key and one a browser-wallet key on a 2024-deployment 2-of-3, could all three have signed one proposal with the wallet each already had? What would a JoyID-only person have been offered?"
- **Testnet:** a 2024-deployment 2-of-3 with one key each in ckb-cli, Neuron (by file) and a CCC wallet; sign one proposal; finalize.

#### R-06 The 9-of-15 and 7-of-12 groups (Real, scale)

- **Who:** two unidentified groups on the 2024 deployment sharing 7 key hashes (`A` §1.4). No search found who they are.
- **Timeline** (decoded from the chain; `A` §1.4, §2.2):
  - 2025-02-28: the 9-of-15 pays 19,000,000 CKB to one single-key address; 2025-07-27: 5,000,000 CKB.
  - 2025-03-06: the 7-of-12 receives 19,538,484.43 CKB.
  - 2026-09-23: the 9-of-15 spends 2 inputs with 9 signatures: 40,000,000 CKB to a single-key address and 54,288,733.39 CKB back to itself.
  - 2026-10-12: the 7-of-12 spends 3 inputs with 7 signatures: 19,548,546.31 CKB to a single-key address.
  - 2026-11-05: the 9-of-15 spends 54,288,730 CKB to the first single-key address.
- **Root cause:** none known; no failure is reported. The case shows scale: N = 15, M = 9, nine 65-byte signatures in one witness.
- **Constraints tested:** U-02, U-03, U-01, U-06 (nine of fifteen must be reached).
- **End:** about 113.8 million CKB moved in 6 weeks.
- **Question:** "Had the 9-of-15 used it, how would nine of fifteen people have signed a 94M CKB spend, how would the proposer have known who had not, and what would each signer have seen?"
- **Testnet:** a 9-of-15 on the 2024 deployment, 15 keys, a 2-input spend with change; sign by 9 over three simulated days; finalize.

#### R-07 The tool's maintainer goes quiet (Real, event)

- **Who:** users of UTXO Global's multisig wallet, if it is the committee's tool [ASSUMPTION].
- **Facts:** last pushes 2025-07-24 and 2025-07-31, with no issue, pull request or commit since (`A` §1.1). The DAO stewards run "an asset dashboard based on the UTXO Global multi-sig wallet" ([dao-stewards.mdx L55](https://github.com/CCF-DAO1-1/ccfdao-v1.1-docs/blob/12a6e8e15c0ebfdfbe42215cae40badde6b1e5c7/content/docs/en/overview/dao-stewards.mdx#L55)).
- **Constraints tested:** U-10, U-22.
- **Question:** "Had the group's wallet been built by someone who then stopped, could the group still sign, and could they export their data and keys' history?" It overlaps R-12 and R-13; the replays may merge them in scoring.
- **Testnet:** freeze the app version; check an old sheet still opens with the next release and with a different tool.

### 1B. On other chains

#### R-08 Bybit, 2025-02-21 (Real, event)

- **Who:** Bybit's cold-wallet signers on a Safe{Wallet} multisig, "at least three signers" ([NCC Group](https://www.nccgroup.com/research/in-depth-technical-analysis-of-the-bybit-hack/)).
- **Timeline:**
  - 2025-02-19: "JavaScript resources hosted on the AWS S3 bucket serving Safe{Wallet}'s web interface, were modified" ([Sygnia, 2025-03-16](https://www.sygnia.co/blog/sygnia-investigation-bybit-hack/)).
  - 2025-02-21: the signers approved a cold-wallet transaction on a screen altered for Bybit's wallet; about $1.5 billion left ([FBI PSA I-022625-PSA](https://www.ic3.gov/PSA/2025/PSA250226)). Two minutes later the attackers removed the code (Sygnia).
- **Root cause:** the signers' only view was a hosted web interface the attacker controlled; the code was injected "through a compromised developer machine" and acted only for Bybit (NCC). The signatures were valid; the screen lied.
- **Constraints tested:** U-07, U-08, U-09, gap (c), and the "no hosted front end" rule.
- **End:** about $1.5 billion lost.
- **Question:** "Had Bybit's signers signed through this wallet, what would each have seen before signing, from what source did that screen get its figures, and could the same attacker have changed it for one wallet?"
- **Testnet:** tamper with the front-end build that serves the proposal (change the payee in the page, not in the sheet); check the signing screen shows the sheet's real outputs, or refuses.

#### R-09 WazirX, 2024-07-18 (Real, event)

- **Who:** WazirX, a Safe with six signatories: five WazirX (three of them on Ledger hardware wallets) and one from Liminal, whose signature came last ([WazirX preliminary report, Web Archive](https://web.archive.org/web/20240718180246id_/https://wazirx.com/blog/preliminary-report-cyber-attack-on-wazirx-multisig-wallet/)).
- **Timeline:** 2024-07-18, about $235 million lost ([Elliptic](https://www.elliptic.co/insights/235-million-lost-by-wazirx-in-north-korea-linked-breach/)); WazirX's own report: "a loss of funds exceeding $230 million". "The malicious transaction was signed using three WazirX keys and the Liminal key" ([Halborn, 2024-07-23](https://www.halborn.com/blog/post/explained-the-wazirx-hack-july-2024)).
- **Root cause:** "the hardware device involved in signing does not display the token or the destination address", so signers "relied on the transfer details displayed on the Liminal website", where "all the signers saw the expected token name (USDT and GALA) and destination address" ([WazirX key insights, 2024-07-25](https://web.archive.org/web/20240725210904id_/https://wazirx.com/blog/wazirx-cyber-attack-key-insights-and-learnings/)). The device was blind and the web view was the only check.
- **Constraints tested:** U-07, U-19, gap (c).
- **End:** over $230 million lost.
- **Question:** "Had WazirX's signers used this wallet with a hardware device that shows only a hash, what did the member see, and where did it come from? Would a blind device have been allowed, and with what warning?"
- **Testnet:** sign with a device or an emulator that shows only a hash (the Nervos Ledger app on a 2024 or v2 lock, "Allow sign hash", `A` §5.2); check the app's own screen decodes the outputs from the sheet and the sheet's hash matches the one signed.

#### R-10 Radiant Capital, 2024-10-16 (Real, event)

- **Who:** Radiant's developers, signers on Safe multisigs ("(3/9)", "(3/11)", "(3/9)", then "4 out of 7"), on hardware wallets, geographically spread ([post-mortem, 2024-10-18](https://medium.com/@RadiantCapital/radiant-post-mortem-fecd6cd38081)).
- **Timeline:**
  - Entry: "a Radiant developer received a Telegram message from what appeared to be a trusted former contractor" with a zipped PDF ([update, 2024-12-06](https://medium.com/@RadiantCapital/radiant-capital-incident-update-e56d8c23829e)).
  - 2024-10-16: the "front-end of Safe{Wallet} (f.k.a. Gnosis Safe) displayed legitimate transaction data while malicious transactions were signed and executed in the background". "Afterward, the Safe wallet interface would then display an error message, prompting the users to attempt the signature again"; "resubmitting Safe transactions due to failures is a common and expected occurrence". About $50 million lost (figure from `A` §5.1; not re-verified here).
- **Root cause:** compromised signer machines; the interface showed benign data; a re-sign prompt looked normal.
- **Constraints tested:** U-07, U-08, gap (c), gap (a).
- **End:** thresholds raised to 4 of 7.
- **Question:** "Had the signers used this wallet on a compromised machine, would a second request to sign the same proposal have been recognizable as the same or different, and could the app on that machine have shown a false screen? What would the member's own wallet have shown?"
- **Testnet:** inject a failure and a re-sign prompt after the first signature; check the app tells the member this sheet's hash is already signed, or that a different hash is not the proposal.

#### R-11 Drift, 2026-04-01 (Real, event)

- **Who:** Drift's Security Council, 2 of 5 on Squads, zero timelock ([BlockSec, 2026-04-03](https://blocksec.com/blog/drift-protocol-incident-multisig-governance-compromise-via-durable-nonce-exploitation)).
- **Timeline:** before 2026-04-01, "the attacker induced two of five Security Council multisig signers to pre-sign malicious governance transactions through phishing or misleading signing requests. The signed instructions were held until the attacker's chosen moment". On 2026-04-01 they were used; about $285.3 million lost. Squads' statement (2026-04-02): "Early evidence points to two compromised signers" ([Crypto Times](https://www.cryptotimes.io/2026/04/03/drift-protocol-exploit-linked-to-compromised-multisig-signers-squads/)). No full post-mortem was read [UNKNOWN].
- **Root cause:** "Durable nonces decouple signing from execution; pre-signed approvals persisted indefinitely"; "once a signer approves a durable nonce transaction, they cannot revoke their signature unless the nonce authority manually advances the nonce account" (BlockSec).
- **Constraints tested:** U-23, U-05 (balance), U-08.
- **End:** about $285.3 million lost.
- **Question:** "Had a member signed a proposal that was then forgotten or tricked, could the group have made that signature useless? How, and how fast? What would a stale signature have allowed an attacker who held it for 33 days?"
- **Testnet:** collect M-1 signatures; spend one input elsewhere with a replacement (claims CL-2); check the old sheet can no longer commit and the app marks it dead.

#### R-12 Nunchuk on Matrix, until February 2025 (Real, event)

- **Who:** Nunchuk's Bitcoin group wallets (about 2022 to February 2025), each group in a Matrix room carrying whole PSBTs (`B` §2.3).
- **Timeline:** about 2022 to February 2025, Matrix rooms. 2025-02-26 blog: "the reliance on separate Matrix encryption keys for end-to-end-encrypted (E2EE) communication turned out to be inconvenient and prone to issues when users switched devices or reinstalled the app. Additionally, the Matrix SDKs varied in reliability" ([Nunchuk blog](https://nunchuk.io/blog/group-wallet)). Group Wallet replaced it: one key derived from the wallet's output descriptors, with the sheet kept encrypted on Nunchuk's server (`B` §2.3).
- **Root cause:** a second key (the channel's) next to the wallet key; losing or changing the device lost access to the group's history.
- **Constraints tested:** U-10, U-14 (member change), U-05.
- **End:** Nunchuk dropped Matrix and moved to its own server. No source says funds were lost.
- **Question:** "Had a member changed phones, could they have rejoined the group and found every pending proposal with the key they already have? What did the design have to bind to what?"
- **Testnet:** wipe one member's app data; restore from their wallet key and the group config only; check pending proposals reappear.

#### R-13 Smart Vaults and Round Table, the carrier stops (Real, event)

- **Who:** users of Smart Vaults (formerly Coinstr), Bitcoin on Nostr relays; and Round Table (ADAO Community), Cardano, signatures synced through GUN peers (`B` §2.3, §6).
- **Timeline:** Smart Vaults' last commit 2024-04-11, last push 2024-06-01, not archived; README says "ALPHA state, use at YOUR OWN RISK"; on 2026-12-05 `smartvaults.io` failed with `SEC_E_WRONG_PRINCIPAL`. Its approved-proposal events expire after 7 days (`APPROVED_PROPOSAL_EXPIRATION`, `B` §2.3). Round Table: last commit 2023-09-06 (`B` §6).
- **Root cause:** not stated by any source [UNKNOWN]. Both projects carried the group's pending proposals and signatures; their group wallets depend on the project's relays, peers or site.
- **Constraints tested:** U-10, U-05 (7 days against 33), U-22.
- **End:** both are dormant; no source reports a stranded group.
- **Question:** "If the author of this wallet stopped on a date, could a group with a pending proposal still sign and send? Could a 33-day wait survive a 7-day expiry rule?"
- **Testnet:** shut down every relay, peer and host the design names; check the group finishes from files. Hold a sheet 8 days and finish.

#### R-14 Lido's LEGO Committee Safe: slow and stale (Real, event)

- **Who:** the 4-of-8 LEGO Committee Safe `0x12a43b049A7D330cB8aEAB5113032D18AE9a9030` ([Lido docs](https://github.com/lidofinance/docs/blob/dcd7db4f922322dac23fd949d00ed82c0f787fbd/docs/multisigs/committees.md)).
- **Facts** (query run on `api.safe.global`, 2026-12; `B` §1.1):
  - Last 100 executed transactions (2023-02-10 to 2026-11-05): submission to execution had a median of 118.6 h, p25 65.9 h, p75 233.8 h, p90 398.1 h, minimum 0.43 h, maximum 2,374.9 h (about 99 days).
  - 212 transactions, 19 unexecuted. A proposal at nonce 191 still showed 3 of 4 confirmations although another transaction executed at nonce 191 on 2026-09-07.
- **Root cause:** one Safe, so the measure is not general. Signers act when they can; proposals queue on a nonce and rivals die silently (conclusion).
- **Constraints tested:** U-05, U-06, U-23, claim CL-2.
- **End:** the queue keeps 19 dead or waiting proposals.
- **Question:** "Had this committee used it, how would an unexecuted proposal whose rival already committed have appeared to its signers, and would anyone have signed it?"
- **Testnet:** two proposals spending the same input; commit one; check the other is marked dead with the reason and cannot be signed.

#### R-15 Signatures that die: Cosmos, Tron, Algorand, XRPL (Real, rule)

- **Who:** anyone collecting signatures off chain on those chains. No single dated event.
- **Facts** (`B` §4.1, §10, §11):
  - Cosmos CLI: offline signers "supply the account number and sequence" by hand, so another transaction from the account voids the collected signatures.
  - XRPL: "If you send any other transactions from the same account while you are collecting signatures, this transaction becomes invalid".
  - Tron: broadcast is refused when expiration is "more than 24 hours after the head block timestamp".
  - Algorand: `MaxTxnLife` 1,000 rounds, about 47 minutes at 2.8 s per round.
- **Root cause:** a signature binds a value (sequence, block time) that moves.
- **Constraints tested:** U-05, U-23. On CKB the bound value is the inputs (claims CL-2): signatures never expire by time but die when an input is spent.
- **End:** n/a.
- **Question:** "Did this wallet import any expiry or sequence rule into CKB sheets, and what did it tell the group when a rule on the chain killed a half-signed proposal?"
- **Testnet:** same as R-11 and R-14; add a clock jump of 33 days and check the sheet still verifies.

## 2. Stress cases (all labelled Stress, not Real)

Each is built from the fact named under "Grounded in". Each ends with "Pass if", the minimum a design must show, and "Testnet".

**S-01 A member is offline for 33 days.**
- Grounded in: DAO treasury gaps between spends of up to 52.8 days; Fiber v0.6.0 33 days (`A` §4.4; R-02).
- Setup: 3-of-5; two members sign on day 1; the third is offline until day 33; the others stay reachable.
- Pass if: the proposal and its signatures are still whole on day 33; the third member is told, and can sign and finish.
- Testnet: move the clock, or wait; finish on day 33.

**S-02 An input is spent elsewhere while signatures are collected (CL-2).**
- Grounded in: claims CL-2 (a spent input makes every signature for the proposal useless) and R-14's rival at nonce 191.
- Setup: a payout proposal has 1 of 2 signatures; an unrelated spend uses one of its inputs.
- Pass if: members are told the proposal is dead, why, and by which transaction; no one signs it further; the proposer can rebuild it.
- Testnet: spend an input with a second wallet; query the proposal's state.

**S-03 The tool or helper dies halfway.**
- Grounded in: R-07, R-13.
- Setup: a proposal holds 2 of 3 signatures; the app's channel, or any shared service the design uses, goes away for good.
- Pass if: members finish from files (U-10) and the log shows the spend.
- Testnet: stop the channel after the second signature; finish by hand.

**S-04 A channel swaps the proposal before the first signature.**
- Grounded in: Sigsheet is tamper-evident only once signed; gap (a); Bybit (R-08).
- Setup: the proposer sends a sheet paying A; the channel delivers a sheet paying B, not yet signed by anyone, to members.
- Pass if: each member's app rejects a sheet whose proposer is not a member or has not signed first, and the signing screen shows the real outputs (gap c).
- Testnet: a hostile relay that replaces the unsigned sheet; one run with the proposer's signature stripped.

**S-05 A member loses their device, or their Nostr or chat key.**
- Grounded in: Nunchuk on Matrix (R-12); the address is the member list, so a lost key can't be re-issued under the same address (`A` §5.6).
- Setup: a 3-of-5 member's phone is lost with their signing wallet; a separate channel key is lost too.
- Pass if: the member can rejoin the channel with a new key, shown to be theirs; the signing key's loss is handled as S-06.
- Testnet: wipe a member's device mid-proposal; restore from seed; rejoin.

**S-06 A member is replaced, and the group sweeps to a new config.**
- Grounded in: nostr-binding's signer change (about 21 days, R-02); the Spark committee's keys sit in 25 configs, of which 13 hold 4,537,171.74 CKB (`A` §5.6).
- Setup: one key in a 3-of-5 is replaced; the group has three funded configs and some pending proposals.
- Pass if: the new config, the sweep spends from every old config, and the pending proposals' fate (cancelled or re-made) are visible; the announced address is updated.
- Testnet: replace a signer; sweep three configs; check the old addresses show as retired.

**S-07 The group cancels a pending proposal (U-23).**
- Grounded in: Drift (R-11); claims CL-2 and CL-3.
- Setup: a proposal has M-1 signatures; the group decides to drop it, and a second case where M signatures exist but the transaction was already sent and not yet committed.
- Pass if: a cancel (a spend of one of its inputs) is offered; the old signatures can then never commit; for the sent case, the app says honestly that the cancel is a race that needs its own M signatures and a higher fee (CL-3).
- Testnet: cancel on testnet; try to send the old transaction; run a replace-by-fee race.

**S-08 A member only has a phone, with the app closed.**
- Grounded in: U-21; JoyID is the usual payee wallet (27 of 122 payments) but cannot sign as a member (R-05); whether any signer uses a phone is [UNKNOWN] (`A` §6.3).
- Setup: a member is on a phone, outside office hours (the DAO treasury's spends land between 00:00 and 16:00 UTC); the app is not open.
- Pass if: the member learns a proposal waits, on a phone, without opening a desktop app, and can sign there or is told exactly what to do.
- Testnet: a phone with the channel's own notification; time from proposal to the member's notice; count steps to sign.

**S-09 Members use different tools.**
- Grounded in: R-05; U-22.
- Setup: one 2-of-3 on the 2024 deployment with signers in ckb-cli, Neuron and a browser wallet.
- Pass if: all three sign one sheet and the result is accepted by the chain; and the file converts back to each tool's own format.
- Testnet: as R-05.

**S-10 A 733,078-byte sheet next to a 1,388-byte payout.**
- Grounded in: `C` §1.1 (PR #34 format C: 733,078 bytes; DAO payout 2,371 bytes in format C, 1,388 in the smallest encoding); the standard QR holds at most 2,953 binary bytes (`C`, QR section).
- Setup: carry both through the design's channels, to a member with a phone and to an air-gapped signer.
- Pass if: both arrive whole and verify; or the design says what it cannot carry and offers a fallback.
- Testnet: push both through every channel; check the hash after each.

**S-11 A 9-of-15 group on a hostile Monday.**
- Grounded in: R-06.
- Setup: nine signatures, fifteen members, three time zones, two members unreachable.
- Pass if: the proposer sees who has signed and who hasn't; a signature from a non-member or a duplicate signer is ignored; the final witness is the right size.
- Testnet: as R-06 with two members' keys absent.

**S-12 A hardware or air-gapped signer.**
- Grounded in: Ledger app 0.6.3 refuses the 2024 and v2 locks except through "Allow sign hash", shown as hex; its genesis "Amount" screen showed 999 CKB for a 500 CKB payment (`A` §5.2); OneKey signs blind on a multisig message [UNKNOWN] (`C` §1.6).
- Setup: a signer signs only through a device; or by file and QR with no network.
- Pass if: the signer sees real outputs somewhere they trust, or is warned that the device is blind; the sheet moves by file or QR (S-10).
- Testnet: Ledger emulator on a 2024-deployment payout.

**S-13 A channel drops, delays or reads the sheet.**
- Grounded in: "A relay can drop or delay events undetectably" (`A` §5.4); gap (b); U-09, U-15.
- Setup: the channel withholds the third member's signature for 3 days.
- Pass if: the proposer or the group can tell that a signature is expected and missing, and can reach it another way; a reader of the channel learns nothing the design promises to hide.
- Testnet: a channel proxy that drops every message from one member.

**S-14 One member proposes a hostile payout.**
- Grounded in: the proposer can be any member (U-11); gap (a) fix is "the proposer signs first".
- Setup: member 5 of 5 proposes a payout to their own address, with change disguised.
- Pass if: other members see the change labelled, the payee and the amount, and their own screen is not built from the proposer's text alone.
- Testnet: a proposal with a change output to a non-multisig address labelled as change in the proposer's note.

**S-15 A member signs with a wrong or outdated config.**
- Grounded in: U-04 (a member should see every key as the script holds it).
- Setup: a member opens a sheet whose config lists keys the member didn't expect.
- Pass if: the app shows every member key hash, M and R from the script, not from a note.
- Testnet: a sheet with one extra key.

## 3. Personas

Built from `A` §1, §5 and §6. What is [UNKNOWN] stays so; nothing here is a claim about a real person.

| ID | Persona | Built from | What they have and want | Cases |
|---|---|---|---|---|
| P-1 | **Spark committee member on a phone, in another time zone.** | `A` §1.5: members "分布在各地" (spread out); bilingual posts. Phone use by signers is [UNKNOWN] (§6.3). | A browser wallet or a key on a laptop; a phone for chat; reads Chinese and English; signs a few times a month. Wants a ping with the real payment and a one-step sign. | R-03, S-01, S-08, S-13 |
| P-2 | **Fiber deployer with a Ledger.** | `A` §1.3, §6.1: runs ckb-cli and GitHub; whether any signer uses a Ledger is [UNKNOWN] (§5.2); the Ledger app refuses 2024 and v2 locks except blind. | Command line, a PR, a hardware key; 3-of-5; sheets of 733,078 bytes. Wants a file and CLI path, no hosted page, and a screen that decodes the outputs. | R-01, R-02, R-05, R-09, S-10, S-12 |
| P-3 | **Member of a 9-of-15 group.** | `A` §1.4, §2.4: nine signatures, fifteen keys, 113.8M CKB moved; people and tools [UNKNOWN]. | Needs to know who has signed and who hasn't among fifteen; signs rarely (three spends in the observed 2026 window). Wants low setup and no daily upkeep. | R-06, S-11, S-01 |
| P-4 | **A grantee waiting to be paid.** | `A` §3.1: grantee post to payout median 36.7 h, quartiles 15.9 and 89.6 h, range -20.0 to 177.7 h; hash posted median 13.5 h after commit; "请确认到账". | Not a signer. Wants to know a payout is in progress and to see its hash when it commits. | R-03, R-04 |
| P-5 | **A member who lost their device.** | Nunchuk (R-12); `A` §5.6. | Has a seed or none; a new phone; a group waiting. Wants to rejoin, or be replaced without losing the group's money. | R-12, S-05, S-06 |
| P-6 | **DAO treasury signer or steward.** | `A` §1.2, §6.1: DAO tells users "No app download required"; stewards use a UTXO Global-based dashboard; the volunteer notifier; "no tool to independently verify vote results on-chain". | Browser first, JoyID for non-signing roles; signs rarely (median gap 7.7 days); wants a link to the vote or milestone beside the payment. | R-03, R-04, R-05 |
| P-7 | **The member who starts and finalizes.** | `A` §4.2, §4.3: the DAO separates starting from completing; one person merges Fiber's signatures; exact-M trimming (R-01). | Does the chasing, trimming and sending today. Wants the chasing, trimming and "ready" signal to be the tool's job. | R-01, S-14 |

**Setup effort to record per persona (for the replays):** first-time setup steps (installs, accounts, keys), and steps per proposal, on desktop, on a phone and with a hardware wallet, counted as the designs count them.

## 4. The rubric

For each case (R- and S-) and each design (D1, D2, D3), the replays record:

| Field | What to write |
|---|---|
| Verdict | **Fixed**, **Partly**, **Not fixed** or **Worse** (definitions below). |
| What would have happened instead | One dated line in the case's own timeline terms: who did what, when, with how many steps. |
| The part that does it | The component or flow in the design (file and section), or "none". |
| New risk | What the design adds that the real case did not have (a new carrier, a new key, a new dependency). "None" is allowed. |
| Friction | For the personas listed in the case: setup steps, steps per proposal, on desktop, phone and hardware, as the designs count them. |
| Evidence | Where the verdict rests: the design file, `connectors.md`, `claims.md` or a source. Mark [UNKNOWN] and [ASSUMPTION]. |

**Verdict definitions.**
- **Fixed:** the failure in the case's "root cause" could not have happened, or would have been caught and fixed within the group's own accepted delay, and no listed constraint of the case is missed. Every claim is backed by the design, not by wishing.
- **Partly:** the main failure goes away but at least one tested constraint is met only with conditions, or the fix depends on something a named party must still build or run (a wallet team, a relay operator).
- **Not fixed:** the same failure would have happened, or the design is silent on it.
- **Worse:** the design adds a failure the real case did not have, or makes a listed loss bigger (for example a new single point, or a leak of pending proposals).

**Rules for the replays.**
1. Replay the real cases first. The baseline is "what actually happened".
2. For a case with a figure (6 d 18 h, 14 days, 33 days), say what the design's delay would be in the same unit, or [UNKNOWN].
3. Check each design's claim against `connectors.md`: a signing step that no wallet can do is Not fixed, however good the transport is.
4. Rule out reasoning that depends on ILE Labs running anything. If a design needs it, the verdict is Worse (Ringi's rule that ILE Labs runs nothing).
5. A design that passes a Stress case only on a testnet replay that nobody can run is Partly at best.
6. Real (rule) cases (R-05, R-15) and Real (scale) cases (R-06) score on the question given; they are not failures to be undone.
7. Counts per design: Fixed, Partly, Not fixed, Worse, over R-01 to R-15 and S-01 to S-15 separately.

**Cross-check list for every design (Sigsheet's three gaps, [D1](D1-app.md) §6.1).** Each case with a gap tag in its constraints also needs the answer to: (a) swapped proposal, (b) bad channel, (c) the real payment on the signing screen. R-08, R-09, R-10, S-04, S-13, S-14 test these.

## 5. Open questions for ILE Labs

1. **Which tool do the Spark committee and the DAO treasury use?** It is [UNKNOWN] whether UTXO Global's tool is the committee's (`A` §1.1); the sources may stay silent.
2. **Is 33 days the right holding time?** It comes from the longest observed wait (Fiber v0.6.0). The acceptable delay is stated nowhere (`A` §4.4).
3. **Do any signers use a Ledger or a phone?** [UNKNOWN] (`A` §5.2, §6.3). It decides how heavily P-1 and P-2 count.
4. **Can R-05's claim about Neuron and ckb-cli and 2024 multisigs be rechecked** in [connectors.md](connectors.md)? This file used `A` §3.4 second-hand.
5. **Radiant's $50 million** is `A` §5.1's figure; this file didn't open the primary text again.
6. **Do the two large groups (R-06) count as users?** They are unidentified, so no persona is a measured person.
7. **Replay rule for time:** should a 33-day case be run for real on testnet, or with a shifted clock? The cases allow either; the replays should say which they assumed.

## Changes from the internal version

Some cases and notes were left out of this public copy. The real cases are renumbered R-01 to R-15, and the seed list, the personas and the rubric changed to match.
