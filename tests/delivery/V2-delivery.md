# V2: delivery and recovery (stage 4)

Written 2026-12-08 for ILE Labs. Track V2 of stage 4: B1 to B7, and answers to three open questions: reminder deduplication, event kinds and receipt chatter, and recovery and delivery.

**FR numbers** (FR-25, FR-26, FR-27, FR-30) are requirements in ILE Labs' draft requirements for Ringi's first phase, which aren't published. Where a result depends on one, the text quotes it.

**Every result here is "shown with the harness"**: prototype code in [harness/](harness/) (Node, nostr-tools, CCC, ckb-cli v2.0.0, a small relay written for the test). It is not Ringi. Nothing was published to a public Nostr relay; only NIP-11 documents were read. Only a local mock stood in for Discord. All keys were throwaway and made in memory for each run.

**Summary of what was found** (details below; a result that failed is reported as a failure):
- **Protocol:** outer kind 1059, seal 13, inner rumor kind 4437 (unclaimed in both published kind lists); 302-byte signed binding; receipts, markers and chunking specified (B1).
- **Delivery, local relays:** converged with one or two relays down, with silent droppers, and when relays lose everything, provided some holder's wallet is open to re-send; with all relays down, or all silently dropping, files finish the group (7 actions for 3-of-5, 25 for 9-of-15 per spend). Real-time 9-of-15 runs hit harness time-outs; virtual time shows convergence (B2).
- **Receipts:** throttling cuts wraps published in a 9-of-15 by the factor shown in B2.3.
- **Public relays (new, approved):** advertised limits overstate what is accepted. nos.lol and nostr.mom advertise 131,072 and accept about 55 KB wraps, so a 733 KB sheet is about 36 chunks. damus.io rate-limits a 15-wrap burst and nostr.net and damus.io accepted but did not serve wraps back. **Retention is not shown** (B3.2).
- **Recovery:** a wiped device recovers pending items in 3 deliberate actions when a peer's wallet is open; **one check failed**: the elected-resender economy test (R1: 12 re-sends where 3 were needed, because receipts arrive after the election step; the harness result is 4x not 1x) (B4.4).
- **Reminders and notices:** marker + jitter + settle window gives 0.00% duplicates for reminders (shared relay, opens within 10 min), "ready" and "dead" notices; with wallets that cannot reach each other every wallet posts.
- **Follow-ups (2026-12-08/09):** the resend election was redesigned (3.4x and 4.8x down to 1.00x, B4.5); reads on relay.nostr.net need AUTH that the relay cannot complete, and damus.io serves nothing without asking for AUTH (B3.3); the real-time 9-of-15 scenarios were run on a Linux server (B2.1c); real Discord was tested with two webhooks: 5-per-second bucket confirmed, a per-channel limit near 30 posts in 20 s found, deduplication gave 1 message per event against 3 without, rotation and deletion worked (B6.4).

## Method, tools and reproduction

- **Versions:** node v24.11.1; nostr-tools 2.26.1; ws 8.23.1; @ckb-ccc/core 1.24.0; ckb-cli 2.0.0 (80efc21 2025-12-03). Run on 2026-12-08, UTC timestamps in the raw files. Machine: Windows 11, shared with the other stage 4 tracks while the tests ran, so times are indicative.
- **Relays:** three local relays on 127.0.0.1 (`lib/relay.js`, class `WsRelay`: NIP-01 EVENT/REQ/CLOSE/OK/EOSE, NIP-11, NIP-40 expiry, optional message cap, silent-drop and rate-limit modes), one WebSocket server each. Cross-checked with an independent client (`nostr-tools`' own `Relay` class) in `b2_conformance.mjs`. Count simulations use the same relay logic in memory (`MemClient`) with a virtual clock.
- **Wallets:** `lib/wallet.js` simulates a member's wallet's transport and local state only (no UI, no transaction building). Signature records are real recoverable CKB signatures over a stand-in message.
- **Reproduce:** `cd tests/delivery/harness && bash run_all.sh` runs everything in order and writes `raw/*console.txt` and `*.json`. `b2_files.mjs` is run on its own. Single tests: `node b1_spec.mjs`, `b2_delivery.mjs`, `b2_counts.mjs`, `b2_files.mjs`, `b4_recovery.mjs`, `b5_rule.mjs`, `b6_webhook.mjs`, `b7_sim.mjs`, `b7_e2e.mjs`. `env.sh` sets the work folder (`RINGI_V2_WORK`), `CKB_CLI_HOME` (inside it) and the ckb-cli path.
- **Pass criteria were fixed before the run** and are in each test file's checks; every check prints PASS or FAIL.

## B1. The Nostr protocol spec

### B1.1 Layers

| Layer | Kind | Who signs | Content | Tags |
|---|---|---|---|---|
| **Gift wrap** (outer) | **1059**, unchanged so relays treat it as any wrap | A fresh random one-time key per wrap | NIP-44 v2 of the seal's JSON | `["p", <recipient's messaging key>]`; plus `["expiration", <unix s>]` **only on receipts and reminder markers** |
| **Seal** | 13 | The sender's messaging key | NIP-44 v2 of the rumor's JSON | none |
| **Rumor** (inner, unsigned) | **4437** (this decision) | nobody | JSON `{"v":1,"type":...}` | `["g", <first 16 hex of the group's lock args>]`, `["t", <item type>]` |

Rules: one wrap per member (N − 1 others) **and one for the sender** (so a second device of the same member sees it); NIP-44 v2 with the library's conversation keys; wrap `created_at` is up to 2 days in the past (NIP-59) so a reader requests without a `since`, or with `since` set 2 days plus a margin before the last read; a reader **drops a wrap it has seen** (by wrap id) before decrypting it, because three relays deliver three copies; the rumor's author must equal the seal's key; items from a key that is not a bound member's current key are held aside (bounded to 500) and merged only if a binding that makes them valid arrives.

**Kind choice.** 4437 is in neither the NIPs README kind table (216 kinds, commit `7b2b4633a3`, 2026-12-02) nor `registry-of-kinds` `schema.yaml` (285 kinds, commit `204f47cd`, 2026-11-02): the check is in `b1_spec.mjs` and the two files' checksums are in the log. It sits in the regular range (1000 to 9999), so no replaceable or ephemeral semantics apply to it even if it were ever published unwrapped.

### B1.2 Items (JSON in the rumor's content)

| Item | `type` | Fields | Notes |
|---|---|---|---|
| **Proposal** (small) | `proposal` | `pid`, `d` (base64 of the sheet) | `pid` = sha-256 hex of the sheet bytes in the harness (the real design uses the unsigned id) |
| **Proposal** (chunked) | `chunk` | `pid`, `i`, `n`, `z` (0 raw, 1 raw-deflate), `d` (base64 slice) | The reader rebuilds, inflates if `z`, and requires the hash to equal `pid`. Chunk size is chosen so that the largest wrap stays within the smallest `max_message_length` of the group's relays |
| **Signature record** | `sig` | `pid`, `m` (member index), `sig` (65-byte recoverable signature, hex) | Self-verifying: recovered key's hash must be member `m`'s |
| **Inventory / receipt** | `receipt` | `ts`, `inv` {pid first 16 hex: `p:1` or `n`,`c` (chunk numbers) and `s` (signer indexes)}, `bnd` {member index: date of the binding held} | Never stored as inventory; only the newest per member is kept. Expires after 48 h |
| **Binding** | `binding` | `b` = {`v`,`group`,`nostr`,`date`,`sig`} (302 bytes) | Self-authenticating; may be forwarded by any member |
| **Reminder marker** | `reminder` | `pid`, `slot`, `kind` (`claim`, `done`, `void`), `by`, `t` | Expires after 48 h |
| Cancel notice | `cancel` | `pid`, `why` | As D2 |
| Card update | `card` | `rev`, `webhook` | Webhook rotation (B6) |

### B1.3 Checks run

| Result | Check |
|---|---|
| PASS | NIP-44 v2 get_conversation_key vectors |
| PASS | NIP-44 v2 encrypt/decrypt vectors (byte-exact) |
| PASS | NIP-44 v2 invalid-decrypt vectors rejected |
| PASS | rumor kind 4437 absent from NIPs README kind table (216 kinds) and registry-of-kinds schema.yaml (285 kinds) |
| PASS | outer wrap 1059 and seal 13 are in the published list |
| PASS | outer event is kind 1059, tagged [p, recipient], signed by a random one-time key (not the sender) |
| PASS | unwrap returns the item and the sealing key |
| PASS | a seal whose key differs from the rumor's author is refused (NIP-17 MUST) |
| PASS | binding JSON size (review says about 300-400 bytes) |
| PASS | binding signed by CCC signMessage verifies and names member 0 |
| PASS | ckb-cli v2.0.0 util sign-data --recoverable over the binding text: signature accepted and byte-identical to CCC's |
| PASS | binding signed by a non-member key is refused |
| PASS | binding with the nostr key swapped after signing is refused |
| PASS | binding replayed into another group (different M) is refused |
| PASS | a binding signature offered over any other 32-byte message (a payment's lock message) recovers a different key, so the lock rejects it |
| PASS | 733 KB synthetic sheet splits, every wrap within the relay's limit, and reassembles byte-identically |
| PASS | nostr-tools 2.26.1 encrypts/decrypts a 70,000-byte NIP-44 plaintext (extended length prefix); older libraries cap at 65,535 |

### B1.4 Sizes (bytes of the `EVENT` message to a relay, measured)

| Group | Item | Rumor content | Wrap sent to a relay |
|---|---|---|---|
| 3-of-5 | signature | 238 | 2,223 |
| 3-of-5 | binding | 331 | 2,567 |
| 3-of-5 | sheet (2,371 B payout) | 3,269 | 8,711 |
| 3-of-5 | receipt (1 proposal, all sigs) | 214 | 2,223 |
| 3-of-5 | reminder | 129 | 2,223 |
| 3-of-5 | cancel | 115 | 1,883 |
| 9-of-15 | signature | 238 | 2,223 |
| 9-of-15 | binding | 331 | 2,567 |
| 9-of-15 | sheet (2,371 B payout) | 3,269 | 8,711 |
| 9-of-15 | receipt (1 proposal, all sigs) | 501 | 2,907 |
| 9-of-15 | reminder | 129 | 2,223 |
| 9-of-15 | cancel | 115 | 1,883 |

A 2,371-byte sheet is 8,711 bytes on the wire per recipient. The wraps carry no `p` tag per other member, unlike NIP-17 chat rumors; D2's size table assumed one, so these are smaller than D2's 4,616 to 8,712.

### B1.5 Chunking a 733 KB sheet (synthetic sheet of 733,016 bytes; the real PR #34 sheet is 733,078 bytes)

| Relay message limit | Raw bytes per chunk | Chunks | Wraps for 15 members | Largest wrap (bytes) | Fits | Rebuilds byte-identical |
|---|---|---|---|---|---|---|
| 131072 | 41,859 | 18 | 270 | 109,751 | yes | yes |
| 131072 +deflate | 41,859 | 10 | 150 | 109,751 | yes | yes |
| 524288 | 168,303 | 5 | 75 | 437,431 | yes | yes |
| 1000000 | 336,894 | 3 | 45 | 874,335 | yes | yes |
| 65536-safe | 20,785 | 36 | 540 | 55,131 | yes | yes |

- **With deflate** on this synthetic sheet (hex-in-JSON of random bytes, which compresses to about 54%): 10 chunks instead of 18 for 131,072-byte relays. A real sheet's ratio is **[UNKNOWN]**; the synthetic one is a stand-in.
- **Libraries that still cap NIP-44 plaintext at 65,535 bytes** (`b1b_legacycap.mjs`): the seal's JSON is the wrap layer's plaintext, so chunks must be at most **30,435** raw bytes; the 733 KB sheet then needs **25 chunks** (375 wraps for 15 members), against 20 chunks in D2's estimate. nostr-tools 2.26.1 does not have the cap (shown: a 70,000-byte plaintext round-trips).
- D2's figure of 14 chunks for 131,072-byte relays was **18 when measured**, because NIP-44 pads each layer up and the three layers add base64 expansion each time.

## B2. Delivery over three local relays

Real WebSocket relays on 127.0.0.1. **Policy values are scaled** (timers of minutes in production are fractions of a second to seconds here): 3-of-5 uses receipt quiet period and cooldown 300 ms, re-send step 900 ms, grace 1.5 s; 9-of-15 uses 1.5 s, 4 s and 6 s because 15 wallets and 3 relays share one process. Convergence means every open wallet holds the sheet and at least one signature (proposal phase), then M signatures (signature phase); the M − 1 further members sign one after another, each as soon as the sheet reaches it.

### B2.1 Delivery and failure scenarios (`b2_delivery.mjs`)

| Group | Scenario | Relays up at open | Proposal converged (ms) | M signatures converged (ms) | Proposal wraps | Sig wraps | Receipt wraps | All wraps published | Items re-sent | Duplicate wraps received | Result |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 3-of-5 | baseline: 3 relays up | 3 | 3,506 | 2,814 | 5 | 19 | 68 | 92 | 4 | 142 | PASS |
| 3-of-5 | one relay down before the proposal | 2 | 1,214 | 402 | 5 | 19 | 28 | 52 | 4 | 49 | PASS |
| 3-of-5 | two relays down before the proposal | 1 | 978 | 267 | 5 | 19 | 20 | 44 | 4 | 0 | PASS |
| 3-of-5 | one relay silently drops everything (acks OK) | 3 | 1,156 | 518 | 5 | 19 | 28 | 52 | 4 | 49 | PASS |
| 3-of-5 | two relays silently drop everything | 3 | 1,062 | 421 | 5 | 23 | 20 | 48 | 8 | 0 | PASS |
| 3-of-5 | all 3 relays drop 50% of events silently | 3 | 1,383 | 4,683 | 5 | 22 | 92 | 119 | 7 | 79 | PASS |
| 3-of-5 | last 2 wallets open only after the proposal is out (relays kept events) | 3 | 1,508 | 559 | 5 | 17 | 24 | 46 | 2 | 89 | PASS |
| 9-of-15 | baseline: 3 relays up | 3 | 12,412 | 38,407 | 15 | 239 | 1442 | 1696 | 104 | 2736 | PASS |
| 9-of-15 | one relay down before the proposal | 2 | 12,042 | 10,173 | 15 | 177 | 532 | 724 | 42 | 697 | PASS |
| 9-of-15 | two relays down before the proposal | 1 | 9,187 | 11,130 | 15 | 188 | 574 | 777 | 53 | 0 | PASS |
| 9-of-15 | one relay silently drops everything (acks OK) | 3 | 11,523 | 64,022 | 15 | 461 | 1974 | 2450 | 326 | 2050 | PASS |
| 9-of-15 | two relays silently drop everything | 3 | 16,044 | 60,484 | 15 | 336 | 1792 | 2143 | 201 | 0 | PASS |
| 9-of-15 | all 3 relays drop 50% of events silently | 3 | 16,140 | not converged | 15 | 1406 | 3999 | 5420 | 1271 | 3022 | FAIL |
| 9-of-15 | last 2 wallets open only after the proposal is out (relays kept events) | 3 | not converged | not converged | 15 | 186 | 666 | 867 | 51 | 1686 | FAIL |
| 3-of-5 | relays lose all events (restart empty) before late wallets open | 3 | 5,225 | 381 | 6 | 18 | 32 | 56 | 4 | 99 | PASS |
| 9-of-15 | relays lose all events (restart empty) before late wallets open | 3 | not converged | not converged | 15 | 174 | 716 | 905 | 39 | 1762 | FAIL |
| 3-of-5 | 733 KB sheet (synthetic), relays cap messages at 131,072 B | 3 | 65,057 | 353 | 0 | 83 | 196 | 968 | 667 | 1933 | PASS |

**Real-time result, stated plainly.** In real time on a laptop, the 3-of-5 runs converged in every scenario. The 9-of-15 runs converged in 7 of 9 scenarios; the two that did not ("all 3 relays drop 50% silently", "late wallets open", "relays lose every event") hit the 20 to 40 s test timeout while one process was doing the cryptography for 15 wallets (about 22 ms to wrap and 29 ms to unwrap each wrap), so these are **harness time-outs, not protocol results**. The same scenarios were therefore re-run on a Linux server in real time (B2.1c: all 17 scenarios converged) and in virtual time (B2.1b), where the policy values are the real ones and CPU time does not matter.

*How to read it:* ideal wraps are N for the proposal, and N per signature. 3-of-5: 5 proposal wraps and 15 signature wraps (3 signatures). 9-of-15: 15 and 135. Receipts are the cost of repair; in an always-open run they dominate (B2.3). Wall-clock numbers for 9-of-15 are CPU-bound in one process (wrapping about 22 ms, unwrapping about 29 ms per wrap) and are **not** per-device times.

#### B2.1b Same scenarios in virtual time (`b2_virtual.mjs`), real policy values

Receipt quiet period and cooldown 5 min, grace 30 s, re-send step 30 s, repeat gap 10 min (doubling), heartbeat 10 min. Each other signer signs 2 minutes after the sheet reaches them. Times are virtual minutes after the proposal. The last row is a 733 KB sheet in chunks.

| Group | Scenario | All wallets complete | All hold the sheet (min after proposal) | All hold M signatures (min) | Proposal/chunk wraps | Sig wraps | Receipt wraps | All wraps | Ideal (N + N*M) | Re-sent | Unconfirmed members listed by proposer |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 3-of-5 | baseline: 3 relays up | yes | 0 | 2.2 | 5 | 15 | 20 | 40 | 20 | 0 | 0 |
| 3-of-5 | one relay down | yes | 0 | 2.2 | 5 | 15 | 20 | 40 | 20 | 0 | 0 |
| 3-of-5 | two relays down | yes | 0 | 2.2 | 5 | 15 | 20 | 40 | 20 | 0 | 0 |
| 3-of-5 | one relay drops silently (acks OK) | yes | 0 | 2.2 | 5 | 15 | 20 | 40 | 20 | 0 | 0 |
| 3-of-5 | two relays drop silently | yes | 0 | 2.2 | 5 | 15 | 20 | 40 | 20 | 0 | 0 |
| 3-of-5 | all 3 relays drop 50% silently (heartbeat 10 min) | yes | 0 | 7.3 | 5 | 18 | 40 | 63 | 20 | 3 | 0 |
| 3-of-5 | two wallets open 10 min after the proposal | yes | 0 | 2.2 | 5 | 15 | 12 | 32 | 20 | 0 | 0 |
| 3-of-5 | relays lose every event before a late wallet opens | yes | 0 | 2.2 | 5 | 15 | 16 | 36 | 20 | 0 | 0 |
| 3-of-5 | all 3 relays silently drop everything (no wrap ever arrives) | NO (see text) | None | None | 5 | 5 | 20 | 30 | 20 | 0 | 4 |
| 9-of-15 | baseline: 3 relays up | yes | 0 | 2.2 | 15 | 135 | 210 | 360 | 150 | 0 | 0 |
| 9-of-15 | one relay down | yes | 0 | 2.2 | 15 | 135 | 210 | 360 | 150 | 0 | 0 |
| 9-of-15 | two relays down | yes | 0 | 2.2 | 15 | 135 | 210 | 360 | 150 | 0 | 0 |
| 9-of-15 | one relay drops silently (acks OK) | yes | 0 | 2.2 | 15 | 135 | 210 | 360 | 150 | 0 | 0 |
| 9-of-15 | two relays drop silently | yes | 0 | 2.2 | 15 | 135 | 210 | 360 | 150 | 0 | 0 |
| 9-of-15 | all 3 relays drop 50% silently (heartbeat 10 min) | yes | 9.3 | 9.8 | 21 | 259 | 415 | 695 | 150 | 130 | 0 |
| 9-of-15 | two wallets open 10 min after the proposal | yes | 0 | 2.2 | 15 | 135 | 182 | 332 | 150 | 0 | 0 |
| 9-of-15 | relays lose every event before a late wallet opens | yes | 0 | 2.2 | 15 | 135 | 196 | 346 | 150 | 0 | 0 |
| 9-of-15 | all 3 relays silently drop everything (no wrap ever arrives) | NO (see text) | None | None | 15 | 15 | 210 | 240 | 150 | 0 | 14 |
| 3-of-5 | 733 KB sheet in chunks (relays cap 131,072 bytes) | yes | 0 | 2.2 | 90 | 15 | 20 | 125 | 20 | 0 | 0 |

The scenario "all 3 relays silently drop everything" shows the limit: nothing arrives and nothing can be repaired; the only signal is that the proposer's wallet lists N - 1 members as unconfirmed (4 and 14). Files take over (B2.2). In the "all 3 relays drop 50%" row the 3-of-5 group needed 7.3 min and the 9-of-15 group 9.8 min, because each lost wrap waits for a receipt, a grace period and a re-send step.

#### B2.1c Real time on a Linux server (follow-up, same code as B2.1)

Run on a Linux server, in a throwaway folder (Node 22.22.1, 2 cores, 7.8 GB), the same `b2_delivery.mjs`, real WebSocket relays on 127.0.0.1, after the resend fix (B4.5). 9-of-15 policy values: quiet period and cooldown 1.5 s, re-send step 4 s, grace 6 s (the cryptography of 15 wallets runs in one process, so these are scaled, not the 5-minute production values). **These are real-time numbers; the virtual-time table above (B2.1b) uses production policy values and is a different measurement.**

| Group | Scenario | Proposal converged (ms) | M signatures converged (ms) | Proposal wraps | Sig wraps | Receipt wraps | All wraps | Items re-sent | Duplicate wraps received | Result |
|---|---|---|---|---|---|---|---|---|---|---|
| 3-of-5 | baseline: 3 relays up | 1,015 | 393 | 5 | 17 | 24 | 46 | 2 | 89 | PASS |
| 3-of-5 | one relay down before the proposal | 775 | 339 | 5 | 17 | 24 | 46 | 2 | 44 | PASS |
| 3-of-5 | two relays down before the proposal | 712 | 227 | 5 | 17 | 20 | 42 | 2 | 0 | PASS |
| 3-of-5 | one relay silently drops everything (acks OK) | 818 | 1,190 | 5 | 17 | 44 | 66 | 2 | 50 | PASS |
| 3-of-5 | two relays silently drop everything | 1,101 | 1,231 | 5 | 17 | 48 | 70 | 2 | 0 | PASS |
| 3-of-5 | all 3 relays drop 50% of events silently | 1,031 | 3,905 | 5 | 19 | 60 | 84 | 4 | 52 | PASS |
| 3-of-5 | last 2 wallets open only after the proposal is out (relays kept events) | 1,899 | 745 | 5 | 17 | 28 | 50 | 2 | 97 | PASS |
| 9-of-15 | baseline: 3 relays up | 1,646 | 3,205 | 15 | 138 | 210 | 363 | 3 | 713 | PASS |
| 9-of-15 | one relay down before the proposal | 1,531 | 5,299 | 15 | 140 | 210 | 365 | 5 | 352 | PASS |
| 9-of-15 | two relays down before the proposal | 1,702 | 2,720 | 15 | 136 | 210 | 361 | 1 | 0 | PASS |
| 9-of-15 | one relay silently drops everything (acks OK) | 1,642 | 3,599 | 15 | 142 | 210 | 367 | 7 | 353 | PASS |
| 9-of-15 | two relays silently drop everything | 2,870 | 5,842 | 15 | 137 | 210 | 362 | 2 | 0 | PASS |
| 9-of-15 | all 3 relays drop 50% of events silently | 30,942 | 68,391 | 16 | 195 | 2891 | 3102 | 61 | 1907 | PASS |
| 9-of-15 | last 2 wallets open only after the proposal is out (relays kept events) | 2,263 | 3,589 | 15 | 142 | 210 | 367 | 7 | 721 | PASS |
| 3-of-5 | relays lose all events (restart empty) before late wallets open | 7,889 | 550 | 6 | 17 | 32 | 55 | 3 | 96 | PASS |
| 9-of-15 | relays lose all events (restart empty) before late wallets open | 1,931 | 3,399 | 15 | 138 | 210 | 363 | 3 | 691 | PASS |
| 3-of-5 | 733 KB sheet (synthetic), relays cap messages at 131,072 B | 20,216 | 284 | 234 | 24 | 136 | 394 | 153 | 785 | PASS |

**Failures:**
- **One relay down:** converged; the wallets reported 2 of 3 relays up and published only to those.
- **Two relays down:** converged on the one relay left.
- **All relays down, where files take over:** `b2_files.mjs` (below).
- **A relay that drops silently:** a relay acknowledged every event and stored none; the other relays carried the items. With **two** such relays, one carried them. With **all three** dropping 50% of events, the receipts exposed the holes and the holders re-sent; this case needed a wallet heartbeat (an unchanged receipt re-sent every 2 s scaled; in production a few minutes while open), because a dropped re-send is otherwise never repeated.
- **Relays that lose everything** (restart empty): the late wallet's empty receipt makes an open holder re-send.
- **A relay that closes the connection on a message above its cap** (131,072 bytes, like strfry-based public relays): chunks that fit were delivered; an oversize wrap closes the connection, which the wallet counts as a failed publish.

### B2.2 All relays down, and every relay silently dropping (`b2_files.mjs`)

| Result | Test | Recorded |
|---|---|---|
| PASS | F1 3-of-5: every relay down: wallets report 0 relays up and queue the proposal | {"up": "0,0,0,0,0", "queuedWraps": 10} |
| PASS | F1 3-of-5: with every relay down the same group finishes with files and pasted text | {"ok": true, "ms": 313, "actions": {"share": 1, "openFile": 4, "copySig": 2, "pasteSig": 8}, "totalActions": 15, "fileBytes": 4562, "sigPasteBytes": 232} |
| PASS | F1 3-of-5: when the relays return, the queue is published at the next open | {"queuedBefore": 10, "wrapsPublishedLater": 5} |
| PASS | F2 3-of-5: every relay acknowledges and stores nothing: no member receives it, and the proposer's wallet lists the unconfirmed members | {"reached": 0, "unconfirmed": 4, "publishAck": 42, "note": "the relays said OK; only the missing receipts reveal it"} |
| PASS | F2 3-of-5: after the warning the group finishes with files | {"ok": true, "ms": 311, "actions": {"share": 1, "openFile": 4, "copySig": 2, "pasteSig": 8}, "totalActions": 15, "fileBytes": 4562, "sigPasteBytes": 232} |
| PASS | F1 9-of-15: every relay down: wallets report 0 relays up and queue the proposal | {"up": "0,0,0,0,0,0,0,0,0,0,0,0,0,0,0", "queuedWraps": 30} |
| PASS | F1 9-of-15: with every relay down the same group finishes with files and pasted text | {"ok": true, "ms": 3105, "actions": {"share": 1, "openFile": 14, "copySig": 8, "pasteSig": 112}, "totalActions": 135, "fileBytes": 8023, "sigPasteBytes": 232} |
| PASS | F1 9-of-15: when the relays return, the queue is published at the next open | {"queuedBefore": 30, "wrapsPublishedLater": 15} |
| PASS | F2 9-of-15: every relay acknowledges and stores nothing: no member receives it, and the proposer's wallet lists the unconfirmed members | {"reached": 0, "unconfirmed": 14, "publishAck": 132, "note": "the relays said OK; only the missing receipts reveal it"} |
| PASS | F2 9-of-15: after the warning the group finishes with files | {"ok": true, "ms": 4044, "actions": {"share": 1, "openFile": 14, "copySig": 8, "pasteSig": 112}, "totalActions": 135, "fileBytes": 8023, "sigPasteBytes": 232} |

**Files and text, by the numbers.** For the group to finish, only the *finalizer* needs M signatures. Per spend, deliberate actions: the proposer shares the file (1); each of the M − 1 other signers opens it (1) and copies their signature back (1); the finalizer pastes M − 1 signatures (M − 1). That is 1 + 3(M − 1) = **7 actions for a 3-of-5** and **25 for a 9-of-15**, with a 4,562-byte file for 3-of-5 and 8,023 bytes for 9-of-15. (The harness test above makes **every** wallet hold everything, which is 15 and 135 actions, and is not what a group needs to spend.)

**What this shows about silent drops.** When every relay accepts and stores nothing, the relay's `OK` says success. The only evidence is that no receipt comes back. The proposer's wallet lists the N − 1 members as unconfirmed after a time; the group is then on files. That is a stated limit, not a repaired one.

### B2.3 Event counts, with and without receipt throttling (`b2_counts.mjs`)

One proposal; every member opens the wallet 3 times a day at random times for 10 minutes over 72 virtual hours; each other member signs at their first open after seeing the proposal. In-memory relays, virtual clock, seed 5. A "wrap" is one gift wrap published; every wrap is written to the 3 relays. "Re-sent" counts items re-sent by the elected holder.

| Group | Policy | Wraps | Receipts | Signatures | Proposal | Re-sent | Relay writes | Held by relays at 72 h | MB to relays | Converged | Median hours |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 3-of-5 | ALWAYS (FR-26 as written) | 285 | 260 | 16 | 9 | 5 | 855 | 855 | 2.0 | 5/5 | 16.67 |
| 3-of-5 | THROTTLED (digest changed; quiet 5 min; cooldown 5 min) | 68 | 48 | 15 | 5 | 0 | 204 | 204 | 0.5 | 5/5 | 16.67 |
| 3-of-5 | THROTTLED, no resender election (every holder re-sends) | 68 | 48 | 15 | 5 | 0 | 204 | 204 | 0.5 | 5/5 | 16.67 |
| 3-of-5 | ALWAYS + expire after 48 h (NIP-40 on only) | 281 | 260 | 16 | 5 | 1 | 843 | 399 | 1.9 | 5/5 | 16.67 |
| 3-of-5 | THROTTLED + expire after 48 h | 68 | 48 | 15 | 5 | 0 | 204 | 60 | 0.5 | 5/5 | 16.67 |
| 3-of-5 | THROTTLED + after the open-time receipt, only to members heard from in the last 2 h + 48 h expiry | 68 | 48 | 15 | 5 | 0 | 204 | 60 | 0.5 | 5/5 | 16.67 |
| 9-of-15 | ALWAYS (FR-26 as written) | 4,319 | 3,962 | 331 | 26 | 207 | 12,957 | 12,957 | 29.8 | 15/15 | 16.67 |
| 9-of-15 | THROTTLED (digest changed; quiet 5 min; cooldown 5 min) | 710 | 560 | 135 | 15 | 0 | 2,130 | 2,130 | 4.9 | 15/15 | 16.67 |
| 9-of-15 | THROTTLED, no resender election (every holder re-sends) | 710 | 560 | 135 | 15 | 0 | 2,130 | 2,130 | 4.9 | 15/15 | 16.67 |
| 9-of-15 | ALWAYS + expire after 48 h (NIP-40 on only) | 4,341 | 3,962 | 342 | 37 | 229 | 13,023 | 4,581 | 30.0 | 15/15 | 16.67 |
| 9-of-15 | THROTTLED + expire after 48 h | 710 | 560 | 135 | 15 | 0 | 2,130 | 492 | 4.9 | 15/15 | 16.67 |
| 9-of-15 | THROTTLED + after the open-time receipt, only to members heard from in the last 2 h + 48 h expiry | 710 | 560 | 135 | 15 | 0 | 2,130 | 492 | 4.9 | 15/15 | 16.67 |

Sensitivity to how often members open (9-of-15):

| Case | All wraps | Receipts | Signature wraps | Converged |
|---|---|---|---|---|
| ALWAYS opens/day=1 | 2,957 | 2,730 | 199 | 15/15 |
| THROTTLED opens/day=1 | 682 | 532 | 135 | 15/15 |
| THROTTLED+ACTIVE-ONLY+TTL opens/day=1 | 682 | 532 | 135 | 15/15 |
| ALWAYS opens/day=3 | 4,339 | 3,962 | 332 | 15/15 |
| THROTTLED opens/day=3 | 710 | 560 | 135 | 15/15 |
| THROTTLED+ACTIVE-ONLY+TTL opens/day=3 | 710 | 560 | 135 | 15/15 |
| ALWAYS opens/day=10 | 8,208 | 7,882 | 295 | 15/15 |
| THROTTLED opens/day=10 | 836 | 686 | 135 | 15/15 |
| THROTTLED+ACTIVE-ONLY+TTL opens/day=10 | 836 | 686 | 135 | 15/15 |

The ideal for a 9-of-15 is 15 proposal wraps and 135 signature wraps (9 signatures to 15 members): 150. The remainder is receipts and repair.

### B2.4 Re-sending, and the time to converge

- **Mechanism (shown):** a receipt lists what a wallet holds. A holder that sees a member's receipt lacking an item, *and* has held the item longer than a grace period before the receipt arrived (so items still in flight are not re-sent), is a candidate. The candidates are ranked by a hash of (item, member, holder) among members heard from recently; rank 0 sends after one step, rank 1 after two, and so on, and each checks the member's newer receipt before sending. A repeated send of the same item to the same member waits 1, 2, 4, 8, 16 times the base gap.
- **What testing changed:** the first version re-sent on every receipt and, with 15 wallets, fed itself (over a thousand re-sends where none were needed; that run's console was overwritten by later runs). The grace period, the elected sender and the back-off are what stopped it. Duplicates are still possible when delivery is slower than the grace period; they are harmless (merging is idempotent) but cost one wrap each.
- **Time to converge** after a wiped device re-binds: 430 ms (B4.4 R1), after a late open: see the "last 2 wallets open only after the proposal is out" rows above. In production the time is the receipt delay plus the re-send step: with a 5-minute quiet period and a 30-second step, **minutes, not milliseconds**, once a holder's wallet is open.

### B2.5 Cross-check of the harness relay

| Result | Check |
|---|---|
| PASS | nostr-tools Relay client publishes a gift wrap (OK true) and receives it on a #p subscription |
| PASS | publishing the same wrap again is acknowledged as a duplicate, stored once |
| PASS | the receiving side unwraps what the independent client received |
| PASS | a wrap larger than max_message_length is refused (the connection is closed by the 131,072-byte payload cap, as strfry-based public relays do) |
| PASS | NIP-11 document served with limitation.max_message_length |

## B3. Public relays

### B3.1 What the relays advertise (NIP-11, read-only)

Part 1 (NIP-11) is read-only: HTTPS GET with `Accept: application/nostr+json`, `User-Agent: research-check/1.0`), on 2026-12-08 between 08:35 and 08:55 UTC. Part 2 (B3.2, below) publishes encrypted test events to public relays, which ILE Labs approved on 2026-12-08. Raw NIP-11 documents: `raw/nip11/<host>.json`. Command, per host:

```
curl -s -m 25 -A "research-check/1.0" -H "Accept: application/nostr+json" -o <host>.json https://<host>/
```

| Relay | Software (as stated) | max_message_length | max_event_tags | max_subscriptions | auth_required | payment_required | restricted_writes | min_pow | created_at limits (lower / upper, s) | NIP-59 listed? | Retention stated? |
|---|---|---|---|---|---|---|---|---|---|---|---|
| nos.lol | strfry 1.1.3 | 131,072 | not stated | 200 | not stated | not stated | not stated | not stated | not stated | no | no |
| nostr.mom | strfry 1.1.3 | 131,072 | not stated | 200 | not stated | not stated | not stated | not stated | not stated | no | no |
| offchain.pub | strfry 1.1.3 | 131,072 | not stated | 20 | not stated | not stated | not stated | not stated | not stated | no | no |
| nostr.bitcoiner.social | strfry 1.1.3 | 131,072 | not stated | 20 | not stated | not stated | not stated | not stated | not stated | no | no |
| relay.damus.io | strfry 1.1.0 (git) | 1,000,000 | not stated | 200 | not stated | not stated | not stated | not stated | not stated | yes (59) | no |
| relay.nostr.net | strfry 1.1.2 (git) | 262,144 | not stated | 100 | not stated | not stated | not stated | not stated | not stated | yes (59) | no |
| relay.primal.net | strfry 1.1.3 | 1,000,000 | not stated | 20 | not stated | not stated | not stated | not stated | not stated | no | no |
| relay.snort.social | memlay 0.2.0 ("in-memory") | 524,288 | not stated | 300 | not stated | not stated | not stated | not stated | not stated | no | no; also `idle_timeout` 10 |
| nostr.wine | nostr.wine 0.3.3 | 524,288 | 4,000 | 50 | false | **true** (admission 18,888,000 msats) | **true** | 0 | 94,608,000 / 300 | no (lists 42) | no |
| purplepag.es | purplepag.es 0.2.0 | 131,072 (`max_content_length`) | 2,000 | 50 | false | false | false | not stated | 0 / 0 | no | no |

Not reachable on 2026-12-08: `relay.nostr.band` (timeout, two tries) and `nostr-pub.wellorder.net` (HTTP 503). `relay.snort.social` timed out once and answered on the second try.

**What the documents show:**
1. **Size, as advertised.** Every free relay advertises at least 131,072 bytes. **Advertised is not accepted (G-05):** B3.2 measured nos.lol and nostr.mom, which advertise 131,072, refusing any event above about 65,536 bytes ("event too large: 76965"). Measured limits, not advertised ones, set the chunk size.
2. **No document states retention or a rate limit (G-01: recorded).** The `retention` field is absent from all ten raw documents (`raw/nip11/`, grep `retention` returns nothing). NIP-11's `retention` field is absent on all ten, and none lists a write-rate limit. So **how long a public relay keeps a kind-1059 wrap, and how many wraps it takes per minute, can only be learned by a publishing test** (plan below). The 33-day holding claim (U-05) therefore rests on local copies and re-sending, as D2 states, and not on relays.
3. **relay.snort.social runs an in-memory relay** (memlay). A restart empties it. It is a poor default for a group card; it is also the relay where a test of "relay lost everything" is most likely to be met in practice (B2 shows that case is repaired by peers' re-sends, when some member's wallet is open).
4. **NIP-59 is listed by only two of ten** (relay.damus.io, relay.nostr.net). NIP-11 lists are incomplete: the live test (B3.2) shows kind-1059 wraps from random one-time keys **accepted** by nos.lol, nostr.mom, relay.nostr.net and relay.snort.social, which do not all list NIP-59.
5. **nostr.wine is not usable as a default.** `payment_required` and `restricted_writes` are both true. A wrap's author is a fresh random key each time, so a relay that admits only paid or listed authors cannot accept it *(conclusion; to be confirmed by the test, with ILE Labs' approval of a payment)*. A group may still pay for a relay that admits by the recipient's key through NIP-42 AUTH; that is a different mechanism and is not tested.
6. **purplepag.es** is a profile and relay-list indexer. It is relevant only for finding members' kind-10050 inbox relay lists, not for carrying wraps.
7. **`created_at` limits.** nostr.wine rejects events more than 300 s in the future and more than 94,608,000 s (3 years) in the past. NIP-59 puts wrap timestamps up to 2 days in the past, which is inside that window. Ringi's wraps use only past timestamps *(shown with the harness: `created_at` of the wrap is `now - random(0..2 days)`)*.

### B3.2 What was measured on public relays (2026-12-08, approved by ILE Labs)

**What was published.** Only encrypted kind-1059 gift wraps, signed by one-time random keys, wrapping synthetic items (random bytes) sent to throwaway recipient keys whose secrets were never stored and are gone. No names, addresses or payment data. Relays used (in order): relay.damus.io, nos.lol, relay.primal.net, nostr.mom, offchain.pub, relay.nostr.net, relay.snort.social. Nothing was sent to nostr.wine, purplepag.es, relay.nostr.band or wellorder.

**Runs.** Three runs, all from `b3_public.mjs` (`node b3_public.mjs`, Node 24, nostr-tools 2.26.1, a plain WebSocket client):
- *Run 0 (21 events, nos.lol only):* a check of the script. Ids in `raw/b3-public-publish-run0-noslol-only.json`.
- *Run 1 (about 150 events):* the full set on seven relays. The script hung on a read at the last relay before it saved, so **the ids of run 1 were lost**; the console is kept (`b3-public-run1-console-ids-lost.txt`). Run 1 found two relays that refuse these events: **relay.primal.net** (publish timeout after 20 s) and **offchain.pub** (`Policy violated and pubkey is not in our web of trust.`), and both were dropped from run 2.
- *Run 2 (185 events attempted, 180 accepted):* five relays, with incremental saving. **Every event id, `created_at`, size, reply and publish time is in `raw/b3-public-publish.json`.** Total published across runs: about 356 events, roughly 20 MB of encrypted test data. Run 2 started 2026-12-08T20:22:24.058Z and ended 2026-12-08T20:26:15.510Z.

**Measured, per relay (run 2).**

| Relay | Payout-sized wrap (accepted) | 15-member burst, back to back | Largest wrap accepted (bytes on the wire) | 733,078-byte sheet as chunks | OK reply / subscriber sees it (ms) | Read back by id 2 s later | Events accepted/attempted | Stopped / refusals |
|---|---|---|---|---|---|---|---|---|
| relay.damus.io | True (7,343 B, 366 ms) | 4/5 in 1,935 ms | none | not run | n/a | 0/5 | 5/6 | stopped at 'burst-sig': rate-limited: you are noting too much; latency probe failed: connect failed: Unexpected server response: 503 |
| nos.lol | True (7,343 B, 257 ms) | 15/15 in 5,227 ms | 55,131 ok; refused 76,975 | 35/35 chunks of about 55,131 B in 13.4 s | 224 / 323 | 53/53 | 54/55 | first refused size 76975: invalid: event too large: 76965 |
| nostr.mom | True (7,343 B, 234 ms) | 15/15 in 3,785 ms | 55,131 ok; refused 76,975 | 35/35 chunks of about 55,131 B in 13.7 s | 228 / 309 | 53/53 | 54/55 | first refused size 76975: invalid: event too large: 76965 |
| relay.nostr.net | True (7,343 B, 366 ms) | 15/15 in 4,205 ms | 109,751 ok; refused 306,359 | 18/18 chunks of about 109,751 B in 27.4 s | 333 / None | 0/38 | 39/40 | first refused size 306359: invalid: event too large: 306349; latency probe: no EOSE within 8 s on a #p subscription for kind 1059 (relay may require AUTH to rea |
| relay.snort.social | True (7,343 B, 222 ms) | 15/15 in 3,117 ms | 306,359 ok; refused 874,335 | 7/7 chunks of about 306,359 B in 4.3 s | n/a | 24/28 | 28/29 | first refused size 874335: ERR connection closed 1006; latency probe failed: publish timeout |

**Read this table as measured, not advertised (G-05):**
1. **Accepted size is smaller than advertised on the two relays that publish a 131,072 limit.** nos.lol and nostr.mom both advertise 131,072 bytes and both refused a 76,975-byte wrap with `invalid: event too large: 76965`; the largest wrap they accepted was 55,131 bytes. The refusal text reports the event size, so their limit lies between 55,131 and 76,965 bytes (consistent with an event limit of 65,536). relay.nostr.net advertises 262,144 and accepted 109,751 but refused 306,349 (above its advertised limit). relay.snort.social advertises 524,288 and accepted 306,359; at 874,335 the connection closed with code 1006 (no reply). So **the chunk size for a 733,078-byte sheet is set by the smallest measured limit, about 55 KB of wrap (20,785 raw bytes): 36 chunks, or 540 wraps for 15 members**, and not the 18 chunks that the advertised 131,072 gave. Over the 35-chunk runs on nos.lol and nostr.mom all chunks were accepted.
2. **Rate limit hit:** relay.damus.io answered `rate-limited: you are noting too much` on the 5th and 6th event of a back-to-back burst in two runs (after 6 and 5 accepted events), and then refused connections with HTTP 503 about 20 minutes later. So **a 15-member burst does not fit damus.io**. nos.lol, nostr.mom, relay.nostr.net and relay.snort.social took all 15 wraps back to back in 3 to 6 s without a limit reply (damus.io is therefore not a usable default for a 9-of-15 group; spacing the sends was not tried).
3. **Accepted is not the same as readable back.** Read back by event id 2 s after publishing and again at the re-check (`raw/b3-recheck-*.json`; the laptop clock was not reliable across the session, so use the timestamps inside those files): nos.lol and nostr.mom returned **every** event, all sizes, including all 35 chunks. **relay.nostr.net and relay.damus.io returned none** of the accepted events, though they replied `OK true` (a `#p` subscription for kind 1059 on nostr.net got no end-of-stored-events reply within 8 s, which fits a relay that requires NIP-42 AUTH to read gift wraps; this was not confirmed). relay.snort.social, an in-memory relay, returned 24 of 28 at 2 s, then 15 and 17 of 28 at two later re-checks (the count went up and down between reads), and never the 7 large chunks or the payout wrap in the re-checks. So a relay that says OK may not serve the wrap back, and only the receipts would show it (the silent-drop case, now seen on real relays).
4. **Delivery latency (publish `OK` and subscriber seeing the event):** nos.lol 224 ms and 323 ms; nostr.mom 228 ms and 309 ms; relay.nostr.net `OK` in 333 ms and the subscriber never saw it; relay.snort.social and relay.damus.io probes failed (publish timeout; HTTP 503). Burst: 15 wraps in 3.1 s to 5.2 s on four relays (about 0.2 to 0.35 s each, sequential, one connection). Chunk uploads: 35 chunks in 13.4 s (nos.lol), 13.7 s (nostr.mom), 18 chunks of about 110 KB in 27.4 s (nostr.net), 7 chunks in 4.3 s (snort).
5. **Retention beyond a few minutes is not shown.** The only shown figure is that nos.lol and nostr.mom still served 100% of their events at the re-check. Re-run `node b3_recheck.mjs` before submission (it reads every accepted id from the raw files) and, if possible, on day 33, 2027-01-10. **Wallets must not depend on relays for 33 days**: they keep their own copies and publish again (G-01, stated as a limit).
6. **Relay set.** Of seven relays tried, **two served the group's pattern fully** (nos.lol and nostr.mom, both strfry, event limit about 65 KB, no rate limit hit), one served it partly (snort, in memory), and four failed or restricted it (damus.io rate limit and no read-back, nostr.net no read-back, primal.net timeout, offchain.pub web-of-trust only). FR-25's default of "at least three relays from different operators measured to accept at least 524,288 bytes" **cannot be met from this list**: no relay accepted more than about 300 KB and the two that serve reads reliably cap at about 55 KB. The default should be restated as "measured to accept and serve back wraps of at least 55,131 bytes", and the group card should record the measured limit.

**G-01 as a limit (for the requirements).** *Public relays state no retention (the NIP-11 `retention` field is absent on all ten documents read) and none was measured beyond the test window. A wallet therefore relies on its own copy and on publishing again, never on a relay still holding an event on day 33.*

### B3.3 Does reading need NIP-42 AUTH? (`b3_auth.mjs`, follow-up test)

For each relay: one fresh throwaway recipient key, one small wrap published (one event per relay per run), then a second connection reads as that recipient. Every raw relay message is logged in `raw/b3-auth-test-*.json`. Same approval and rules as B3.2.

| Relay | Publish reply | AUTH challenge offered | Read by recipient key `#p`, no AUTH | Read by id, no AUTH | AUTH as the recipient key | Read after AUTH |
|---|---|---|---|---|---|---|
| relay.nostr.net | [true,""] | yes | CLOSED ERROR: auth-required: requested filter requires authentication (0 events) | EOSE | [false,"error: relay needs serviceUrl to be configured before AUTH can work"] | CLOSED ERROR: auth-required: requested filter requires authentication |
| relay.damus.io | [true,""] | no | EOSE (0 events) | EOSE | not attempted (no challenge) | n/a |
| nostr.bitcoiner.social | [true,""] | no | EOSE (1 events) | EOSE | not attempted (no challenge) | n/a |
| relay.primal.net | no OK within 15 s | no | EOSE (0 events) | EOSE | not attempted (no challenge) | n/a |
| nos.lol | [true,""] | no | EOSE (1 events) | EOSE | not attempted (no challenge) | n/a |

**Findings, as measured:**
1. **relay.nostr.net requires AUTH to read gift wraps, and AUTH does not work there.** A `kinds:[1059], #p:[recipient]` request is answered `CLOSED ... auth-required: requested filter requires authentication`. Answering its challenge with a NIP-42 event signed by the recipient key gets `OK false: error: relay needs serviceUrl to be configured before AUTH can work`: the relay's own configuration is incomplete, so **no client can read wraps there on 2026-12-08**, with or without NIP-42. That explains why every wrap it accepted was never served back.
2. **relay.damus.io needs no AUTH and serves nothing.** From a second IP address (a Linux server; the laptop's address had been refused with HTTP 503 on connect since the burst test) the publish got `OK true`, no AUTH challenge was sent, and reading by recipient key and by id both ended with an empty `EOSE`. NIP-42 cannot help: the relay accepts the wrap and does not return it, to an unauthenticated reader. Damus is a silent dropper for this pattern.
3. **nos.lol, nostr.mom and nostr.bitcoiner.social serve the wrap back with no AUTH** (one event each in this test; also 100% of 53 events at nos.lol and nostr.mom in B3.2). relay.primal.net did not acknowledge the publish within 15 s.
4. **Must the wallet implement NIP-42?** Not for the recommended set below, none of which asks for it. **It should still be implemented**, because (a) NIP-17's own guidance and relays such as nostr.wine (which lists NIP-42) use AUTH to protect inboxes, and a group that chooses such a relay needs it; (b) a relay that answers `auth-required` must be recognised and reported ("this relay needs login; wraps are not readable here") rather than treated as an empty inbox, which is exactly what made nostr.net look like a dropper. Minimum for phase 1: **detect `auth-required` and warn**; answer the challenge with the messaging key when the relay is one the group chose. *(The AUTH answer path itself could not be completed against a working relay in this test, so its behaviour on a correctly configured relay is **not shown**.)*
5. **The wallet must test a relay by reading back.** A relay that says `OK true` has not proved it serves the wrap. At setup and weekly, the wallet publishes a probe wrap to itself and reads it back; a relay that fails is marked "not readable" in the group card.

**Recommended default relay set, from what was measured (replaces FR-25's "at least 524,288 bytes"):**
- **Use:** nos.lol, nostr.mom, nostr.bitcoiner.social. All three are strfry relays that accepted, served back and rate-limited nothing in these tests. **Caps:** treat the event limit as **55,131 bytes of wrap** (the largest size accepted on the two where the ladder was run; the ladder was not run at nostr.bitcoiner.social), so a 733,078-byte sheet is about 36 chunks of 20,785 bytes (540 wraps for 15 members). **Limits of this set:** all three are strfry with the same operator software and, as far as is known, are run by different parties **[UNKNOWN: operators were not checked]**; none states retention; whether they stay free is not under ILE Labs' control.
- **Optional, with a warning:** relay.snort.social (an in-memory relay; accepts up to about 306 KB but returned only part of what it accepted and lost large chunks).
- **Do not use:** relay.damus.io (burst rate limit, serves nothing back), relay.nostr.net (reads need AUTH and its AUTH is broken), relay.primal.net (no acknowledgement), offchain.pub (web-of-trust only), nostr.wine (paid and restricted writes, not tested).
- **A group's own relay** remains the way to a large limit and retention it controls; that is not a Ringi dependency.

### Plan for later checks
Re-run `b3_recheck.mjs` (read-only): before submission, then at 7 and 33 days. It lists, per relay and per kind of event, how many of the accepted ids are still served.


## B4. Losing a key, and changing devices

### B4.1 The binding

**Definition (shown with the harness, `lib/proto.js`).** A binding is a readable text, signed as a standard CKB message by the member's CKB key:

```
Ringi key binding v1
group: 0x<20-byte lock args of the multisig>
nostr: <64-hex messaging public key>
date: <UTC time, ISO 8601>
```

and travels as this JSON (302 bytes in the harness; a fenced, pretty-printed copy is 330 bytes; Discord's message limit is 2,000 characters):

```json
{"v":1,"group":"<40 hex>","nostr":"<64 hex>","date":"2026-12-08T10:00:00Z","sig":"<130 hex: 65-byte recoverable signature>"}
```

*Check (`checkBinding`):* rebuild the text from the fields; recover the public key from `sig` over the CKB message hash (`blake2b("Nervos Message:" + text)`); its blake160 must be one of the group's member hashes; `group` must equal this group's lock args. The member is the one whose hash matches. The newest `date` wins; an older or equal date is ignored.

**What signs it, shown:** CCC's `signMessage` and `ckb-cli v2.0.0 util sign-data --recoverable --privkey-path <file> --utf8-string "<text>"` produce **byte-identical** signatures for the same key and text, and the harness accepts both (`b1_spec.mjs`; sample signature `0x382032c4…c18a01`). Neuron's Sign Message and the extension's `signMessage` are not run in V2 and are V1's T11 and T12.

**Paste test.** The binding JSON was pasted into the group chat form and imported by wallets with no relay at all (B4.4, R2). A fenced block with pretty-printing is accepted after the fence is stripped. A truncated paste is refused with a parse error and applies nothing. A binding made for another group is refused with `binding: wrong group`.

### B4.2 The member's CKB key: restoring it is the member's own wallet's job

Ringi never holds the CKB key, so restoring it is done in the wallet that held it. What each wallet's own documentation or source says:

| Wallet | How a lost device's key is restored | Source |
|---|---|---|
| **ckb-cli v2.0.0** | There is **no seed-phrase import**: `account` has `list, new, import, import-from-plugin, import-keystore, update, upgrade, export, bitcoin-xpub, extended-address, remove`, and `account import-from-mnemonic` is "not recognized". Restore from (a) an unencrypted private key in hexadecimal in a file: `account import --privkey-path <file>` (first line is read); (b) an extended private key (key and chain code): `account import --extended-privkey-path <file>`, which `account export` writes; (c) an encrypted keystore file: `account import-keystore --path <file>`, with its password. After restoring, `account list` shows `lock_arg`, which must equal the member's hash in the group. A member who has lost the keystore file or its password, and has no hex key or exported key, **cannot** restore it. `util sign-data --privkey-path` can sign straight from a key file without importing. | `ckb-cli account --help`, `account import --help`, `account import-keystore --help`, run on the v2.0.0 binary (`80efc21`) on 2026-12-08; copy in `raw/restore-docs.txt` |
| **Neuron v0.204.1** (latest release, 2026-04-10) | Import wizard: "Import Wallet Seed" (the wallet seed, which can be pasted into the first empty box) or "Import from Keystore" (file, name, password). Neuron states: "Neuron does not support importing ckb-cli's keystore file due to different keystore file derivation rules." So **a ckb-cli keystore cannot be moved into Neuron**; a member would restore it in ckb-cli. Neuron's multisig screen has Create, **Import** and **Export** for a multisig config, so the group's config can be moved to a new machine as Neuron's own file. | `packages/neuron-ui/src/locales/en.json` at tag `v0.204.1`: `wizard.import-mnemonic`, `wizard.import-keystore`, `import-keystore.import-failure-msg`, `multisig-address.import.label`, `multisig-address.export.label` |
| **UTXO Global extension** (repo `utxo-global/utxo-wallet-extension`, commit `02f1584`, 2026-03-10) | Onboarding has "Restore From Mnemonic", with a "Use legacy derivation" option, and "Restore From Private Key". An existing wallet can "View Recovery Phrase" and "Export Private Key" (hex and WIF). **Whether a Neuron seed restores the same CKB address in the extension (derivation path match) was not checked** and is **[UNKNOWN]**. | `src/shared/locales/languages/en.json` at that commit: `new_wallet.restore_mnemonic_label`, `new_wallet.restore_mnemonic.show_root_acc`, `new_wallet.restore_from_private_key_label`, `about_wallet.view_recovery_phrase`, `export_private_key.hex_private_key` |

*Common to all:* restoring the CKB key gives back the same lock-arg, so the member is still the same member of the same group: **no group change, no sweep**. If the key is not restorable, see B5.

### B4.3 Ringi's local state has three parts

| Part | What it is | If lost | How it comes back | Automatic? | Needs a person? | Needs some member's wallet open? |
|---|---|---|---|---|---|---|
| **1. The group card** | The multisig config (member hashes, M, N, R), the lock args, the relays, every member's current binding, the webhook, the revision | The wallet cannot find the group | Any member exports the card (a small JSON file; 1,989 bytes in the harness with 5 bindings) and the member imports it. Also: the member's own Neuron or ckb-cli can rebuild the config from the member hashes, but the bindings and relays come only from the card | No | **Yes**: one member exports, one imports (2 actions) | No: the file can be sent by chat or mail even with every wallet closed; the member who exports must have a wallet with the card |
| **2. The messaging key** | The Nostr key that carries the group's messages | The wallet cannot read wraps addressed to the old key; peers' wraps to the old key are unreadable | Create a new key; the member's CKB wallet signs the binding text (1 signature, S steps by wallet: ckb-cli 1 command and password); the wallet publishes it to everyone, or the JSON is pasted into the chat | Key creation and publishing: yes. The signature: **no** | **Yes**: the signature, and (without relays) one paste per member | Only for step 3 below; binding delivery needs no open wallet because the wraps wait on the relays |
| **3. Pending proposals and signatures** | The sheets and signature records not yet on chain | The member sees nothing pending | A peer's wallet re-sends what the new device lacks, to the new key, once the peer has the new binding; or a peer exports a file bundle (4,807 bytes in the harness for a 1.7-KB sheet and 2 signatures) | **Yes**, if a peer's wallet is open | No, if a peer's wallet opens; yes, to pass a file when none does | **Yes**: at least one other member's wallet must be open at some time after the new binding is published. Measured in B4.4 R5 |

### B4.4 Tests with a wiped local state (harness, real local relays; `b4_recovery.mjs`)

All rows are `PASS` or `FAIL` from `b4_recovery.mjs`; the second table lists the detail columns the run recorded.

| Result | Test | Recorded |
|---|---|---|
| PASS | R1 wiped device, peers open: new wallet holds the pending proposal and both signatures after import card + sign binding | {"userActionsTotal": 3, "msFromBindingPublish": 430, "ckbCliSignMs": 35, "resendsByPeer": [{"member": 0, "resent": 1}, {"member": 1, "resent": 1}, {"member": 2, "resent": 0}, {"member": 3, "resent": 1}], "totalResendItems": 3, "itemsRecovered": "sheet + 2 sigs (+ own binding)", "dupWrapDeliveries": 14, "wrapsPublishedDuringRecov |
| PASS | R1 every peer's wallet shows 'member 4 has a new transport key' | {} |
| PASS | R1 ranked responders: items sent to the new device stay within 1.5x the 3 items it lacked (ideal 1x; before the fix 3.4x) | {"totalResendItems": 3, "lackedItems": 3} |
| PASS | R2 binding JSON pasted into a chat (compact, and as a fenced pretty-printed block) is accepted by all 4 peers' wallets | {"pasteBytes": 302, "fencedBytes": 330, "refused": [], "discordLimit": 2000} |
| PASS | R2 a truncated paste is refused (not applied) | {"error": "Unterminated string in JSON at position 200 (line 1 column 2"} |
| PASS | R2 a binding made for another group is refused | {"error": "binding: wrong group"} |
| PASS | R2 the new device holds the card, the proposal and both signatures from one file import, no relay | {"fileBytes": 4807} |
| PASS | R3 messaging key lost, state kept: after one new binding the member receives the next signature on the new key | {"msToNextSigOnNewKey": 0, "signaturesNowHeld": [0, 1, 2]} |
| PASS | R3 replaying an older binding (older date) does not displace the newest key | {"replayAccepted": false} |
| PASS | R3 a forged newer binding (key swapped, signature not the member's) is refused | {"error": "binding: signer is not a member of the group"} |
| PASS | R3 items from a key that is not (or no longer) bound are not merged: held aside, store unchanged | {"quarantined": 1} |
| PASS | R3 a flood of 700 wraps from unbound keys is bounded (quarantine cap 500, the rest dropped after decryption) | {"quarantine": 500, "dropped": 201} |
| PASS | R4 stale card (member 2 rebound after it was made): the wiped wallet still ends with the sheet, both signatures and member 2's newer key, via peers' receipts | {"ms": 610, "pk2Updated": true} |
| PASS | R5 with every other wallet closed the new device gets nothing (waits); as soon as ONE other member opens their wallet it receives the proposal and signatures | {"heldWhileAlone": false, "msAfterPeerOpens": 1843} |
| PASS | B5 a wallet lists members it has not heard from (here: all, none seen since open) | {"silent": [1, 2, 3, 4]} |

**Steps measured for R1** (wiped device, peers open): the member's actions are *import the group card* (1, after a peer exports it: 1), *sign the binding text with the CKB wallet* (1 command and a password with ckb-cli, which took 35 ms of its own), then nothing: the wallet creates the key, publishes the binding and receipts, and the peers' wallets re-send. So **3 deliberate actions in total, 2 by the member and 1 by a peer**; the pending proposal and both signatures were back 430 ms after the binding was published, with the peers' wallets open and 3 relays up (local network; the public network adds its own latency). R2 (no relay at all): 1 file import, S signature steps, 1 paste into the chat and 1 paste per peer (4).

### B4.5 Resend economy: before and after the fix (`b4_resend.mjs`)

**Problem found:** in R1 the peers sent the new device 10 to 17 wraps for the 3 items it lacked (3.4 to 5.6 times), because each peer computed its place in the responder order from its own, different, view of who held what, and several peers saw themselves as first.

**Fix, in `lib/wallet.js`:**
1. **Responder order:** for each (item, requester) every member heard from recently, except the requester, is ranked by a hash of (item id, requester, member). The order no longer depends on receipts, so every peer computes the same order from the same inputs.
2. **Delay by rank:** rank r waits r steps (the step is longer than a receipt's round trip). A peer that does not hold the item skips its turn.
3. **Suppression:** at its turn a peer sends only if the requester's latest receipt still lacks the item and it has not just sent it itself (a race between two of its own timers had sent some items twice).
4. **The requester says what it holds:** its first two receipts after opening, and any receipt while it has heard from fewer than M members, go to **every** member (before, a receipt after a change went only to members heard from recently, and a just-wiped device had heard from only the peers that had already re-sent, so the others never saw it).
5. Back-off: a repeat of one item to one member waits 1, 2, 4, 8, 16 times the base gap.

Three runs per row, real WebSocket relays on 127.0.0.1; **before** is the code of the first V2 delivery; **after** is the code now. Target: at most 1.5 times.

| Version, machine | Group | Runs | Items sent to the new device (3 were missing) | Ratio per run | Mean ratio (target at most 1.5) | Recovered after (ms) |
|---|---|---|---|---|---|---|
| before, laptop | 3-of-5 | 3 | 10 / 10 / 11 | 3.33 / 3.33 / 3.67 | 3.44 | 116 / 121 / 121 |
| before, laptop | 9-of-15 | 3 | 16 / 17 / 17 | 5.33 / 5.67 / 5.67 | 5.56 | 104 / 96 / 94 |
| before, server | 3-of-5 | 3 | 11 / 10 / 10 | 3.67 / 3.33 / 3.33 | 3.44 | 96 / 94 / 93 |
| before, server | 9-of-15 | 3 | 14 / 15 / 14 | 4.67 / 5 / 4.67 | 4.78 | 92 / 81 / 82 |
| after, server | 3-of-5 | 3 | 3 / 3 / 3 | 1 / 1 / 1 | 1.00 | 129 / 81 / 142 |
| after, server | 9-of-15 | 3 | 3 / 3 / 3 | 1 / 1 / 1 | 1.00 | 90 / 102 / 159 |

**Result: target met.** After the fix exactly the 3 missing items were sent, once each, in all runs on both group sizes (ratio 1.00; before: 3.44 on 3-of-5 and 4.78 on 9-of-15 on the server, 3.44 and 5.56 on the laptop). Recovery took the same 80 to 120 ms. On the 3-of-5 R1 check in `b4_recovery.mjs` the criterion is now "at most 1.5 times (4 items)" and passes (3 sent). *Limit:* the order assumes members heard from recently are open; if the first-ranked peer is not (its wallet closed since it was last heard from), the item comes one step later from the next rank, and a requester whose receipt does not reach the peers can be sent the item by more than one peer.


## B5. A lost member key

**The rule.** For the multisig lock (`secp256k1_blake160_multisig_all`): M signatures from distinct members are needed, and "R means the provided signatures at least match the first R items of the Pubkey list" (ckb-system-scripts wiki, *How to sign transaction*; excerpt in `raw/restore-docs.txt`). So funds are stuck exactly when **fewer than M member keys remain usable, or, when R is above 0, any of the first R keys is lost**. Enumerated over every set of lost keys (`b5_rule.mjs`, `raw/b5-stuck-rule.json`):

| Group | R | Safe against | First loss that can strand funds | Every loss of that size strands funds |
|---|---|---|---|---|
| 2-of-3 | 0 | any 1 key | 2 keys | 2 keys |
| 3-of-5 | 0 | any 2 keys | 3 keys | 3 keys |
| 3-of-5 | 1 | **no key** (the first key is required) | **1 key** (the required one) | 3 keys |
| 9-of-15 | 0 | any 6 keys | 7 keys | 7 keys |
| 9-of-15 | 1 | **no key** | **1 key** | 7 keys |
| 7-of-12 | 0 | any 5 keys | 6 keys | 6 keys |

So with R = 0, more than N − M lost keys strand the funds; this is how a multisig works and no software can change it. **With R above 0 the group is more fragile than N − M suggests**, and the card should show it ("key 1 is required: losing it strands the funds").

**What Ringi does (phase 1 commitments, with the mechanism shown in the harness):**
1. **Recommends backups at setup.** The member is asked to confirm a CKB key backup before the first proposal: for ckb-cli, the hex key or exported key (the keystore file alone, without its password, is not a backup); for Neuron, the wallet seed; for the extension, the recovery phrase or hex key (B4.2). The wallet cannot check that a backup works; it records the member's confirmation only.
2. **Warns when a member goes silent.** The wallet keeps the time it last received anything from each member (`lastSeen`, updated on every item and receipt). `silentMembers(T)` lists members not heard from within T. Default for the warning, **[ASSUMPTION]**: 30 days with no item, or a member who has not signed the last 2 proposals while the others did. It is shown on the group screen with the count of silent members against N − M ("2 of the 3 keys you can lose are already silent"). The mechanism was run in the harness (`silentMembers` listed all four peers as silent before any item arrived); the thresholds were not tuned.
3. **Shows the margin.** The group screen shows "N − M keys can be lost" (or "no key can be lost" when R is above 0).
4. **A lost key that is still above the line is handled as a member change and a sweep** to a new group that excludes the lost key: V1's T10 (see `V1-onchain.md`). The sweep needs M of the remaining keys, so it must be done **while M keys are still available**, which is why the silent-member warning matters.

## B6. The webhook

### B6.1 Behaviour, from Discord's documentation

Source: `discord/discord-api-docs` at commit `bb6484953b729f0ce67e80caa5509e9ec25796ae`, files `developers/resources/webhook.mdx` and `developers/topics/rate-limits.mdx` ([at that commit](https://github.com/discord/discord-api-docs/tree/bb6484953b729f0ce67e80caa5509e9ec25796ae)). All of it read on 2026-12-08.

| Behaviour | What the documentation says | Consequence for Ringi |
|---|---|---|
| Posting | "Incoming Webhooks can post messages to channels with a generated token"; Execute Webhook returns "a message or `204 No Content` depending on the `wait` query parameter" | Ringi posts without `wait=true` and treats 204 as success |
| Size | `content` is "up to 2000 characters"; at least one of `content`, `embeds`, `components`, `file`, `poll` is required | Notices are split at 2,000 characters; never empty |
| Mentions | "consider … using `allowed_mentions` to prevent unexpected mentions" | Ringi sends `allowed_mentions: {parse: [], users: [<handle ids>]}` so a stray `@everyone` in a label cannot ping |
| Rate limit | A 429 carries a JSON body with `retry_after` (float seconds) and `global`; "rely on the `Retry-After` header or `retry_after` field"; `X-RateLimit-*` headers. **The documentation does not state a number for webhook posts.** | Ringi waits `retry_after` (capped at 10 s) and retries up to 3 times; the number is learned from the headers at run time |
| Dead webhook | "If a webhook returns a **404** status you should not attempt to use it again - repeated attempts to do so will result in a temporary restriction." Invalid requests (401, 403, 429) are limited to 10,000 per 10 minutes per IP | Ringi never retries a 404 or 401; it marks the webhook dead and tells the member |
| No token rotation | The webhook routes are Create, Get, Modify, Delete (each with and without token) and Execute. **There is no route to reissue a token.** Modify and Delete "with Token" need no authentication | Rotation means creating a new webhook in Discord and deleting the old one. Whoever holds the URL can delete it with the URL alone, so Ringi can delete the old one once the new one works |
| Creation | Create Webhook needs a bot or user with the manage-webhooks permission | The wallet cannot create one; a person with that permission does it in Discord |

### B6.2 The rotation flow ("Update webhook URL", pulled into phase 1)

1. A person with the Discord permission creates a new webhook for the channel and copies its URL. *(Discord, outside Ringi, 1 to 3 clicks.)*
2. In Ringi, a member chooses **Update webhook URL** and pastes it. *(1 action.)*
3. Ringi validates the URL: https, host on an allowlist (`discord.com`, `discordapp.com`, the `ptb.`/`canary.` hosts, and `qyapi.weixin.qq.com` for WeCom), Discord path `/api[/vN]/webhooks`, then `/<id>/<token>`. A URL with a secret token is never sent to any other host.
4. Ringi **test-posts** to the new URL. Only a 2xx continues.
5. Ringi raises the card revision, writes the new URL into the card, publishes a `card` item (rev, URL) to every member over Nostr, and **offers to delete the old webhook with its own token** (DELETE returns 204). That kills a leaked URL.
6. Each other member's wallet shows "Member X changed the notice webhook" and applies it on one confirmation. A member who is offline gets the item when the wallet opens, because the wrap waits on the relays. A member who never gets it (or has no relays) imports the exported card file.
7. A wallet still on the old URL gets 404 on its next post, stops using it, and says "the group's webhook is gone: ask a member for the updated group card".

*Limit:* until step 6 reaches everyone, notices from a stale wallet go nowhere. They do not leak: the old webhook is deleted. A holder of a leaked URL can post fake notices until the old webhook is deleted; notices carry no signature authority, so this is spam and not a forged proposal (B6.3).

### B6.3 Tests against the local mock (`b6_webhook.mjs`)

The mock (`lib/webhook.js`, class `MockDiscord`) follows the documented statuses and fields: 204 without `wait=true`, 404 with code 10015 for a deleted webhook, 401 with code 50027 for a wrong token, 400 with code 50035 above 2,000 characters, 400 with code 50006 for an empty message, 429 with `retry_after`. Its rate limit (5 per second, a setting) is the mock's own: **Discord's real number for webhooks is not documented here**. **No real Discord webhook was used.**

| Result | Test | Recorded |
|---|---|---|
| PASS | post accepted (204 No Content, no wait=true) with allowed_mentions.parse = [] so @everyone/@here in text cannot ping | {"post": {"t": 1796721773481, "id": "1001", "content": "Ringi: proposal 3fa9c1 needs 1 more signature (waiting for <@12345>)", "allowed_mentions": {"parse": [], "users": ["12345"]}}} |
| PASS | a 4,500-character notice is split into 3 posts of at most 2,000 characters | {"sizes": [2000, 2000, 500]} |
| PASS | an unsplit 2,001-character post is refused by the mock with 400 / 50035 (Discord docs: content up to 2000 characters) | {"status": 400, "code": 50035} |
| PASS | an empty message is refused (400 / 50006) | {"status": 400, "code": 50006} |
| PASS | a burst of 12 notices against a 5-per-second limit all arrive, the poster waiting retry_after on each 429 | {"ms": 2023, "requests": 14, "retried429": 2} |
| PASS | DELETE with the token alone (no authentication) returns 204; a later post gets 404 / 10015, is reported dead and is NOT retried (docs: do not retry a 404) | {"delete": 204, "state": "dead", "status": 404, "code": 10015, "requestsMade": 1} |
| PASS | a wrong token returns 401 / 50027 and is reported dead without retry | {"status": 401, "code": 50027} |
| PASS | transient 503s are retried (up to 3 times, exponential backoff); outcomes recorded | {"outcomes": ["ok", "ok", "rejected", "ok", "ok", "ok"]} |
| PASS | webhook URL allowlist: discord.com and qyapi.weixin.qq.com accepted; http, other hosts and other Discord paths refused | {"ok": null, "http": "must be https", "evil": "host not on the allowlist (a webhook URL carries a secret token; it is sent only to known chat hosts)", "wecom": null, "path": "not a Discord webhook path"} |
| PASS | with the old URL leaked, any holder can post a spoofed notice (documented limit: spam, not a forged signature) | {"accepted": true} |
| PASS | rotation: wallet 2 validates the new URL, test-posts, publishes card rev 1 to the others, deletes the old webhook with its token | {"rotation": {"ok": true, "rev": 1, "oldDeleted": 204}, "ms": 807, "cardWrapsPublished": 4, "expectedCardWraps": 4, "note": "4 other members = 4 wraps, x3 relays on the wire"} |
| PASS | after rotation the leaked old URL no longer accepts posts (404) | {"state": "dead", "status": 404} |
| PASS | an updated wallet's notice reaches the new webhook | {"id": "1003"} |
| PASS | the offline wallet still holds the old URL: its next post gets 404 and it raises the 'ask for the updated card' notice | {"state": "dead"} |
| PASS | when the offline wallet opens, the card update waiting on the relays arrives by itself (one confirmation) | {"msToArrive": 0} |
| PASS | the exported card file carries rev and webhook, so a member with no relay access can import it | {"rev": 1, "cardBytes": 1985} |

**Real Discord:** untested. It needs a webhook URL from ILE Labs (a throwaway channel is enough). The run would be the same file against that URL, once: one post, one post over 2,000 characters (expect 400), a burst of 12 to read the real `X-RateLimit-*` headers, one delete-then-post (expect 404).



### B6.4 Real Discord tests (webhook-1 and webhook-2; follow-up, `b6_discord_live.mjs`)

Two real Discord webhooks in a test server, supplied by ILE Labs. **The URLs are not recorded anywhere in the results, logs or raw files** (the script reads them from files at run time, scrubs every output, and aborts if a secret would be written); they are called webhook-1 and webhook-2. Every post used `allowed_mentions: {parse: []}` and no `@` in the text, so no phone was pinged. Raw results: `raw/b6-discord-live.json`. Run on 2026-12-09 (UTC times inside the file).

**Smoke test (run earlier, recorded as reported):** 4 posts, all HTTP 200, 951 to 1,498 ms. The post that contained `@everyone` **rang the phone**, which confirms why Ringi sends `allowed_mentions` with an empty `parse` list.

**1. Burst behaviour.**
- **Burst A, against the 5-per-second bucket:** 12 posts back to back (each waits for its reply, 390 to 990 ms each) all returned HTTP 200 with **0 rate-limit replies**. Every reply carried `X-RateLimit-Limit: 5`, `Remaining: 3 or 4`, `Reset-After: 1`: the bucket is **5 per second per webhook** as the mock assumed, and a sequential poster at about 2 posts a second never hits it.
- **Burst B, past 30 posts in one minute:** 39 posts were accepted and **6 were refused with HTTP 429** over 31 s. The first 429 came on post 35 (after 34 accepted posts in about 20 s, a rate of about 1.7 per second); afterwards roughly every second post was refused. Each 429 carried `retry_after` 0.61 to 1.15 s, `global: false`, `X-RateLimit-Scope: shared` (a limit shared by the channel's webhooks, not the 5-per-second bucket, whose headers still said 3 to 4 remaining). The poster waited `retry_after` and continued, and no post was lost. So **a per-channel limit exists, near 30 posts in 20 seconds on this channel; it is not documented**, and Ringi's retry on `retry_after` is what handles it. A real group (a handful of notices per proposal) is far below it; a 15-member group posting without deduplication would approach it.
- **Latency of a post (200 replies, `wait=true`):** 51 posts, minimum 366 ms, median 480 ms, maximum 1858 ms.

**2. Several member wallets posting the same event, with deduplication on.** Three simulated wallets (real wallet code, three local relays, the claim / jitter / settle policy with jitter 100 to 600 ms and settle 400 ms), all posting to webhook-1 with `wait=true`. Each message id was read back with `GET` on the webhook's message.

| Notice | Policy | Wallets posting the same event | Outcomes by wallet | Messages actually in the channel (read back by id) |
|---|---|---|---|---|
| reminder | dedup on | 3 | posted, skipped: claim seen, skipped: claim seen | 1 |
| ready | dedup on | 3 | posted, skipped: claim seen, skipped: claim seen | 1 |
| dead | dedup on | 3 | posted, skipped: claim seen, skipped: lost the claim | 1 |
| ready | dedup off (control) | 3 | posted, posted, posted | 3 |

**With deduplication on, exactly one message reached the channel for each of the three events (reminder, ready, dead); with it off, the control event produced three.** Sample is 1 run per row, so this confirms the behaviour against the real service and is not a statistic (the statistics are B7.1 to B7.5).

**3. Rotation and deletion.** The card moves from webhook-1 to webhook-2 and webhook-1 is deleted with its own token:
- the rotating wallet validated the URL (https, host and path pass the allowlist), test-posted to webhook-2, raised the card to revision 1, published it to the other two wallets, and deleted webhook-1: **DELETE with the token returned 204**;
- **all 3 wallets then held webhook-2** (card revisions [1, 1, 1]);
- a post to webhook-1 returned **HTTP 404 with code 10015 (Unknown Webhook), was reported dead, and was not retried (1 request)**, as Discord's documentation asks;
- webhook-2 kept working: a direct post and a wallet's notice after the card update both succeeded.

**4. State left behind:** webhook-2 is left in place; ILE Labs will delete the test server. Webhook-1 no longer exists. **WeCom was not tested** (no robot URL was supplied).

**What this changes:** the mock's 5-per-second figure is confirmed; the extra per-channel limit is new and measured here; the deletion-with-token flow works as documented.



## B7. Deduplicating reminders

**Design (FR-30), as specified in the answer on reminder deduplication below:** marker on Nostr + random jitter, with a claim, a settle window and a done marker. Two kinds of test: a discrete-event simulation of N wallets opening at random times (20,000 trials per row, seeded; policy only, no network), and an end-to-end run with real wallets, three real relays and a mock webhook (time scaled 100:1).

### B7.1 Simulation: duplicates per interval, members connected to each other

Each cell is the share of runs with more than one post; "max" is the largest number of posts in any run. Jitter 10 to 60 s; sync delay 0.5 to 2 s after open; settle 6 s; claim timeout 120 s.

| N | All N open | Relay delay (publish to visible) | no coordination (FR-30 as written) | marker, no jitter | marker + jitter 10-60 s | marker + jitter 10-60 s + 6 s settle |
|---|---|---|---|---|---|---|
| 5 | within 1 min | 0.5 s | 100.00% (max 5) | 4.42% (max 3) | 2.44% (max 3) | 0.00% (max 1) |
| 5 | within 1 min | 3 s | 100.00% (max 5) | 22.78% (max 4) | 14.77% (max 5) | 0.00% (max 1) |
| 5 | within 10 min | 0.5 s | 100.00% (max 5) | 0.39% (max 2) | 0.40% (max 2) | 0.00% (max 1) |
| 5 | within 10 min | 3 s | 100.00% (max 5) | 2.55% (max 3) | 2.37% (max 3) | 0.00% (max 1) |
| 5 | within 1 h | 0.5 s | 100.00% (max 5) | 0.11% (max 2) | 0.05% (max 2) | 0.00% (max 1) |
| 5 | within 1 h | 3 s | 100.00% (max 5) | 0.43% (max 2) | 0.41% (max 2) | 0.00% (max 1) |
| 15 | within 1 min | 0.5 s | 100.00% (max 15) | 11.29% (max 4) | 4.30% (max 3) | 0.00% (max 1) |
| 15 | within 1 min | 3 s | 100.00% (max 15) | 53.49% (max 8) | 24.27% (max 6) | 0.00% (max 1) |
| 15 | within 10 min | 0.5 s | 100.00% (max 15) | 1.35% (max 3) | 1.10% (max 3) | 0.00% (max 1) |
| 15 | within 10 min | 3 s | 100.00% (max 15) | 7.47% (max 3) | 6.02% (max 4) | 0.00% (max 1) |
| 15 | within 1 h | 0.5 s | 100.00% (max 15) | 0.21% (max 2) | 0.17% (max 2) | 0.00% (max 1) |
| 15 | within 1 h | 3 s | 100.00% (max 15) | 1.30% (max 3) | 1.23% (max 3) | 0.00% (max 1) |

### B7.2 Simulation: members partly or wholly offline from each other

| N | Links between members (opens within 10 min, delay 0.5 s) | no coordination (FR-30 as written) | marker, no jitter | marker + jitter 10-60 s | marker + jitter 10-60 s + 6 s settle |
|---|---|---|---|---|---|
| 5 | lossy 90% | 100.00% (max 5) | 34.83% (max 3) | 34.53% (max 3) | 34.21% (max 3) |
| 5 | offline from each other | 100.00% (max 5) | 100.00% (max 5) | 100.00% (max 5) | 100.00% (max 5) |
| 15 | lossy 90% | 100.00% (max 15) | 77.38% (max 4) | 77.19% (max 4) | 77.26% (max 4) |
| 15 | offline from each other | 100.00% (max 15) | 100.00% (max 15) | 100.00% (max 15) | 100.00% (max 15) |

*"Offline from each other"* means no wallet can see another's marker (no shared relay, or all relays down): every open wallet posts, so N − 1 duplicates, whatever the policy. *"Lossy 90%"* means each pair of wallets sees each other's markers with probability 0.9 (a relay silently dropping), fixed per pair. The duplicate rate then follows the delivery rate.

### B7.3 Simulation: failures during posting (opens within 10 minutes, delay 0.5 s)

| N | Case (opens within 10 min) | Policy | P(duplicate) | P(no post at all) |
|---|---|---|---|---|
| 5 | no failures | marker + jitter 10-60 s | 0.38% | 0.00% |
| 5 | no failures | marker + jitter 10-60 s + 6 s settle | 0.00% | 0.00% |
| 5 | 5% webhook post failures | marker + jitter 10-60 s | 0.48% | 0.00% |
| 5 | 5% webhook post failures | marker + jitter 10-60 s + 6 s settle | 0.00% | 0.00% |
| 5 | 2% claimant closes after claiming | marker + jitter 10-60 s | 0.38% | 0.00% |
| 5 | 2% claimant closes after claiming | marker + jitter 10-60 s + 6 s settle | 0.00% | 0.00% |
| 5 | both | marker + jitter 10-60 s | 0.44% | 0.00% |
| 5 | both | marker + jitter 10-60 s + 6 s settle | 0.00% | 0.00% |
| 15 | no failures | marker + jitter 10-60 s | 1.10% | 0.00% |
| 15 | no failures | marker + jitter 10-60 s + 6 s settle | 0.00% | 0.00% |
| 15 | 5% webhook post failures | marker + jitter 10-60 s | 0.94% | 0.00% |
| 15 | 5% webhook post failures | marker + jitter 10-60 s + 6 s settle | 0.00% | 0.00% |
| 15 | 2% claimant closes after claiming | marker + jitter 10-60 s | 1.09% | 0.00% |
| 15 | 2% claimant closes after claiming | marker + jitter 10-60 s + 6 s settle | 0.00% | 0.00% |
| 15 | both | marker + jitter 10-60 s | 1.12% | 0.00% |
| 15 | both | marker + jitter 10-60 s + 6 s settle | 0.00% | 0.00% |

A claimant that closes between claiming and posting is the only case that can leave no post, and then only until the claim times out at 120 s (the "no post at all" column counts runs with zero posts in the whole interval; with the timeout re-check it should be 0.00%).

### B7.4 End to end with real wallets (`b7_e2e.mjs`)

Real wallets, 3 local relays (or one relay per wallet for the last rows), mock Discord. Each wallet opens at a random time within 1.5 s; jitter 100 to 600 ms stands for 10 to 60 s; settle 60 ms stands for 6 s; 12 runs per row.

| N | Policy | Runs | Posts per run (mock webhook) | Mean | Runs with a duplicate | Runs with no post |
|---|---|---|---|---|---|---|
| 5 | no coordination (FR-30 as written) | 12 | 5 5 5 5 5 5 5 5 5 5 5 5 | 5 | 12 | 0 |
| 5 | marker only, no jitter | 12 | 1 1 1 1 1 1 1 1 1 1 1 1 | 1 | 0 | 0 |
| 5 | marker + jitter | 12 | 1 2 1 2 2 1 1 1 1 2 1 1 | 1.33 | 4 | 0 |
| 5 | marker + jitter + settle | 12 | 1 1 1 1 1 1 1 1 1 1 1 1 | 1 | 0 | 0 |
| 5 | marker + jitter + settle, wallets on separate relays (offline from each other) | 12 | 5 5 5 5 5 5 5 5 5 5 5 5 | 5 | 12 | 0 |
| 15 | no coordination (FR-30 as written) | 12 | 15 15 15 15 15 15 15 15 15 15 15 15 | 15 | 12 | 0 |
| 15 | marker only, no jitter | 12 | 1 1 1 2 1 1 1 2 1 1 1 1 | 1.17 | 2 | 0 |
| 15 | marker + jitter | 12 | 1 1 2 1 1 3 3 1 6 1 4 3 | 2.25 | 6 | 0 |
| 15 | marker + jitter + settle | 12 | 1 1 10 2 1 1 1 1 1 6 2 1 | 2.33 | 4 | 0 |
| 15 | marker + jitter + settle, wallets on separate relays (offline from each other) | 12 | 15 15 15 15 15 15 15 15 15 15 15 15 | 15 | 12 | 0 |

This is a functional check of the implementation, not a statistic. The relay delay here (a few milliseconds) is far smaller, in proportion to the jitter, than a real network's, so duplicates under "marker + jitter" are not predictive; the simulation above is the guide for real timing.

### B7.5 Other notices: "ready" and "dead" (G-08)

The same claim/jitter/settle policy applied to one-off notices (`b7_notices.mjs`, 20,000 trials per row, seeded). A notice is keyed by its event (the proposal's id and kind), not by an interval. All open wallets detect "ready" (the M-th signature arrived) within the relay delay; "dead" (an input spent elsewhere) is found by each open wallet's node poll (60 s spread) or at open (1 h spread). Without coordination every detecting wallet posts: **5 posts for N = 5 and 15 for N = 15**, every time.

| N | Notice | Relay delay | No coordination | Marker + jitter 1-5 s | + 6 s settle | Jitter 10-60 s + 6 s settle |
|---|---|---|---|---|---|---|
| 5 | ready | relay delay 0.5 s | 100.00% (mean 5.00 posts) | 37.55% (mean 1.47 posts) | 0.00% (mean 1.00 posts) | 0.00% (mean 1.00 posts) |
| 5 | ready | relay delay 3 s | 100.00% (mean 5.00 posts) | 99.03% (mean 4.13 posts) | 0.00% (mean 1.00 posts) | 0.00% (mean 1.00 posts) |
| 5 | dead, wallets open and polling | relay delay 0.5 s | 100.00% (mean 5.00 posts) | 4.14% (mean 1.04 posts) | 0.00% (mean 1.00 posts) | 0.00% (mean 1.00 posts) |
| 5 | dead, wallets open and polling | relay delay 3 s | 100.00% (mean 5.00 posts) | 22.48% (mean 1.25 posts) | 0.00% (mean 1.00 posts) | 0.00% (mean 1.00 posts) |
| 5 | dead, wallets opening over | relay delay 0.5 s | 100.00% (mean 5.00 posts) | 0.04% (mean 1.00 posts) | 0.00% (mean 1.00 posts) | 0.00% (mean 1.00 posts) |
| 5 | dead, wallets opening over | relay delay 3 s | 100.00% (mean 5.00 posts) | 0.44% (mean 1.00 posts) | 0.00% (mean 1.00 posts) | 0.00% (mean 1.00 posts) |
| 15 | ready | relay delay 0.5 s | 100.00% (mean 15.00 posts) | 57.56% (mean 1.95 posts) | 0.00% (mean 1.00 posts) | 0.00% (mean 1.00 posts) |
| 15 | ready | relay delay 3 s | 100.00% (mean 15.00 posts) | 100.00% (mean 10.29 posts) | 0.00% (mean 1.00 posts) | 0.00% (mean 1.00 posts) |
| 15 | dead, wallets open and polling | relay delay 0.5 s | 100.00% (mean 15.00 posts) | 10.32% (mean 1.11 posts) | 0.00% (mean 1.00 posts) | 0.00% (mean 1.00 posts) |
| 15 | dead, wallets open and polling | relay delay 3 s | 100.00% (mean 15.00 posts) | 51.89% (mean 1.72 posts) | 0.00% (mean 1.00 posts) | 0.00% (mean 1.00 posts) |
| 15 | dead, wallets opening over | relay delay 0.5 s | 100.00% (mean 15.00 posts) | 0.21% (mean 1.00 posts) | 0.00% (mean 1.00 posts) | 0.00% (mean 1.00 posts) |
| 15 | dead, wallets opening over | relay delay 3 s | 100.00% (mean 15.00 posts) | 1.20% (mean 1.01 posts) | 0.00% (mean 1.00 posts) | 0.00% (mean 1.00 posts) |

With the 6-second settle window the duplicates are **0.00% in all 20,000 runs of every row where the relay delay is below the settle window** (0.5 s and 3 s); jitter alone, without the settle window, leaves 37% to 100% of runs with duplicates for "ready" because every wallet detects it at the same moment. *Limit:* a relay delay above the settle window (6 s) lets two claims miss each other; with wallets that cannot reach each other every wallet posts (below). Design consequence for G-08: the notice carries its own marker (`claim`/`done` keyed by event id), so wallets check before posting, as for reminders; the same code serves all three notice types.

Wallets with no shared relay (all links offline), "ready" notice, jitter 10-60 s + settle:

| N | Notice | Policy | P(duplicate) | Mean posts |
|---|---|---|---|---|
| 5 | ready (all open wallets detect within 2 s) | marker + jitter 10-60 s + 6 s settle | 100.00% | 5.00 |
| 15 | ready (all open wallets detect within 2 s) | marker + jitter 10-60 s + 6 s settle | 100.00% | 15.00 |

### G-01 and G-05, closed as statements

- **G-01 (33-day holding on relays):** stated as a limit in B3.2: no relay states retention; wallets hold their own copies and publish again; relays are never relied on for 33 days.
- **G-05 (accepted sizes):** B3.2 gives measured, not advertised, sizes: about 55 KB on the two relays that serve reads reliably, 110 KB to 306 KB on others, not the 131,072 to 1,000,000 advertised.

## Answers to open questions

### Reminder deduplication (FR-30)

**The point holds.** A send-only webhook cannot be read back, so wallets cannot see whether another member already posted. With FR-30 as written ("a reminder is posted once per interval, not once per open wallet"), N wallets that open after the interval each post: shown with the harness, 5 posts for a 3-of-5 and 15 for a 9-of-15 (B7, "no coordination" rows).

**The suggested fix works, and is improved.** A marker on Nostr plus a random jitter cuts duplicates sharply when the members' wallets can reach one shared relay, and does nothing when they cannot. The improved design, which the harness implements and measures:

1. A wallet that opens, finds a proposal older than the interval and sees no reminder marker for this interval's slot, waits a random **jitter** of 10 to 60 s.
2. It looks again. If a `done` marker, or a live `claim`, is there, it stops.
3. Otherwise it publishes a **`claim`** marker (wrapped to every member like any item), then waits a **settle window** of 6 s for rival claims.
4. If a rival claim with an earlier time (ties: the lower member index) arrived, it withdraws (`void` marker) and does not post. If it holds the earliest claim, it posts to the webhook and then publishes a **`done`** marker.
5. A `claim` with no `done` after 120 s is void, so a wallet that closes between claiming and posting delays the reminder to the next wallet and does not silence it. A failed post publishes `void` and another wallet may try.

**Measured (B7).** The numbers below are from the discrete-event simulation (20,000 trials per row, seeded), with the policy implemented in the wallet and run end to end with real wallets, relays and a mock webhook. The full table is in `raw/b7-reminder-sim.json`.

| Case (N wallets open) | No coordination | Marker only | Marker + jitter 10-60 s | + 6 s settle window |
|---|---|---|---|---|
| N=5, within 1 min, delay 0.5 s, shared relay | 100.00% | 4.42% | 2.44% | 0.00% |
| N=15, within 1 min, delay 0.5 s, shared relay | 100.00% | 11.29% | 4.30% | 0.00% |
| N=5, within 10 min, delay 0.5 s, shared relay | 100.00% | 0.39% | 0.40% | 0.00% |
| N=15, within 10 min, delay 0.5 s, shared relay | 100.00% | 1.35% | 1.10% | 0.00% |
| N=5, within 1 min, delay 3 s, shared relay | 100.00% | 22.78% | 14.77% | 0.00% |
| N=15, within 1 min, delay 3 s, shared relay | 100.00% | 53.49% | 24.27% | 0.00% |
| N=5, **wallets cannot reach each other** | 100.00% | 100.00% | 100.00% | 100.00% |
| N=15, **wallets cannot reach each other** | 100.00% | 100.00% | 100.00% | 100.00% |

Each cell is the share of simulated runs with more than one post in the interval (the largest number of posts seen in any run is in the full table). Posts with **no** coordination are N per interval in every run (5 for N = 5; 15 for N = 15).

**What this means for FR-30's acceptance test.** Both ends need to be said precisely:
- *With wallets that share a relay* (the normal case): "N wallets opened at random times within 1 hour post one reminder per slot in at least 99.9% of 20,000 simulated runs; a duplicate is a second post in the same interval; zero posts never occurs while a wallet is open (a crashed claimant delays the post by at most 120 s plus a jitter)".
- *With wallets that cannot reach each other* (all relays blocked or down): "each open wallet posts once; with N open wallets, N − 1 duplicates". That is a stated limit. It ends when the wallets can see the markers again, because markers merge like any item; the next interval gets one post.
- *Wrapped markers can be dropped silently* like any wrap: with 10% of member pairs unable to see each other's markers, duplicates are common (see the "lossy" rows). The limit is the same: the dedupe is as good as the delivery.

**Recommendation.** Replace FR-30's acceptance sentence with the two statements above, and keep the 6-s settle window: jitter alone barely changes the result for opens spread over minutes, because the opens themselves are spread; the settle window is what removes the near-simultaneous collisions.

### Event kinds, receipt chatter and the lost-key bootstrap

**(a) Event kind: settled (Q-16).**
- Outer: **kind 1059** (NIP-59 gift wrap), unchanged, so relays handle it as any wrap.
- Seal: kind 13, signed by the sender's messaging key.
- Inner rumor: **kind 4437**, unsigned, one kind for every item type; the type is in the content and in a `t` tag. Checked against both published lists: the NIPs README kind table at commit `7b2b4633a3` (216 kinds) and `nostr-protocol/registry-of-kinds` `schema.yaml` at commit `204f47cd` (285 kinds): 4437 is in neither. (A rumor is never stored by a relay as a rumor, so a clash would affect only a client that unwraps it; the nearest registered kinds are 4312, 4454, 4455 and 4550.) Registering 4437 is an outward action that ILE Labs has not approved.
- The seal's key must equal the rumor's author (NIP-17 MUST); a seal made by another key is refused with `rumor pubkey differs from seal pubkey` (shown).

**(b) Receipt chatter: confirmed as a real cost, and cut several times over by the policy below.** One receipt in a 15-member group is 14 wraps, and FR-26 as written sends one at every open and after every change. Shown with the harness (virtual clock, 72 hours, one 9-of-15 proposal, every member opening 3 times a day):

| Group | Receipts as FR-26 is written | Throttled (digest changed, quiet 5 min) | Throttled + recent members only + 48 h expiry | Useful wraps (proposal + signatures) |
|---|---|---|---|---|
| 9-of-15: all wraps published | 4,319 | 710 | 710 | 357 needed (150 sent when nothing is re-sent) |
| 9-of-15: of which receipts | 3,962 (91.7%) | 560 (78.9%) | 560 (78.9%) |  |
| 9-of-15: relay writes (3 relays) | 12,957 | 2,130 | 2,130 |  |
| 9-of-15: events still held by the relays 72 h later | 12,957 | 2,130 | 492 |  |
| 3-of-5: all wraps published | 285 | 68 | 68 | 25 |

At N = 15 the digest-based throttle cuts the wraps published from 4,319 to 710 (**6.1 times fewer**), and with receipts sent only to recently seen members and expiring after 48 hours, to 710 (**6.1 times fewer**). In the FR-26-as-written run, signatures were sent 331 times where 342 were needed: stale receipts trigger re-sends of items the receiver already holds.

The policy that is specified:
1. A receipt is sent **only when the inventory changed since the last receipt sent** (a digest of what the wallet holds).
2. At open: at once. After a change: after **5 minutes without further changes**, and never closer than 5 minutes to the previous one.
3. After the open-time receipt, **only to members heard from in the last 2 hours**; a member who has not been seen gets the next open-time receipt.
4. A receipt carries a NIP-40 **expiration of 48 hours** (and so does a reminder marker). Receipts hold nothing a wallet cannot rebuild from its own copies, so this does not break the "nothing expires" rule (FR-27), which stays for sheets, signatures and bindings. This needs the relay to honour NIP-40; whether the public relays do is part of the publishing test (B3, step 5).
5. Re-sends are done by **one elected holder** per item and member, not by all holders, with a back-off that doubles each time.

**(c) Lost messaging key: the suggested answer is right and is built in.** The binding is a 302-byte JSON signed by the CKB key, so it can neither be forged nor replayed (shown, B4.4 R2/R3). Two routes, both measured:
- **Over Nostr, by itself:** a `binding` item is accepted from a key not yet bound, because it proves itself by its CKB signature. Q-18 asks how it gets past "relays drop messages from unbound keys". It does not need to: **a gift wrap's author is a random one-time key**, so a relay cannot tell a bound sender from an unbound one and has nothing to drop on that ground *(conclusion; the only relays that could drop it are ones that admit authors by a list, which cannot admit random keys at all, B3 point 5)*.
- **By paste or file, with no relay:** the JSON goes into the chat or a file; each member pastes it (one action each).

The one gap this leaves is the **stale card**: a recovering wallet imports a card made before another member rebound. Shown to be repaired by the peers' next receipt exchange (B4.4 R4). Without any open peer, nothing arrives until one opens (R5).

### Recovery and delivery: relay failure, a lost messaging key, a lost member key, a new device

For each case: what is automatic, what needs a person, and whether some member's wallet must be open. "Shown" means measured with the harness in this file.

| Case | What happens | Automatic | Needs a person | Needs some member's wallet open | Evidence |
|---|---|---|---|---|---|
| **One relay of three down** | Wraps are published to every relay of the group; the wallet reads from the others | Yes, entirely | No | No | B2.1 virtual-time table: converged in every scenario except the one where every relay drops everything |
| **Two of three down** | Same, one relay left | Yes | No | No | B2 |
| **A relay drops events silently** (acknowledges and stores nothing) | Other relays still hold them; if every relay drops some, the receipts show who lacks what and a holder re-sends | Yes | No | **Yes**: a holder's wallet must be open to re-send; the wraps that did arrive need none | B2.1 (virtual time): one, two and three relays dropping 50% converge; real-time 9-of-15 runs on a Linux server converged (B2.1c) |
| **A relay loses everything** (restart of an in-memory relay) | Peers re-send to members who then show an empty receipt | Yes | No | **Yes**: a holder's wallet open at or after the loss | B2 |
| **All relays down or blocked** | Wallets queue what they publish (outbox) and show "no relay reachable". The group finishes with **files**: a peer exports a bundle, the receiver imports it, signatures come back as pasted text | Queueing: yes. The hand-over: **no** | **Yes**: share, open, paste (about 3 actions per member per round) | No | B2 (files), B4.4 R2 |
| **A relay silently drops everything and the others are down** (nothing arrives, no error) | Detected only by the absence of receipts; the wallet shows "N members have not confirmed" after a time | Detection: yes | **Yes**: switch to files | — | B2: the unconfirmed counter; this is the limit the reviews feared |
| **A large sheet (733 KB)** over relays that take 131,072 bytes | Chunked: 18 chunks (10 with deflate on the synthetic sheet), each wrapped per member | Yes | No | No | B1, B2 |
| **A member's messaging key is lost, the wallet and its copies are intact** | New key, new binding signed by the CKB wallet, published to all; peers update and re-send what that member lacked | Key, publishing, re-sending: yes | **Yes**: one signature with the member's CKB wallet | Re-sending needs a peer's wallet open; the binding itself waits on the relays | B4.4 R3 |
| **A member's device is lost or replaced, and the member's CKB key is restored** | New install: import the card (a peer exports it), new key, one binding signature; peers re-send pending items | Key, publishing, re-sending: yes | **Yes**: card import, one signature; the CKB key restore (B4.2) | **Yes**: at least one other member's wallet open after the binding is published | B4.4 R1, R4, R5 |
| **A device replaced and the old one still works** | Export the folder (card, key, items) or do the lost-device flow; the old messaging key can then be abandoned by a new binding | Yes after the export | Yes: copy the folder or sign a new binding | No (if the folder is copied) | B4.3 |
| **A member's CKB key is lost for good** | Not a transport problem: a member change and a sweep (B5, V1 T10). If more than N − M keys (or any of the first R) are lost, the funds are stuck | No | **Yes**, and M other members must sign | M members' wallets | B5 |
| **The webhook URL is leaked or a device holding it is lost** | Rotation flow (B6.2): new webhook, test post, card update to every member, delete the old one | Distribution: yes, after one confirmation per member | **Yes**: someone creates the Discord webhook; one member pastes it; each confirms | Members who are offline get it when they open | B6 |
| **Messaging key stolen** | The thief reads the wraps the relays kept for that key and can send items in the member's name; the signatures in them still need the CKB key, so a forged proposal fails the arrival rule. The member binds a new key; wraps from the old key are held aside and merged into nothing (shown) | No | **Yes**: a new binding | Peers to learn it | B4.4 R3 |

**Precisely, what always needs some member's wallet to be open:** re-sending to a member who lacks something (a relay that dropped an event, a new device, a stale card); reminders (B7); stale-proposal detection. **What never does:** delivery while the relays work, because each wrap waits on the relays for a closed wallet, and holding a pending proposal, because each wallet keeps its own copy.

## Limits and what is not shown

1. **Public relays:** written to under approval (B3.2): five relays, small volume. **Retention is still not shown**: only a re-read days later can show it. The event ids and `created_at` are in `raw/b3-public-publish.json`, and `b3_recheck.mjs` re-reads them; it should be re-run later, and on day 33 if possible. Relays' behaviour can change.
2. **Discord and WeCom:** real Discord was tested with two webhooks (B6.4). WeCom was not tested (no robot URL); its limits are from documentation only.
3. **Wall-clock times for 9-of-15** are dominated by the harness running 15 wallets and 3 relays in one process: wrapping costs about 22 ms and unwrapping about 29 ms per wrap here (`prof` run, Node 24, shared machine). Per device, a 9-of-15 proposal is 15 wraps (about 0.3 s of crypto) and each receiver does one unwrap. Counts of wraps are exact; times are indicative.
4. **Timers are scaled** in the real-time runs (a "5 minute" quiet period is 300 ms to 1.5 s). The virtual-clock runs use the real values.
5. **Library:** nostr-tools 2.26.1 supports NIP-44 plaintexts above 65,535 bytes. Older libraries do not; for them chunks must be at most 30,435 raw bytes (25 chunks for the 733 KB sheet). Which libraries the Nostr apps in members' hands use is **[UNKNOWN]**.
6. **The signature record in the harness is 238 bytes of content, not the 367 bytes of the real record** (`C-paths.md` §1.1), and the sheets are synthetic. The wrap sizes for the real items are therefore a little larger than shown.
7. **Neuron's Sign Message and the extension's `signMessage`** were not run on the binding text in V2.
8. **Two relay families remain untested:** relays with NIP-42 AUTH for readers, and proof-of-work relays.

## Open items

1. **Time:** 33-day retention can only be shown by waiting. `b3_recheck.mjs` re-reads the events published on 2026-12-08.
2. **WeCom:** not tested, since no robot URL was available (Discord is done, B6.4).
3. **Kind 4437:** whether to register it with the kind registry, or to pick another number.
4. **Paid relays:** whether a group may pay a relay that admits authors by list, which can't take random wrapper keys.
5. **Receipts with an expiration:** whether receipts may carry one. FR-27 says "no wrap ever carries a NIP-40 expiration"; the change would make it "no sheet, signature or binding wrap".

## Changes from the internal version

This public copy leaves out internal folder paths, a server name and the numbering of internal reviews; the review answers are titled by topic. Two raw files are renamed to match, `restore-docs.txt` keeps only the excerpts that were captured, and the harness reads its work folder from an environment variable ([harness/README.md](harness/README.md)). No result changed.
