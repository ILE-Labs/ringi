# Stage 3, part B1-S: replay of the stress cases S-01 to S-15

Written for ILE Labs on 2026-12-07 by a reviewer who wrote neither the designs nor the cases. Only the stress cases are replayed here; the real cases R-01 to R-15 are in [benchmark-replay-real.md](benchmark-replay-real.md).

## 0. Method and rules used

**Columns.** Today (baseline), D1, D2, D3 and M. For each case and design: verdict, what would happen, the part that does it, new risk, friction. Verdicts are Fixed, Partly, Not fixed, Worse, as defined in `benchmark-cases.md` §4. The Today column is rated against the same "Pass if" line, so the table can be compared.

**M, the merge** (`designs-summary.md`, merge note), taken in its default form:
- D1 as the base: local copies, the arrival rule, the signing screen, cancel, sweep, git and file channels.
- D2's Nostr inbox as the automatic channel for sheets and signatures.
- D1's chat webhook for notices only, with no payment in them.
- D3's helper as an opt-in. Where the helper changes a verdict, the case says so; the table rates M without it.

**Strictness rules applied.**
1. **Fixed** needs the "Pass if" line met by the design's own parts, with no [UNKNOWN] on the path of that case and no other team's unbuilt work on that path. A design that is silent on something the case needs is not credited for it.
2. **Partly** when the main failure goes away but a condition, an [UNKNOWN] or someone else's work remains.
3. **Common signing caveat (W).** All four designs share D1 §3.9. No phone wallet signs as a member. For the 2024 deployment, nothing signs with a payment view as released; UTXO Global's extension through CCC is untested for any deployment other than the one UTXO Global's own site uses (`connectors.md` §2.1, §9); Neuron and ckb-cli don't know the 2024 code hash (`connectors.md` §4, §5); Ledger, ckb-cli (P2) and OneKey sign only a bare hash, blind. I apply W only to cases whose "Pass if" is about signing (S-08, S-09, S-12), so one shared limit doesn't flatten every other case.
4. **Common app caveat (A).** The app's own screen is the only place the payment, USDI and change are shown (`connectors.md` §9; D1 §6.1). A bad app release is the worst case for every design (D1 §6.4). Not repeated per case.
5. **Time assumption for S-01.** A clock-shifted testnet run proves nothing about relay or chat retention. Only a real wait of 33 days does. The verdicts below rest on the designs' own text, not on a replay, and say so.
6. **Friction numbers** are the designs' own estimates (D1 §4, D2 §5, D3 §4): a signer's round is 4 steps with P1, 5 with P2 or P3, 7 with P4, 6 with P6, plus 1 to open a file in a chat-only group. First-time setup is 4 to 5 (D1), 6 to 9 (D2), 5 to 6 (D3, plus 4 to 6 for the operator once). They are design-stage estimates, not measurements.
7. Personas are P-1 to P-7 in `benchmark-cases.md` §3.

## 0.1 Findings from checking the designs against the research

These are reused in the cases.

- **F1. D3 has no dead-proposal check.** D3 §2 lists holding, signatures, reminders, sending and the record. It never says the helper checks whether an input was spent (CL-2). Its reminders could keep naming non-signers for a proposal that can no longer commit. D3 inherits D1's check only if the app does it.
- **F2. D3 has no size analysis.** The brief asked every design to cover the 733,078-byte sheet. D3 says "as D1" and never sizes the helper's store or the 10 ms Workers limit against a sheet that size (D3 §9 q2 leaves even a signature check [UNKNOWN]).
- **F3. D2's binding signature may not be possible for every member.** D2 §3 has the member's wallet sign a 32-byte hash "through the same connectors as a transaction". Neuron's connector is an offline-sign transaction file (P4), and the Ledger transaction path (P5) signs transactions only (`connectors.md` §3, §4). Only P1 (message signing), P2 (ckb-cli sign-message) and P6 (Ledger sign hash) can sign a bare hash. So a Neuron-only or Ledger-transaction-path member may not be able to bind a Nostr key. Not addressed in D2 [UNKNOWN].
- **F4. D2's binding hash is a bare 32-byte hash, the same kind of object as the lock's message.** The multisig lock recovers from the bare message (`connectors.md` §0), so a signer on P2 or P6 cannot tell a binding from a transaction message by what the device shows (blind). The member's trust is the app's screen, the same as for every blind path (caveat A). It adds one more routine blind signature, and Ledger's "Allow sign hash" must be turned on for it (D1 §4.1).
- **F5. The binding's own distribution is unspecified.** D2 puts bindings in the group card (D2 §3). A new binding after a lost key must reach every other app. Over Nostr it would arrive from a key the others don't yet accept. D2 doesn't say how this is bootstrapped [UNKNOWN].
- **F6. D1 shares a Telegram bot token among members "to send".** D1 §3.2 shows that a shared Telegram token lets a holder divert updates and delete messages, then still allows the token "only to send". Every member then holds that power. Discord's and WeCom's send-only webhooks don't have this problem (D1 §3.2). Other platforms' webhooks were not checked (D1 §8).
- **F7. D1 has no flow for a lost or stolen device that held the passphrase and webhook URL.** D1 §3.12 rotates both only on a member change. A device lost with a leaked card is not the same event.
- **F8. Concurrent proposals collide by default.** The app takes fee and capacity from the multisig's own cells and "by default the smallest" input for a cancel (D1 §3.4, §3.11). Two pending payouts built from the same cell kill each other when one commits (CL-2). D1 warns when two proposals spend the same input; none of the designs picks disjoint cells for concurrent proposals.
- **F9. Discord attachment retention is not covered.** D1 relies on files posted in a chat staying available for 33 days. Only WeCom's 3-day expiry is documented (`C-paths.md` §2.5). Discord's and Telegram's file retention was not found in the research [UNKNOWN].
- **F10. D2's phone alerts rest on two unconfirmed things.** Amethyst's code handles gift wraps through FCM or UnifiedPush and notifies on kinds 14 and 15 (D2 §4). Damus gives no readable content for a read-only login. Whether either pushes messages from keys the member doesn't follow is [UNKNOWN] in D2 itself.
- **F11. QR density.** D1 §3.2 and §3.13 use "one code holds 2,953 bytes". That is the format's maximum (`C-paths.md` §6.2). A code that dense may be hard to scan from a screen; no source in the research tests it [UNKNOWN, ASSUMPTION that animated or smaller codes are needed in practice].

## S-01 A member is offline for 33 days

Setup: 3-of-5; two sign on day 1; the third is offline until day 33. Pass if: the proposal and signatures are whole on day 33; the third member is told, and can sign and finish. Personas: P-1, P-3, P-5.

- **Today (baseline): Partly.** Day 1: the sheet and two signatures sit in a PR comment thread or chat file (Fiber v0.6.0 sat 22 to 33 days, `benchmark-cases.md` R-02). The state survives, but nobody is told except by hand. Day 33: the returning member finds the thread, signs with ckb-cli, and one person trims to exactly M and sends. For a 2024 group the member can't sign with ckb-cli or Neuron (W).
- **D1: Partly.**
  - Walk: day 1, the proposer's app posts the new proposal to the group's webhook with the offline member named; the second signer's app posts "2 of 3, waiting for @C". Every member's app keeps the sheet and both signatures in its folder and never deletes a pending one (D1 §3.6). Nothing expires: the sheet has no expiry field and a CKB transaction stays valid while its inputs are live (spec §2; RFC 0022 L57).
  - Day 33: the member opens the app, gets the sheet (git pull: nothing to do; chat: scroll to the file, 1 step), the app checks that inputs are unspent, then signs. The last signer's app sends if "send when ready" is on.
  - Part: local copies (§3.6), webhook notices (§3.5), watcher check on open.
  - What keeps it from Fixed: (1) with only a chat, the file must still be downloadable on day 33; retention of Discord or Telegram attachments is not covered by the research (F9) and WeCom files expire after 3 days. (2) Reminders go out only while some app is open (§3.5); if all five closed theirs, the third member gets one notice on day 1 and nothing else. (3) If the returning member's device was replaced, the pending sheets come back only through git or from another member's app by hand.
  - New risk: none new; a leaked webhook URL (every member holds it) can post a false "dead" or "sent" notice.
  - Friction: P-1 signer round 4 to 7 steps (+1 to open a chat file); setup 4 to 5.
- **D2: Partly.**
  - Walk: the proposer's app wraps the sheet once per member and publishes to the group's relays and each member's inbox relays; signatures follow as 367-byte records; every app publishes a receipt on open and after each change (D2 §2). The offline member's relays may have dropped the items by day 33; how long public relays keep kind 1059 wraps is [UNKNOWN] (D2 §9 q1; `C-paths.md` §4.1 part 10). On return, the member's app publishes a receipt that lacks the items; any other member's app that is open then wraps them again.
  - So day-33 recovery needs a second member's app to be open at the right time. If none is, the member waits, or falls back to files by hand (which the automatic channel was meant to remove).
  - Part: receipts and re-sends (§2), local copies. Alerts through Damus or Amethyst are [UNKNOWN] for unfollowed keys (F10).
  - New risk: the member now has a second key (the Nostr transport key) that can be lost during the 33 days (S-05). No expiry is ever set, unlike Smart Vaults' 7 days, which is right for this case.
  - Friction: setup 6 to 9; signer round 4 to 7 with nothing by hand once the items arrive.
- **D3: Fixed.**
  - Walk: the helper stores the sheet and every signature (encrypted) and never expires them (D3 §2). Day 1: it posts to the chat. On a schedule (daily, say) it posts again, naming the third member, with every app closed. Day 33: the member opens the app, which fetches the sheet from the helper and shows it; the member signs; the helper counts the M-th signature and the helper or an app sends.
  - Part: the helper's store, scheduled reminders, local copies as the fallback.
  - New risk: the helper must stay up for 33 days; if it dies, D1's behaviour takes over (D3 §6). Using up the free plan's limits can pause it (D3 §2).
  - Friction: setup 5 to 6; one member (the operator) does 4 to 6 steps once and keeps it running.
- **M: Partly (Fixed if the helper is on).**
  - Walk: the proposal travels over Nostr, notices go to the chat (a different channel from the data), so the third member is told on day 1 by the chat app even if no Nostr app is installed. Day 33: receipts and re-sends as D2, local copies as D1. The relay-retention [UNKNOWN] and "some other app must be open" remain.
  - Part: D2's receipts, D1's webhook notices, D1's local folder.
  - New risk: as D2 plus D1's leaked-webhook risk.
  - Friction: setup 6 to 9 plus the webhook step for the creator.

## S-02 An input is spent elsewhere while signatures are collected (CL-2)

Setup: a payout has 1 of 2 signatures; an unrelated spend uses one of its inputs. Pass if: members are told the proposal is dead, why, and by which transaction; nobody signs it further; the proposer can rebuild it. Personas: P-7, P-1, P-3.

- **Today (baseline): Not fixed.** A CKB proposal whose input was spent can't commit (CL-2, `stage2/claims.md`), but nothing says so. Signers keep signing, and the failure shows at send time as a dead out point. The nearest real case is a stale proposal on Lido's Safe that still showed 3 of 4 confirmations after its nonce was used (R-14).
- **D1: Partly.**
  - Walk: the app checks `node.unspent` whenever it opens or opens a proposal (D1 §3.4 step 7, §3.6). When the check fails, it marks the proposal "dead" and posts it to the chat with the hash of the spending transaction (§3.5). A signer opening the sheet sees "dead" before the signing screen, so nobody signs it further. The watcher, which follows the multisig through the light client or an indexer, can find the spending transaction (§3.10; `C-paths.md` §1.7).
  - Part: `node.unspent` check, the watcher, the posts.
  - What keeps it from Fixed: "told" depends on some app opening; with all apps closed, nobody hears. The design has no "rebuild this proposal" step; the proposer starts again by hand. And F8: concurrent proposals built from the same cell make this case common, and the app only warns after both exist.
  - New risk: a false "dead" post through a leaked webhook URL.
  - Friction: P-7 rebuilds with the full proposer round (6 to 9 steps with n = 1).
- **D2: Partly.** As D1. The "dead" notice goes out as an alert (D2 §4 "every event sends an alert") and as a signed-record update over the inbox. Same dependency on an open app; same missing rebuild. New risk: stale wraps of the dead proposal stay on relays with no expiry.
- **D3: Partly.** D3 is silent on dead proposals (F1). The helper's reminders count signatures and name non-signers; nothing in D3 stops it reminding for a proposal that can no longer commit, which would be a new nagging failure. The app's own check (D1) still protects signers. If the helper watched inputs on its schedule, this would be Fixed; D3 doesn't say that.
- **M: Partly.** D1's check plus Nostr and webhook "dead" notices. Same limits. With the helper on and a scheduled input check added, Fixed; nobody has designed that check.

## S-03 The tool or helper dies halfway

Setup: a proposal holds 2 of 3 signatures; the app's channel, or any shared service the design uses, goes away for good. Pass if: members finish from files (U-10) and the log shows the spend. Personas: P-1, P-2, P-4.

- **Today (baseline): Not fixed.** This is R-07 and R-13: when the one tool or carrier a group relies on stops, nothing else carries the partial signatures.
- **D1: Fixed.**
  - Walk: no coordinating service exists, so there is nothing to die except a channel. Every member's folder holds the sheet and both signatures (§3.6). The third member gets the file by any other channel or on a USB stick, signs through their wallet, and any member sends through the light client or an RPC (§3.8). The watcher follows the multisig and any added address, so a spend made outside the app still lands in the log (§3.10, U-13).
  - If the app itself stops being maintained: the sheet is an open standard with two implementations (TypeScript and Rust), there is no auto-update, and a build on disk keeps working (§2, §6.4). The group is not stranded the way UTXO Global's users would be, but it still needs some build of the app, ckb-cli or Neuron to produce the final witness; Sigsheet v0.1 isn't yet read natively by either wallet (application, per D1 §3.13).
  - Part: local folders, files and QR, the light client, the watcher.
  - New risk: none; the channels are replaceable.
  - Friction: P-1 or P-2 finish by file: open the sheet 1, review 1, sign 3 to 7, return by file 1.
- **D2: Fixed.** Relays die: the automatic channel stops, apps fall back to files and D1's channels (D2 §2, §8). The Nostr module adds failure surface, but nothing is the only path. New risk: members may not notice relays failed, since drops are silent (`C-paths.md` §4.1 part 4); receipts show it only when members' apps are open.
- **D3: Fixed, with a new central point.** The helper dies: the apps fall back to D1's channels and keep their copies; reminders and auto-send stop (D3 §6). On a smaller scale, the operator's outage costs convenience, not the proposal. Part: the app's fallback to D1. New risk: a group that had grown used to the helper may not keep the folder and file habits current, and the operator is one person. Friction: the operator's 4 to 6 setup steps and upkeep; D3 does not say how the fallback is rehearsed.
- **M: Fixed.** Nostr dies: D1's files and git take over. The helper, if on, dies: same. No ILE Labs service exists to die.

## S-04 A channel swaps the proposal before the first signature

Setup: the proposer sends a sheet paying A; the channel delivers an unsigned sheet paying B. Pass if: each app rejects a sheet whose proposer is not a member or hasn't signed first, and the signing screen shows the real outputs (gap c). Personas: P-1, P-6, P-7.

- **Today (baseline): Not fixed.** Members sign what they are handed: a file in a PR comment or a chat. ckb-cli `sign-inputs` prints no payment; `tx info` shows addresses and CKB only (`connectors.md` §5). Nothing requires a member's signature on a proposal before others sign it.
- **D1: Fixed.**
  - Walk: the proposer's app won't share a sheet without the proposer's verified signature (§3.4 step 4). Each receiving app runs the 31 checks and offers a sheet only if at least one signature verifies and is filed under a member of the config (spec §7 checks membership before key recovery), and the config is in the book or hashes to the inputs' lock args (§3.4 step 6). The channel can't forge that signature, and a changed transaction changes the unsigned id and drops the signatures (`drop.mismatch`, spec §13.2). So the swapped sheet shows "not proposed by a member: not offered for signing".
  - The signing screen is built from the checked file: each output's address, CKB and token amounts, change labelled only when the lock equals an input's lock with no type and no data (§6.1).
  - Part: the arrival rule (§3.4), spec §7 and §13.2, the screen (§6.1).
  - Remains open, as D1 admits: an abandoned old proposal replayed by the channel (the sheet is genuinely signed), and a proposer who equivocates; both are handled by age display, the double-spend warning and fingerprints (§6.1 a).
  - New risk: the rule lives in the app. A member who signs through a path where someone else's tool builds the message (a file handed to Neuron P4) still depends on the app having written that file.
  - Friction: none beyond the proposer signing first, which is part of the proposer's round (6 to 9 steps with n = 1).
- **D2: Fixed.** As D1, plus every wrap's seal must come from a bound member (D2 §3, NIP-17 L57), so a relay can't even inject an unbound sender. New risk: a stolen transport key can post items in the member's name, but items without that member's CKB signature fail the arrival rule (D2 §7).
- **D3: Fixed.** The helper is a store that could swap what it serves; each app checks the arrival rule itself (D3 §1, §6), so a swap fails the same way. The helper counting signatures without decrypting doesn't weaken it: apps recompute messages and drop mismatches (D3 §2). New risk: none for this case.
- **M: Fixed.** The same rule on every path.

## S-05 A member loses their device, or their Nostr or chat key

Setup: a 3-of-5 member's phone is lost with their signing wallet; a separate channel key is lost too. Pass if: the member can rejoin the channel with a new key, shown to be theirs; the signing key's loss is handled as S-06. Persona: P-5.

- **Today (baseline): Partly.** There is no channel key to lose: members use files and PR comments. A lost signing key is a seed restore; if the seed is gone, the group must change members (A-users §5.6: the address is the member list). Partial files on the lost device are gone and nobody tells the group.
- **D1: Partly.**
  - Walk: D1 has no per-member channel key. The member restores the wallet from seed, installs the app, imports the group card from another member and checks it (§3.1, 4 steps), then pulls the git folder or asks for the chat files. Pending proposals reappear through git; in a chat they have to be re-shared.
  - Gap (F7): the card holds the webhook URL and, with encryption on, the group passphrase is on that device. D1 rotates both only on a member change (§3.12). A stolen device with a card leaks the webhook and the passphrase, and D1 has no flow for it. If the seed is also lost, it is S-06.
  - Part: the card, the folder.
  - New risk: the leaked card (above).
  - Friction: setup 4 to 7 again, plus the lost-device rotation the design doesn't describe.
- **D2: Partly.**
  - Walk: the transport key and the CKB key are separate; the member signs a new binding with the CKB key, the newest date wins, and every app shows "member X has a new transport key" (D2 §3). That answers Nunchuk's problem as D2 reads it: the CKB key stays the root. Others' apps see the new key's receipt lacks items and wrap them again, but only if their apps are open.
  - Gaps: (F5) how the new binding reaches the other apps is unspecified, because the new key's items are dropped until the binding is known. (F3) A Neuron-only member may not be able to produce a binding at all. If the CKB key is lost with the device, the binding can't be made and it is S-06.
  - Part: the binding and the receipts.
  - New risk: the second key itself is the Nunchuk failure mode (R-12); D2 mitigates it but adds it.
  - Friction: setup 6 to 9; rebind is 2 to 4 steps (the binding signature) plus the card.
- **D3: Partly.** Per-member credentials: the operator revokes the lost one and issues a new one, and the app fetches every pending proposal from the helper in one go, which is the easiest recovery of pending items (D3 §2). But "shown to be theirs" rests on the operator's judgment (D3 doesn't specify the check, unless D2's binding is used, D3 §9 q3). New risk: the operator can impersonate a member's credential; the operator is one person. Friction: 5 to 6 setup steps plus an out-of-band request to the operator.
- **M: Partly.** D2's binding for the channel key, D1's card and git for state, notices through the chat so the member hears even before the new key is accepted. Same gaps F3, F5 and F7.

## S-06 A member is replaced, and the group sweeps to a new config

Setup: one key in a 3-of-5 is replaced; the group has three funded configs and pending proposals. Pass if: the new config, the sweep from every old config, and the pending proposals' fate are visible; the announced address is updated. Personas: P-5, P-6, P-7.

- **Today (baseline): Not fixed.** Nothing lists the configs that hold a key. The chain can't be searched by key hash, since a config appears only in a spend's witness (`C-paths.md` §1.2). The last signer change in the research (nostr-binding) took about 21 days (R-02). The announced addresses go stale (A-users §5.6).
- **D1: Partly.**
  - Walk: "Replace a member" builds the new config; every member's app checks the new address as at creation and the group compares its fingerprint in chat (§3.3, §3.12). The app lists every live cell under every config in the book that holds the leaving key and builds one sweep per old config. Each sweep needs M signatures under its old config; the leaver may sign. When the sweeps commit, the old configs are marked retired, the watcher keeps watching them for late deposits, and the group shares the new card and rotates the webhook and passphrase.
  - Pending proposals: D1 doesn't say. By CL-2, a committed sweep spends their inputs, so they die, and the app's dead check posts it (S-02 limits apply).
  - Part: the wizard (§3.12), the book, the watcher.
  - Why Partly: (1) the book holds only configs the member was given or has seen in a sheet; a config nobody gave the app is never swept (§3.3). (2) Three funded configs mean three rounds of M signatures; D1 doesn't count this friction, and a Ledger member must sign one config per transaction. (3) "The announced address is updated" is by hand in forums and chats (§3.12 last bullet); the app doesn't announce anything. (4) The pending proposals' fate is implicit.
  - New risk: a removed member keeps the old webhook URL and passphrase until the group rotates them by hand.
  - Friction: P-7 does 3 sweep proposals (6 to 9 steps each) and the others sign 3 times (4 to 7 each).
- **D2: Partly.** As D1, plus bindings: the new member needs a binding and the card updated; the leaver's transport key keeps every wrap relays stored, with no forward secrecy (D2 §6, `C-paths.md` §4.1 part 5). Rotation of what a removed member can read is not described; D2 simply stops wrapping to the old key. Friction: +2 to 4 for the new member's binding (F3 applies).
- **D3: Partly.** As D1. The operator revokes the leaver's credential (D3 §2, per-member, but the leaver revocation step isn't written). The helper's log and reminders carry the sweeps. A dead proposal isn't detected by the helper (F1). New risk: the operator must act at the right moment.
- **M: Partly.** D1's wizard; Nostr bindings updated; webhook rotated. Same four conditions.

## S-07 The group cancels a pending proposal (U-23)

Setup: a proposal has M-1 signatures and the group drops it; second case: M signatures exist and the transaction was sent but is not committed. Pass if: a cancel (a spend of one of its inputs) is offered; old signatures can never commit; for the sent case the app is honest about the race, which needs its own M signatures and a higher fee (CL-3). Personas: P-7, P-1.

- **Today (baseline): Not fixed.** No tool offers a cancel. A "reject" in a thread voids nothing. Drift's approvals stayed valid until used (R-11).
- **D1: Fixed.**
  - Walk: any member presses Cancel. The app builds a transaction that spends one of the proposal's inputs (default the smallest) back to the same multisig, paying the fee from it. It is an ordinary proposal: the proposer signs first, it travels by any channel or file, and it needs M signatures (§3.11). When it commits, by CL-2 no signature made for the old proposal can complete a transaction that commits, and the app marks the old one "cancelled" and posts it. For the sent case the cancel replaces it in the pool if it pays at least `sum(replaced_txs.fee) + extra_rbf_fee` (CL-3), and D1 says it is a race the group can lose.
  - "Your live approvals" lists each pending proposal holding the member's signature with its age and prompts the group to cancel old ones. A "reject" note without a cancel is marked as voiding nothing.
  - Part: the cancel wizard (§3.11), CL-2, CL-3.
  - Limits stated by the design and the chain: until the cancel commits, M members can still complete the old proposal; the cancel needs M signatures, so a group that could not gather M for the payout may not gather M for the cancel either.
  - New risk: "send when ready" (§3.8). If it is on, the member who adds the M-th signature sends at once, even while a cancel is being signed. The design doesn't say a pending cancel pauses auto-send.
  - Friction: a full proposer round for the cancel (6 to 9 steps), then M signer rounds.
- **D2: Fixed.** A cancel notice is one of the four item types (D2 §2), delivered and re-sent through receipts; the cancel itself is D1's. New risk: wraps of the cancelled proposal stay on relays with no expiry and no forward secrecy; they are useless once an input is spent, but readable with a stolen transport key.
- **D3: Fixed, with the auto-send risk made worse.** A cancel goes through the helper or by files (D3 §5). The helper "may send" once the proposer ticked it (D3 §2); a late signature arriving at the helper during a cancel can trigger the send. Nothing in D3 pauses it. The helper's reminders also list approvals older than the group's limit (D3 §6), a useful Drift answer.
- **M: Fixed.** D1's wizard over Nostr or files. Same auto-send note if the helper is on.

## S-08 A member only has a phone, with the app closed

Setup: a member on a phone outside office hours; the app is not open. Pass if: the member learns that a proposal waits, on a phone, without opening a desktop app, and can sign there or is told exactly what to do. Persona: P-1.

- **Today (baseline): Not fixed.** The volunteer notifier carried the signal (R-04); the signing needs a computer with ckb-cli, Neuron or a browser wallet. No phone wallet signs as a member (`connectors.md` §8, W).
- **D1: Partly.**
  - Walk: the proposer's app posts to the chat webhook, naming the member; the chat app delivers it to the phone with the app closed (`C-paths.md` §2.5 part 6; webhook mentions, D1 §3.5). The post carries a fingerprint and who is waited for, never amounts, so the member can't judge the payment from the phone unless a phone build exists, which is an [ASSUMPTION] (D1 §3.9, §8). Signing is at a computer.
  - Part: the webhook notice.
  - Why Partly: the notice reaches the phone; the signature can't be made there (W). The notice doesn't tell the member what to do next. A group without a chat webhook (git-only, email-only) gets nothing (D1 §3.5). Webhooks other than Discord's and WeCom's were not checked (D1 §8), and a Telegram token shared among members is unsafe (F6).
  - New risk: notice spam through a leaked URL.
  - Friction: P-1: tap the notice 1, open the file 1, review 1, then the desktop round 4 to 7 steps. Setup on the phone: 2 (D1 §4.1).
- **D2: Partly, the weakest.** Alerts are NIP-17 messages to a personal Nostr key, pushed by Damus (iOS) or Amethyst (Android) only if those clients push gift wraps from keys the member doesn't follow, which D2 itself marks [UNKNOWN] (F10; Damus gives no content for a read-only login). A member with no Nostr app gets nothing (D2 §6 U-06). If the push does not arrive, this is Not fixed for that member. Friction: +3 setup steps (a Nostr app and key), on top of D1's.
- **D3: Partly.** Scheduled reminders to the chat reach the phone with every app closed (D3 §2), so the notice is more reliable than D1's; signing is still at a computer. New risk: none beyond D3's.
- **M: Partly.** Notices through the chat (D1's webhook), so the phone alert doesn't depend on Nostr clients (merge note). The signature still needs a computer. With the helper on, reminders repeat on schedule.

## S-09 Members use different tools

Setup: one 2-of-3 on the 2024 deployment with signers in ckb-cli, Neuron and a browser wallet. Pass if: all three sign one sheet and the chain accepts it; the file converts back to each tool's own format. Personas: P-2, P-6.

- **Today (baseline): Not fixed.** Neuron and ckb-cli know only genesis and v2 (`connectors.md` §4, §5); each stores partial signatures its own way (A-users §3.4, as quoted in R-05). So for the 2024 deployment, two of the three cannot sign at all, and the third depends on UTXO Global's own site.
- **D1: Partly.**
  - Walk: the sheet is one open file (U-22). The ckb-cli member signs by P2: the app shows the lock message, the member runs `ckb-cli util sign-message --message 0x<message> --recoverable`, types the keystore password and pastes the 65-byte signature back (D1 §3.9; checked in ckb-cli code, not run). This works on 2024, blind. The browser-wallet member signs by P1 if UTXO Global's extension works through CCC on 2024; it is the one path with real-world evidence for 2024, but even that is [UNKNOWN] for each deployment and 28-byte args (`connectors.md` §2.1, §10 q1). The Neuron member cannot sign 2024 in Neuron; the member must import the key into ckb-cli, which is the "+2 steps" for "a 2024 member with no wallet that signs it" (D1 §4.1), or the group moves to v2 by a sweep (D1 §3.9 item 4).
  - "Converts back to each tool's own format": P3 and P4 write ckb-cli's and Neuron's files for genesis and v2 only; for 2024 there is no file to convert to, because those tools reject the code hash. Neuron v0.204.1 also leaves witnesses beyond the inputs out of its message, so the app holds such sheets back from Neuron signers (D1 §3.9 P4).
  - Part: the plain sheet (§3.1), P1 and P2 (§3.9).
  - Common caveat W applies in full: two of three members sign blind or through an untested extension.
  - New risk: moving a Neuron member's key into ckb-cli puts a key in a second tool.
  - Friction: P-2 setup +2 (ckb-cli, key import); signer round 5 (P2) or 4 (P1) against 7 for Neuron on genesis and v2.
- **D2: Partly.** As D1 for signing. The binding adds a further signature of a bare hash per member (D2 §3). A Neuron-only member may not be able to make it (F3) and then stays on files. P2 and P6 signers sign the binding blind (F4). So D2 is slightly worse than D1 for mixed tools.
- **D3: Partly.** As D1 for signing; the helper counts a signature without knowing the tool (D3 §2), which helps nothing for the wallet gap. Mixed tools raise no helper issue.
- **M: Partly.** Same as D1 for signing, plus D2's binding friction. No design can fix this alone; it needs the Neuron and ckb-cli maintainers to add the 2024 code hash (`connectors.md` §4, §5) or the group to move to v2.

## S-10 A 733,078-byte sheet next to a 1,388-byte payout

Setup: carry both through the design's channels, to a member with a phone and to an air-gapped signer. Pass if: both arrive whole and verify, or the design says what it cannot carry and offers a fallback. Personas: P-2, P-1.

- **Today (baseline): Partly.** PR #34's file was committed to a branch on GitHub (R-01); small payouts go in a chat or PR. There is no phone path and no QR path; Neuron and ckb-cli store formats differently.
- **D1: Fixed.**
  - Walk: the 2,371-byte payout goes as a chat file (Discord's 2,000-character text limit rules out text), by email, by git or as one QR code (2,953 bytes maximum); a 367-byte signature goes anywhere as text or one code (§3.13). The 733,078-byte sheet fits Discord's 25 MiB, Telegram's 50 MB to send and 20 MB to download, Gmail's 25 MB and git (§3.13; `C-paths.md` §2.5, §2.6). For the air-gapped signer the practical hop is a USB file: the scan time of an animated sequence of that size is [UNKNOWN] (`C-paths.md` §6.2). A Ledger can't take the 733,078-byte deploy through APDUs (2,826 of them), so it signs by hash (P6), blind, with a warning.
  - The design says what it can't carry and gives the fallback; it also admits that ckb-cli deploy files aren't covered by Sigsheet v0.1 (§3.13, item 4).
  - Part: files, git, QR, USB, the P8 offline path.
  - New risk: none. A 2,953-byte code is the format's maximum and may be hard to scan from a screen (F11).
  - Friction: file hops of 1 step each; QR for small items only.
- **D2: Partly.**
  - Walk: the payout wrap is 4,616 to 8,712 bytes, which fits every measured relay; a 733,078-byte sheet wraps to about 1,748,152 bytes, fitting none (D2 §2). It is split into 14 chunks on 131,072-byte relays (210 events for 15 members), 2 chunks on 1,000,000-byte ones (30 events), or 20 chunks (300 events) if libraries cap NIP-44 at 65,535 bytes. About 26 MB lands on a relay per proposal for 15 members (D2 §8). Whether relays rate-limit that is [UNKNOWN] (D2 §9 q1). The fallback is D1's file in a chat or git, which is the by-hand step the design set out to remove.
  - Part: chunking, receipts; fallback D1.
  - New risk: flooding public relays with tens of megabytes per proposal may get a group's keys limited or banned [UNKNOWN]; the one relay that holds it all becomes someone else's cost.
  - Friction: 0 extra when chunks fit; +1 each way otherwise. Air-gapped and phone paths are D1's.
- **D3: Partly.** The brief required this case in every design; D3 does not size it (F2). A small server can hold 733 KB; a Workers function has a 10 ms CPU limit on the free plan and D3 doesn't test whether it handles a body that size [UNKNOWN]. The air-gapped path is D1's. The payout case is fine. Marked Partly because the design is silent on its largest input.
- **M: Fixed.** Small items go over Nostr (one wrap each, fits every relay); the large sheet goes as D1's file or git, which the design already carries. M doesn't depend on chunking.

## S-11 A 9-of-15 group on a hostile Monday

Setup: nine signatures needed from fifteen members in three time zones; two unreachable. Pass if: the proposer sees who has signed and who hasn't; a non-member or duplicate signer is ignored; the final witness is the right size. Persona: P-3.

- **Today (baseline): Not fixed.** Nothing shows who signed; members gather files by hand; exact-M trimming is manual (R-01); the research found no tooling for this group and its people are unknown (R-06).
- **D1: Partly.**
  - Walk: the config is N = 15, M = 9, R = 0; the lock is 4 + 20 × 15 + 65 × 9 = 889 bytes, inside the spec's 1 to 255 members. A non-member's or a duplicate signer's record is dropped by the reader with its reason (spec §7, §13.2). With git, each signer writes only their own signature file and the app rebuilds the merged sheet, so the status line "6 of 9; waiting for …" is exact. In a chat-only group, each app's post reflects its own copy; with parallel signing, the finalizer may open up to 8 copies by hand (D1 §4.2). The two unreachable members don't matter: 13 are reachable and 9 are needed. Notices name up to 14 members per post.
  - Part: the reader, the status line (§3.14), git.
  - Why Partly: on the chat route the status can lag. A 9-of-15 group on the 2024 deployment (the only one found on chain) signs mostly blind through P2 and P6 or an untested P1 (W). Fifteen people each needing the app and a wallet path is also an adoption cost (D1 §3.14: people and tools [UNKNOWN]). A webhook URL and passphrase on 15 machines raises leak risk.
  - Friction: P-3 setup 4 to 7; signer round 4 to 7; finalizer 0 to 1 plus up to 8 file opens in a chat.
- **D2: Partly.**
  - Walk: each item is wrapped 15 times; receipts show who holds what; apps merge on their own, so nothing is opened by hand (D2 §2, §5). NIP-17 itself advises "Group chats with more than 10 participants should find a more suitable messaging scheme" (NIP-17 L106). D2 accepts the cost and rates U-02 met, but whether relays rate-limit 15 wraps per item is [UNKNOWN] (D2 §6). The status view is better than D1's chat route, because receipts are positive evidence of who holds what.
  - Why Partly: untested at 15, the case's own stress; 15 members each need a binding (F3, setup 6 to 9 each).
  - New risk: spam against fifteen inboxes (D2 §7).
- **D3: Fixed.** The helper counts verified signatures from the lock messages, ignores non-members, and posts "6 of 9, waiting for …" on schedule; every app still checks (D3 §2, §6). Fifteen per-member credentials are the cost. The helper is the one place that sees the whole picture, which is what the proposer needs. Risk: the operator.
- **M: Partly.** Nostr for the automatic merge, webhook posts for the status. Carries D2's untested 15-member load; with the helper on, Fixed.

## S-12 A hardware or air-gapped signer

Setup: a signer signs only through a device, or by file and QR with no network. Pass if: the signer sees real outputs somewhere they trust, or is warned that the device is blind; the sheet moves by file or QR (S-10). Persona: P-2.

- **Today (baseline): Not fixed.** Ledger's Nervos app refuses the 2024 and v2 locks except through "Allow sign hash", which is off by default and shows only `Message Hash:`; on genesis its "Amount" screen showed 999 CKB for a 500 CKB payment because change is counted (A-users §5.2, `connectors.md` §3). Nothing warns. This is WazirX's shape: a blind device and one web view (R-09).
- **D1: Partly.**
  - Walk, Ledger on a 2024 or v2 group: the app shows the full payment and the 32-byte message, warns that the device will show only a hash (U-19), the member turns on "Allow sign hash" once, compares the device's `Message Hash:` with the app's, and approves (P6: 6 steps, D1 §4.2). On genesis, P5 shows each output as `<amount> CKB -> <address>` and the fee on the device, at most 4 outputs, no USDI, and the app warns that "Amount" counts change. Air-gapped: an offline computer runs the app or the command-line build with ckb-cli P2, and the 367-byte signature comes back as one QR code (P8).
  - Part: the warning (U-19), P5, P6, P8.
  - Why Partly: the warning requirement is met, but for 2024 and v2 the member's "trusted place" is the app's own screen on the host the device is plugged into, so the Bybit and WazirX shape remains (D1 §6.3 says so). The Ledger and OneKey host libraries (USB or WebHID) do not exist in CCC and are ILE Labs' work to build (`connectors.md` §3, §6, §9); that is unbuilt. The Ledger app's own maintainers would have to add the 2024 and v2 code hashes to show outputs; it has had no release since 2023.
  - New risk: turning on "Allow sign hash" makes the device blind for everything it signs afterwards.
  - Friction: setup +3 for Ledger (7 to 8 total); signer round 8 (P5, 2 outputs) or 6 (P6).
- **D2: Partly.** As D1, plus the binding is one more bare-hash signature on the device (F4), and a Ledger member on the transaction path cannot bind (F3). A hardware member's channel falls back to files.
- **D3: Partly.** As D1; the helper adds nothing to the device screen.
- **M: Partly.** As D1; same warnings and gaps.

## S-13 A channel drops, delays or reads the sheet

Setup: the channel withholds the third member's signature for 3 days. Pass if: the proposer or group can tell a signature is expected and missing, and reach it another way; a reader of the channel learns nothing the design promises to hide. Personas: P-1, P-7.

- **Today (baseline): Not fixed.** In a chat or PR thread a withheld post looks like a slow member (`C-paths.md` §2.0 part 4, quoted in D1 §6.1). Readers of the platform see every payment.
- **D1: Partly.**
  - Walk: each app posts every event, so the status line says who hasn't signed (§3.5); members can re-share a copy through another channel and any copy merges (spec §8.1); git history keeps each signature's commit and the app refuses a rewritten history (§3.2); fingerprints are comparable across channels. The proposer can tell a signature is missing; the proposer cannot tell dropped from slow, as the research says ("Without a second channel, a member can't tell a withheld signature from a slow signer", `C-paths.md` §2.0 part 4, quoted in D1 §6.1). D1's answer is to use two channels.
  - Reading: encryption is optional and the group has to turn it on (§6.2). Without it the chat platform, the git host and the mail providers read pending payments, so U-15 is not met by default. Even with it, who posts, when and how large stays visible.
  - Part: status posts, the second channel, git refusal, optional encryption.
  - New risk: with encryption on, one shared passphrase on every machine (F7).
- **D2: Partly.**
  - Walk: receipts show which items each app holds; an app that sees a receipt lacking an item wraps it again; several relays; files as the second channel (D2 §2, §7). That detects a drop to one member better than D1's chat posts. Reading: NIP-44 and NIP-59 hide contents and sender; relays see the recipient key, size, time and IP unless a proxy is used (`C-paths.md` §4.1 part 5). Encryption is on by default, so U-15 is met.
  - Why Partly: "Relays can drop or delay events undetectably" (`C-paths.md` §4.1 part 4). Receipts travel over the same relays, so a channel that drops the third member's signature can drop their receipt too, and the proposer sees only silence. A member whose relays all fail is cut off until files are used (D2 §6). No forward secrecy: a stolen transport key reads what relays kept.
  - New risk: spam against inboxes (D2 §7).
- **D3: Partly.** The store "can drop, delay or hide items, and can show different members different proposals" (D3 §6, `C-paths.md` §2.0 part 4). The apps' own fingerprint posts to the chat and D1's channels are the cross-check. The helper also sees the metadata, and the payment if auto-send is on. Encrypted storage covers the contents. This is more central than D1 and less private than D2 on metadata.
- **M: Fixed (where the group has a chat).**
  - Walk: sheets and signatures travel over Nostr; each app also posts "signature added" and the fingerprint to the chat. The two channels belong to different parties. If the chat says the third member signed and Nostr never delivered the record, the proposer sees the mismatch, can ask for the file, and the sheet merges from any copy. Contents: NIP-44 encrypted on Nostr; chat notices carry no amounts (D1 §3.5), so a chat reader learns who and when but not the payment.
  - Part: D2's receipts over Nostr plus D1's notices over the chat.
  - Condition: the group has a chat with a webhook; without one, M is D2's Partly. Both channels dropping the same member is still undetectable.

## S-14 One member proposes a hostile payout

Setup: member 5 of 5 proposes a payout to their own address with change disguised. Pass if: other members see change labelled, payee and amount; their screen is not built from the proposer's text alone. Persona: P-7 (and signers).

- **Today (baseline): Not fixed.** Neuron shows shortened addresses and CKB only with no change label; ckb-cli needs a separate `tx info`; UTXO Global shows raw JSON (`connectors.md` §2.1, §4, §5). The proposer's note is the usual context.
- **D1: Fixed.**
  - Walk: each signer's app builds the screen from the checked file (spec §9.1): each output's address, CKB and token amount; change is labelled only when an output's lock equals an input's lock "with no type and no data", so a change-looking output to another address stays labelled as a payment; warnings for a type script leaving. The multisig's balance before and after is shown; the proposer's note is shown apart, marked "not checked" (§3.1, §6.1). The member compares the screen with what the wallet shows where it shows anything.
  - Part: the signing screen, spec §9.1 and §13.2.
  - Remaining: for USDI, the table of tokens is [UNKNOWN] (D1 §9 q8); an unknown token shows its script hash and raw amount. The designs don't say how full addresses are displayed or how lookalikes are flagged; Neuron's shortened addresses leave room for lookalikes (`connectors.md` §4). M − 1 others still have to read the screen.
  - New risk: caveat A.
  - Friction: no extra steps; review is 1 step in every signer round.
- **D2: Fixed.** The same screen. Transport adds nothing. **D3: Fixed.** The helper's plain index carries the unsigned id and messages, but each app recomputes its own and the screen comes from the sheet (D3 §2). **M: Fixed.** Same.

## S-15 A member signs with a wrong or outdated config

Setup: a member opens a sheet whose config lists keys the member didn't expect. Pass if: the app shows every member key hash, M and R from the script, not from a note. Persona: P-6.

- **Today (baseline): Partly.** Neuron shows the multisig config in its approval dialog; ckb-cli shows it in `tx info`; whether UTXO Global's extension shows it is [UNKNOWN] (its approval page prints raw JSON, `connectors.md` §2.1).
- **D1: Fixed.**
  - Walk: the app shows all N key hashes, M and R from the config bytes, checks that the config hashes to the lock args of the inputs (spec §2.6 check 23), shows unlabelled members as "unlabelled member" and never hides them, and shows labels as unverified (§3.1, §3.3). A sheet whose config has an extra key hashes to a different lock, so it can't spend the group's cells and fails the check. A group card with a wrong config is caught because the member's own key must be in it and members compare the address fingerprint in chat.
  - Part: the reader's config check, the group card checks, the group book.
  - New risk: none.
- **D2: Fixed.** Same screen; a key with no binding is shown but gets no Nostr items (D2 §3). **D3: Fixed.** Same. **M: Fixed.** Same.

## 16. Summary table

F = Fixed, P = Partly, N = Not fixed, W = Worse. Today is the baseline rated against the same "Pass if" line. M is the default merge, without the opt-in helper.

| Case | Today | D1 | D2 | D3 | M | Deciding point |
|---|---|---|---|---|---|---|
| S-01 offline 33 days | P | P | P | F | P | Retention of chat files (D1) and relay events (D2) is unsourced; D3's store holds them; reminders need an open app in D1 and D2 |
| S-02 input spent elsewhere | N | P | P | P | P | Dead is detected only when an app opens; D3 has no input check (F1); no rebuild step |
| S-03 tool or helper dies | N | F | F | F | F | Files and local copies take over in every design |
| S-04 swapped proposal | N | F | F | F | F | The arrival rule and the proposer's signature, in the app |
| S-05 lost device or key | P | P | P | P | P | No flow for a leaked card (D1); binding distribution and the Neuron case unspecified (D2); operator judgment (D3) |
| S-06 member replaced, sweep | N | P | P | P | P | Book completeness, many M-signature rounds, announcements by hand |
| S-07 cancel | N | F | F | F | F | Built in; auto-send is not paused by a pending cancel |
| S-08 phone only | N | P | P | P | P | Notice reaches the phone; no phone wallet signs; D2's push is [UNKNOWN] |
| S-09 different tools | N | P | P | P | P | 2024: Neuron and ckb-cli can't sign; the extension is untested |
| S-10 733,078 B and 1,388 B | P | F | P | P | F | D2's chunking is untested at that size; D3 is silent on it |
| S-11 9-of-15 | N | P | P | F | P | Chat route lags; D2 untested at 15 members; the helper sees all |
| S-12 hardware or air-gapped | N | P | P | P | P | Warning given, but blind on 2024 and v2; host libraries unbuilt |
| S-13 channel drops or reads | N | P | P | P | F | Two independent channels in M expose a drop; relay drops are undetectable alone |
| S-14 hostile payout | N | F | F | F | F | The screen is built from the checked file |
| S-15 wrong config | P | F | F | F | F | The config is shown from the script bytes |

## 17. Counts of verdicts (S-01 to S-15)

| | Fixed | Partly | Not fixed | Worse |
|---|---|---|---|---|
| Today | 0 | 4 | 11 | 0 |
| D1 | 6 | 9 | 0 | 0 |
| D2 | 5 | 10 | 0 | 0 |
| D3 | 7 | 8 | 0 | 0 |
| M | 7 | 8 | 0 | 0 |

**Reading the counts.**
- No design is Not fixed or Worse on any case. That is because shared limits (the signing wallets, the app's screen) are scored once in W and A and only where a case turns on them. A reader who scores every case through W would move S-09 and S-12 to Not fixed on the 2024 deployment for all four designs.
- D2's S-08 slips from Partly to Not fixed for a member whose Nostr app does not push gift wraps from unfollowed keys, which D2 leaves [UNKNOWN].
- D3 and M tie on the count but fix different cases. D3 fixes S-01 and S-11 through the helper (and adds a central point); M fixes S-10 and S-13 through the merge and has no operator. With the helper on, M also fixes S-01 and S-11, for 9 Fixed, subject to the F1 gap (S-02).
- D3's Fixed on S-03 and S-07 comes with a new central point and an auto-send risk (S-07).

## 18. The cases each design fails, and what it would need

"Fails" means not Fixed.

### D1 (9 cases)
| Case | What it would need |
|---|---|
| S-01 | A way to refetch from other members without an open app, or documented retention for files in the chosen chat (F9); a reminder that does not need a member's app open (this is what D3 adds) |
| S-02 | A "rebuild" action; disjoint cell choice for concurrent proposals (F8); a reminder or watcher that runs when no app is open |
| S-05 | A lost-device flow that rotates the webhook URL and passphrase (F7) |
| S-06 | Discovery of configs beyond the group book; a count of M-signature rounds in the wizard; an announcement template for the new address; a stated fate for pending proposals |
| S-08 | A phone wallet that signs as a member (nobody has built one), or an honest "sign at a computer" notice with the steps |
| S-09 | 2024 code hash in Neuron and ckb-cli, or a tested extension path, or a group move to v2 |
| S-11 | Git or another automatic merge for the chat route, so the status line is exact |
| S-12 | Ledger and OneKey host libraries; Ledger app support for 2024 and v2, or a clear refusal rule for blind 2024 signing |
| S-13 | A second channel by default; encryption on by default |

### D2 (10 cases)
Everything D1 needs on S-02, S-06, S-08 (plus a confirmed push path), S-09, S-12; and:
| Case | What it would need |
|---|---|
| S-01 | Measured relay retention for 33 days; a rule that an open app resends without waiting for the other side's receipt |
| S-05 | The binding's distribution (F5) and a binding path for Neuron and Ledger-transaction-path members (F3) |
| S-10 | A measured relay limit test of 210 to 300 events; a stated cap above which D1's file is used |
| S-11 | A test at 15 members against real relay rate limits |
| S-13 | A second channel not on Nostr (M's notice) |

### D3 (8 cases)
| Case | What it would need |
|---|---|
| S-02 | The helper checks inputs and posts "dead" (F1) |
| S-05 | A stated identity check for reissuing a member's credential |
| S-06 | A written revoke-the-leaver step; the D1 wizard fixes above |
| S-08, S-09, S-12 | Same as D1 (wallet-side) |
| S-10 | A size analysis for 733,078 bytes in the helper's store and the 10 ms limit (F2) |
| S-13 | The helper's store cross-checked by a second channel by default |

### M (8 cases)
| Case | What it would need |
|---|---|
| S-01 | Either the opt-in helper, or measured relay retention and a resend that does not need a peer's open app |
| S-02 | A dead-input check on a schedule (not designed in any file) and a rebuild action |
| S-05 | F3, F5 and F7 closed |
| S-06 | As D1 |
| S-08, S-09, S-12 | Wallet-side work (above) |
| S-11 | The helper on, or a 15-member relay test |

### Cases no design fixes (including M)
S-02, S-05, S-06, S-08, S-09 and S-12 stay Partly in every design. S-08, S-09 and S-12 are wallet limits: no phone wallet signs as a member, 2024 members sign blind or through an untested extension, and hardware has no payment view on 2024 and v2. S-02, S-05 and S-06 are gaps in the app flows that no design wrote down (dead-input notice without an open app, lost-device rotation, sweep discovery and fate of pending proposals).

## 19. Where the designs differ most

- **S-01 and S-11:** D3 is the only Fixed, because a scheduled helper holds the state and reminds with every app closed. It buys this with an operator and a central point.
- **S-10:** D1 and M are Fixed; D2's chunking is untested at 733,078 bytes and D3 is silent.
- **S-13:** only M is Fixed, because it separates the data channel (Nostr) from the notice channel (chat).
- **S-08:** all Partly, but D2's push path is [UNKNOWN] and is the weakest.

## 20. Claims in the designs that were not trusted

- D1 U-06 and U-21 "met": the notice reaches a phone through the chat app (supported by `C-paths.md` §2.5 part 6), but only for groups with a chat webhook, and only while an app posts it (S-01, S-08).
- D2 "U-02 met" at 15 members: unproven against relay limits; NIP-17 itself advises against more than 10.
- D2 binding "through the same connectors as a transaction": not true for Neuron's file path or Ledger's transaction path (F3).
- D3 "points 14.5, as D1" and "helper may send": silent on dead proposals and on 733,078 bytes (F1, F2).
- D1 "send when ready" fixing the Fiber v0.7.0 wait: not replayed here, but it assumes the wait was lack of a sender; the research notes the holder "may be holding v0.7.0 on purpose" (R-01).
- Designs' friction counts are design-stage estimates; none was measured.

## Changes from the internal version

The real cases this file refers to are renumbered as in [benchmark-cases.md](benchmark-cases.md), and the baseline of S-03 is restated without a case that was left out. No verdict or count changed.
