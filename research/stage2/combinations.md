# Stage 2, step 4: combinations, gates and points

C's 13 combinations (C §8; where C offers "or", the first-named option, with the others C names as their own rows) and five new ones built from `functions.md`.

## How a combination is judged

- **Parts and functions.** Each part serves, in the combination, only functions C §9 says the path serves. (f) is also open to any member through a CKB RPC (C §1.7).
- **MUST gates.** U-01 must hold for every part, and U-02 for every part carrying the proposal or the signatures (weakest link). Every other MUST is met when a part serving one of its functions meets it; U-04 can also come from the Sigsheet file's `multisig_configs` when a part carries the file (rule R5). A combination passes when no MUST is "doesn't meet", and it **keeps U-10 and U-23 when any one part fails**: for each part, the others can still carry the proposal and the signatures (C §9 says they serve (b) and (e), they don't fail U-07, U-08 or U-22, and they don't need a carrier themselves, as links and push do). Members' wallets keep the file and the signatures they have seen (C §0).
- **Points:** 2 per SHOULD met and 1 per NICE met, half for "with conditions"; at most 19. U-15 and U-16 are weakest-link over the parts carrying (b), (d) or (e); the others are met by the best part serving their function (U-18 and U-21 by the part sending the notices). A combination with two parts that can each carry proposals and signatures gets at least "with conditions" on U-09 (members compare across them). The SHOULD/NICE cells of 2.3, 2.5, 2.6, 2.7, 6.1 and 7.5 are ILE Labs' ratings; those of 4.1 and 4.2 come from the two-rater smoke test ([matrix.md](matrix.md)).
- **Facts.** Per transaction, every combination below costs nothing beyond the multisig transaction's own network fee, which every path pays, and no capacity locked (C §1.3); at the node's default minimum of 1,000 shannons per KB (C §1.3) a 1 KB transaction pays 0.00001 CKB *(computed)*. Dependency health is from the GitHub API (2026-12-06). Build effort is ILE Labs' estimate: S days, M weeks, L months.

## Gates

| Id | Combination | Parts (functions served) | Source | Gate | Fails on | MUSTs met only with conditions |
|---|---|---|---|---|---|---|
| K01 | Files plus a code host | 6.1 (abdeg) + 2.7 (bcdeg) | C 8.1 | **passes** | - | 7 of 12 |
| K01b | Files plus a messenger | 6.1 (abdeg) + 2.5 (bcdeg) | C 8.1 | **passes** | - | 9 of 12 |
| K02 | Nostr for signatures plus a file for large proposals | 4.1 (abcdeg) + 6.1 (abg) | C 8.2 | **fails** | U-06 | 6 of 12 |
| K03 | On-chain notice cells plus an off-chain payload (a serverless store) | 5.3 (c) + 2.3 (abdeg) | C 8.3 | **fails** | U-06, U-10 (one part fails), U-23 (one part fails) | 6 of 12 |
| K04 | Light client watching plus witness-only posts | 5.2 (abcdeg) | C 8.4 | **fails** | U-03, U-06, U-10 (one part fails), U-23 (one part fails) | 9 of 12 |
| K05 | Hosted coordinator plus a Nostr mirror | 2.1 (abdeg) + 4.1 (abcdeg) | C 8.5 | **fails** | U-01, U-06, U-10 (one part fails), U-23 (one part fails) | 8 of 12 |
| K06 | Push notifier plus a store (serverless) | 7.5 (c) + 2.3 (abdeg) | C 8.6 | **fails** | U-10 (one part fails), U-23 (one part fails) | 8 of 12 |
| K06b | Push notifier plus a store (Nostr) | 7.5 (c) + 4.1 (abdeg) | C 8.6 | **fails** | U-10 (one part fails), U-23 (one part fails) | 10 of 12 |
| K07 | Khie-style live session plus a relay queue (Nostr) | 3.2 (bce) + 4.1 (abdeg) | C 8.7 | **fails** | U-06 | 8 of 12 |
| K08 | Fiber keysend plus an on-chain fallback | 3.4 (bce) + 5.2 (abdeg) | C 8.8 | **fails** | U-06 | 10 of 12 |
| K09 | Chat-bot notices plus a server payload | 2.5 (ceg) + 2.3 (abdeg) | C 8.9 | **passes** | - | 9 of 12 |
| K09b | Chat-bot notices plus a file payload Same parts as K01b. | 2.5 (ceg) + 6.1 (abdeg) | C 8.9 | **passes** | - | 9 of 12 |
| K10 | Email notice plus a static viewer link | 2.6 (acdeg) + 6.3 (be) | C 8.10 | **fails** | U-10 (one part fails), U-23 (one part fails) | 9 of 12 |
| K11 | Pre-signed batches plus a transport (chat) | 7.3 (dg) + 2.5 (bcdeg) | C 8.11 | **fails** | U-10 (one part fails), U-23 (one part fails) | 11 of 12 |
| K12 | A FROST group key under the Nostr lock, plus Nostr | 7.1 (bcde) + 4.1 (abcdeg) | C 8.12 | **fails** | U-01, U-02, U-06, U-10 (one part fails), U-23 (one part fails) | 7 of 12 |
| K13 | A server with on-chain anchoring | 2.3 (abdeg) + 5.2 (dg) | C 8.13 | **fails** | U-06 | 6 of 12 |
| N1 | Nostr relays, push notices and files | 4.1 (abdeg) + 7.5 (c) + 6.1 (abdeg) | new | **passes** | - | 7 of 12 |
| N2 | Serverless store, chat-bot notices and files | 2.3 (abdeg) + 2.5 (ceg) + 6.1 (abdeg) | new | **passes** | - | 7 of 12 |
| N3 | Email with Sigsheet files attached, files by hand as fallback | 2.6 (abcdeg) + 6.1 (abdeg) | new | **passes** | - | 6 of 12 |
| N4 | A Matrix room plus files | 4.2 (abcdeg) + 6.1 (abdeg) | new | **passes** | - | 6 of 12 |
| N5 | A code host plus push notices and files | 2.7 (abdeg) + 7.5 (c) + 6.1 (abdeg) | new | **passes** | - | 8 of 12 |

### Why the failing combinations fail

| Id | Combination | What fails (the deciding cells' reasons) |
|---|---|---|
| K02 | Nostr for signatures plus a file for large proposals | U-06, 4.1: Nostr notifies only while a client stays connected; closed tools and suspended phones cannot receive notifications without adding push. |
| K03 | On-chain notice cells plus an off-chain payload (a serverless store) | U-06, 5.3: Closed phones cannot watch incoming cells while suspended, and wallets must be open unless a push service runs. / U-10 and U-23 lost if 2.3 fails: no other part can carry both the proposal and the signatures (C §9), or it needs a carrier itself (links, push). |
| K04 | Light client watching plus witness-only posts | U-03, 5.2: Unspent configs are hidden on chain, and readers must already know a config to watch member addresses. / U-06, 5.2: Clients detect posts only while open and subscribed or polling, and suspended mobile apps need push. / U-10 and U-23 lost if 5.2 fails: no other part can carry both the proposal and the signatures (C §9), or it needs a carrier itself (links, push). |
| K05 | Hosted coordinator plus a Nostr mirror | U-01, 2.1: UTXO Global only knows the 2024 deployment code hash, excluding genesis and v2 groups. / U-06, 4.1: Nostr notifies only while a client stays connected; closed tools and suspended phones cannot receive notifications without adding push. / U-10 and U-23 lost if 4.1 fails: no other part can carry both the proposal and the signatures (C §9), or it needs a carrier itself (links, push). |
| K06 | Push notifier plus a store (serverless) | U-10 and U-23 lost if 2.3 fails: no other part can carry both the proposal and the signatures (C §9), or it needs a carrier itself (links, push). |
| K06b | Push notifier plus a store (Nostr) | U-10 and U-23 lost if 4.1 fails: no other part can carry both the proposal and the signatures (C §9), or it needs a carrier itself (links, push). |
| K07 | Khie-style live session plus a relay queue (Nostr) | U-06, 3.2: Notices arrive only while the app is open; suspended phones drop connections. |
| K08 | Fiber keysend plus an on-chain fallback | U-06, 3.4: Payments notify only while the recipient's node is online. |
| K10 | Email notice plus a static viewer link | U-10 and U-23 lost if 2.6 fails: no other part can carry both the proposal and the signatures (C §9), or it needs a carrier itself (links, push). |
| K11 | Pre-signed batches plus a transport (chat) | U-10 and U-23 lost if 2.5 fails: no other part can carry both the proposal and the signatures (C §9), or it needs a carrier itself (links, push). |
| K12 | A FROST group key under the Nostr lock, plus Nostr | U-01, 7.1: Threshold keys output one Schnorr signature and cannot sign CKB's three ECDSA multisig deployments. / U-02, 7.1: Key shares carry rounds for one Schnorr key rather than CKB M-of-N multisig configs with R = 0. / U-06, 7.1: Path 7.1 needs an interactive transport and lacks push notifications to wake closed apps. 4.1: Nostr notifies only while a client stays connected; closed tools and suspended phones cannot receive notifications without adding push. / U-10 and U-23 lost if 4.1 fails: no other part can carry both the proposal and the signatures (C §9), or it needs a carrier itself (links, push). |
| K13 | A server with on-chain anchoring | U-06, no part serves (c) in this combination |

Adding files by hand (6.1) as a part repairs the combinations that only lose U-10 and U-23: N1 is K06b with files, and N2 is K09 with files.

## Points of the passing combinations

| Id | Points (of 19) | 09 | 11 | 12 | 14 | 15 | 16 (N) | 17 | 18 | 19 | 20 (N) | 21 (N) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| N3 | **15.5** | C | M | M | C | C | C | M | M | M | M | M |
| N1 | **15** | C | M | M | C | C | C | M | M | M | C | M |
| K01b | **14.5** | C | M | M | C | X | C | M | M | M | M | M |
| N5 | **14.5** | C | M | M | C | X | C | M | M | M | M | M |
| K09 | **14** | C | M | M | C | X | C | M | M | M | C | M |
| N2 | **14** | C | M | M | C | X | C | M | M | M | C | M |
| N4 | **13.5** | C | M | M | C | C | C | M | C | M | C | C |
| K01 | **13** | C | M | M | C | X | C | M | C | M | M | C |

Columns are the SHOULD constraints and three NICE ones (N). M meets, C with conditions, X doesn't meet.

## N3: Email with Sigsheet files attached, files by hand as fallback (new)

**Parts:** 2.6 Email serving (a, b, c, d, e, g); 6.1 Files passed by hand serving (a, b, d, e, g).

**Gate: passes.** MUSTs met outright: U-01, U-02, U-04, U-07, U-10, U-22. With conditions: U-03, U-05, U-06, U-08, U-13, U-23. U-10 and U-23 when one part fails: kept.

| MUST | Result | Met by | Conditions |
|---|---|---|---|
| U-01 | meets | 2.6, 6.1 |  |
| U-02 | meets | 2.6, 6.1 |  |
| U-03 | meets with conditions | 2.6, 6.1 | 2.6: Member is on each group's mailing list and emails holding multisig configs are not diverted by spam filters. 6.1: Member already holds each group's Sigsheet config files locally and receives proposals via another passing channel. |
| U-04 | meets | 6.1 |  |
| U-05 | meets with conditions | 2.6, 6.1 | 2.6: Mail providers retain proposal and signature messages for 33 days without deletion or spam-filter diversion. 6.1: Members store proposal and signature files on local disks for 33 days without losing copies in manual handoffs. |
| U-06 | meets with conditions | 2.6 | 2.6: Mail apps notify phones without wallet open, spam filters do not block mail, and automated reminders target unsigned members. |
| U-07 | meets | 2.6, 6.1 |  |
| U-08 | meets with conditions | 2.6, 6.1 | 2.6: Proposer includes an initiator signature in Sigsheet, and mail providers deliver identical attachments to all members. 6.1: Proposer includes an initiator signature in Sigsheet, and members pass identical files without stale copies. |
| U-10 | meets | 6.1 |  |
| U-13 | meets with conditions | 2.6, 6.1 | 2.6: The wallet reads spends from the chain through a CKB indexer (C §1.7). 6.1: Member retains multisig_configs locally and queries a CKB indexer or light client for chain history. |
| U-22 | meets | 2.6 |  |
| U-23 | meets with conditions | 2.6, 6.1 | 2.6: Cancelling replacement proposal travels and stays on mail servers without spam-filter diversion; broadcast occurs outside email. 6.1: Cancelling replacement file and M signatures stay on local disks or channel without loss; broadcast occurs outside 6.1. |

**Points: 15.5 of 19.**

| SHOULD/NICE | Result | Points | Met by | Conditions |
|---|---|---|---|---|
| U-09 (SHOULD) | meets with conditions | 1 | 6.1 | 6.1: Members compare the transaction hash and signature set. |
| U-11 (SHOULD) | meets | 2 | 2.6, 6.1 |  |
| U-12 (SHOULD) | meets | 2 | 2.6, 6.1 |  |
| U-14 (SHOULD) | meets with conditions | 1 | 2.6, 6.1 | 2.6, 6.1: The group updates the path's own member list (accounts, chat, mailing list, repository) with the new config. |
| U-15 (SHOULD) | meets with conditions | 1 | 2.6, 6.1 | 2.6: Members encrypt mail to each other (e.g. OpenPGP or S/MIME). 6.1: Files pass member to member, not through a chat or repository host. |
| U-16 (NICE) | meets with conditions | 0.5 | 2.6, 6.1 | 2.6: Members connect through a proxy. |
| U-17 (SHOULD) | meets | 2 | 6.1 |  |
| U-18 (SHOULD) | meets | 2 | 2.6 |  |
| U-19 (SHOULD) | meets | 2 | 2.6, 6.1 |  |
| U-20 (NICE) | meets | 1 | 2.6 |  |
| U-21 (NICE) | meets | 1 | 2.6 |  |

- **Who runs what, and how long:** members' own mail providers carry and keep the messages (C 2.6 part 2); members keep their files (C 6.1). U-06's condition: automated reminders to members who haven't signed (matrix, 2.6 U-06), from a sender on a member's machine or a small host *(conclusion)*.
- **Running cost a month:** nothing new for mail; personal Gmail takes attachments up to 25 MB, so PR #34's 733,078-byte file fits (C 2.6 part 2); a host for the reminder sender if no member's machine runs it. **Per transaction:** nothing beyond the multisig transaction's own network fee, which every path pays, and no capacity locked (C §1.3); at the node's default minimum of 1,000 shannons per KB (C §1.3) a 1 KB transaction pays 0.00001 CKB *(computed)*.
- **Build effort (ILE Labs' estimate):** S to M. Basis: Sigsheet already writes and checks the files (C 6.1 parts 4, 6); new are "send by mail", "import from mail" and the reminder sender; mail apps already notify phones (C 2.6 part 6).
- **Dependency health:** ILE-Labs/Sigsheet 2026-11-24 (26 commits in a year, ILE Labs); ckb-devrel/ccc 2026-12-06 (100+ commits in a year, 10 authors).
- **New failure modes:** spam filters can divert a message, and each provider on the route can read an unencrypted one (C 2.6 parts 4, 5; red team U-09, U-15).
- **Red team (ILE Labs' verdicts):** fatal: none; see `redteam.md`.
- **First phase:** "Send by mail" from the Sigsheet tool (the file attached, encrypted to members) and "import from mail", with files by hand when mail fails; then the reminder sender.

## N1: Nostr relays, push notices and files (new)

**Parts:** 4.1 Nostr (path E) serving (a, b, d, e, g); 7.5 Push notifications as the (c) part serving (c); 6.1 Files passed by hand serving (a, b, d, e, g).

**Gate: passes.** MUSTs met outright: U-04, U-07, U-08, U-10, U-23. With conditions: U-01, U-02, U-03, U-05, U-06, U-13, U-22. U-10 and U-23 when one part fails: kept.

| MUST | Result | Met by | Conditions |
|---|---|---|---|
| U-01 | meets with conditions | 4.1, 7.5, 6.1 | 7.5: Push is deployment-agnostic, provided an application server posts notices and a companion store holds large proposals. |
| U-02 | meets with conditions | 4.1, 6.1 | 4.1: Relays and clients tolerate N-way NIP-17 fanout up to N = 15 despite NIP-17 advising against more than 10 participants. / Groups above 10 members go against NIP-17 advice; the group must accept that or use another membership setup. Messages are sent to each member. |
| U-03 | meets with conditions | 4.1, 7.5, 6.1 | 4.1: Member links their separate Nostr key and inbox relays to the CKB key, and local copies or relays retain configs. / Wallet keeps its own list of configs and maps each member's Nostr key to a CKB key hash. The path does not list configs. 7.5: Application server must route notices for all member configs without Topic collisions, using a store for large proposals. 6.1: Member already holds each group's Sigsheet config files locally and receives proposals via another passing channel. |
| U-04 | meets | 6.1 |  |
| U-05 | meets with conditions | 4.1, 6.1 | 4.1: Chosen relays retain kind:1059 events (and Blossom retains large files) at least 33 days without dropping them. / Chosen relays must keep kind:1059 events for at least 33 days. Relay retention is unknown, and relays may drop events. 6.1: Members store proposal and signature files on local disks for 33 days without losing copies in manual handoffs. |
| U-06 | meets with conditions | 7.5 | 7.5: Needs a running application server/watcher with APNs credentials, a push service, and a companion app for Neuron/ckb-cli. |
| U-07 | meets | 6.1 |  |
| U-08 | meets | 4.1 |  |
| U-10 | meets | 6.1 |  |
| U-13 | meets with conditions | 4.1, 6.1 | 4.1: The wallet reads spends from the chain through a CKB indexer (C §1.7). 6.1: Member retains multisig_configs locally and queries a CKB indexer or light client for chain history. |
| U-22 | meets with conditions | 4.1, 6.1 | 4.1: Files above relay limits go by NIP-17 kind:15, Blossom or out of band. 6.1: Unchanged Neuron and ckb-cli signers work via the Sigsheet tool except 2024 multisigs and extra witnesses. |
| U-23 | meets | 4.1 |  |

**Points: 15 of 19.**

| SHOULD/NICE | Result | Points | Met by | Conditions |
|---|---|---|---|---|
| U-09 (SHOULD) | meets with conditions | 1 | 7.5, 6.1 | 7.5: The push sender is not the store's operator. 6.1: Members compare the transaction hash and signature set. |
| U-11 (SHOULD) | meets | 2 | 6.1 |  |
| U-12 (SHOULD) | meets | 2 | 4.1, 6.1 |  |
| U-14 (SHOULD) | meets with conditions | 1 | 4.1, 6.1 | 4.1: Members update their local Nostr allowlists (or a NIP-29 admin updates the group) alongside the wallet's new CKB config. / Members must update their local allowlists, or the NIP-29 group, when the config changes. The wallet app does the config and sweep. 6.1: The group updates the path's own member list (accounts, chat, mailing list, repository) with the new config. |
| U-15 (SHOULD) | meets with conditions | 1 | 4.1, 6.1 | 4.1: Large files sent through Blossom are encrypted first (kind:15 aes-gcm). 6.1: Files pass member to member, not through a chat or repository host. |
| U-16 (NICE) | meets with conditions | 0.5 | 4.1, 6.1 | 4.1: Clients route Nostr WebSocket and Blossom traffic through a proxy or Tor, since relays otherwise see IPs. / Members must reach relays through a proxy or similar transport; without it relays see client IPs. |
| U-17 (SHOULD) | meets | 2 | 4.1, 6.1 |  |
| U-18 (SHOULD) | meets | 2 | 7.5 |  |
| U-19 (SHOULD) | meets | 2 | 4.1, 6.1 |  |
| U-20 (NICE) | meets with conditions | 0.5 | 4.1, 6.1 | 4.1: The proposer or wallet embeds the authorization reference in the Nostr payload or Sigsheet metadata within relay limits. / The proposal file or event must carry a reference to the authorization. The input documents no such field. 6.1: The Sigsheet format carries a reference field. |
| U-21 (NICE) | meets | 1 | 7.5 |  |

- **Who runs what, and how long:** who runs relays, and how long they keep events, are [UNKNOWN] (C 4.1 parts 2, 10); someone runs the push application server with the app's APNs token or certificate for as long as the group wants phone notices (C 7.5 part 2); members keep their files (C 6.1).
- **Running cost a month:** relay prices are not in C (`nostr.wine` sets `payment_required`, C 4.1 part 2); push provider costs [UNKNOWN] (C 7.5 part 2); a host for the push sender. **Per transaction:** nothing beyond the multisig transaction's own network fee, which every path pays, and no capacity locked (C §1.3); at the node's default minimum of 1,000 shannons per KB (C §1.3) a 1 KB transaction pays 0.00001 CKB *(computed)*.
- **Build effort (ILE Labs' estimate):** L (months). Basis: the `ckb-sigsheet-relay` adapter over NIP-17 and NIP-59 (C 4.1 part 1), relay choice and retries, a push sender and an app that receives notices (C 7.5 parts 2, 6).
- **Dependency health:** ILE-Labs/Sigsheet 2026-11-24 (26 commits in a year, ILE Labs); ckb-devrel/ccc 2026-12-06 (100+ commits in a year, 10 authors); nbd-wtf/nostr-tools 2026-11-19 (100+ commits in a year, 19 authors); rust-nostr/nostr 2026-12-06 (100+ commits in a year, 11 authors).
- **New failure modes:** relays can drop or delay events undetectably (C 4.1 part 4); the relay's `file_sha256` and the file in hand can differ (C 8.2 part 5); notices can expire unseen and the push service sees who is asked and when (C 8.6 part 5).
- **Red team (ILE Labs' verdicts):** fatal: none; see `redteam.md`.
- **First phase:** Files by hand (6.1); then the Nostr adapter for signatures and small proposals; then push.

## K01b: Files plus a messenger (C 8.1)

**Parts:** 6.1 Files passed by hand serving (a, b, d, e, g); 2.5 Chat bots and messengers (Telegram, Discord, WeCom) serving (b, c, d, e, g).

**Gate: passes.** MUSTs met outright: U-04, U-07, U-10. With conditions: U-01, U-02, U-03, U-05, U-06, U-08, U-13, U-22, U-23. U-10 and U-23 when one part fails: kept.

| MUST | Result | Met by | Conditions |
|---|---|---|---|
| U-01 | meets with conditions | 6.1, 2.5 | 2.5: Uses a two-way messenger rather than send-only WeCom robot, and bot has a CKB RPC for (f) handling all deployments. |
| U-02 | meets with conditions | 6.1, 2.5 | 2.5: Uses Telegram or Discord for (e) within attachment size limits, and bot has CKB RPC for (f). |
| U-03 | meets with conditions | 6.1, 2.5 | 6.1: Member already holds each group's Sigsheet config files locally and receives proposals via another passing channel. 2.5: Uses Telegram or Discord for (e), with shared chats or bot mapping covering each multisig config. |
| U-04 | meets | 6.1 |  |
| U-05 | meets with conditions | 6.1, 2.5 | 6.1: Members store proposal and signature files on local disks for 33 days without losing copies in manual handoffs. 2.5: Uses Telegram or Discord rather than 3-day WeCom files, and platform keeps messages and bot active 33 days. |
| U-06 | meets with conditions | 2.5 | 2.5: Members join the chat with notifications enabled, and the bot maps multisig keys to chat handles to ping non-signers. |
| U-07 | meets | 6.1 |  |
| U-08 | meets with conditions | 6.1, 2.5 | 6.1: Proposer includes an initiator signature in Sigsheet, and members pass identical files without stale copies. 2.5: Proposer includes an initiator signature in Sigsheet, and platform or bot posts one shared message without equivocation. |
| U-10 | meets | 6.1 |  |
| U-13 | meets with conditions | 6.1, 2.5 | 6.1: Member retains multisig_configs locally and queries a CKB indexer or light client for chain history. 2.5: The wallet reads spends from the chain through a CKB indexer (C §1.7). |
| U-22 | meets with conditions | 6.1, 2.5 | 6.1: Unchanged Neuron and ckb-cli signers work via the Sigsheet tool except 2024 multisigs and extra witnesses. 2.5: Uses open Sigsheet files within Telegram or Discord limits rather than send-only WeCom, with bot CKB RPC for (f). |
| U-23 | meets with conditions | 6.1, 2.5 | 6.1: Cancelling replacement file and M signatures stay on local disks or channel without loss; broadcast occurs outside 6.1. 2.5: Cancelling replacement proposal travels via Telegram or Discord without deletion or bot ban, and bot has RPC for (f). |

**Points: 14.5 of 19.**

| SHOULD/NICE | Result | Points | Met by | Conditions |
|---|---|---|---|---|
| U-09 (SHOULD) | meets with conditions | 1 | 6.1, 2.5 | 6.1: Members compare the transaction hash and signature set. 2.5: All members are in one group chat. |
| U-11 (SHOULD) | meets | 2 | 6.1, 2.5 |  |
| U-12 (SHOULD) | meets | 2 | 6.1, 2.5 |  |
| U-14 (SHOULD) | meets with conditions | 1 | 6.1 | 6.1: The group updates the path's own member list (accounts, chat, mailing list, repository) with the new config. |
| U-15 (SHOULD) | doesn't meet | 0 | 6.1, 2.5 | 6.1: Files pass member to member, not through a chat or repository host. |
| U-16 (NICE) | meets with conditions | 0.5 | 6.1, 2.5 | 2.5: Members connect through a proxy. |
| U-17 (SHOULD) | meets | 2 | 6.1 |  |
| U-18 (SHOULD) | meets | 2 | 2.5 |  |
| U-19 (SHOULD) | meets | 2 | 6.1, 2.5 |  |
| U-20 (NICE) | meets | 1 | 2.5 |  |
| U-21 (NICE) | meets | 1 | 2.5 |  |

- **Who runs what, and how long:** the chat platform runs the group chat for as long as the group uses it; members keep their files (C 2.5 part 1, 6.1 part 2). U-06's condition: a bot that maps member keys to chat handles and pings non-signers (matrix, 2.5 U-06), on a host someone runs.
- **Running cost a month:** nothing for the chat; a bot host, e.g. the $4.00-a-month droplet C prices for 2.2 (C 2.2 part 2). **Per transaction:** nothing beyond the multisig transaction's own network fee, which every path pays, and no capacity locked (C §1.3); at the node's default minimum of 1,000 shannons per KB (C §1.3) a 1 KB transaction pays 0.00001 CKB *(computed)*.
- **Build effort (ILE Labs' estimate):** M. Basis: files already move by hand (C 6.1); a bot that posts proposals and collects replies (C 2.5 part 1) and knows which member is which handle is new; C names no CKB tool that does it *(conclusion)*.
- **Dependency health:** ILE-Labs/Sigsheet 2026-11-24 (26 commits in a year, ILE Labs); ckb-devrel/ccc 2026-12-06 (100+ commits in a year, 10 authors); tdlib/telegram-bot-api 2026-11-21 (100+ commits in a year, 1 author, if the group uses Telegram).
- **New failure modes:** the file and the chat copy can disagree; the platform and every non-signer in the chat read each proposal (C 8.1 part 5, 2.5 part 5; red team U-15).
- **Red team (ILE Labs' verdicts):** fatal: U-15; see `redteam.md`.
- **First phase:** Sigsheet files posted in the group chat by hand; then the bot that pings non-signers.

## N5: A code host plus push notices and files (new)

**Parts:** 2.7 Code hosting and forum threads (the PR #34 case) serving (a, b, d, e, g); 7.5 Push notifications as the (c) part serving (c); 6.1 Files passed by hand serving (a, b, d, e, g).

**Gate: passes.** MUSTs met outright: U-02, U-04, U-07, U-10. With conditions: U-01, U-03, U-05, U-06, U-08, U-13, U-22, U-23. U-10 and U-23 when one part fails: kept.

| MUST | Result | Met by | Conditions |
|---|---|---|---|
| U-01 | meets with conditions | 2.7, 7.5, 6.1 | 7.5: Push is deployment-agnostic, provided an application server posts notices and a companion store holds large proposals. |
| U-02 | meets | 2.7, 6.1 |  |
| U-03 | meets with conditions | 2.7, 7.5, 6.1 | 2.7: Member watches every repository or thread their groups use, since host membership is informal and not key-indexed. 7.5: Application server must route notices for all member configs without Topic collisions, using a store for large proposals. 6.1: Member already holds each group's Sigsheet config files locally and receives proposals via another passing channel. |
| U-04 | meets | 6.1 |  |
| U-05 | meets with conditions | 2.7, 6.1 | 2.7: Code host stays online and does not hide or delete the branch, PR, or signature comments for 33 days. 6.1: Members store proposal and signature files on local disks for 33 days without losing copies in manual handoffs. |
| U-06 | meets with conditions | 7.5 | 7.5: Needs a running application server/watcher with APNs credentials, a push service, and a companion app for Neuron/ckb-cli. |
| U-07 | meets | 2.7, 6.1 |  |
| U-08 | meets with conditions | 2.7, 6.1 | 2.7: Proposer includes an initiator signature in the branch file, and host serves identical branch and comment state. 6.1: Proposer includes an initiator signature in Sigsheet, and members pass identical files without stale copies. |
| U-10 | meets | 6.1 |  |
| U-13 | meets with conditions | 2.7, 6.1 | 2.7: The wallet reads spends from the chain through a CKB indexer (C §1.7). 6.1: Member retains multisig_configs locally and queries a CKB indexer or light client for chain history. |
| U-22 | meets with conditions | 2.7, 6.1 | 2.7: Group posts open Sigsheet JSON on the branch and comments instead of ckb-cli's deploy file. 6.1: Unchanged Neuron and ckb-cli signers work via the Sigsheet tool except 2024 multisigs and extra witnesses. |
| U-23 | meets with conditions | 2.7, 6.1 | 2.7: Cancelling replacement proposal stays in the PR without host deletion; broadcast occurs outside this path. 6.1: Cancelling replacement file and M signatures stay on local disks or channel without loss; broadcast occurs outside 6.1. |

**Points: 14.5 of 19.**

| SHOULD/NICE | Result | Points | Met by | Conditions |
|---|---|---|---|---|
| U-09 (SHOULD) | meets with conditions | 1 | 2.7, 7.5, 6.1 | 2.7: The host serves the same thread to all. 7.5: The push sender is not the store's operator. 6.1: Members compare the transaction hash and signature set. |
| U-11 (SHOULD) | meets | 2 | 2.7, 6.1 |  |
| U-12 (SHOULD) | meets | 2 | 2.7, 6.1 |  |
| U-14 (SHOULD) | meets with conditions | 1 | 2.7, 6.1 | 2.7, 6.1: The group updates the path's own member list (accounts, chat, mailing list, repository) with the new config. |
| U-15 (SHOULD) | doesn't meet | 0 | 2.7, 6.1 | 6.1: Files pass member to member, not through a chat or repository host. |
| U-16 (NICE) | meets with conditions | 0.5 | 2.7, 6.1 | 2.7: Members connect through a proxy. |
| U-17 (SHOULD) | meets | 2 | 6.1 |  |
| U-18 (SHOULD) | meets | 2 | 7.5 |  |
| U-19 (SHOULD) | meets | 2 | 2.7, 6.1 |  |
| U-20 (NICE) | meets | 1 | 2.7 |  |
| U-21 (NICE) | meets | 1 | 7.5 |  |

- **Who runs what, and how long:** as K01, plus someone runs the push application server with the app's APNs token or certificate (C 7.5 part 2).
- **Running cost a month:** as K01, plus the push sender's host; push provider costs [UNKNOWN] (C 7.5 part 2). **Per transaction:** nothing beyond the multisig transaction's own network fee, which every path pays, and no capacity locked (C §1.3); at the node's default minimum of 1,000 shannons per KB (C §1.3) a 1 KB transaction pays 0.00001 CKB *(computed)*.
- **Build effort (ILE Labs' estimate):** M. Basis: K01's convention plus a push sender and an app that receives notices (C 7.5 parts 2, 6).
- **Dependency health:** ILE-Labs/Sigsheet 2026-11-24 (26 commits in a year, ILE Labs); ckb-devrel/ccc 2026-12-06 (100+ commits in a year, 10 authors); nervosnetwork/ckb-cli 2026-11-18 (53 commits in a year, 3 authors).
- **New failure modes:** as K01; notices can expire unseen (C 8.6 part 5).
- **Red team (ILE Labs' verdicts):** fatal: U-15; see `redteam.md`.
- **First phase:** K01 first; then push for members who don't watch the repository.

## K09: Chat-bot notices plus a server payload (C 8.9)

**Parts:** 2.5 Chat bots and messengers (Telegram, Discord, WeCom) serving (c, e, g); 2.3 Serverless functions with a managed store (Cloudflare Workers as the example) serving (a, b, d, e, g).

**Gate: passes.** MUSTs met outright: U-07, U-22, U-23. With conditions: U-01, U-02, U-03, U-04, U-05, U-06, U-08, U-10, U-13. U-10 and U-23 when one part fails: kept.

| MUST | Result | Met by | Conditions |
|---|---|---|---|
| U-01 | meets with conditions | 2.5, 2.3 | 2.5: Uses a two-way messenger rather than send-only WeCom robot, and bot has a CKB RPC for (f) handling all deployments. |
| U-02 | meets with conditions | 2.5, 2.3 | 2.5: Uses Telegram or Discord for (e) within attachment size limits, and bot has CKB RPC for (f). |
| U-03 | meets with conditions | 2.5, 2.3 | 2.5: Uses Telegram or Discord for (e), with shared chats or bot mapping covering each multisig config. 2.3: All configs containing the key must be registered in the store, within Workers limits. |
| U-04 | meets with conditions | 2.3 | 2.3: App must verify store member list against full config bytes from creation or on-chain spend. |
| U-05 | meets with conditions | 2.3 | 2.3: Account holder must keep the store active 33+ days without short TTLs or free-tier exhaustion. |
| U-06 | meets with conditions | 2.5 | 2.5: Members join the chat with notifications enabled, and the bot maps multisig keys to chat handles to ping non-signers. |
| U-07 | meets | 2.3 |  |
| U-08 | meets with conditions | 2.5, 2.3 | 2.5: Proposer includes an initiator signature in Sigsheet, and platform or bot posts one shared message without equivocation. 2.3: Proposal must carry an initiator signature in Sigsheet; store must not withhold it. |
| U-10 | meets with conditions | 2.5, 2.3 | 2.5: The member holding the file and signatures finishes by another path (e.g. files by hand, 6.1). 2.3: Member must hold a local Sigsheet copy and collect remaining signatures outside the downed service. |
| U-13 | meets with conditions | 2.5, 2.3 | 2.5: The wallet reads spends from the chain through a CKB indexer (C §1.7). 2.3: Group configs must be known, and the app must read external spends from a CKB indexer. |
| U-22 | meets | 2.3 |  |
| U-23 | meets | 2.3 |  |

**Points: 14 of 19.**

| SHOULD/NICE | Result | Points | Met by | Conditions |
|---|---|---|---|---|
| U-09 (SHOULD) | meets with conditions | 1 | 2.5 | 2.5: All members are in one group chat. |
| U-11 (SHOULD) | meets | 2 | 2.3 |  |
| U-12 (SHOULD) | meets | 2 | 2.5, 2.3 |  |
| U-14 (SHOULD) | meets with conditions | 1 | 2.3 | 2.3: The group updates the path's own member list (accounts, chat, mailing list, repository) with the new config. |
| U-15 (SHOULD) | doesn't meet | 0 | 2.5, 2.3 |  |
| U-16 (NICE) | meets with conditions | 0.5 | 2.5, 2.3 | 2.5: Members connect through a proxy. 2.3: Members connect through a proxy or Tor. |
| U-17 (SHOULD) | meets | 2 | 2.3 |  |
| U-18 (SHOULD) | meets | 2 | 2.5 |  |
| U-19 (SHOULD) | meets | 2 | 2.5, 2.3 |  |
| U-20 (NICE) | meets with conditions | 0.5 | 2.3 | 2.3: The store and file carry a reference field. |
| U-21 (NICE) | meets | 1 | 2.5 |  |

- **Who runs what, and how long:** a member's Cloudflare account runs the store while proposals are open (C 2.3 part 2); the chat platform carries notices (C 8.9 part 2). U-06's condition: the bot, as in K01b.
- **Running cost a month:** $0 on Workers Free (100,000 requests a day) or the paid plan's $5 minimum (C 2.3 part 2), plus the bot's host. **Per transaction:** nothing beyond the multisig transaction's own network fee, which every path pays, and no capacity locked (C §1.3); at the node's default minimum of 1,000 shannons per KB (C §1.3) a 1 KB transaction pays 0.00001 CKB *(computed)*.
- **Build effort (ILE Labs' estimate):** M. Basis: a Worker with its store and a web page, plus the bot; the same kind of app as UTXO Global's coordinator and .bit's wizard (C 2.1, 2.2).
- **Dependency health:** ILE-Labs/Sigsheet 2026-11-24 (26 commits in a year, ILE Labs); ckb-devrel/ccc 2026-12-06 (100+ commits in a year, 10 authors); tdlib/telegram-bot-api 2026-11-21 (100+ commits in a year, 1 author, if the group uses Telegram).
- **New failure modes:** a chat link can point to a store that is down (C 8.9 part 5); the operator, the platform and the chat see pending payments (C 2.0 part 5, 2.5 part 5; red team).
- **Red team (ILE Labs' verdicts):** fatal: U-15; see `redteam.md`.
- **First phase:** None of its own: N2 is K09 plus files by hand and is at least as good on every count.

## N2: Serverless store, chat-bot notices and files (new)

**Parts:** 2.3 Serverless functions with a managed store (Cloudflare Workers as the example) serving (a, b, d, e, g); 2.5 Chat bots and messengers (Telegram, Discord, WeCom) serving (c, e, g); 6.1 Files passed by hand serving (a, b, d, e, g).

**Gate: passes.** MUSTs met outright: U-04, U-07, U-10, U-22, U-23. With conditions: U-01, U-02, U-03, U-05, U-06, U-08, U-13. U-10 and U-23 when one part fails: kept.

| MUST | Result | Met by | Conditions |
|---|---|---|---|
| U-01 | meets with conditions | 2.3, 2.5, 6.1 | 2.5: Uses a two-way messenger rather than send-only WeCom robot, and bot has a CKB RPC for (f) handling all deployments. |
| U-02 | meets with conditions | 2.3, 2.5, 6.1 | 2.5: Uses Telegram or Discord for (e) within attachment size limits, and bot has CKB RPC for (f). |
| U-03 | meets with conditions | 2.3, 2.5, 6.1 | 2.3: All configs containing the key must be registered in the store, within Workers limits. 2.5: Uses Telegram or Discord for (e), with shared chats or bot mapping covering each multisig config. 6.1: Member already holds each group's Sigsheet config files locally and receives proposals via another passing channel. |
| U-04 | meets | 6.1 |  |
| U-05 | meets with conditions | 2.3, 6.1 | 2.3: Account holder must keep the store active 33+ days without short TTLs or free-tier exhaustion. 6.1: Members store proposal and signature files on local disks for 33 days without losing copies in manual handoffs. |
| U-06 | meets with conditions | 2.5 | 2.5: Members join the chat with notifications enabled, and the bot maps multisig keys to chat handles to ping non-signers. |
| U-07 | meets | 2.3, 6.1 |  |
| U-08 | meets with conditions | 2.3, 2.5, 6.1 | 2.3: Proposal must carry an initiator signature in Sigsheet; store must not withhold it. 2.5: Proposer includes an initiator signature in Sigsheet, and platform or bot posts one shared message without equivocation. 6.1: Proposer includes an initiator signature in Sigsheet, and members pass identical files without stale copies. |
| U-10 | meets | 6.1 |  |
| U-13 | meets with conditions | 2.3, 2.5, 6.1 | 2.3: Group configs must be known, and the app must read external spends from a CKB indexer. 2.5: The wallet reads spends from the chain through a CKB indexer (C §1.7). 6.1: Member retains multisig_configs locally and queries a CKB indexer or light client for chain history. |
| U-22 | meets | 2.3 |  |
| U-23 | meets | 2.3 |  |

**Points: 14 of 19.**

| SHOULD/NICE | Result | Points | Met by | Conditions |
|---|---|---|---|---|
| U-09 (SHOULD) | meets with conditions | 1 | 2.5, 6.1 | 2.5: All members are in one group chat. 6.1: Members compare the transaction hash and signature set. |
| U-11 (SHOULD) | meets | 2 | 2.3, 6.1 |  |
| U-12 (SHOULD) | meets | 2 | 2.3, 2.5, 6.1 |  |
| U-14 (SHOULD) | meets with conditions | 1 | 2.3, 6.1 | 2.3, 6.1: The group updates the path's own member list (accounts, chat, mailing list, repository) with the new config. |
| U-15 (SHOULD) | doesn't meet | 0 | 2.3, 2.5, 6.1 | 6.1: Files pass member to member, not through a chat or repository host. |
| U-16 (NICE) | meets with conditions | 0.5 | 2.3, 2.5, 6.1 | 2.3: Members connect through a proxy or Tor. 2.5: Members connect through a proxy. |
| U-17 (SHOULD) | meets | 2 | 2.3, 6.1 |  |
| U-18 (SHOULD) | meets | 2 | 2.5 |  |
| U-19 (SHOULD) | meets | 2 | 2.3, 2.5, 6.1 |  |
| U-20 (NICE) | meets with conditions | 0.5 | 2.3, 6.1 | 2.3: The store and file carry a reference field. 6.1: The Sigsheet format carries a reference field. |
| U-21 (NICE) | meets | 1 | 2.5 |  |

- **Who runs what, and how long:** as K09; members also keep their files (C 6.1).
- **Running cost a month:** as K09. **Per transaction:** nothing beyond the multisig transaction's own network fee, which every path pays, and no capacity locked (C §1.3); at the node's default minimum of 1,000 shannons per KB (C §1.3) a 1 KB transaction pays 0.00001 CKB *(computed)*.
- **Build effort (ILE Labs' estimate):** M, as K09; the files are Sigsheet's existing format.
- **Dependency health:** ILE-Labs/Sigsheet 2026-11-24 (26 commits in a year, ILE Labs); ckb-devrel/ccc 2026-12-06 (100+ commits in a year, 10 authors); tdlib/telegram-bot-api 2026-11-21 (100+ commits in a year, 1 author, if the group uses Telegram).
- **New failure modes:** as K09; a stale file copy (C 8.9 part 5).
- **Red team (ILE Labs' verdicts):** fatal: U-15; see `redteam.md`.
- **First phase:** Files by hand; then the Worker store with chat-bot notices.

## N4: A Matrix room plus files (new)

**Parts:** 4.2 Matrix serving (a, b, c, d, e, g); 6.1 Files passed by hand serving (a, b, d, e, g).

**Gate: passes.** MUSTs met outright: U-01, U-02, U-04, U-07, U-10, U-23. With conditions: U-03, U-05, U-06, U-08, U-13, U-22. U-10 and U-23 when one part fails: kept.

| MUST | Result | Met by | Conditions |
|---|---|---|---|
| U-01 | meets | 4.2, 6.1 |  |
| U-02 | meets | 4.2, 6.1 |  |
| U-03 | meets with conditions | 4.2, 6.1 | 4.2: A Matrix-to-CKB key binding is defined (currently [UNKNOWN]) and Matrix rooms retain all unpurged multisig configs. / Wallet keeps its own list of configs and a room per config; the binding of a Matrix account to a CKB key is unknown. 6.1: Member already holds each group's Sigsheet config files locally and receives proposals via another passing channel. |
| U-04 | meets | 6.1 |  |
| U-05 | meets with conditions | 4.2, 6.1 | 4.2: Homeservers keep event retention disabled (or >= 33 days), stay online, and media retention (currently [UNKNOWN]) is >= 33 days. / Retention must stay disabled, or be set above 33 days, on all participating homeservers. Upload retention is unknown. 6.1: Members store proposal and signature files on local disks for 33 days without losing copies in manual handoffs. |
| U-06 | meets with conditions | 4.2 | 4.2: Matrix phone push (currently [UNKNOWN]) or background watchers notify unsigned members without requiring the wallet tool open. / A push route to members' devices must exist for a closed client; the input marks push unknown. |
| U-07 | meets | 6.1 |  |
| U-08 | meets with conditions | 4.2, 6.1 | 4.2: Proposals carry an initiator signature, or the room uses end-to-end encryption with verified devices. 6.1: Proposer includes an initiator signature in Sigsheet, and members pass identical files without stale copies. |
| U-10 | meets | 6.1 |  |
| U-13 | meets with conditions | 4.2, 6.1 | 4.2: The wallet reads spends from the chain through a CKB indexer (C §1.7). 6.1: Member retains multisig_configs locally and queries a CKB indexer or light client for chain history. |
| U-22 | meets with conditions | 4.2, 6.1 | 4.2: Uploads of the file's size are accepted and kept. 6.1: Unchanged Neuron and ckb-cli signers work via the Sigsheet tool except 2024 multisigs and extra witnesses. |
| U-23 | meets | 4.2 |  |

**Points: 13.5 of 19.**

| SHOULD/NICE | Result | Points | Met by | Conditions |
|---|---|---|---|---|
| U-09 (SHOULD) | meets with conditions | 1 | 4.2, 6.1 | 4.2: Members compare room history across homeservers to spot withheld or differing items (not established in C). 6.1: Members compare the transaction hash and signature set. |
| U-11 (SHOULD) | meets | 2 | 6.1 |  |
| U-12 (SHOULD) | meets | 2 | 4.2, 6.1 |  |
| U-14 (SHOULD) | meets with conditions | 1 | 4.2, 6.1 | 4.2: Room membership is updated alongside the wallet's new CKB config and Matrix-to-CKB key binding (currently [UNKNOWN]) is tracked. / Room membership must be updated when the config changes; Matrix-to-CKB key binding is unknown. The wallet app does the config and sweep. 6.1: The group updates the path's own member list (accounts, chat, mailing list, repository) with the new config. |
| U-15 (SHOULD) | meets with conditions | 1 | 4.2, 6.1 | 4.2: Matrix rooms enable end-to-end encryption (currently [UNKNOWN]), encrypt uploaded files, and restrict room membership to the N members. / The room must be end-to-end encrypted and members-only; whether operators see plaintext is unknown. Homeservers store replicated history. 6.1: Files pass member to member, not through a chat or repository host. |
| U-16 (NICE) | meets with conditions | 0.5 | 4.2, 6.1 | 4.2: Members connect to homeservers through a proxy or Tor, since whether operators see IPs is [UNKNOWN]. / Clients must reach the homeserver through a proxy or similar transport; whether operators see IP addresses is unknown. |
| U-17 (SHOULD) | meets | 2 | 6.1 |  |
| U-18 (SHOULD) | meets with conditions | 1 | 4.2 | 4.2: Matrix clients that show notices support Chinese and English (unknown in C). |
| U-19 (SHOULD) | meets | 2 | 4.2, 6.1 |  |
| U-20 (NICE) | meets with conditions | 0.5 | 4.2, 6.1 | 4.2: The proposer or wallet embeds the authorization reference in the room event or Sigsheet metadata within 65,536 bytes. / The proposal event or file must carry a reference to the authorization. The input documents no such field. 6.1: The Sigsheet format carries a reference field. |
| U-21 (NICE) | meets with conditions | 0.5 | 4.2 | 4.2: Matrix phone apps or mobile browsers and iOS/Android push work without a desktop session (all currently [UNKNOWN]). / A phone Matrix client or push route must exist and work without a desktop session; the input marks both unknown. |

- **Who runs what, and how long:** members or third parties run homeservers, optionally behind a reverse proxy, for as long as the room is used (C 4.2 part 2).
- **Running cost a month:** hosting costs [UNKNOWN] (C 4.2 part 10). **Per transaction:** nothing beyond the multisig transaction's own network fee, which every path pays, and no capacity locked (C §1.3); at the node's default minimum of 1,000 shannons per KB (C §1.3) a 1 KB transaction pays 0.00001 CKB *(computed)*.
- **Build effort (ILE Labs' estimate):** M. Basis: a Matrix client in the tool and a room per group; encryption, browser and phone clients and iOS push are [UNKNOWN] in C (C 4.2 part 10).
- **Dependency health:** ILE-Labs/Sigsheet 2026-11-24 (26 commits in a year, ILE Labs); ckb-devrel/ccc 2026-12-06 (100+ commits in a year, 10 authors); element-hq/synapse 2026-12-05 (100+ commits in a year, 25 authors).
- **New failure modes:** a member's own homeserver can go down or censor that member, and a reverse proxy can reject a large upload (C 4.2 part 4; red team).
- **Red team (ILE Labs' verdicts):** fatal: none; see `redteam.md`.
- **First phase:** Files by hand; then a Matrix room per group, once Matrix encryption and phone push are checked.

## K01: Files plus a code host (C 8.1)

**Parts:** 6.1 Files passed by hand serving (a, b, d, e, g); 2.7 Code hosting and forum threads (the PR #34 case) serving (b, c, d, e, g).

**Gate: passes.** MUSTs met outright: U-01, U-02, U-04, U-07, U-10. With conditions: U-03, U-05, U-06, U-08, U-13, U-22, U-23. U-10 and U-23 when one part fails: kept.

| MUST | Result | Met by | Conditions |
|---|---|---|---|
| U-01 | meets | 6.1, 2.7 |  |
| U-02 | meets | 6.1, 2.7 |  |
| U-03 | meets with conditions | 6.1, 2.7 | 6.1: Member already holds each group's Sigsheet config files locally and receives proposals via another passing channel. 2.7: Member watches every repository or thread their groups use, since host membership is informal and not key-indexed. |
| U-04 | meets | 6.1 |  |
| U-05 | meets with conditions | 6.1, 2.7 | 6.1: Members store proposal and signature files on local disks for 33 days without losing copies in manual handoffs. 2.7: Code host stays online and does not hide or delete the branch, PR, or signature comments for 33 days. |
| U-06 | meets with conditions | 2.7 | 2.7: Members hold host accounts watching the repo with notifications on, and non-signers are mapped to host handles. |
| U-07 | meets | 6.1, 2.7 |  |
| U-08 | meets with conditions | 6.1, 2.7 | 6.1: Proposer includes an initiator signature in Sigsheet, and members pass identical files without stale copies. 2.7: Proposer includes an initiator signature in the branch file, and host serves identical branch and comment state. |
| U-10 | meets | 6.1 |  |
| U-13 | meets with conditions | 6.1, 2.7 | 6.1: Member retains multisig_configs locally and queries a CKB indexer or light client for chain history. 2.7: The wallet reads spends from the chain through a CKB indexer (C §1.7). |
| U-22 | meets with conditions | 6.1, 2.7 | 6.1: Unchanged Neuron and ckb-cli signers work via the Sigsheet tool except 2024 multisigs and extra witnesses. 2.7: Group posts open Sigsheet JSON on the branch and comments instead of ckb-cli's deploy file. |
| U-23 | meets with conditions | 6.1, 2.7 | 6.1: Cancelling replacement file and M signatures stay on local disks or channel without loss; broadcast occurs outside 6.1. 2.7: Cancelling replacement proposal stays in the PR without host deletion; broadcast occurs outside this path. |

**Points: 13 of 19.**

| SHOULD/NICE | Result | Points | Met by | Conditions |
|---|---|---|---|---|
| U-09 (SHOULD) | meets with conditions | 1 | 6.1, 2.7 | 6.1: Members compare the transaction hash and signature set. 2.7: The host serves the same thread to all. |
| U-11 (SHOULD) | meets | 2 | 6.1, 2.7 |  |
| U-12 (SHOULD) | meets | 2 | 6.1, 2.7 |  |
| U-14 (SHOULD) | meets with conditions | 1 | 6.1 | 6.1: The group updates the path's own member list (accounts, chat, mailing list, repository) with the new config. |
| U-15 (SHOULD) | doesn't meet | 0 | 6.1, 2.7 | 6.1: Files pass member to member, not through a chat or repository host. |
| U-16 (NICE) | meets with conditions | 0.5 | 6.1, 2.7 | 2.7: Members connect through a proxy. |
| U-17 (SHOULD) | meets | 2 | 6.1 |  |
| U-18 (SHOULD) | meets with conditions | 1 | 2.7 | 2.7: Members set the host's language; posts carry both. |
| U-19 (SHOULD) | meets | 2 | 6.1, 2.7 |  |
| U-20 (NICE) | meets | 1 | 2.7 |  |
| U-21 (NICE) | meets with conditions | 0.5 | 2.7 | 2.7: Members watch the repository in the host's phone app. |

- **Who runs what, and how long:** GitHub hosts the repository, pull request and notifications for as long as the group keeps them; members keep their own files (C 2.7 part 2, 6.1 part 2). U-06's condition: non-signers mapped to host handles (matrix, 2.7 U-06), e.g. a workflow that mentions them *(conclusion)*.
- **Running cost a month:** nothing to host: a repository and accounts (C 2.7 part 2); C gives no price. **Per transaction:** nothing beyond the multisig transaction's own network fee, which every path pays, and no capacity locked (C §1.3); at the node's default minimum of 1,000 shannons per KB (C §1.3) a 1 KB transaction pays 0.00001 CKB *(computed)*.
- **Build effort (ILE Labs' estimate):** S to M. Basis: PR #34's signers already posted 206-to-213-character signature replies on the pull request (C 8.1 part 3); new are Sigsheet files on a branch and the mentions for non-signers.
- **Dependency health:** ILE-Labs/Sigsheet 2026-11-24 (26 commits in a year, ILE Labs); ckb-devrel/ccc 2026-12-06 (100+ commits in a year, 10 authors); nervosnetwork/ckb-cli 2026-11-18 (53 commits in a year, 3 authors).
- **New failure modes:** the local file and the PR copy can disagree on the current version or signature set; a public PR exposes proposals and member key hashes (C 8.1 part 5; red team U-15).
- **Red team (ILE Labs' verdicts):** fatal: U-15; see `redteam.md`.
- **First phase:** Sigsheet files on a branch of the group's repository, signatures as files or replies; then the mentions for non-signers.
