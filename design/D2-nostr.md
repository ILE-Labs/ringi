# D2: the Nostr inbox (a delta from D1)

Stage 3, part A1, written for ILE Labs on 2026-12-07. D2 is D1's app (`D1-app.md`), with one change: the app itself sends and fetches every sheet and signature over public Nostr relays that others run, so nobody shares anything by hand. This file covers only what differs. Everything else is **as D1**:
- the signing connectors and how a 2024 member signs (D1 3.9);
- the signing screen and gap (c) (D1 6.1);
- the proposer signing first, and the arrival rule (D1 3.4);
- cancelling, member change and sweep, and the record (D1 3.10 to 3.12);
- hardware and air-gapped signers;
- files and QR codes as the fallback (D1 3.2).

Conventions are D1's. Nostr texts are cited from the NIPs repository at commit [`7b2b4633a3`](https://github.com/nostr-protocol/nips/tree/7b2b4633a305db26e8356bb5454a6c190ad6083e), as "NIP-17 L106".

## 1. Summary

1. Each sheet, signature and receipt goes to every member as their own NIP-59 gift wrap, encrypted with NIP-44, on the group's public relays and each member's inbox relays. Every member's app fetches and merges them by itself.
2. A member's Nostr transport key is bound to their CKB member key by a signature from their own wallet; a member who loses it binds a new one.
3. Holding for 33 days rests on local copies, plus apps that publish pending items again. Nothing carries an expiry.
4. Alerts are NIP-17 messages to each member's own Nostr app. Damus (iOS) and Amethyst (Android) push them through their own services. ILE Labs runs nothing.
5. Weak points: a 733,078-byte sheet fits no measured relay without splitting it; relays can drop items silently; 15 members is above NIP-17's advice of 10; phones still can't sign.

## 2. Transport and holding

**What travels.** The rumor (NIP-59's unsigned inner event) holds one of four things:
- a sheet;
- a signature record (367 bytes, `../research/C-paths.md` §1.1);
- a receipt: the unsigned ids and the signatures an app holds;
- a cancel notice.

Its event kind is one D2 defines **[ASSUMPTION: number to be chosen]**, since "Any event kind can be made a rumor by removing the signature" (NIP-59 L36). Like NIP-17, which wraps "to each receiver and the sender individually" (NIP-17 L23), the app wraps each item once per member and once for the sender. So a 15-member group publishes 15 wraps per item.

**Above 10 members.** NIP-17 warns: "The main limitation of this approach is having to send a separate encrypted event to each receiver. Group chats with more than 10 participants should find a more suitable messaging scheme" (NIP-17 L106). D2 accepts that cost: its items are few and small, except large sheets *(conclusion)*.

**Sizes, computed** from NIP-44's padding and prefix rules (NIP-44 L87-L91, L189-L212) by a short script that isn't published here. The script takes the rumor with one `p` tag per other member, then the seal and the wrap, each with NIP-44's version byte, nonce, prefix, padding and MAC in base64. It was run for 2 to 14 other members and for JSON escaping of 0 to 5%:

| Item | Bytes | One wrap, as sent to a relay | Fits relays of 131,072 / 524,288 / 1,000,000? |
|---|---|---|---|
| Signature record | 367 | 2,568 to 4,616 | yes / yes / yes |
| DAO payout sheet | 1,388 to 2,371 | 4,616 to 8,712 | yes / yes / yes |
| PR #34's sheet, format C | 733,078 | 1,748,152 | no / no / no |

- **Relay limits.** Measured on 2026-12-05: "nos.lol, nostr.mom and offchain.pub 131,072; relay.damus.io 1,000,000 …; relay.primal.net 1,000,000; relay.snort.social 524,288; nostr.wine 524,288, with `payment_required`" (`../research/C-paths.md` §4.1, measurement M6; range in §1.4).
- **Splitting a large sheet.** The app splits it into chunks, each wrapped and sent like any item, and the reader checks the rebuilt file as any sheet.
  - On relays of 131,072 bytes: 14 chunks, or 210 events for 15 members.
  - On relays of 1,000,000 bytes: 2 chunks, or 30 events.
  - If every encryption layer must stay under 65,536 bytes, for libraries that may still cap NIP-44 there (`../research/C-paths.md` §10: "Whether pre-June-2026 libraries cap NIP-44 at 65,535 bytes"): 20 chunks, or 300 events *(computed)*.
- **Other routes for a large sheet:** an encrypted file on a Blossom server, which someone must run (`../research/C-paths.md` §4.1 parts 1 and 2), or D1's file in a chat or git *(design)*.

**Relays.**
- The group card lists the group's relays: by default, public relays measured to take at least 524,288 bytes **[ASSUMPTION: at least three, from different operators]**.
- Every item also goes to each recipient's own inbox relays. NIP-17's rule is "Clients MUST only publish events to the relays listed in the recipient's kind 10050 event", lists it asks clients to keep "small (1-3 relays)" (NIP-17 L77, L83). D2's own items aren't NIP-17 messages, so they may also use the group's relays; its alerts (section 4) are NIP-17 messages and follow that rule *(design)*.
- A group may add its own relay or a paid one, such as nostr.wine. It is never ILE Labs'.

**Holding for 33 days.** How long relays keep events is **[UNKNOWN]** (`../research/C-paths.md` §4.1 part 10), and "Relays can drop or delay events undetectably" (`../research/C-paths.md` §4.1 part 4). So:
- every app keeps local copies, as D1 does;
- every app publishes a receipt when it opens and after each change;
- an app that sees a member's receipt lacking an item wraps the item again for that member;
- no wrap ever carries a NIP-40 expiration, although NIP-17 allows one for "disappearing messages" (NIP-17 L91).

**Smart Vaults' 7-day expiry, the prior art.**
- Smart Vaults set `APPROVED_PROPOSAL_EXPIRATION` to `Duration::from_secs(60 * 60 * 24 * 7)` (`crates/smartvaults-protocol/src/v1/constants.rs` L34). It put that expiry on every approval event: `tags.push(Tag::Expiration(Timestamp::now().add(APPROVED_PROPOSAL_EXPIRATION)))` (`crates/smartvaults-sdk/src/client/mod.rs` L1316-L1321). Both are at commit `be6fc3e1377a29942395c41fdd1ae7de86985286`, read 2026-12-07.
- So an approval relays honour for 7 days would be gone well before 33 days *(conclusion)*. Its SDK also read the signing seed from its own key store (same file, L1307), which D2's rule forbids.
- **Why it stopped is [UNKNOWN].** "The README still carries only its ALPHA warning, with no notice that the project stopped"; its last commit is from 2024-04-11, and its site failed a TLS check on 2026-12-05 (`../research/B-other-chains.md` §2.3).

## 3. Member keys

- **The transport key.** Each member has a Nostr key for the group's traffic. It lives in the member's own Nostr signer if they have one (a browser extension, a remote signer or an Android signer app), so the app holds no key. Otherwise the app keeps it **[ASSUMPTION: allowed, since it can't move funds; same question as D1 section 9, question 7]**.
- **The binding.** The member's wallet signs a 32-byte hash of the group's lock args, the transport public key and a date, through the same connectors as a transaction (D1 3.9). The binding goes in the group card. Every app checks it, and drops wraps whose seal isn't from a bound member. NIP-17 already requires that "Clients MUST verify if pubkey of the `kind:13` is the same pubkey as that of the `unsignedMessageRumor`" (NIP-17 L57).
  - Unlike the lock, the binding is checked only by the app, not by the chain. So a wallet that signs prefixed messages can bind, if the app knows that wallet's prefix **[ASSUMPTION: CCC's message checks cover the member's wallet]** *(conclusion)*.
- **A lost transport key.** The member signs a new binding with the same CKB key, and the newest date wins. Every app shows "member X has a new transport key" to all members.
  - That answers Nunchuk's lesson: its separate Matrix keys were "prone to issues when users switched devices or reinstalled the app" (`../research/B-other-chains.md` §2.3). In D2 the CKB key stays the root, and a new device needs only a new binding *(conclusion)*.
  - A lost CKB key is a member change and a sweep, as D1 (3.12).

## 4. Notifications

- **Every event sends an alert.** Each member's app sends a short NIP-17 message (kind 14) to the personal Nostr key of each member it waits for, if the card lists one. The message holds the fingerprint and who is waited for, never amounts.
- **Phone push comes from the member's own Nostr app,** through that app's own push service:
  - **Amethyst** (Android, `vitorpamplona/amethyst` at `724798dd7ac39da3f3f096d0887a413e68dec923`): "Handles GiftWraps that arrive via FCM / UnifiedPush" (`service/notifications/PushWrapDecryptor.kt` L31). Its dispatcher notifies `ChatMessageEvent.KIND` and `ChatMessageEncryptedFileHeaderEvent.KIND`, NIP-17's kinds 14 and 15 (`NotificationDispatcher.kt` L167-L168).
  - **Damus** (iOS, `damus-io/damus` at `4a94f666d7e159e380e10b4dbbb2967d1688709e`): its notification extension unwraps "a kind-1059 push" with the account's key (`DamusNotificationService/NotificationExtensionState.swift` L35-L38). But for "a pubkey-only (read-only) login", "a NIP-17 push has no readable content for us" (L40-L41). Its push service is `damus-io/notepush`, "A Nostr relay for sending out push notifications" (GitHub description, read 2026-12-07).
  - **Other clients:** **[UNKNOWN]**, not checked.
  - **Whether these apps push messages from keys the member doesn't follow** is **[UNKNOWN]**.
- **Reminders** go out only while some member's app is open, as in D1.
- **D1's chat webhook can still carry notices.** A group may keep it for notices only, with no sheet in them. Proposals and signatures still travel only over Nostr, so G14 ([D1](D1-app.md) §9, question 15) is unaffected *(conclusion)*.
- **Who runs what changes here:** relay operators, chosen by the group and by each member, and the push services of Damus and Amethyst, chosen by each member. All are third parties other than ILE Labs, and each can be swapped. ILE Labs still runs nothing.

## 5. Friction: what changes from D1 (D1 section 4)

| Who | D1 | D2 | Why |
|---|---|---|---|
| A member, first time | 4 (5 with the release check) | 6 to 8 (7 to 9): as D1, plus the binding (one signature of S steps: 2 with P1, 3 with P2, 4 with P6). +1 to connect a Nostr signer, if used. +1 to add a personal Nostr key for alerts, and +2 to install Damus or Amethyst and set up a key, for members who don't have them | Section 3; section 4 |
| The group's creator, once | 4 (6 with git) | 2 to 3: build and share the card, with the bindings and keys collected with the member keys; choose relays (0 with the default list). No webhook and no handle map | Section 2 |
| Signer, per proposal | 4 with P1, 5 with P2 or P3, 7 with P4; +1 in a chat-only group to open the file | 4 with P1, 5 with P2 or P3, 7 with P4, in every group: open the app from the alert 1, review 1, sign S, return 0 | The app has already fetched the sheet and sends the signature itself |
| Finalizer | 0 to 1, plus opening up to M − 1 copies in a chat with parallel signing | 0 with "send when ready", 1 without; never opening copies | Apps merge what they fetch |
| A 733,078-byte sheet | As any file | 0 more when the chunks fit the group's relays; otherwise D1's file, +1 each way | Section 2 |
| Phone | Notice from the chat app | Alert from Damus or Amethyst, then open the phone build 1 and review 1. Signing is still at a computer | Section 4; D1 3.9 |

*(conclusion)* D2 removes every by-hand step from the round, at the cost of one binding signature per member at setup, and a Nostr app on the phone for alerts.

## 6. Constraint ratings that change

Every rating not listed is as in D1 section 5, for the same reasons.

| ID | Label | D1 | D2 | Reason | Evidence |
|---|---|---|---|---|---|
| U-06 | MUST | met with conditions | met with conditions | Alerts come through members' own Nostr apps. Conditions: each member runs Damus or Amethyst, or another client found to push NIP-17 **[UNKNOWN]**, logged in with the key the card lists, and those apps push messages from keys the member doesn't follow **[UNKNOWN]**; reminders only while some app is open. Members without such an app get nothing unless the group keeps D1's webhook for notices | Section 4 |
| U-09 | SHOULD | met with conditions | met with conditions | Receipts show each app which items each member holds, and missing items are sent again; several relays, and files as the second channel. But "Relays can drop or delay events undetectably" (`../research/C-paths.md` §4.1 part 4), and a member whose relays all fail is cut off until files are used | Sections 2, 7 |
| U-15 | SHOULD | met with conditions (1) | **met (2)** | Every item is encrypted to each member's bound key (NIP-44) and wrapped so relays don't see the sender (NIP-59). Relays see only the recipient key, size and time. Not a condition but a limit: NIP-44 has "No forward secrecy" (`../research/C-paths.md` §4.1 part 5), so a stolen transport key reads the old wraps relays kept | Sections 2, 3, 7 |
| U-21 | NICE | met (1) | **met with conditions (0.5)** | Phone alerts depend on Damus or Amethyst, as U-06; met outright where the group keeps D1's webhook for notices | Section 4 |
| U-02 | MUST | met | met | Each member gets their own copy, as groups above 10 need. Whether relays rate-limit 15 wraps per item (210 to 300 for a split PR #34 sheet) is **[UNKNOWN]**; files remain | Section 2 |
| U-05 | MUST | met with conditions | met with conditions | Local copies, plus apps that publish pending items again; how long relays keep events is **[UNKNOWN]**; no expiry is ever set | Section 2 |

**Gate: passes.** No MUST is not met, and U-10 and U-23 hold when relays fail, through local copies and files, as D1.

**Points: 15 of 19.** That is D1's 14.5, plus 1 for U-15, less 0.5 for U-21.

**The proposed gates** (D1 section 9, question 15) *(conclusion)*:
- **G13 is met:** nobody forwards anything by hand.
- **G14 is met,** as long as a group's relays come from more than one operator. Alerts through Damus's or Amethyst's push services carry no proposal or signature.

## 7. Security: what differs from D1

- **Relays** (gap (b)):
  - **What they can do:** drop or delay items silently, replay old wraps, and keep wraps indefinitely. Replays do no harm, since items are merged by unsigned id. Drops and delays are caught by receipts and repeated sends.
  - **What they can't do:** read a wrap or learn its sender. They do see the recipient's key, each wrap's size and time, and members' IP addresses, unless members use a proxy (`../research/C-paths.md` §4.1 part 5).
  - **Relays with NIP-42 AUTH** let only the tagged recipient read their wraps (`../research/C-paths.md` §4.1 part 5).
- **Spam.** "Random wrapper keys defeat pubkey anti-spam, prompting NIP-42 AUTH or NIP-13 proof-of-work" (`../research/C-paths.md` §4.1 part 4). Anyone can flood a member's inbox relays. The app drops what isn't from a bound member, but only after decrypting it. A group facing this picks relays with AUTH or proof of work.
- **A member who equivocates** has an easier time than in D1's shared chat, since each member receives their own copy. Receipts go to every member and list each app's unsigned ids, so two proposals from one proposer that spend the same input are flagged, as in D1 (3.4) *(conclusion)*. A false receipt only delays a resend, and apps also resend on a timer.
- **A stolen transport key** reads the wraps relays kept, and can send items in the member's name. Signatures in those items still need the member's CKB key, so a forged proposal fails the arrival rule (D1 3.4). The member binds a new key (section 3).
- **The push services** of Damus and Amethyst see that a member received a wrap, and when, but not what it says. Amethyst's push server "re-wraps the real NIP-59 GiftWrap inside its own outer GiftWrap" (`PushWrapDecryptor.kt` L31-L33), and the phone decrypts it.
- **The four incidents** replay as in D1 6.3. Drift's lesson holds the same way: no item expires, so the group cancels on chain (D1 3.11).
- **An app update** remains the worst case, with the same answers (D1 6.4).

## 8. Running costs, and what gets built

**Running costs:**
- **ILE Labs: $0.** It runs no relay; ILE Labs' words are "ile labs will not in any case run a relay server" (2026-12-07).
- **Groups: $0 on free public relays.** Optionally a paid relay (nostr.wine has `payment_required`; price **[UNKNOWN]**) or a relay of the group's own (cost **[UNKNOWN]**).
- **Members:** $0 new; Damus and Amethyst are free to install **[ASSUMPTION]**.
- **Relay operators carry the storage:** a split PR #34 sheet is about 1.75 MB per member, or about 26 MB across one relay for 15 members *(computed from section 2)*.

**What gets built, beyond D1 section 8:**
- a Nostr module: NIP-44, NIP-59 and NIP-17 alerts, and the lookup of members' inbox relays (kind 10050), on an existing library **[ASSUMPTION: nostr-tools for TypeScript, rust-nostr for Rust]**;
- chunking, receipts and repeated sends;
- the binding: its format, signing it through the connectors, and checking it;
- the group's relay settings;
- connectors to members' own Nostr signers (browser extension, remote signer, Android signer).

D1's channels stay, as the fallback.

**Depends on others:** public relay operators; Damus's and Amethyst's push services; a Blossom server, if a group uses one.

## 9. Open questions

1. **[UNKNOWN]** How long public relays keep kind 1059 wraps, and whether they rate-limit 15 wraps per item (section 2).
2. **[UNKNOWN]** Which other Nostr clients push NIP-17 messages, and whether Damus and Amethyst push messages from keys the member doesn't follow (section 4).
3. **[UNKNOWN]** Whether committee members use Nostr apps at all: `../research/A-users.md` has no data on it.
4. **[ASSUMPTION]** A transport key kept by the app is allowed under "the app holds no keys"; otherwise each member needs a Nostr signer (section 3; D1 section 9, question 7).
5. **[ASSUMPTION]** The rumor's event kind, still to be chosen (section 2).
6. **[UNKNOWN]** Why Smart Vaults stopped (section 2).
7. Should groups be steered to relays with NIP-42 AUTH or proof of work, against spam (section 7)?
