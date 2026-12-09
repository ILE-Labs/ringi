# D3: the group-run helper (a delta from D1)

Stage 3, part A1, written for ILE Labs on 2026-12-07. D3 is D1's app (`D1-app.md`) plus a helper: ILE Labs publishes it as open source, and each group runs its own copy. This file covers only what differs. Everything else is **as D1**:
- the signing connectors and how a 2024 member signs (D1 3.9);
- the signing screen and gap (c) (D1 6.1);
- the proposer signing first, and the arrival rule (D1 3.4);
- cancelling, sweep and the record (D1 3.10 to 3.12);
- hardware and air-gapped signers;
- the 9-of-15 group (D1 3.14);
- files and D1's channels, which take over whenever the helper is down (D1 3.2).

## 1. Summary

1. ILE Labs publishes an open-source helper, and each group runs its own copy: a small server, a serverless function on the group's own account, or a chat bot whose token only the helper holds.
2. The helper holds every sheet encrypted, counts and merges signatures (which it can check from the lock messages alone), and reminds non-signers on a schedule through the group's chat. It can send a ready transaction where the proposer allows it, which needs no keys.
3. Each member's app still checks everything itself, so the helper can't fool the signing screen; if it dies, local copies and D1's channels take over.
4. ILE Labs runs nothing. The group's operator runs one more thing and becomes a central point inside the group.
5. Weak points: the operator's work and the helper's uptime, a store that can withhold items or show members different things, the metadata it sees, and phones that still can't sign.

## 2. What the helper does

**Its three forms:**

| Form | What it needs | Cost | Limits found |
|---|---|---|---|
| A small server | One machine with HTTPS. "The smallest DigitalOcean droplet is $4.00 a month (512 MiB, 1 vCPU) and the 1 GiB one $6.00" (`../research/C-paths.md` §2.2) | $4 to $6 a month | Patching and backups. "Whoever runs it becomes the group's operator" (`../research/C-paths.md` §2.2) |
| A serverless function on the group's own account | "Workers Free gives 100,000 requests a day and 10 ms of CPU per invocation"; the paid plan has "a minimum charge of $5 USD per month" (`../research/C-paths.md` §2.3) | $0, or $5 a month | "A spammer who can reach the endpoint can use up the day's allowance and stop every group on that account until midnight UTC" (`../research/C-paths.md` §2.3 part 4). Each group has its own account, and every request carries a member's credential. Whether 10 ms is enough to check a signature is **[UNKNOWN]** (`../research/C-paths.md` §2.3 part 6); if not, the members' apps check instead |
| A chat bot, run by either form above | The helper alone holds the bot's token. That answers D1's finding that a token shared among members isn't safe, and polling it from many apps doesn't work (D1 3.2) | As above | Telegram keeps updates for no "longer than 24 hours" (D1 3.2), so the helper must fetch at least daily |

**Its duties, by function:**
- **(d) Holding.** The helper stores every sheet, encrypted with the group's key (D1 6.2), or to each member's key where members have one (D2 section 3).
  - Beside each sheet it keeps a plain index: the unsigned id, each lock group's 32-byte message (spec §6.2), the configs, the members whose signatures verify, and the times.
  - Nothing expires. Refractor, by contrast, lets the uploader "set an expiration date" (`../research/B-other-chains.md` §7), and Nunchuk's server deletes broadcast transactions (`../research/B-other-chains.md` §15).
- **(e) Signatures.**
  - A member's app sends a 367-byte signature record (`../research/C-paths.md` §1.1). The helper recovers the key from the signature and the message, checks that it belongs to a member, and counts it, without decrypting the sheet *(conclusion from spec §6.2, §7)*.
  - It passes every record to every member's app, which merges it and checks it again against its own copy (spec §8.1).
  - A message the helper was given is never trusted: each app computes its own from the sheet. So a proposer who gives the helper a wrong message gets signatures that every app drops (`drop.mismatch`, spec §13.2).
- **(c) Reminders.** On a schedule the group sets, daily for example, the helper posts to the group's chat. Each post names who hasn't signed, using D1's webhook post format (D1 3.5). **This is what D1 lacks:** reminders go out with every member's app closed.
- **(f) Sending.** The proposer may tick "the helper may send". The app then gives the helper the sheet, readable by the helper, and the helper finalizes and sends once the proposal is ready ("Anyone MAY finalize a ready file", spec §8.3). Without the tick, a member's app sends, as in D1. Sending needs no key, but it lets the helper read that payment (section 5, U-15).
- **(g) The record.** An event log (proposed, each signature, sent, committed) and the spend log, built as D1's watcher builds it (D1 3.10). Each member's app keeps its own copy too.
- **Access.** Each member has their own credential for the helper, so one leak can be revoked alone **[ASSUMPTION: a per-member token; or requests signed with D2's transport key]**.

## 3. Who runs what

| Who | What they run | Required? |
|---|---|---|
| ILE Labs | Nothing. It publishes the helper's source code, signed releases and deployment recipes; it hosts no helper, not even as a default for groups | — |
| The group's operator, a member **[ASSUMPTION]** | The helper: the machine or the function account, its updates and backups, the bot token, the members' credentials | Only while the group wants reminders and auto-send; D1 works without it |
| Each member | As D1, plus the helper's address and their credential | As D1 |
| Third parties | The hosting provider (for example DigitalOcean or Cloudflare), the chat platform, and CKB peers or an RPC for the helper | Each is swappable; the helper is optional |

## 4. Friction: what changes from D1 (D1 section 4)

| Who | D1 | D3 | Why |
|---|---|---|---|
| A member, first time | 4 (5 with the release check) | 5 (6): as D1, plus entering the helper's address and credential (1), unless the card carries the address | Section 2 |
| The operator, once | Not in D1 | About 4 to 6: create the droplet or function account 1, deploy the helper 1, connect the chat (webhook or bot) and a CKB RPC 1, issue members' credentials 1, and for a server a domain and TLS (1 to 2) **[ASSUMPTION]**. Then updates and backups for as long as it runs | Sections 2, 3 |
| Signer, per proposal | 4 with P1, 5 with P2 or P3, 7 with P4; +1 in a chat-only group to open the file | As D1's git or webhook case, in every group: open the app from the reminder 1, review 1, sign S, return 0 | The app fetches the sheet from the helper and sends the signature back |
| Finalizer | 0 to 1, plus opening up to M − 1 copies in a chat with parallel signing | 0: the helper sends when the proposer allowed it, or the M-th signer's app does | Section 2 |
| Reminding | Only while some app is open | 0 for everyone: the helper posts on schedule | Section 2 |

*(conclusion)* D3 removes the by-hand steps, as D2 does, and adds scheduled reminders. The cost moves to one member, the operator.

## 5. Constraint ratings that change

Every rating not listed is as in D1 section 5, for the same reasons. **Points: 14.5 of 19, as D1.** The changes are within MUST constraints or within the same rating.

| ID | Label | D1 | D3 | Reason | Evidence |
|---|---|---|---|---|---|
| U-06 | MUST | met with conditions | met with conditions, a lighter condition | The helper posts reminders on schedule without any app open, which removes D1's main condition. Remaining conditions: the helper is up, the group has a chat with a webhook or bot, and members turn its notifications on. When the helper is down, D1's posts from open apps remain | Section 2; D1 3.5 |
| U-09 | SHOULD | met with conditions | met with conditions | The helper is a store, and "Whoever controls the store can drop, delay or hide items, and can show different members different proposals" (`../research/C-paths.md` §2.0 part 4). Members' apps post fingerprints to the chat themselves (D1 3.5), and D1's channels stay as the second channel. That was stage 2's fix for a store plus a chat: add files by hand (`../research/stage2/redteam.md`, K09 and N2 rows) | Sections 2, 6 |
| U-11 | SHOULD | met | met | Unchanged, plus the helper's sending when the proposer allows it | Section 2 |
| U-15 | SHOULD | met with conditions | met with conditions | Sheets are stored encrypted. Conditions: the helper sees the index (who proposed, who signed, when), and a payment it may send. If it runs on a provider's platform, the provider can read whatever the helper can | Sections 2, 6 |
| U-23 | MUST | met | met | A cancel goes through the helper, or by files when the helper is down or blocks it. That was stage 2's fix for a store that drops the cancel or runs out of its limits (`../research/stage2/redteam.md`, K09 and N2 rows) | D1 3.11 |
| U-10 | MUST | met | met | If the helper dies, files take over; every member's app keeps its copies | D1 3.6 |

**Gate: passes.** No MUST is not met, and U-10 and U-23 hold with the helper down.

**The proposed gates** (D1 section 9, question 15):
- **G13 is met:** the helper delivers, and nobody forwards anything.
- **G14 depends on where the helper runs.** On the group's own machine, no company carries the sheets except the host; on a provider's function platform, one company does. That is for ILE Labs to settle *(conclusion)*.

## 6. Security: what it costs that the helper is a central point inside the group

**What the helper, its operator or its host could do:**
- **Withhold or show different things.** Drop, delay or hide items, or show different members different proposals (`../research/C-paths.md` §2.0 part 4). Fingerprints that members' apps post to the chat, and D1's channels, expose it.
- **Read metadata.** It sees who proposes and signs, when, and from which IP address (`../research/C-paths.md` §2.0 part 5). Where auto-send is allowed, it also sees the payment before it is on chain.
- **Stop reminders or sending.** Members' apps fall back to D1's behaviour.
- **Spam or delete in the chat,** since it holds the webhook or bot token.
- **An attack that uses up the free plan's limits** stops it until midnight UTC (`../research/C-paths.md` §2.3 part 4).

**What it can't do:**
- forge a signature or change a signed transaction: "The store can't forge a signature or change a signed transaction" (`../research/C-paths.md` §2.0 part 4);
- fool the signing screen, since every member's app checks the sheet itself;
- send anything without M members' signatures.

**The cost of one person.**
- The operator is a key person. If they leave, or the account lapses, the group redeploys or goes back to D1.

**A malicious helper release** can do everything listed above, but it can't fool the screen. That makes it less severe than a malicious app release (D1 6.4) *(conclusion)*. Groups pin the helper's version as they pin the app's.

**The four incidents:**
- **Bybit:** the helper serves no web page and no code to the apps, which load none from it *(design)*.
- **WazirX and Radiant:** as D1.
- **Drift:** as D1. The helper's reminders also list approvals older than the group's limit, so the group cancels them (D1 3.11).

**Lessons from the prior art** *(conclusions for the helper's design)*:
- **Safe's self-hosted Transaction Service** is heavy: its README's "recommended configuration for running a production Transaction service" uses an Ethereum node plus a tracing node, with web, Celery and RabbitMQ processes (`../research/B-other-chains.md` §1.1). **D3's helper must be one small process,** with a file or SQLite store **[ASSUMPTION]**, so that a member can run it.
- **Specter** serves pending PSBTs from the group's own instance, with "Auth required : Yes" (`../research/B-other-chains.md` §2.3). **D3 takes per-member access from it.**
- **Refractor:** "Signatures are gathered and merged server-side, avoiding concurrent-signing conflicts and submission errors. Every signature is validated", and the uploader can "decide whether it should be submitted automatically once signed" (`../research/B-other-chains.md` §7). **D3 takes the merge and the opt-in send from it, but sets no expiry,** because of U-05's 33 days.
- **Nunchuk Group Wallet** derives "a single, shared encryption key for the group" from the wallet's output descriptors (`../research/B-other-chains.md` §2.3), and "today the BSMS file alone opens the channel" (`../research/B-other-chains.md` §15). **On CKB, a key derived from the config alone would be public:** the config "appears only in the witness of a transaction that spends from the address" (`../research/C-paths.md` §1.2), so anyone reads it after the first spend. **D3's key must come from a secret the members hold** (D1 6.2), not from the config.

## 7. Running costs

- **ILE Labs: $0.** It publishes the helper and runs none.
- **A group: $0 to $6 a month,** plus the operator's time:
  - Workers Free is $0, and the paid plan starts at $5 a month;
  - a droplet is $4.00 a month, or $6.00 for 1 GiB (`../research/C-paths.md` §2.2, §2.3);
  - a server also needs a domain and TLS, cost **[UNKNOWN]**;
  - the helper reaches CKB through the light client or a public RPC, at no cost.
- **Members: as D1.**

## 8. What gets built, beyond D1 section 8

- **The helper:**
  - one small process, either an HTTPS API or a bot;
  - a store **[ASSUMPTION: a file or SQLite]**;
  - signature counting from lock messages and configs, with the Sigsheet library;
  - the reminder schedule, the opt-in sender and the log;
  - per-member credentials;
  - deployment recipes for a droplet, a Workers account and a Telegram or Discord bot.
- **In the app:** a helper channel, and the fallback to D1's channels when the helper doesn't answer.
- **Reused:** the Sigsheet libraries, CCC or the light client for sending, and the chat platforms' APIs.
- **Depends on others:** hosting providers and chat platforms.

## 9. Open questions

1. **[UNKNOWN]** Which member of a group would run the helper, and for how long. Part C already found it open: "Who would run a shared store for groups that use different wallets, and for how long, is not settled anywhere I found" (`../research/C-paths.md` §2.0 part 10).
2. **[UNKNOWN]** Whether 10 ms of CPU on Workers Free is enough to check one signature (`../research/C-paths.md` §2.3 part 6).
3. **[ASSUMPTION]** How members authenticate to the helper: a per-member token, or requests signed with D2's transport key (section 2).
4. Should auto-send, which lets the helper read the payment, be offered by default when the operator is a member (sections 2, 5)?
5. How G14 applies to a helper on a provider's function platform (section 5).
