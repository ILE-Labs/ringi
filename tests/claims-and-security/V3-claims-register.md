# V3 claims register

Written 2026-12-08 by track V3. Inputs: the draft of ILE Labs' proposal (its public text, read line by line), then the PRD (read in full). Nothing in either was edited.

**The PRD** is ILE Labs' draft requirements for Ringi's first phase, which aren't published. FR-nn, DR-nn, Q-nn and section numbers such as "PRD 7.1" point into it; where a result depends on one, the text quotes it. "DEC" with a date is an ILE Labs decision of that date.

## How to read this

**Type.** Fact (a statement about the world), Commitment (something Ringi or ILE Labs will do or build), Limit (a stated boundary of what is promised).

**Status codes.**

| Code | Meaning |
| :-- | :-- |
| PROVEN-SRC | Proven by a pinned source (code or docs). The link or file is in "evidence now". |
| PROVEN-MEAS | Proven by a measurement that was repeatable; the command is in a stage 4 file named in the row. |
| PROVEN-ARITH | Proven by arithmetic on figures in the text. |
| V1-Tn, V1-D1 | To be proven by that V1 test (track V1). |
| V2-Bn | To be proven by that V2 test (track V2). |
| V3-x | Settled in a V3 result file (C1, C2, C3, D2). |
| P1-n | A phase 1 acceptance test: deliverable n of section 8.1 (already written in the proposal). |
| P1-PRD | A phase 1 acceptance criterion that exists only in the PRD (marked "(PRD)"), not in the proposal's deliverables. |
| UNKNOWN | No source or test answers it. |
| GAP | No evidence and no planned test (see the list at the end). |

"Shown with the harness" is the most any stage 4 test can claim. The wallet is not built.

**Row ids.** `P-nn` is a claim in the proposal. `R-nn` is a claim found only in the PRD, or a PRD claim that adds detail to a proposal claim. Where the PRD repeats a proposal claim word for word, the row cites both.

---

## A. The proposal's claims (public text)

### A1. Opening, overview, team

| Id | Claim (short) | Where | Type | Evidence now | Status | A reviewer would ask |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P-01 | "Still $2,000, priced by deliverable, over 8 weeks" | Changes; header; 8.1 | Commitment | 500+450+450+250+200+150 = 2,000. 20% = $400. | PROVEN-ARITH (sum); scope P1-1 to P1-5 | Can five deliverables on three OSes, a second tool in Rust, Nostr delivery and signed releases be built in 8 weeks for $2,000? What is dropped first if late? |
| P-02 | "Each member runs it from a signed download ... It holds no keys" | 1 | Commitment | DR-02, DR-03; CCC's key-holding signer is not used. | P1-5 (signed releases), P1-1 | What exactly is signed, with which key, and how does a member get a trusted copy of that key? (GAP G-09) |
| P-03 | "No member collects signatures. Every member's wallet gets every proposal and signature" | 1 | Commitment | Design D1+D2. | P1-3; V2-B2 (harness delivery) | What happens to a member whose relays all fail? (answered by files; limit in 5 "Bad channels") |
| P-04 | "Every member sees the payment before signing, with token amounts and labelled change" | 1; 5 | Commitment | Sigsheet spec 9.1; display rules in PRD FR-33/34. | P1-1; V1-D1 (USDI script and decimals) | Which tokens? Only sUDT/xUDT with a known table, else raw amount (FR-34). |
| P-05 | "The group's chat is told at each step, with no amounts" | 1; 4.1 | Commitment | DR-19, FR-29. | P1-3; V2-B6 (mock webhook) | Does the notice reach a phone? Depends on the group's chat setup (see R-36). |
| P-06 | "Members on different wallets sign one proposal, on genesis, 2024 or v2" | 1 | Commitment | CONN code reading; T24 offline test. | V1-T3 (all three, ckb-cli); V1-T11, V1-T12; P1-2 | Which pairs of wallets actually co-signed one transaction? Needs a mixed-wallet run, not three separate ones (see GAP G-02). |
| P-07 | "A pending proposal can be cancelled for good" | 1 | Commitment + Limit | CL-2/CL-3; needs M signatures; race if already sent (5). | V1-T6, V1-T7; P1-4 | "For good" is too strong while the cancel is uncommitted. Text fix: say "once the cancel commits". |
| P-08 | "Name: Ringi (稟議: a proposal passed around for each approver's seal)" | 1 | Fact | DEC 2026-12-08; PRD DR-21. | PROVEN-SRC (meaning); naming checks in R-29 | Is the name clear of marks? Formal clearance advised (Q-46). |
| P-09 | "Runs on Linux, macOS and Windows, with no hosted web page" | 1 | Commitment | Desktop shell undecided (Tauri or Electron, PRD 7.1 ASSUMPTION). | P1-5; V3 C3 (signing) | Which shell? Affects size, signing and the local server. |
| P-10 | "Repository: ILE-Labs/Sigsheet" with spec draft and research at pinned commit | 1 | Fact | Links with commit ids. | PROVEN-SRC (gh read-only spot check in V3-unknowns.md) | Does the public repo hold what the text says? |
| P-11 | "ILE Labs builds open-source tools for CKB, and its work is public" | 2 | Fact | Repository. | PROVEN-SRC | -- |
| P-12 | "We wrote the specification, test vectors, generator and independent check, and tested today's signing in ckb-cli, Neuron and CCC" | 2 | Fact | Sigsheet repo X1, X3a; T24. | PROVEN-SRC; "tested ... Neuron" limited to X1 file import, not signing a multisig tx | Which of the three were run end to end through a lock? Only ckb-cli message signing offline (T24); now V1-T3. Text fix: say what was run. |
| P-13 | "Studied how multisig groups pass signatures, read each wallet's code, replayed real cases" | 2 | Fact | A-users, B, C, CONN, BR, BS. | PROVEN-SRC | Replays were design-stage judgements (BR), not tests. Say so. |

### A2. Background and demand

| Id | Claim (short) | Where | Type | Evidence now | Status | A reviewer would ask |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P-14 | Neuron v0.204.1 read a ckb-cli file holding two signatures as `signatures: {}` | 3.1 | Fact | Sigsheet X1 results.md#interoperability-findings (pinned). | PROVEN-SRC | Is v0.204.1 still the current Neuron? Re-check version at submission. |
| P-15 | CCC turned the witness of Neuron's exported transaction into `0x`, losing the partial signature | 3.1 | Fact | X1. | PROVEN-SRC | Which CCC version? Pinned in X1. |
| P-16 | "No CKB wallet we read shows a token amount or labels change when it signs a multisig payment" | 3.1; 6.2 | Fact | CONN §9, code read 2026-12-07 at pinned commits. UTXO Global's website (not the extension) does show token symbol and excludes change (A-users, U-07 evidence). | PROVEN-SRC, with a scope note: the sentence is true for wallets, not for UTXO Global's website | Does UTXO Global's website not show tokens? A-users says it does. Text fix: "wallet" = signer; name the website exception in 6.2. |
| P-17 | ckb-cli's and Neuron's transaction signing doesn't support 2024 | 3.1; 6.1 | Fact | Neuron system-script-info.ts L44-L49; ckb-cli tx_helper.rs L100-L135 (pinned). | PROVEN-SRC | Run, not read? V1-T3 includes a negative run: ckb-cli tx signing on a 2024 lock fails (suggest adding; see GAP G-14). |
| P-18 | 2024 lock held 4,935,609.54 CKB in 93 live cells at block 21,098,567 (2026-11-24) | 3.1 | Fact | Measured then. PRD 2.1 gives 4,703,329.54 CKB in 93 cells at block 21,190,409 (2026-12-05). | PROVEN-MEAS; re-measured 2026-12-08 at block 21,208,527: 4,703,329.54064486 CKB in 93 cells (V3-unknowns.md K-02) | The two documents show different capacities for the same cell count. Which one goes in? Re-measure and cite one block. |
| P-19 | DAO payout started Aug 21, completed Sept 4, 2026; Chinese quote | 3.2 | Fact | t/10583/20 (link). | PROVEN-SRC | -- |
| P-20 | DAO 2024: "it takes some time to collect signatures due to timezone and other factors" | 3.2 | Fact | t/7849/1. | PROVEN-SRC | -- |
| P-21 | "Spark pays every grant from a multisig" | 3.2 | Fact | t/8752. Chain data: 87 spends in 365 days from Spark configs (A-users). | PROVEN-SRC | "Every" grant is a strong word. Soften to "pays grants". |
| P-22 | Volunteer notified signers; proposal calls it fragile | 3.2 | Fact | t/8973/1. | PROVEN-SRC | -- |
| P-23 | ckb-cli issues #603, #569; Neuron issues #2907, #3260 quotes | 3.2 | Fact | GitHub issue links. | PROVEN-SRC | -- |
| P-24 | "Bitcoin solved the format with one standard, PSBT (BIP-174). Sigsheet is that standard for CKB." | 3.2 | Fact + Commitment | BIP-174. Sigsheet is a draft 0.1. | PROVEN-SRC for BIP-174; "is that standard" is aspirational | Sigsheet has no adopters yet. Text fix: "is meant to be". |

### A3. How a group uses the wallet (section 4)

| Id | Claim (short) | Where | Type | Evidence now | Status | A reviewer would ask |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P-25 | Import checks key hashes, threshold, deployment hash to the multisig address and include the member's own key | 4.1 | Commitment | FR-11; SPEC `multisig-configs.hash`. | P1-1; V1-T3 (address derivation per deployment) | For 28-byte args too? (V1-T3 covers it where applicable.) |
| P-26 | Members compare the address's short fingerprint in the chat before funding | 4.1 | Commitment | FR-12. | P1-PRD (FR-12 has a PRD criterion only) | What is the fingerprint length? Not specified. |
| P-27 | Webhook is optional, "such as Discord or a WeCom group robot, for notices only" | 4.1 | Commitment | Discord and WeCom docs, D1 §3.2. | V2-B6 | Does WeCom's robot accept the posts, within its rate limits? |
| P-28 | The wallet builds the payment from the multisig's own cells, with fee and change | 4.1 | Commitment | FR-18. | P1-1; V1-T3 (CCC builds the spends) | Cell selection for concurrent proposals (FR-23) is only a PRD criterion. |
| P-29 | Notice text: "New proposal 3f2a...: 1 of 2 signed; waiting for @B" | 4.1 | Commitment | FR-29. | V2-B6 (format on mock); P1-3 | How does an @mention work through a webhook? Needs the user-id forms for Discord (`<@id>`) and WeCom (`mentioned_list`). V2-B6 should test them. |
| P-30 | "The wallet of the member who adds the last needed signature sends the transaction. A group can turn this off" | 4.1; 8.1 | Commitment | FR-47, FR-48. | P1-3; V1-T3 and T4 (merge and send mechanics) | Two members add the M-th signature at once. Both send: one is accepted, one rejected as a duplicate. Behaviour is harmless but undocumented. |
| P-31 | "Each wallet keeps the proposal, its signatures and the transaction hash, and exports the spend log to CSV and JSON" | 4.1 | Commitment | FR-52 to FR-54. | P1-4 | -- |
| P-32 | "Without Nostr, the same steps work with files" | 4.1 | Commitment | FR-28. | P1-3 ("with every relay blocked ... files"); V2-B2 (all relays down) | -- |

### A4. Signing paths (4.2, 6.2)

| Id | Claim (short) | Where | Type | Evidence now | Status | A reviewer would ask |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P-33 | ckb-cli signs on all three deployments; "An offline test showed it gives the signature form the lock needs" | 4.2; 6.2 | Fact (offline) + Commitment (testnet) | T24: 65-byte recoverable, last byte 00/01. Not run through the lock. | V1-T3 (exact flow, three deployments, 20- and 28-byte args); V1-T5 | Is it proven yet on-chain? Not until T3 commits. Gemini review point 1. |
| P-34 | The wallet shows the exact `ckb-cli util sign-message` command | 4.2 | Commitment | FR-38 command line. | V1-T3 (command run as written) | Does the command run with a keystore account as well as `--privkey-path`? T3 uses key files; keystore path needs one run (see GAP G-13). |
| P-35 | Neuron, on genesis and v2, through its offline-signing file | 4.2 | Commitment | Neuron code read; X1. | V1-T11 (prepared for a person to run); P1-2 | Has anyone signed a multisig tx in Neuron's offline file end to end? Not yet; V1-T11 is prepared, run by ILE Labs. |
| P-36 | Neuron v0.204.1 can't sign correctly witnesses beyond the inputs; those proposals are held back from Neuron signers | 4.2 | Fact + Commitment | CONN §4 code reading. | PROVEN-SRC for the fact; hold-back is P1-2 | How does the wallet detect "witnesses beyond inputs"? FR-39 only states it. |
| P-37 | UTXO Global's extension, through CCC, tested on testnet per deployment, offered only where its signature verifies | 4.2 | Commitment | CONN §2.1; extension repo pinned. | V1-T12 (person runs); V3 C2 (origin pairing); P1-2 | If the extension fails, what is the 2024 path? ckb-cli blind. Stated. |
| P-38 | "Serves the wallet's page on the member's own computer (127.0.0.1), so browser extensions can connect" | 4.2 | Fact (design) | Q-29 shows it was unknown whether extensions inject into a page from disk; the 127.0.0.1 route is assumed to work. | V1-T12 (test page on 127.0.0.1); V3-C1 and C2 | Do extensions inject `window.ckb` / CCC signers into an http://127.0.0.1 origin? T12 is the only proof. Review point 2. |
| P-39 | Hardware wallets need a connection library we don't have yet; phase 2 | 4.2 | Limit | CONN §3, §6. | Stated limit | -- |
| P-40 | "ckb-cli ... 2024: Blind only, through util sign-message" in the 6.2 table | 6.2 | Fact | T24. | PROVEN-SRC; V1-T3 | As P-33. |
| P-41 | UTXO Global extension: "Used by UTXO Global's own multisig site. Untested by us" | 6.2 | Fact | CONN §2.1. | PROVEN-SRC; V1-T12 | -- |
| P-42 | Ledger genesis: one multisig input, up to 4 outputs, no tokens; 2024/v2 blind via "sign hash" | 6.2 | Fact | CONN §3; app-nervos pinned. | PROVEN-SRC; not run | Phase 2; code reading only. |
| P-43 | JoyID can't be a member; EVM wallets, OKX, UniSat, Xverse and Nostr extensions can't sign | 6.2 | Fact | CONN §7. | PROVEN-SRC | -- |
| P-44 | "Rei and Keystone weren't read" | 6.2 | Limit | CONN. | Stated limit | -- |
| P-45 | "On 2024, no wallet shows the payment in readable form" | 6.2; 5 | Fact | CONN §9. | PROVEN-SRC (UTXO Global extension shows raw JSON; V1-T12 can confirm what its popup shows) | -- |

### A5. Transport (4.3)

| Id | Claim (short) | Where | Type | Evidence now | Status | A reviewer would ask |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P-46 | Items encrypted (NIP-44), wrapped (NIP-59) "so relays can't see the sender" | 4.3 | Fact (protocol) | NIPs pinned 7b2b4633a3. | PROVEN-SRC; V2-B1, V2-B2 | -- |
| P-47 | "Members need no Nostr app, and one group can mix Nostr and files" | 4.3 | Commitment | FR-28; merge is order-free (SPEC 8.1). | V2-B2; P1-3 | -- |
| P-48 | Wrapped payout proposal is 4,616 to 8,712 bytes | 4.3 | Fact (measured) | D2 §2. | V2-B1 re-measures with the chosen kind | Which payout? Range from two samples? |
| P-49 | "Relays we measured accept 131,072 to 1,000,000 bytes per message" | 4.3 | Fact | NIP-11 `max_message_length` as advertised (D2). Advertised is not accepted: a relay may reject earlier. | V2-B3 (NIP-11 read-only); real acceptance needs publishing, not yet allowed | Advertised limit or actual test? Text fix: say "advertise". (GAP G-05 until publishing is allowed.) |
| P-50 | PR #34 contract-upgrade file is 733,078 bytes; goes as a file in phase 1 | 4.3 | Fact + Limit | D1 §3.13; SPEC 13.5. | PROVEN-SRC | -- |
| P-51 | "The chat app pushes posts to phones, so the first notice needs no volunteer and no server" | 4.3 | Fact | Discord/WeCom app push behaviour; depends on member settings. | V2-B6 (docs); real phone push UNKNOWN until a real webhook | Is a webhook post a push? Discord pushes @mentions even from webhooks if the member's notification settings allow. Not tested. (GAP G-07) |
| P-52 | "Reminders repeat only while a member's wallet is open" | 4.3; 6.1 | Limit | FR-30. | Stated limit; V2-B7 (dedupe test) | Precisely how many duplicates? V2-B7. |
| P-53 | "Nothing expires. A proposal stays valid while its inputs are unspent; every wallet keeps a copy" | 4.3 | Fact + Commitment | Lock code has no time check (cite in V1-T9). RFC 0022 live-cells rule. | V1-T9 (72h hold, lock-code citation); P1-4 (clock +33 days) | "Nothing expires" does not cover relay retention; clock shift proves nothing about relays (Q-43). |
| P-54 | "If an input is spent elsewhere, the proposal is marked dead, with the spending transaction's hash" | 4.3 | Commitment | FR-51. | V1-T8; P1-4 | Only when some wallet opens (stated in 7.9 Limits; text in proposal 4.3 should say so). Text fix. |

### A6. Sigsheet underneath (4.4, 7)

| Id | Claim (short) | Where | Type | Evidence now | Status | A reviewer would ask |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P-55 | "31 reader checks" | 4.4 | Fact | Spec check ids; spot check by V3 in V3-unknowns.md. | PROVEN-SRC / V3 spot check | Where is the list of 31? |
| P-56 | "Take each lock's kind from the chain, never from the file" | 4.4 | Fact | SPEC. | PROVEN-SRC | -- |
| P-57 | "A channel can't change a signed figure without the signatures failing" | 4.4 | Fact | SPEC 13.1; 18 attack vectors. | PROVEN-SRC; V1-T4 (wrong-message signature rejected) | -- |
| P-58 | "Copies merge in any order into the same bytes, unlike signatures kept in the witness (X3a)" | 4.4 | Fact | SPEC 8.1, 200 random orders per vector; X3a. | PROVEN-SRC; V1-T4 (merge orders) | -- |
| P-59 | "Any member can finalize a ready file into a standard CKB transaction" | 4.4 | Fact | SPEC 8.3. | V1-T3 | -- |
| P-60 | Spec milestone closed 2026-11-20; 44 vectors (24 cases, 18 attacks, 2 mainnet transactions); generator rebuilds byte for byte; independent check against CCC, ckb-cli, ckb-sdk and deployed lock binaries under ckb-debugger; CI on Linux, macOS, Windows | 7 | Fact | 24+18+2 = 44. Repo links. | PROVEN-ARITH (44); other parts PROVEN-SRC; V3 spot check in D2 file | Reviewer can rerun? Yes, if the repo at that commit does. Spot check done read-only. |
| P-61 | Spec open in t/11298; shared as ckb-cli#694 and neuron#3518 | 7 | Fact | Links. | PROVEN-SRC | -- |
| P-62 | ccc#646: three problems found, all accepted | 7 | Fact | Link. | PROVEN-SRC (spot check in D2 file) | -- |
| P-63 | "Not built yet: the libraries and the wallet" | 7 | Limit | -- | Stated limit | -- |

### A7. Security model (5)

| Id | Claim (short) | Where | Type | Evidence now | Status | A reviewer would ask |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P-64 | "ILE Labs runs nothing: no relay, server, bot or push service, at any time" | 5 | Commitment | DR-01. | Stated commitment; P1-5 (FR-77 no network calls except chosen) | What does the repository host and the release page count as? "Publishes only code and signed releases" is stated. |
| P-65 | "Never sees a wallet password"; "doesn't use CCC's multisig signer" | 5 | Commitment | DR-02. | P1-1 code review; FR-38: wallet "runs it for the member" conflicts if the wallet launches ckb-cli and the member types the password into the wallet's terminal window. | Where is the password typed? Into ckb-cli's own prompt, not Ringi (FR-38). State "the wallet never sees". |
| P-66 | No hosted copy; "A group may host its own copy" | 5 | Commitment | DR-03. | Stated | A group-hosted copy of a localhost-style page weakens the "no hosted page" story; fine, stated as the group's choice. |
| P-67 | "Loads no code at run time and never updates itself" | 5 | Commitment | FR-77. | P1-PRD (FR-77 criterion) | Does the local page load fonts, analytics, CDN scripts? V3-C1 harness checks no external loads with a CSP (design rule). |
| P-68 | "The worst case left is a bad release ... signed releases, no automatic updates and the second-tool check answer it" | 5 | Limit + Fact | PRD 8.5, 8.6. | Stated limit | -- |
| P-69 | Screen shows: outputs with address, CKB, token; labelled change; every member key and threshold; balance before and after; the standard's warnings | 5 | Commitment | FR-33. | P1-1 | -- |
| P-70 | Change "labelled only when an output goes back to an input's own lock, with no type script and no data" | 5 | Commitment | SPEC 9.1. | PROVEN-SRC (rule); P1-1 | -- |
| P-71 | "The message handed to the member's wallet comes from the same file as the screen" | 5 | Commitment | FR-36. | P1-1; V1-T5 (two implementations agree) | -- |
| P-72 | "Proposer signs first ... a proposal swapped on the way, or sent from outside the group, is never offered" | 5 | Commitment | FR-20, FR-21. | P1-3 | Arrival rule only proves "some member signed", not "the proposer is who the chat says". Stated in 8.3 "equivocates". |
| P-73 | Blind signing on 2024: four-step procedure with a Rust checker "written apart" | 5 | Commitment | DR-06, FR-43. | V1-T5; P1-2 | -- |
| P-74 | "A bad wallet release can't pass this check unless the checker is bad too" | 5 | Fact (conditional) | PRD 7.7 states the condition: only if the member runs the checker. | V1-T5 shows the two implementations agree; the claim itself is conditional | A compromised wallet can skip the step ("members must choose to run it"). Text fix: add "when the member runs it". (GAP G-12) |
| P-75 | "The wallet warns before every blind signature" | 5 | Commitment | FR-44. | P1-PRD | -- |
| P-76 | Messaging key "only encrypts and carries the group's messages" and "can't move funds" | 5 | Fact (design) | Separate key; DR-02. | PROVEN-SRC (design) | -- |
| P-77 | Binding signed "as a standard CKB message" with Neuron Sign Message, ckb-cli `util sign-data`, or the extension's `signMessage`; wallets drop unbound keys | 5; 8.1 | Commitment | Neuron sign-message.ts (pinned); T24 (sign-data prefix "Nervos Message:"). | V2-B4 (binding JSON, test with each signer where run); P1-3 (Neuron member) | Has each signing tool actually produced and verified the binding format? Only ckb-cli can be run by agents; Neuron and extension need a person (V1-T11, T12 can include a binding sign step). |
| P-78 | "A message signature can never pass as a payment signature, because the lock checks a different form" | 5 | Fact | CONN §0 + T24: lock recovers key from the bare message; a prefixed signature recovers a different key. | V1-T4 (wrong-message signature rejected); suggest T4 adds a `sign-data` signature over the lock message | "Never" needs one run: add a `sign-data` signature to T4. (GAP G-14) |
| P-79 | "A lost messaging key is replaced by signing a new binding. A stolen one could read old messages ... can't sign a payment" | 5 | Commitment + Fact | D2 §3, §7. NIP-44 has no forward secrecy. | V2-B4 (rebind test); Q-18 (how the new binding reaches wallets) | How does a new binding reach others when relays drop unbound keys? Gemini point 5, answered by V2-B4 (paste the signed text). |
| P-80 | Cancel: "any member can cancel ... spends one of its inputs back to the same multisig ... once that commits, no old signature can complete a transaction" | 5 | Fact + Commitment | RFC 0022 live cells; CL-2. | V1-T6; P1-4 | -- |
| P-81 | "Cancel needs the threshold ... until it commits, enough members could still complete the old proposal" | 5 | Limit | CL-2. | V1-T6, V1-T7 | -- |
| P-82 | "If the old one was already sent, the cancel must replace it with a higher fee, a race the group can lose" | 5 | Limit | CL-3; RBF rule. | V1-T7 (state the window) | How big is the window? V1-T7 measures; expect seconds to the next block. |
| P-83 | "A proposal with a cancel pending is never sent automatically" | 5; 8.1 | Commitment | FR-48. | P1-4 | -- |
| P-84 | "Each wallet lists the member's live approvals, with their age" | 5 | Commitment | FR-50. | P1-PRD | Only wallets that hold the member's signature know of it. |
| P-85 | "Drops and delays show, because each wallet posts each step to the chat" | 5 | Fact (conditional) | Needs a webhook; webhook posts can fail silently or be spam-limited; if the poster's wallet is closed, nothing posts. | V2-B2 (silent drop relay), V2-B6 | A relay drops silently and the chat shows nothing wrong: how does a member notice? Only via receipts when a wallet opens. State the condition. |
| P-86 | "Files passed by hand are plain, unless the group encrypts them (phase 2)" | 5 | Limit | FR-74. | Stated limit | -- |
| P-87 | "What no wallet design stops: enough members' computers compromised" | 5 | Limit | -- | Stated limit | -- |

### A8. Evidence (6)

| Id | Claim (short) | Where | Type | Evidence now | Status | A reviewer would ask |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P-88 | Fiber v0.7.0, 3-of-5: three signatures within two hours; committed 6 days 18 hours later; one person cut five signatures to three | 6.1 | Fact | PR #34, t/11151/1. Timeline in PRD 2.2: PR opened 2026-11-02 07:22 UTC; threshold after 1 h 51 min; commit 2026-11-09 03:16:08 UTC. 07:22+1:51 = 09:13; to 11-09 03:16 = 6 d 18 h 3 min. | PROVEN-SRC; PROVEN-ARITH (interval) | Did the holder wait on purpose? UNKNOWN (Q-45). |
| P-89 | Bybit about $1.5 billion, 2025-02-21 (FBI) | 6.1 | Fact | IC3 PSA250226. | PROVEN-SRC | -- |
| P-90 | WazirX 2024-07-18, over $230 million | 6.1 | Fact | Archived report links. | PROVEN-SRC | -- |
| P-91 | Drift 2026-04-01, about $285.3 million (BlockSec) | 6.1 | Fact | BlockSec link. | PROVEN-SRC (not re-fetched by V3) | Re-fetch before submission; figure post-dates many sources. |
| P-92 | Radiant 2024 (named in 5 without a figure) | 5 | Fact | Radiant post-mortem. PRD notes "about $50 million" not re-verified (Q-41). | PROVEN-SRC (no figure in proposal) | Keep the figure out of the proposal. |
| P-93 | Nunchuk quote on Matrix keys | 6.1 | Fact | nunchuk.io blog. | PROVEN-SRC | -- |
| P-94 | Smart Vaults' approval events expired after 7 days; Round Table's carriers went quiet | 6.1 | Fact | Repos pinned. | PROVEN-SRC (Smart Vaults expiry); "Round Table's carrier went quiet" cited from research | Which commit shows 7 days? In D2 §2. |
| P-95 | Lido LEGO Committee Safe 4-of-8: proposal showed 3 of 4 after nonce used | 6.1 | Fact | Lido docs pinned. | PROVEN-SRC | -- |
| P-96 | Cosmos, XRPL, Tron, Algorand signatures tied to sequence or window | 6.1 | Fact | XRPL doc link; others in B. | PROVEN-SRC | Only XRPL linked in the proposal. Add one link each. |
| P-97 | "3 Fixed, 8 Partly, none Not fixed and none made worse" | 6.1 | Fact (count) | Table has 11 rows: Fixed 3 (Smart Vaults and Round Table, Lido, signatures that die), Partly 8. | PROVEN-ARITH (table count) | The verdicts are design judgements by a judge, not tests. State "design-stage". |
| P-98 | 15 stress cases: 7 fixed, 8 partly, none worse | 6.1 | Fact | PRD 10.3, BS. | PROVEN-SRC | Same. |
| P-99 | "We read each wallet's code on 2026-12-07 at pinned commits. Apart from one offline run of ckb-cli's message signing, we ran no wallet or device." | 6.2 | Fact | CONN; T24. | PROVEN-SRC (honest limit) | -- |

### A9. What is built, and phase 1 (7, 8, 9)

| Id | Claim (short) | Where | Type | Evidence now | Status | A reviewer would ask |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P-100 | Deliverable 1 acceptance: reproduces all 44 vectors byte for byte; refuses each of 18 attacks or drops signatures; on 3 OSes; on testnet shows outputs, tokens, change per deployment | 8.1 | Commitment | -- | P1-1 | Token amount on testnet needs a testnet token: which one? USDI is mainnet. Needs a testnet sUDT. (GAP G-06) |
| P-101 | Deliverable 2: checker prints same message as wallet for every vector; 2024 2-of-3 signed by two ckb-cli members commits; genesis and v2 each signed in Neuron and in ckb-cli commit; extension result published | 8.1 | Commitment | -- | P1-2; shown first with the harness by V1-T3, T5, T11, T12 | -- |
| P-102 | Deliverable 3: 3-of-5 on v2, only proposer's wallet open; four others see chat notice and sign; Neuron member bound a key; 3rd signature sends, 4th and 5th change nothing; relays blocked then files; stripped proposal not offered | 8.1 | Commitment | -- | P1-3; shown with the harness by V2-B2, B4, B6 and V1-T3/T4 | 5 members need 5 keys across 3 wallet types. Neuron member run needs a person. |
| P-103 | Deliverable 4: cancel; dead proposal; clock moved 33 days; ckb-cli spend outside shows in the log | 8.1 | Commitment | -- | P1-4; V1-T6, T8, T9 | "Clock moved 33 days" proves nothing about relays (Q-43). Say so in the test text. |
| P-104 | Deliverable 5: signed downloads on three OSes, guide in two languages, one command runs all acceptance tests on a local devnet | 8.1 | Commitment | -- | P1-5; V3 C3 | What does "signed" mean per OS? V3 C3. Is a local devnet harness for 4 deliverables in $200? |
| P-105 | "With $1,000 we would deliver 1 and 2 ($950) and stop" | 8.3 | Commitment | 500+450 = 950. | PROVEN-ARITH | -- |
| P-106 | Payment: 20% ($400) at approval; rest at weekly check-ins; in CKB "at the rate Spark fixes" | 8.4 | Commitment | Spark rule not cited. | UNKNOWN (Spark's rate rule is not cited in the text) | Which rate rule? Cite the Spark rule. |
| P-107 | "Every testnet transaction ... published with its hash"; one command runs every acceptance test; wallet tagged only when all pass | 9 | Commitment | -- | P1-5 | -- |
| P-108 | Maintenance six months: reply within 72 hours to every new GitHub issue and every comment on this thread and the spec thread | 10 | Commitment | -- | Stated commitment | "Every comment" including spam? Define scope. $150 for six months is under one hour per month at market rates. |
| P-109 | "It needs no new on-chain script, and nothing waits on another project's merge" | 11 | Fact | Design. But the extension path depends on UTXO Global's extension and its behaviour. | Stated; V1-T12 | If the extension fails, 2024 is blind only: stated. |
| P-110 | "Files can replace any channel"; no single service | 11 | Commitment | -- | V2-B2 (all relays down) | -- |
| P-111 | Roadmap phases 2 and 3 are unfunded | 12 | Limit | -- | Stated | -- |
| P-112 | "Phone wallets can't sign as one member" | Q&A | Fact | CONN §7, §8. | PROVEN-SRC | -- |
| P-113 | "Neuron shows each output's shortened address and CKB amount" | Q&A; 6.2 | Fact | CONN §4. | PROVEN-SRC; V1-T11 (a person sees it) | -- |
| P-114 | Payout address `ckb1qyqpkgfq00mzpsqh4e4gxpkdh3nafsepvl0qpddkyy` | header | Fact | Checked in V3-unknowns.md (bech32 checksum). | PROVEN-MEAS (see D2 file) | Whose address? Must be ILE Labs' own. |
| P-115 | Contact email and Discord handle | header | Fact | -- | Out of scope for tests | -- |

---

## B. Claims found in the PRD (not word for word in the proposal)

### B1. Summary, differences, measurements (sections 1 and 2)

| Id | Claim (short) | Where | Type | Evidence now | Status | A reviewer would ask |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| R-01 | "Same type of product as Safe or Sparrow"; Safe's proposals go through a hosted Transaction Service | 1.1 | Fact | B §1.1, §15. | PROVEN-SRC | -- |
| R-02 | Comparison table (1.3): UTXO Global's server knows only the 2024 code hash; extension popup raw JSON; refuses JoyID; website and API repositories have no commit after July 2025; frostd in memory, up to 24 hours | 1.3 | Fact | CONN §2.1; COMB K05; A §1.1; B §12. | PROVEN-SRC; "no commit after July 2025" re-checked read-only in V3-unknowns.md | Is UTXO Global's wallet still maintained? Check dated. |
| R-03 | "The wallet is the only option in the table that covers all three deployments, shows the full payment, delivers to every member and notifies the group, with no server" | 1.3 | Fact (PRD conclusion) | Conclusion, drawn from untested paths. | V1-T3, P1-2, P1-3 | "Covers all three" is shown only when T3 commits on all three; "shows the full payment" only P1-1. Do not publish until those pass. |
| R-04 | Live cells: genesis 1,729 / 1,222,506,011.67 CKB / 101 args; 2024 93 / 4,703,329.54 / 55; v2 13 / 1,097,371.00 / 7 at tip 21,190,409 | 2.1 | Fact | A §2.2. | PROVEN-MEAS (2026-12-05); re-measured now in D2 | Measure again at submission and cite block. |
| R-05 | 553 signatures in 266 lock groups matched members | 2.1 | Fact | A §2.1. | PROVEN-MEAS (not repeated by V3: needs 365 days of transactions) | Reproducible script? Stored in A's raw files (check). |
| R-06 | Oracle: 235,785 transactions, 99.8% of genesis; without it 611 transactions, 266 with a multisig spend; 54 args active in 365 days, 21 in 90 | 2.1 | Fact | A §2.3, §2.4. | PROVEN-MEAS (2026-12-05) | -- |
| R-07 | "R = 0 in every config seen"; shapes 2-of-3, 3-of-5, 1-of-1, 7-of-12, 9-of-15 | 2.1; U-02 | Fact | A; CON U-02. | PROVEN-MEAS | The 28-byte genesis args (47 of 101) are described in U-01 evidence; measured in D2. |
| R-08 | "All 35 DAO and all 87 Spark spends have exactly one output that isn't change" | 2.1 | Fact | A §2.3. | PROVEN-MEAS (2026-12-05) | The wallet's proposal form takes several outputs; fine. |
| R-09 | 30 Spark outputs carried USDI; 27 of 122 payments went to JoyID | 2.1 | Fact | A §2.5, §6.3. | PROVEN-MEAS | -- |
| R-10 | Spark: 87 spends in 365 days; 13 configs hold 4,537,171.74 CKB | 2.1 | Fact | A §2.5, §5.6. | PROVEN-MEAS | -- |
| R-11 | DAO treasury time of day (34 of 35 spends between 00:00 and 16:00 UTC) and gaps up to 52.8 days | 2.1 | Fact | A §1.5, §4.4. | PROVEN-MEAS | The UTC+8 reading is an ASSUMPTION; labelled. |
| R-12 | Announcements come 13.5 hours (median) after the chain; none of 56 before commit; grantee-to-payout median 36.7 hours | 2.2 | Fact | A §3.1. | PROVEN-MEAS | Sign time itself is UNKNOWN: stated. |
| R-13 | 35 DAO payout hashes could not be found in forum search (they are posted, inside links that search doesn't index: A §3.2, corrected 2026-12-22) | 2.2 | Fact | A §3.2. | PROVEN-MEAS (search-based, so a negative) | -- |
| R-14 | Fiber v0.6.0: 22 to 33 days; nostr-binding signer change about 21 days | 2.2 | Fact | A §3.3, §4.3. | PROVEN-SRC | -- |
| R-15 | ILE Labs' first application was "declined" | 2.4 | Fact | t/11151 #2. | PROVEN-SRC | The PRD says "declined"; the proposal says "reviewed". Align. |
| R-16 | Second application "set to Pending" | 2.4 | Fact | t/11369 #2. | PROVEN-SRC | -- |

### B2. Goals, requirements, decisions (sections 3, 4, 6)

| Id | Claim (short) | Where | Type | Evidence now | Status | A reviewer would ask |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| R-17 | G-6 / U-05: hold 33 days "without loss or expiry" | 3.1; 6.1 | Commitment | CL-1 and lock code; no real 33-day run. Relay retention UNKNOWN (Q-13). | V1-T9 (72 h or more, plus lock code citation); P1-4 (clock shift); relay retention: GAP G-01 | What proves a relay still serves an event on day 33? Nothing can before publishing. Mitigation: wallets re-publish (FR-26) and files. |
| R-18 | G-12 low friction; step counts (4/5/7/6 per proposal, setup 6 to 9) | 5.1; 10.3; 14 | Commitment (design estimates) | "Design-stage counts, not measurements" (PRD says so). | P1-5 (a first-time user follows the guide) | Counts are estimates. Measure in the first user test. |
| R-19 | U-01: both args lengths: 20 bytes, and 28 bytes with a since; genesis has 47 of 101 args at 28 bytes | 6.1 | Fact + Commitment | CON U-01. | V1-T1, V1-T3 (28-byte where it applies); count re-measured in D2 | Does the 28-byte form apply to all three deployments? V1-T1 settles. |
| R-20 | U-02: configs up to N = 15, M = 9; "Configs of up to 255 members" (6.2) | 6.1; 6.2 | Commitment | SPEC 255-signature limit. | P1-PRD (FR-46 test); no V1 test beyond 2-of-3 | A 9-of-15 on 2024 and on genesis is where the lock quirks bite. GAP G-03. |
| R-21 | Genesis lock "fails exactly when the member at position 10 (the 11th) signs and M <= 10, or position 18 and M = 1, for N up to 24" | 7.8 (FR-46) | Fact | SPEC 8.2, checked under ckb-debugger (7). | PROVEN-SRC (debugger); no testnet run; GAP G-03 | Was it seen on a live chain? Not run on testnet. |
| R-22 | U-12: a member can approve while holding 0 CKB | 6.1 | Fact | Signing is off chain. A measurement of keys holding at least 61 CKB (A §6.2). | V1-T3 if member keys hold no CKB (ask V1: use unfunded signing keys; fees from the multisig) | Was any member key funded in T3? Ask V1 to record. (GAP G-04) |
| R-23 | U-13: spend log includes spends made outside the tool | 6.1; FR-52 | Commitment | Indexer `get_transactions`. | P1-4; V1-T3 transactions seen by the indexer (a read test) | -- |
| R-24 | U-23 evidence: "A transaction can only use live cells as inputs" (RFC 0022), "confirmed in pinned node code" | 6.1 | Fact | CL-1, CL-2. | PROVEN-SRC; V1-T6 | -- |
| R-25 | Principle claims DR-01 to DR-21 (decisions) | 4.2 | Commitment (decisions) | DEC log. | PROVEN-SRC (decisions are recorded) | Several DR "Why" rows quote the ILE Labs decision log, which isn't published. |
| R-26 | DR-18: Tron expires after 24 hours; Algorand 1,000 rounds about 47 minutes; Smart Vaults 7 days | 4.2 | Fact | D2 §2, D1 §3.6. | PROVEN-SRC; Algorand arithmetic checks (1,000 x about 2.8 s = about 47 min) | -- |
| R-27 | DR-19: A Discord webhook lets its holder post, not read the channel; worst misuse is spam, false names, deleted posts | 4.2; 7.4 | Fact | Discord webhook docs (pinned commit in A.2). | PROVEN-SRC; V2-B6 | The holder can also read the webhook's own messages and its channel id/guild via GET. Not channel history. |
| R-28 | A Telegram bot token is unsafe to share | 4.2; FR-32 | Fact | Telegram Bot API. | PROVEN-SRC | -- |
| R-29 | DR-21: name checks (npm `ringi` free; crates.io `ringi` taken; US 79111724 cancelled 2015-06-22) | 4.2 | Fact | DEC 2026-12-08. | PROVEN-MEAS for npm and crates.io (re-checked in D2 file); trademark not re-run | Same-day check; recheck at submission. |

### B3. Functional claims with measurable parts (section 7)

| Id | Claim (short) | Where | Type | Evidence now | Status | A reviewer would ask |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| R-30 | "A payout sheet is 1,388 to 2,371 bytes; a signature record 367 bytes" | 7.4 | Fact (measured) | D1 §3.13; vectors. | PROVEN-MEAS (Sigsheet vectors, to be recomputed in D2 file if vectors are accessible) | Which vectors? |
| R-31 | "A 2,371-byte payout is about 3,162 characters in base64, and a Discord message holds 2,000" | 7.4 | Fact | Exact base64: 4 x ceil(2371/3) = 3,164 characters. Discord message content limit 2,000 characters (non-Nitro; docs). | PROVEN-ARITH, with a 2-character correction (3,164) | Text fix: 3,164. |
| R-32 | Wrapped sizes: signature record 2,568 to 4,616; payout 4,616 to 8,712; PR #34's wrapped 1,748,152 | 7.4; FR-24 | Fact (measured) | D2 §2. | V2-B1 (re-measure with chosen kind) | -- |
| R-33 | FR-60 chunk counts: 14 chunks on 131,072-byte relays (210 events for 15), 2 on 1,000,000 (30), 20 (300) | FR-60 | Fact (computed) | 1,748,152 / 131,072 = 13.3 so 14; /1,000,000 = 1.7 so 2; 14 x 15 = 210; 2 x 15 = 30. The 20-chunk figure (65,536 limit per layer) is consistent only with two base64 layers: 733,078 x (4/3)^2 / 65,536 = 19.9. | PROVEN-ARITH (14, 2, 210, 30); 20 plausible; phase 2 | -- |
| R-34 | "15 copies per item exceed NIP-17's advice of 10" | 10.4; 15.2 | Fact | Not located in a NIP text by V3 on first read; D2 cited it. | V3-unknowns.md (checked against NIP-17); V2-B2 (9-of-15 harness) | Where in NIP-17 is "10"? |
| R-35 | Event kinds: NIP-59 wrap kind 1059; inbox relay list kind 10050; NIP-17 chat kind 14 | 7.1; FR-24; FR-31 | Fact | NIPs pinned. | PROVEN-SRC; V2-B1 (inner rumor kind chosen, checked for clashes) | Which inner kind? V2-B1 decides (Q-16). |
| R-36 | FR-29: the post mentions members who haven't signed so the chat app pings their phones | 7.4 | Fact (conditional) | Discord webhooks can mention users by id (`<@id>`); WeCom group robots by `mentioned_list` userid or mobile. Needs a handle map. | V2-B6 (mock format); real push UNKNOWN (GAP G-07) | What does a member who muted the channel get? Nothing. Stated as a condition in 6.2 U-06. |
| R-37 | FR-30: with wallets open "a reminder is posted once per interval, not once per open wallet" | 7.4 | Commitment | No design for it in the PRD; Gemini review point 4. | V2-B7 (simulation), V2-B6; P1-PRD | Race between wallets opened at the same time. The acceptance test must change to "at most K per interval". |
| R-38 | Other notices ("ready", "dead", "cancelled") posted by whichever wallet notices: duplicates | 7.4; FR-29, FR-51 | Commitment | Not designed: every open wallet detects dead independently. | GAP G-08 (V2-B7 only simulates reminders; ask V2 to include dead and ready notices) | Does 15 open wallets mean 15 "dead" posts? |
| R-39 | WeCom: files expire after 3 days; WeCom carries notices only | FR-32 | Fact | WeCom docs; D1. | PROVEN-SRC; V2-B6 | Also WeCom robot rate limit (20 messages per minute per robot in WeCom docs); check in V2-B6. |
| R-40 | FR-38: signature "65 bytes, last byte 00 or 01 (rarely 02 or 03)" and recovers to a key whose blake160 is in the config | FR-38 | Fact | T24; secp256k1 recovery id values 0 to 3. | V1-T3 | -- |
| R-41 | Lock witness size is `4 + 20N + 65M` bytes; a 9-of-15 witness lock is 889 bytes | FR-47; 10.4 | Fact | 4 + 300 + 585 = 889. Matches the multisig lock layout. | PROVEN-ARITH; V1-T3 records witness sizes (2-of-3: 4+60+130 = 194) | -- |
| R-42 | FR-47: genesis group with N > 10 must run `test_tx_pool_accept` before sending | FR-07, FR-47 | Commitment | SPEC 10.2. | P1-PRD; GAP G-03; Q-30 (light client offers it? UNKNOWN) | Which RPC exists on public nodes? Read-only check in D2 file. |
| R-43 | Replace-by-fee rule: new fee at least `sum(replaced_txs.fee) + extra_rbf_fee` | FR-49 | Fact | CKB RFC 0025 / pool rule; V1-T7 states the rate. | V1-T7 | Min rate in the testnet node's config; record. |
| R-44 | Fee at 1,000 shannons per KB: 1,000-byte payout about 0.00001 CKB; PR #34's 81,889 bytes about 0.00082 CKB | 12.4 | Fact (computed) | 1,000 shannons = 0.00001 CKB; 81,889 shannons = 0.00081889 CKB. | PROVEN-ARITH; V1-T3 records real fees | -- |
| R-45 | Light client "runs in a browser (wasm ...)" | FR-07 | Fact | Quoted from the light client docs. | PROVEN-SRC; phase 2 | -- |
| R-46 | Proposals pending at the same time use different cells where the multisig has them | FR-23 | Commitment | -- | P1-PRD only (not in the proposal's deliverable 4 text) | Only if two or more cells exist. |
| R-47 | Rust crate name `ringi` taken (103 downloads), so `ringi-check` | 4.2; Q-47 | Fact | DEC. | PROVEN-MEAS (rechecked in D2 file) | -- |

### B4. Release, success measures, risks (sections 12 to 15)

| Id | Claim (short) | Where | Type | Evidence now | Status | A reviewer would ask |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| R-48 | "Platform code signing is open. Apple $99 a year; Windows price UNKNOWN. Without them, members accept the system's warning once at install, which adds one step." | 12.1; Q-31 | Fact + Limit | D1 §7. | V3-C3 (costs and what each OS shows) | "One step" is wrong on current macOS and Windows: see V3-codesign.md. Text fix. Gemini point 3. |
| R-49 | FR-76: tampered download fails the documented signature check | FR-76 | Commitment | -- | P1-5; V3-C3 recommends the signature scheme | Which tool (minisign, GPG, cosign, sigstore)? Unspecified (GAP G-09). |
| R-50 | FR-78: reproducible builds [ASSUMPTION: achievable] | FR-78; 8.5 | Commitment on an assumption | None. Tauri and Electron builds are not byte-reproducible by default. | GAP G-10 (downgrade to "best effort" or drop the criterion) | Show one reproducible build before promising. |
| R-51 | FR-77: "a running app makes no request for code or updates" | FR-77; FR-01 | Commitment | Test is easy to write. | P1-PRD; V3-C1 prototype shows the pattern with a strict CSP | -- |
| R-52 | FR-01: "While running, the app contacts only the relays, chat webhook, git remote and CKB node or peers that the group or the member chose." | FR-01 | Commitment | -- | P1-PRD | Needs a network-capture test in phase 1. |
| R-53 | FR-79: one command runs every acceptance test on a local devnet "including the 44 vectors and the 18 attacks" | FR-79 | Commitment | -- | P1-5 | Testnet tests can't run on devnet; reword: devnet for everything that doesn't need the testnet. |
| R-54 | Success measures: send within seconds when "send when ready" is on; notice in minutes | 14 | Commitment | -- | P1-3, V1-T3 (time to commit), V2-B2 (delivery timing) | -- |
| R-55 | 6.2 "Gate: passes. ... Points: 15.5 of 19" | 6.2 | Fact (computed) | SUM rules: SHOULD 2, NICE 1, conditions half. | PROVEN-ARITH, not recomputed; design score | Rubric is ILE Labs' own. |
| R-56 | 10.3: real cases M: 4 Fixed, 11 Partly; stress 7 / 8 | 10.3 | Fact (design-stage) | BR, BS. Table row counts: 4+11 = 15; 7+8 = 15. | PROVEN-ARITH | Replayed by a reviewer, not by running code. Say so wherever the counts appear. |
| R-57 | 6.2: ratings per requirement ("Met", "Met with conditions") | 6.2 | Fact (design-stage) | D1 §5. | Design judgement; upgrade each to PROVEN as P1 tests pass | -- |
| R-58 | Q-01 to Q-47 are open questions | 15.1 | Limit | -- | See V3-unknowns.md (each [UNKNOWN] assigned) | -- |
| R-59 | Delivery risks: extension health, Ledger app with no release since 2023, old Ledger library last pushed 2020-11-18, extension last pushed 2026-03-10 | 15.2 | Fact | CONN §2.1, §3. | PROVEN-SRC (dated); read-only recheck in D2 file | -- |

---

## C. Counts

174 rows: 115 from the proposal (P-) and 59 from the PRD only (R-). A row with two statuses is counted under the first (for example "PROVEN-SRC; V1-T3" counts as proven now, because the source stands today and the test adds to it).

| Status of the 174 rows (by first status) | Rows |
| :-- | :-- |
| proven now | 84 |
| phase 1 acceptance test | 35 |
| planned test (V1, V2 or V3 file) | 38 |
| stated limit or commitment | 13 |
| unknown | 1 |
| other Out of scope for tests | 1 |
| gap | 2 |
| rows that name a gap (G-nn) | 6 |

Rows that name a gap: R-17, R-21, R-36, R-38, R-42, R-50.

The 16 gaps G-01 to G-16 in section D are the claims, or parts of claims, with no evidence and no planned test; several sit inside rows counted above as planned or proven, because only part of the claim is uncovered.

## D. Gaps: claims with no evidence and no planned test

| Gap | Claim | Why it is a gap | What closes it |
| :-- | :-- | :-- | :-- |
| G-01 | "Nothing expires" and 33-day holding survive on public relays (P-53, R-17) | No test can show a relay serves an event on day 33. NIP-11 `retention` is advertised, often empty. Publishing is not yet allowed. | Say it as a limit: relays are not relied on for 33 days; each wallet keeps copies and re-publishes (FR-26). Ask V2-B3 to record `retention` and `created_at_*` limits per relay. After approval, one real relay retention test. |
| G-02 | Members on different wallets co-sign one transaction (P-06) | V1-T3 signs each deployment with ckb-cli. Mixed signing (ckb-cli plus Neuron plus extension on one tx) is not a listed test. | Ask V1 to make one T3 transaction with signatures from two different tools (ckb-cli plus Neuron or the extension, run by a person under T11/T12). |
| G-03 | Genesis N greater than 10 rule (R-20, R-21, R-42) | The PRD's FR-46 test (9-of-15 genesis) is not in the proposal and not in V1. T3 uses 2-of-3. | Add a small testnet genesis 1-of-11 or 2-of-11 with the 11th member signing; record accept or reject. Or state the rule as source-only. |
| G-04 | U-12: members approve with 0 CKB (R-22) | Not recorded in T3 whether member keys held CKB. | Ask V1 to keep signer keys unfunded and record that. |
| G-05 | Relays "accept" 131,072 to 1,000,000 bytes (P-49) | Advertised limit only; actual acceptance needs publishing. | Reword to "advertise"; test on local relays now (V2-B2), on public relays after approval. |
| G-06 | USDI or any token on testnet (P-100) | USDI is mainnet. P1-1's "token amount" test needs a testnet token. | Phase 1: deploy a testnet sUDT. V1 can show one with the harness if time allows. Mainnet USDI script and decimals are read-only in V1-D1. |
| G-07 | A webhook post pings members' phones (P-51, R-36) | No real webhook is available; mock tests check format only. | Test once with a webhook ILE Labs provides. State as a condition until then. |
| G-08 | Duplicates of non-reminder notices (R-38) | V2-B7 simulates reminders only. | Ask V2-B7 to include "dead" and "ready" notices. Design fix: the notice includes a marker so wallets check receipts first. |
| G-09 | Release signature: which tool, key, trust root (P-02, R-49) | Text says "ILE Labs' signature" and nothing else. | V3-codesign.md recommends minisign or sigstore plus OS signing, key published in three places. |
| G-10 | Reproducible builds (R-50) | An ASSUMPTION with a phase 1 criterion. | Drop the criterion or make it best effort. |
| G-11 | Windows, macOS first-run experience as stated: "adds one step" (R-48) | The text is wrong for current OS versions. | V3-codesign.md; text fix. |
| G-12 | "A bad wallet release can't pass this check unless the checker is bad too" (P-74) | True only when the member runs the checker; the PRD says so, the proposal omits it. | Text fix. |
| G-13 | ckb-cli with a keystore account (not a key file) works for the signing command (P-34) | T24 and T3 plan use key files; real users hold keystore accounts. | One T3 run with a keystore account under `CKB_CLI_HOME`. |
| G-14 | ckb-cli tx signing refuses 2024 (P-17) and a `sign-data` signature never passes (P-78) | Both are code readings; neither has a run. | One negative run each in T4. |
| G-15 | Neuron and ckb-cli with 28-byte args (Q-09) | No planned test beyond ckb-cli message signing; Neuron's file path with a since is unknown. | State as UNKNOWN; T11 run by a person with a 28-byte genesis multisig. |
| G-16 | Spark's rate rule for paying in CKB (P-106) | Not cited. | Cite the Spark rule or delete the clause. |

## Changes from the internal version

One PRD claim is left out of this public copy and two are shortened, so the R- rows from R-15 on are renumbered and the counts in section C changed to match. Row R-56 gives the benchmark totals of the public replay files.
