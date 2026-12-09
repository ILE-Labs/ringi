# Stage 2: the shortlist and the recommendation

Combinations of C's paths, judged against the 23 constraints confirmed in `constraints-confirmed.md`. A combination is on the shortlist when it meets all 12 MUSTs, keeping U-10 and U-23 when any one part fails (`combinations.md`). The shortlist is ordered by SHOULD/NICE points. Spark's $2,000 and its timeframe are not a filter; build effort is a fact below. The recommendation is a suggestion; ILE Labs decides.

## The shortlist: 8 of 20 combinations pass every MUST

| # | Id | Combination | Points (of 19) | MUSTs met only with conditions | Red team: fatal (ILE Labs) | Who runs what | Cost a month | Build effort |
|---|---|---|---|---|---|---|---|---|
| 1 | N3 | Email with Sigsheet files attached, files by hand as fallback | **15.5** | 6 (U-03, U-05, U-06, U-08, U-13, U-23) | none | members' mail; a reminder sender | nothing new for mail; personal Gmail takes attachments up to 25 MB, so PR #34's 733,078-byte file fits (C 2.6 part 2); a host for the reminder sender if no member's machine runs it. | S-M |
| 2 | N1 | Nostr relays, push notices and files | **15** | 7 (U-01, U-02, U-03, U-05, U-06, U-13, U-22) | none | Nostr relays; push sender | relay prices are not in C (`nostr.wine` sets `payment_required`, C 4.1 part 2); push provider costs [UNKNOWN] (C 7.5 part 2); a host for the push sender. | L |
| 3 | K01b | Files plus a messenger | **14.5** | 9 (U-01, U-02, U-03, U-05, U-06, U-08, U-13, U-22, U-23) | U-15 | chat platform; a bot host | nothing for the chat; a bot host, e.g. the $4.00-a-month droplet C prices for 2.2 (C 2.2 part 2). | M |
| 4 | N5 | A code host plus push notices and files | **14.5** | 8 (U-01, U-03, U-05, U-06, U-08, U-13, U-22, U-23) | U-15 | GitHub; push sender | as K01, plus the push sender's host; push provider costs [UNKNOWN] (C 7.5 part 2). | M |
| 5 | K09 | Chat-bot notices plus a server payload | **14** | 9 (U-01, U-02, U-03, U-04, U-05, U-06, U-08, U-10, U-13) | U-15 | Workers store; bot host | $0 on Workers Free (100,000 requests a day) or the paid plan's $5 minimum (C 2.3 part 2), plus the bot's host. | M |
| 6 | N2 | Serverless store, chat-bot notices and files | **14** | 7 (U-01, U-02, U-03, U-05, U-06, U-08, U-13) | U-15 | Workers store; bot host | as K09. | M |
| 7 | N4 | A Matrix room plus files | **13.5** | 6 (U-03, U-05, U-06, U-08, U-13, U-22) | none | Matrix homeservers | hosting costs [UNKNOWN] (C 4.2 part 10). | M |
| 8 | K01 | Files plus a code host | **13** | 7 (U-03, U-05, U-06, U-08, U-13, U-22, U-23) | U-15 | GitHub; a mention workflow | nothing to host: a repository and accounts (C 2.7 part 2); C gives no price. | S-M |

Per transaction, each costs nothing beyond the multisig transaction's own network fee, which every path pays, and no capacity locked (C §1.3); at the node's default minimum of 1,000 shannons per KB (C §1.3) a 1 KB transaction pays 0.00001 CKB *(computed)*. K09b has the same parts as K01b. The 12 failing combinations and why are in `combinations.md`: eight have no part that can tell a member with a closed wallet that a proposal waits (U-06), and K06, K06b, K10 and K11 lose U-10 and U-23 when their one carrier fails.

### Facts per combination

| Id | Who runs what, and how long | Dependency health (last commit) | New failure modes | First phase |
|---|---|---|---|---|
| N3 | members' own mail providers carry and keep the messages (C 2.6 part 2); members keep their files (C 6.1). U-06's condition: automated reminders to members who haven't signed (matrix, 2.6 U-06), from a sender on a member's machine or a small host *(conclusion)*. | ILE-Labs/Sigsheet 2026-11-24 (26 commits in a year, ILE Labs); ckb-devrel/ccc 2026-12-06 (100+ commits in a year, 10 authors) | spam filters can divert a message, and each provider on the route can read an unencrypted one (C 2.6 parts 4, 5; red team U-09, U-15). | "Send by mail" from the Sigsheet tool (the file attached, encrypted to members) and "import from mail", with files by hand when mail fails; then the reminder sender. |
| N1 | who runs relays, and how long they keep events, are [UNKNOWN] (C 4.1 parts 2, 10); someone runs the push application server with the app's APNs token or certificate for as long as the group wants phone notices (C 7.5 part 2); members keep their files (C 6.1). | ILE-Labs/Sigsheet 2026-11-24 (26 commits in a year, ILE Labs); ckb-devrel/ccc 2026-12-06 (100+ commits in a year, 10 authors); nbd-wtf/nostr-tools 2026-11-19 (100+ commits in a year, 19 authors); rust-nostr/nostr 2026-12-06 (100+ commits in a year, 11 authors) | relays can drop or delay events undetectably (C 4.1 part 4); the relay's `file_sha256` and the file in hand can differ (C 8.2 part 5); notices can expire unseen and the push service sees who is asked and when (C 8.6 part 5). | Files by hand (6.1); then the Nostr adapter for signatures and small proposals; then push. |
| K01b | the chat platform runs the group chat for as long as the group uses it; members keep their files (C 2.5 part 1, 6.1 part 2). U-06's condition: a bot that maps member keys to chat handles and pings non-signers (matrix, 2.5 U-06), on a host someone runs. | ILE-Labs/Sigsheet 2026-11-24 (26 commits in a year, ILE Labs); ckb-devrel/ccc 2026-12-06 (100+ commits in a year, 10 authors); tdlib/telegram-bot-api 2026-11-21 (100+ commits in a year, 1 author, if the group uses Telegram) | the file and the chat copy can disagree; the platform and every non-signer in the chat read each proposal (C 8.1 part 5, 2.5 part 5; red team U-15). | Sigsheet files posted in the group chat by hand; then the bot that pings non-signers. |
| N5 | as K01, plus someone runs the push application server with the app's APNs token or certificate (C 7.5 part 2). | ILE-Labs/Sigsheet 2026-11-24 (26 commits in a year, ILE Labs); ckb-devrel/ccc 2026-12-06 (100+ commits in a year, 10 authors); nervosnetwork/ckb-cli 2026-11-18 (53 commits in a year, 3 authors) | as K01; notices can expire unseen (C 8.6 part 5). | K01 first; then push for members who don't watch the repository. |
| K09 | a member's Cloudflare account runs the store while proposals are open (C 2.3 part 2); the chat platform carries notices (C 8.9 part 2). U-06's condition: the bot, as in K01b. | ILE-Labs/Sigsheet 2026-11-24 (26 commits in a year, ILE Labs); ckb-devrel/ccc 2026-12-06 (100+ commits in a year, 10 authors); tdlib/telegram-bot-api 2026-11-21 (100+ commits in a year, 1 author, if the group uses Telegram) | a chat link can point to a store that is down (C 8.9 part 5); the operator, the platform and the chat see pending payments (C 2.0 part 5, 2.5 part 5; red team). | None of its own: N2 is K09 plus files by hand and is at least as good on every count. |
| N2 | as K09; members also keep their files (C 6.1). | ILE-Labs/Sigsheet 2026-11-24 (26 commits in a year, ILE Labs); ckb-devrel/ccc 2026-12-06 (100+ commits in a year, 10 authors); tdlib/telegram-bot-api 2026-11-21 (100+ commits in a year, 1 author, if the group uses Telegram) | as K09; a stale file copy (C 8.9 part 5). | Files by hand; then the Worker store with chat-bot notices. |
| N4 | members or third parties run homeservers, optionally behind a reverse proxy, for as long as the room is used (C 4.2 part 2). | ILE-Labs/Sigsheet 2026-11-24 (26 commits in a year, ILE Labs); ckb-devrel/ccc 2026-12-06 (100+ commits in a year, 10 authors); element-hq/synapse 2026-12-05 (100+ commits in a year, 25 authors) | a member's own homeserver can go down or censor that member, and a reverse proxy can reject a large upload (C 4.2 part 4; red team). | Files by hand; then a Matrix room per group, once Matrix encryption and phone push are checked. |
| K01 | GitHub hosts the repository, pull request and notifications for as long as the group keeps them; members keep their own files (C 2.7 part 2, 6.1 part 2). U-06's condition: non-signers mapped to host handles (matrix, 2.7 U-06), e.g. a workflow that mentions them *(conclusion)*. | ILE-Labs/Sigsheet 2026-11-24 (26 commits in a year, ILE Labs); ckb-devrel/ccc 2026-12-06 (100+ commits in a year, 10 authors); nervosnetwork/ckb-cli 2026-11-18 (53 commits in a year, 3 authors) | the local file and the PR copy can disagree on the current version or signature set; a public PR exposes proposals and member key hashes (C 8.1 part 5; red team U-15). | Sigsheet files on a branch of the group's repository, signatures as files or replies; then the mentions for non-signers. |

Build effort and its basis per combination: `combinations.md`.

## Recommendation (ILE Labs decides)

**Main: N3, email with Sigsheet files attached, and files by hand when mail fails (15.5 of 19).**

- It has the most points, and the red team found nothing fatal in it beyond U-07's compromised screens, which hit every combination alike. Its two holding attacks are fixable: spam filters dropping a message (members check against the files they hold) and providers reading mail (attachments encrypted to the members).
- Nothing new has to be hosted for the transport: members' own mail providers carry it, and members keep their files, which also covers U-05's 33 days. Build effort is the smallest on the list (S to M).
- What it needs, from its MUST conditions: a reminder sender for members who haven't signed (U-06); the proposer's own signature in the file, which members check against the proposer's key hash (U-08; the proposer signing first gives this *(conclusion)*); a CKB indexer for the spend log (U-13, as everywhere).

**Fallback: N1, Nostr relays with push notices, and files by hand (15 of 19).**

- Second on points, half a point behind; its proposals stay private to members through NIP-17 gift wraps (U-15 with conditions), and push reaches phones. The red team found nothing fatal beyond U-07.
- It is the largest build (L) and has the most open items: who runs the relays and the push sender, how long relays keep events (U-05 rests on members' files until that is known), and NIP-17's advice against groups above 10 members, which 7-of-12 and 9-of-15 groups exceed (U-02).
- Its first phase, files by hand, is N3's fallback too, so starting with N3 keeps N1 open.

**Why not the others.** K01b and N5 (14.5) and K09 and N2 (14) put pending payments where the platform, the store's operator or the public can read them (U-15 fatal in the red team). N4 (13.5) rests on Matrix encryption and phone push that C marks [UNKNOWN]. K01 (13) is public. The gaps are small: N3 and N1 differ only on U-20 (a NICE, half a point), and the next four are within 1.5 points, so the facts above decide as much as the points do.

## Decisive open items

- **Reminders for U-06, in every passing combination.** Each meets U-06 only with something that knows who hasn't signed and reminds them: a reminder sender (N3), a bot that maps keys to chat handles (K01b, K09, N2), a push sender (N1, N5), mentions on the host (K01), Matrix push (N4, [UNKNOWN] in C). C names no CKB tool that does this *(conclusion)*. Who runs it decides the "nothing to host" claim for N3.
- **N1's relays and push (fallback).** Who runs the relays and how long they keep `kind:1059` events are [UNKNOWN] (C 4.1 part 10); the push sender needs an operator holding the app's APNs credentials (C 7.5 part 2). If relays keep events under 33 days, U-05 rests on the files alone.
- **Wallet side, the same for every combination.** Whether the wallets show USDI amounts and label change (U-07) is [UNKNOWN] (A §5.2); Neuron and ckb-cli users can't sign 2024 multisigs through their files (C 6.1 part 6), so U-01 for those members rests on Sigsheet's own signer.

## How far to trust this

- **Settled from pinned source** (`claims.md`): CKB's node network and tx pool can't carry a partly signed transaction (CL-1); once any input of a proposal is spent, its signatures can never complete a transaction, and the cancelling spend needs M signatures (CL-2, which U-23 rests on for every combination); a cancelling spend can replace a sent but unconfirmed transaction if it pays enough (CL-3).
- **Two raters only on the smoke test** (46 cells of 4.1 and 4.2): exact agreement 28 of 46 (60.9%), Cohen's kappa 0.24; pass or fail agreement 40 of 46 (87.0%). The 18 disagreements were resolved from the quoted evidence. No other cell has a second rater.
- **Who rated what.** MUST cells: 324 of 324 rated, 167 by rater 1 alone and 125 by ILE Labs, with 8 changed by three stated consistency rules. SHOULD/NICE: 83 of 308, enough for the points of the passing combinations; ILE Labs rated 61 of them. Every quote in ILE Labs' ratings was found in C by script.
- **Effort tiers are estimates** with their basis stated; costs come from C, and C leaves relay, push, Matrix and chat-bot hosting costs [UNKNOWN].

## Quote checks

- **Quotes checked by script:** the raters' evidence quotes 315: 315 found in the excerpts given, 0 missing. Quoted phrases inside the raters' reasons 12: 8 found, 4 not (labels or paraphrases in quote marks, one C sentence cut with an ellipsis; none is used as evidence). ILE Labs' quotes: 131 in the MUST ratings and rules, 61 in the SHOULD/NICE cells, all found in C; 19 claim quotes found at their pinned source lines.
