# Stage 3, part B1-R: replay of the real cases (R-01 to R-13)

Written for ILE Labs by a reviewer who wrote neither the designs nor the cases. Short forms are as in [benchmark-cases.md](benchmark-cases.md) §0; `evid` is the timings in the earlier proposal's evidence ([timings.md](https://github.com/ILE-Labs/ckb-msig/blob/bf55bfd8038029236f6ebc86dbdc7f181eeb8ab4/timings.md)). Stress cases (S-01 to S-15) are not replayed here.

## 0. How this was judged

**Columns.** Today is the baseline: what actually happened. D1, D2 and D3 are as in `D1-app.md`, `D2-nostr.md` and `D3-helper.md`. M is the merge in `designs-summary.md`:
- D1 as the base;
- D2's Nostr inbox as the automatic channel (binding signature per member);
- D1's chat webhook kept for notices only, with no payment in them;
- D3's helper as an opt-in, for groups with a willing operator.

**Verdicts** are the rubric's in `benchmark-cases.md` §4: Fixed, Partly, Not fixed, Worse. My rules for applying it:
1. A condition that bears on the case's own failure lowers Fixed to Partly. A condition that doesn't bear on it is noted and doesn't lower the verdict.
2. A design that leans on an [UNKNOWN] for its main fix is rated down, and the sentence says so.
3. A signing step no wallet can do is Not fixed however good the transport is (rule 3 of the rubric).
4. Real (rule), (scale) and (pattern) cases score on the question given.
5. Today is not counted in the totals. By definition it has not fixed the case.

**Shared facts that bite in many cases** (all from `connectors.md` unless noted):
- **2024 deployment (every Spark config, and the unidentified 9-of-15 and 7-of-12).** No wallet signs it with a payment view. Neuron and ckb-cli don't recognise the 2024 hash (`connectors.md` §4, §5). UTXO Global's extension is the only wallet used on it, and it was not tested: genesis, v2 and 28-byte args are [UNKNOWN], and its popup shows raw JSON (§2.1). So a 2024 member signs through P1 (untested), or blind through P2, P6 or P7.
- **P2 is the designer's own path.** D1 §3.9 rates ckb-cli's `util sign-message --recoverable` as "read in code, not yet run". It is not in `connectors.md`. It carries every blind 2024 signature that D1, D2, D3 and M promise, so those promises rest on one unrun path plus Ledger's "sign hash" (confirmed in `connectors.md` §3, blind).
- **No phone wallet signs as a member** (`connectors.md` §8). A phone gets a notice and a review; signing is at a computer.
- **The app's own screen is the only place the payment, USDI and change are shown** (`connectors.md` §9). USDI's script is [UNKNOWN] (D1 §6.1).
- **Deploy files.** "Sigsheet v0.1 … not yet on ckb-cli's deploy files" (D1 §3.13, quoting the application). A PR #34-style upgrade has to be rebuilt as an ordinary transaction, or wait for that support.
- **Reminders** go out only while some member's app is open (D1 §3.5, D2 §4), except in D3.
- **D2's binding** is a signature over a 32-byte hash. D2 §5 counts it for P1, P2 and P6 only. Neuron and ckb-cli's file paths (P3, P4) sign transactions, and nothing in `connectors.md` shows Neuron signing a bare hash. A Neuron-only member's binding is unsourced.
- **D2's phone alerts** rest on Damus and Amethyst pushing NIP-17 messages from keys the member doesn't follow: [UNKNOWN] (D2 §4). Whether committee members use Nostr apps at all: [UNKNOWN] (D2 §9, question 3; `A-users.md` has no data).
- **Friction counts** are the designs' own estimates, not measurements (D1 §4). Signer, per proposal, desktop: 4 (P1), 5 (P2, P3), 7 (P4), 6 (P6). Setup: D1 4 to 5; D2 6 to 9; D3 5 to 6 plus the operator's 4 to 6 once; M is D1 plus the binding (2 with P1, 3 with P2, 4 with P6), about 6 to 9.

**Time figures.** Where a case has a figure, the line "Delay" gives it in the case's unit, or [UNKNOWN]. No design can shorten the time a member is away; it can only shorten the time between a signature being possible and the member knowing.

---

## 1. Real cases on CKB

### R-01 Fiber v0.7.0 mainnet upgrade (v2, 3-of-5, ckb-cli and GitHub, 733,078-byte sheet)

**Today.** Threshold at 2026-11-02 09:13 UTC; committed 2026-11-09 03:16 UTC, 6 d 18 h later. One person gathered five signatures from PR comments, trimmed to exactly M, and sent. No signal said "ready". An outside team waited and wrote on 11-05 that it was "not on chain yet" (`benchmark-cases.md` R-01). Why the wait was long is not in the records; the holder "may be holding v0.7.0 on purpose" (`evid`).

**What the deployers would have in their hands.** ckb-cli on v2 and a GitHub repository. P2 or P3 signs for the group (4 to 5 steps per proposal), the git channel is the natural channel, and no chat webhook is known for this group [UNKNOWN].

**D1: Partly.**
- *Instead:* a proposer's app builds the sheet and signs first. Each deployer's app pulls the folder, shows the payment, and the member signs through ckb-cli. Nobody pastes into comments. When the third signature lands, "send when ready" sends from that member's app at once; the fourth and fifth signatures cost nothing, because finalize builds a lock of exactly 4 + 20N + 65M bytes (spec §8.3) and the trim is automatic. Delay from third signature to send: seconds, and the commit follows in the next blocks, if the group left "send when ready" on.
- *Part that does it:* §3.7 and §3.8 (merge; finalize and send), §3.2 (git channel).
- *Why only Partly:* (1) "Sigsheet v0.1 … not yet on ckb-cli's deploy files" (§3.13): the PR #34 upload is a deploy file, so the whole flow waits for that support or for rebuilding the upgrade as an ordinary transaction. (2) D1 itself says groups whose timing matters turn "send when ready" off (§3.8); if the holder waited on purpose, the app shows "ready" and nothing more, and a git-only group "gets no automatic notice" (§3.5, U-06 not met). The outside team's question ("is it on chain?") is answered only by the watcher's log on a member's machine, not by anything the team can see.
- *New risk:* an early auto-send the group did not want, if the setting is left on.
- *Friction (P-2, P-7):* setup 6 to 7 (git channel), +2 if the member's ckb-cli key is not yet imported. Per proposal 5 as signer; the finalizer's work drops to 0 to 1.

**D2: Partly.**
- *Instead:* same sending behaviour as D1. The sheet moves over relays instead of git. Relay limits are 131,072 bytes at three of the measured relays, so 733,078 bytes needs 14 chunks (210 events for 15 members, but 70 for these five), or 20 if libraries cap NIP-44 at 65,535 bytes (D2 §2). Relay retention is [UNKNOWN]; local copies and the git fallback hold the data.
- *Part that does it:* D2 §2 (inbox, receipts, republishing), D1 §3.8.
- *Why only Partly:* the deploy-file gap as in D1; the chunking is the worst case for D2; the binding needs each deployer's ckb-cli to sign a hash (P2, 3 steps), which D2 counts, so this group can join. Alerts depend on Nostr apps the deployers may not run [UNKNOWN].
- *New risk:* a 733,078-byte payload split over 14 to 20 events per member, each of which a relay may silently drop (D2 §7).
- *Friction:* setup 6 to 9; per proposal as D1 with nothing by hand.

**D3: Partly.**
- *Instead:* a helper holds the sheet and counts signatures from lock messages alone; it posts reminders daily to a chat, and sends when the proposer ticks "the helper may send" (§2). The group has no known chat [UNKNOWN], and one deployer would have to run a droplet or function. The signatures' arrival is the same; the wait that remains is "was it held on purpose", which no design touches.
- *Part that does it:* D3 §2 (e) (c) (f).
- *Why only Partly:* deploy-file gap; an operator among five deployers is [UNKNOWN] (D3 §9, question 1); the helper reads the payment if auto-send is on (D3 §5, U-15), which for a mainnet contract upgrade is a pre-chain leak of the deploy.
- *New risk:* a new central point inside a five-person group; a host that can withhold the third signature.
- *Friction:* operator 4 to 6 steps once, plus upkeep; member 5 to 6 setup.

**M: Partly.**
- *Instead:* D1's flow, over D2's relays or git, with D1's webhook for notices where the group has a chat, and the helper only if the group opts in. "Send when ready" gives the same seconds-scale delay as D1. The deployers get an automatic ready notice only if the group has a chat webhook or Nostr alerts, neither of which is known for this group.
- *Why only Partly:* deploy files; "held on purpose" is not addressed by any tool; notice for a git-only group is still missing, as in D1.
- *New risk:* the binding signature (one more step each); a chunked 733,078-byte sheet on relays.
- *Friction:* setup 6 to 9; signer 5 (P2) with nothing by hand.

**Check against sources.** The "6 d 18 h" reduction rests on "send when ready" being on and on the sheet format supporting the deploy. Neither is a given. Evidence: D1 §3.8, §3.13; `A-users.md` §4.3.

---

### R-02 Fiber v0.6.0 and the nostr-binding signer change (v2 and genesis 2-of-3)

**Today.** Fiber v0.6.0: prepared 2025-12-12, again 2025-12-23, on chain 2026-01-14; 33 days from the first preparation, 22 from the second. nostr-binding: PR 2025-12-24, in effect by 2026-01-14, about 21 days; a change of signers meant a new deployment. Cause not shown; the waits span the holidays and "signing steps … were quick or simple" (`evid`).

**D1: Partly.**
- *Instead:* the proposal and its signatures sit in every member's folder and the git history. Nothing expires: "The sheet has no expiry field" (§3.6), so a sheet made on 12 December is still signable on 14 January while its inputs stay unspent. The member-change wizard builds the new config and one sweep per funded old config (§3.12), replacing hand-made redeployments. Gathering by hand disappears.
- *Part that does it:* §3.6 (holding), §3.12 (member change and sweep).
- *Why only Partly:* the 33 days were people being away over a holiday. A notice would have reached the members (if the group has a chat) but would not have made any member sign. The design cannot fix the cause. Deploy files again (§3.13). The case's sweep is a contract upgrade of a deployment, which the wizard covers as an ordinary spend only if the upgrade is expressed as one.
- *New risk:* none beyond R-01.
- *Friction (P-2):* as R-01.

**D2: Partly.** As D1 for holding: local copies, plus apps that republish pending items after every receipt; no NIP-40 expiry is set (D2 §2). Relay retention is [UNKNOWN], which is why the local copies carry U-05, the same as D1. The inbox removes the by-hand merge; the same limits otherwise. New risk: a member whose app is closed for 33 days misses the republish cycle, and the item is then only on the peers' disks until the member opens the app.

**D3: Partly.** The helper holds sheets with "Nothing expires" (§2 (d)) and reminds daily over the holiday, which is the one design that actively pulls members back during a holiday gap. It still can't make a member sign, needs an operator, and has no dead-man signal if the helper stops quietly. New risk: reminders that silently stop leave the group believing someone is chasing.

**M: Partly.** D1's holding, Nostr's republishing, webhook notices. As D1.

**Delay.** [UNKNOWN] for all four. No design's logs show the cause of the 22 to 33 days.

---

### R-03 A DAO treasury payout takes 14 days (genesis 2-of-3, three members spread out)

**Today.** 2026-08-21 one member started a 2,873,564 CKB payout; the others completed the multisig on 2026-09-04 08:50 UTC, 14 days later. The answer to the question was that members are "分布在各地" and a gap is unavoidable. The CKB amount was fixed on day 0 while the price moved (`benchmark-cases.md` R-03).

**D1: Partly.**
- *Instead:* the proposer's app builds the payout, signs first, and posts a notice to the group's chat with the fingerprint and who is waited for (no amounts) on 2026-08-21. The second member sees it on a phone, opens the file on a computer, sees payee, 2,873,564 CKB and change on the app's own screen, and signs with Neuron (genesis; 7 steps) or ckb-cli (5). The wallet's own screen shows CKB amounts and shortened addresses only (`connectors.md` §4). The member can sign only at a computer: "Signing moves to a computer" (§4.2). Delay: bounded by the member's return to a computer; [UNKNOWN].
- *Part that does it:* §3.5 (notice, handle map), §3.4 (signing screen), §3.9 (genesis: P3, P4, P5 work as released).
- *Why only Partly:* (1) the committee's chat is [UNKNOWN]; a group with none gets no notice (§3.5). (2) Reminders go out only while some app is open. (3) A phone cannot sign. (4) The price gap is not the design's; the note field carries the vote link (U-20) but the amount is the group's rule.
- *New risk:* none beyond a webhook URL kept on three machines.
- *Friction (P-6, P-4, P-1):* setup 4 to 5; signer 7 steps with Neuron, 5 with ckb-cli. The payee is told nothing; the grantee sees only the group's own posts of the hash.

**D2: Not fixed.** The only way the second member learns on 21 August is an alert in a Nostr app. Committee members' Nostr use is [UNKNOWN]; whether Damus or Amethyst push NIP-17 from a key the member doesn't follow is [UNKNOWN] (D2 §4, §9); reminders only while some app is open. If either unknown goes against it, the second member learns when the member's own app is next opened, which is today's situation. D2's own fix is to keep D1's webhook for notices, which is M. As designed alone, D2 does not meet the one thing this case needs. Also, a Neuron member's binding (P4) is unsourced.
- *New risk:* the member believes the alert path works when it is silent.

**D3: Partly.** The helper posts a named reminder to the group chat every day without any app open, which is the closest of the four to "the second signer would have learned on 21 August and been reminded on the 22nd" (§2 (c)). The operator is a member of a three-person committee (a role no one has been shown to hold), and the phone still can't sign. Why not Fixed: operator dependence and the phone limit.
- *New risk:* the volunteer becomes an operator (see R-04).
- *Friction:* operator 4 to 6 once; member 5 to 6.

**M: Partly.** D1's webhook notice (works on a phone today), D2's inbox for the transport, D3 optional. Same limits as D1; the webhook keeps the notice working.

**Delay.** 14 days today; the designs can cut the time to know to minutes. The time to sign stays the member's. Figure: [UNKNOWN].

---

### R-04 The volunteer notifier (DAO treasury signers and a community member)

**Today.** The duty of "通知多签人打款" (notifying the multisig signers to pay) "由社区成员 Jacky 以非正式、自发的形式承担", and "这种依赖个人而非机制的模式存在脆弱性和不可持续性" (t/8973/1, 2025-09-04). The signal that a proposal waits is a person.

**Question given:** who tells a signer a proposal waits, with no volunteer and no open app?

**D1: Partly.**
- *Instead:* the proposer's own app posts the first notice at proposal time, naming who hasn't signed, to the group's chat (§3.5). That replaces the volunteer for the first message. With "no open app", no later reminder goes out: "If every app stays closed, no reminder goes out" (§3.5). A group with no chat webhook gets nothing.
- *Part that does it:* §3.5.
- *Why Partly:* the first notice is a mechanism; the follow-up nudge is still a person (or a member who happens to open the app). The case's complaint is "reliance on a person rather than a mechanism"; D1 removes it for the first notice only.
- *New risk:* none.
- *Friction (P-6, P-4):* setup 4 to 5 for the signer; the group's creator creates the webhook and fills the handle map (4).

**D2: Not fixed.** The notice is an alert in each member's own Nostr app. Adoption by DAO signers is [UNKNOWN]; push for NIP-17 from keys not followed is [UNKNOWN] (D2 §4); reminders again only while some app is open. As designed alone, the alert may never arrive. The one thing that carries notice reliably, D1's webhook, is "optional" in D2. Rated down for resting on two unknowns.
- *New risk:* silent non-delivery that looks like a working mechanism.

**D3: Partly.** The helper posts reminders on schedule with every app closed, the only design that answers "no open app". But it needs an operator: a member who runs a droplet or function, patches it, holds the bot token and issues credentials (D3 §3). That is the volunteer again, with a harder job. Rated Partly: the mechanism exists; the person behind it is the same fragility. No dead-man signal if it stops (D3 §2).
- *New risk:* the volunteer is now an operator, and a helper outage looks like "no reminders needed".
- *Friction:* operator 4 to 6 once, then upkeep; member 5 to 6.

**M: Partly.** Webhook notices (works on phones today), Nostr for transport, helper if opted in. Same as D1 for the case unless the group opts into D3.

---

### R-05 Members who can't sign with their own wallet (rule)

**Today.** ckb-cli and Neuron can't sign the 2024 deployment, and the two store partial signatures differently (`A-users.md` §3.4, second-hand but confirmed for 2024 in `connectors.md` §4, §5). JoyID can't be a member (`connectors.md` §2, §7).

**Question given:** with a 2024 2-of-3, one key in ckb-cli, one in Neuron, one in a CCC wallet, can all three sign one proposal with the wallet each already has? What does a JoyID-only person get?

**Replay on D1 (the same answer for D2, D3 and M, since all inherit D1 §3.9).**
- *ckb-cli member:* yes, blind, through P2 (ckb-cli `util sign-message`), 5 steps. P2 is the designer's own reading of the code and not run (§3.9).
- *Neuron member:* no. Neuron doesn't recognise the 2024 hash (`connectors.md` §4). The member must install ckb-cli and import the key (+2 setup steps, and a key now sits in a second tool), or move the group to v2 by the sweep (§3.12), or wait for Neuron's maintainers to add the hash.
- *CCC wallet member:* P1, untested. UTXO Global's extension is the only candidate; other CCC connectors don't sign a bare lock message (`connectors.md` §2).
- *JoyID-only person:* not a member; the app says so. The app can't offer a signer. Payee only.
- *What the screens show:* the app's screen shows the real payment; the wallets show a hash or raw JSON (`connectors.md` §9).

**D1: Partly.** One member (ckb-cli) signs with the wallet already held, blind; the Neuron member can't; the third depends on a test not run. The group can still finish through P2 plus a v2 move. Not Fixed because for the 2024 group, "with the wallet each already had" fails for one of three and is untested for another. Rule 3 of the rubric applies to the Neuron member's own path: no wallet signs it, so for that member it is Not fixed, and the group's overall verdict is Partly because a workaround exists.
- *Part that does it:* §3.9 (paths), §3.1 (the plain sheet as the only unit, so Neuron, ckb-cli and CCC users co-sign one file, U-22).
- *New risk:* a Neuron member who imports the key into ckb-cli has moved a key to a tool the member did not use; blind signing becomes the daily path.

**D2: Partly.** As D1, and the binding adds a step that Neuron members can't do through P4 (the binding is a hash signature; §5 counts P1, P2, P6 only). Such a member falls back to files in D2. Unsourced: any Neuron path for the binding.

**D3: Partly.** As D1; the helper checks signatures from lock messages alone (§2 (e)), which doesn't help with what the wallets can sign.

**M: Partly.** As D1; the binding costs a Neuron member a second tool.

**What would flip it.** A tested P1 on 2024; or the Neuron and ckb-cli maintainers adding the 2024 hash (other teams' work, `connectors.md` §4, §5); or the group moves to v2.

---

### R-06 The 9-of-15 and 7-of-12 groups (scale; 2024 deployment)

**Today.** The 9-of-15 spent 2 inputs with 9 signatures on 2026-09-23 (40,000,000 and 54,288,733.39 CKB), and again on 2026-11-05 (54,288,730 CKB); the 7-of-12 spent 19,548,546.31 CKB on 2026-10-12. About 113.8M CKB moved. No problem is known; people and tools are [UNKNOWN].

**Question given:** how would nine of fifteen people sign a 94M CKB spend, how would the proposer know who hadn't, and what would each signer see?

**D1: Partly.**
- *Instead:* a lock of 4 + 20 × 15 + 65 × 9 = 889 bytes (§3.14); N = 15 is within the app's 255 limit. The status line lists who is left. Signers sign in parallel through git or in a chat, so nine people in three time zones don't wait in a chain. Each member sees every output with change labelled on the app's screen.
- *Why Partly:* they are on 2024, so each member signs blind or through the untested P1; whether any of the fifteen even has the app installed is [UNKNOWN] (D1 §9, question 5). A notice names up to 14 members per post; a webhook on 15 machines is likelier to leak (§3.14). Reminders only while some app is open.
- *New risk:* the webhook URL and a passphrase on 15 machines.
- *Friction (P-3):* setup 4 to 5, signs rarely (three spends in the window), so a member re-learns the app each time.

**D2: Partly.** 15 wraps per item, above NIP-17's advice of 10 ("Group chats with more than 10 participants should find a more suitable messaging scheme", NIP-17 L106). The payout sheet is small (4,616 to 8,712 bytes per wrap) and fits every measured relay. Relay rate limits for 15 wraps per item are [UNKNOWN] (D2 §2). Fifteen bindings at setup, each one a blind signature for a 2024 member. Better than D1 on privacy (U-15 met, 2), worse on the number of events. Partly.

**D3: Partly.** One helper counting nine of fifteen and reminding named non-signers is the most direct answer to "how would the proposer know who hadn't"; for a group that can name an operator (unidentified [UNKNOWN]). Same 2024 signing limit. A central point that sees who signs and when.

**M: Partly.** As D1 with relays; the webhook notices; helper opt-in.

---

### R-07 The tool's maintainer goes quiet

**Today.** UTXO Global's repos last pushed 2025-07-24 and 2025-07-31, with nothing since; the committee's use of the tool is [ASSUMPTION].

**Question given:** if the wallet's builder stopped, could the group still sign, and could it export its data and history?

**D1: Fixed.**
- *Instead:* no service stands between the members and a signature: every app holds its copies; the sheet is an open format with two implementations (TypeScript and Rust, §6.4); the group's log exports as CSV and JSON (§3.10); the app has no auto-update and loads no code at run time, so a stopped maintainer leaves a working copy on every disk. A 2024 member can also sign blind with ckb-cli (P2) from the sheet's message.
- *Part that does it:* §3.6, §3.2 (files), §3.10, §6.4.
- *Residual:* ILE Labs becomes the maintainer who could go quiet. Dependencies (CCC, the light client, wallet connectors) can rot without updates; that is a slow failure, not the case's immediate one. Noted, not counted.
- *Friction:* none new.

**D2: Fixed.** As D1; Nostr relays are run by others and carry no ILE Labs code. Relay silence has files as the fallback.

**D3: Fixed.** As D1; the helper adds another party that can go quiet, but "D1 works without it" and the apps fall back (§3). Noted as a risk, since this case is about silence of a builder and D3 adds an operator.

**M: Fixed.** As D1.

---

## 2. Real cases on other chains

### R-08 Bybit, 2025-02-21 (altered hosted front end; about $1.5 billion)

**Today.** JavaScript on the S3 bucket serving the Safe{Wallet} interface was modified on 2025-02-19; on 2025-02-21 the signers approved a cold-wallet transaction on a screen altered for Bybit's wallet; the code was injected "through a compromised developer machine" and acted only for Bybit. The signatures were valid; the screen lied.

**Questions given:** what would each signer have seen, from what source, and could the same attacker change it for one wallet?

**D1: Partly.**
- *Instead:* no hosted page exists. The screen is computed by the app on the member's disk from the checked file (spec §9.1), and the message handed to the wallet comes from the same file (§6.3). The exact attack, a modified hosted bundle, is gone.
- *Part that does it:* §2 (no hosted front end), §6.1 (c), §6.3.
- *Why Partly:* the design names the remaining case itself: "The worst case: one release can show one payment and pass a different message to every member's wallet at once, Bybit at the scale of every group" (§6.4). Bybit's entry was a compromised developer machine; ILE Labs' build and signing keys are the same kind of target. The answers D1 gives (signed releases, no auto-update, pinning, two implementations that compute the message, the Ledger screen on genesis) help if members use those steps. On 2024, the wallet shows a hash or JSON, so nothing downstream checks the app (§3.9). It also holds for one wallet only: a poisoned release can be targeted by the attacker as Bybit's was, and a member who updates on release day takes it.
- *New risk:* one shared app for many groups is a bigger single target than one hosted page was for one vendor.
- *Friction:* +1 setup step to verify the release signature.

**D2: Partly.** As D1; Nostr is not code. Same worst case. The binding signature is one more thing a compromised app could ask for.

**D3: Partly.** As D1. The helper serves no code (D3 §6), so it doesn't repeat Bybit's hosting vector. A malicious helper release can't fool the screen. Slightly smaller attack surface than D1 for the helper part; the app part is unchanged.

**M: Partly.** As D1.

---

### R-09 WazirX, 2024-07-18 (blind hardware device; over $230 million)

**Today.** Three of five WazirX signers used Ledger devices; "the hardware device involved in signing does not display the token or the destination address", so signers "relied on the transfer details displayed on the Liminal website" where all saw the expected token and destination.

**Questions given:** with a device that shows only a hash, what did the member see, from where, and would a blind device be allowed, with what warning?

**D1: Partly.**
- *Instead:* a blind device is allowed, with a warning before signing (U-19). For a 2024 or v2 member on Ledger, P6 shows only `Message Hash:` on the device (`connectors.md` §3). The app shows the decoded payment from the file and the same 32-byte message beside it; the member compares the hash on the device with the app's, and, for 2024 groups, is offered a check in a second independent tool (§3.9, §6.4).
- *Part that does it:* §3.9 (P6, P8), §6.1 (c), U-19.
- *Why Partly:* the shape of WazirX stays on 2024 and v2: one interface decides, and the device shows nothing a person can read. A compromised app can print the device's hash next to a payment it made up; comparing the app's hash to the device's proves nothing, since the app controls the hash it prints. Only a second tool that computes the hash from the sheet helps, and members must choose to run it. The Ledger genesis path does show outputs, but refuses USDI and more than 4 outputs (`connectors.md` §3), and a group on genesis with a USDI payout is back to P6.
- *New risk:* a member who sees the warning every time gets used to it; a "sign hash" setting left on.
- *Friction (P-2):* Ledger setup +3 (7 to 8 in total); per proposal 6 (P6), 8 with P5 (genesis, 2 outputs).

**D2, D3, M: Partly.** Same, as they inherit D1 §3.9 and §6.1. Nothing in the inbox or the helper touches what a device shows.

---

### R-10 Radiant Capital, 2024-10-16 (compromised signer machines; re-sign prompt)

**Today.** Developers on hardware wallets signed on machines whose Safe front end "displayed legitimate transaction data while malicious transactions were signed and executed in the background", then saw an error that prompted a normal-looking re-sign. About $50 million (figure from `A-users.md` §5.1, not re-verified).

**Questions given:** would a second request to sign be recognisable as the same or a different proposal; could the app on a compromised machine show a false screen; what would the member's own wallet show?

**D1: Partly.**
- *Instead:* every request to sign is a proposal with its own fingerprint, posted to the chat; "a 'please sign again' that carries a different transaction … shows as a second proposal" (§6.3, marked *design*). The arrival rule refuses a sheet without a verified member signature. The app can tell the member "this sheet's hash is already signed".
- *Why Partly:* the case's root cause is compromised machines, and D1 says so: "D1 can't stop M compromised machines" (§6.3). The false-screen question: yes, an app on a compromised machine can show anything; the wallet's own screen is the only independent view, and for 2024 that is a hash or JSON. The fingerprint check works only if another member's machine, not compromised, posts the fingerprint to the chat and someone compares.
- *New risk:* none.

**D2, D3, M: Partly.** As D1. In M, fingerprints and receipts go to every member separately (D2 §7), which makes a "different proposal for different members" easier to see; in D3, the helper's index shows the unsigned id. Neither stops a compromised machine.

---

### R-11 Drift, 2026-04-01 (pre-signed approvals persist; about $285.3 million)

**Today.** Two of five Security Council signers were induced to pre-sign malicious transactions; the signed instructions "were held until the attacker's chosen moment"; durable nonces meant approvals "persisted indefinitely". No full post-mortem read [UNKNOWN].

**Questions given:** could the group make a stale signature useless; how, how fast; what would a signature held for 33 days allow?

**D1: Partly.**
- *Instead:* a CKB signature lasts until an input is spent (§3.6, CL-2), so the same exposure exists. D1 adds: the arrival rule (a request from a non-member is not offered for signing); the "live approvals" list, naming each pending proposal that holds the member's signature, with age; a prompt to cancel those older than the group's limit; and "Cancel" as a built-in proposal that spends one input back to the same multisig (§3.11).
- *Part that does it:* §3.11, §3.4, §6.3.
- *Why Partly:* three limits, all D1's own: (1) "until the cancel commits, M members could still complete the old proposal" (CL-2, limits); (2) the cancel needs M signatures, so it is a race the group can lose against someone who holds M approvals (CL-3); (3) a phished member who signs a member's harmful proposal has still given one of M valid signatures, and D1 only helps the group notice. The group has to look at the list; nothing forces it.
- *New risk:* none.
- *Delay:* the cancel needs M members to sign and one block to commit; time: the members' own plus [UNKNOWN].

**D2: Partly.** As D1; no item expires on relays (§2), so the signatures also persist, and the group cancels on chain. A relay that keeps wraps indefinitely keeps old approvals readable, and "No forward secrecy" means a stolen transport key reads them (D2 §7). That doesn't give anyone a valid spend, since the signatures still need the sheet's inputs unspent, but it exposes who approved what.

**D3: Partly.** As D1; the helper's reminders "also list approvals older than the group's limit" (D3 §6), which is the one place a design pushes the group to cancel without a member opening the app. Still needs the group to act.

**M: Partly.** As D1.

---

### R-12 Nunchuk on Matrix, until February 2025 (a second key that breaks on a new device)

**Today.** Nunchuk's own words: the Matrix encryption keys were "inconvenient and prone to issues when users switched devices or reinstalled the app". Group Wallet on Nunchuk's own server replaced it. No source says funds were lost.

**Questions given:** with a new phone, can a member rejoin and find every pending proposal with the key already held? What did the design bind to what?

**D1: Partly.**
- *Instead:* D1 has no channel key of its own. The member reinstalls the app, connects the wallet, imports the group card (4 steps) and finds pending proposals in the git folder or the chat history. With the group's optional passphrase on, the passphrase is a second secret the member must get again from another member (§6.2); that is Nunchuk's problem in a smaller form. In a chat-only group, pending sheets are scrolled up and opened one at a time.
- *Part that does it:* §3.1 (card), §3.2 (git), §3.6 (copies), §6.2.
- *Why Partly:* recovery works, but the card and the passphrase come from other people, and chat-only groups find sheets by hand. If the wallet key is lost too, that is a member change and a sweep (§3.12).

**D2: Partly.** D2 binds the Nostr transport key to the CKB key by a signature, so a member who loses the transport key signs a new binding and "the newest date wins" (§3). That answers Nunchuk's question: the CKB key is the root. But there is still a second key; old wraps were encrypted to the old transport key and are unreadable with the new one, so pending items reappear only if other members' apps are open and send them again after seeing the new binding (the receipt rule, §2). A member on a Neuron path can't produce the binding signature through P4 (unsourced, see §0).
- *New risk:* two keys per member again, a new class of user error. Dependence on peers being online to rebuild a new device's inbox.

**D3: Partly.** The helper holds the sheets, so a new device asks the helper for them and needs a new credential from the operator (per-member token; an [ASSUMPTION], D3 §2). Recovery is then a request to one person. The operator is a key person (D3 §6).

**M: Partly.** D1's folder and card plus D2's binding. The member can recover from git or from a peer's republish. Same reasons.

---

### R-13 Smart Vaults and Round Table: the carrier stops

**Today.** Smart Vaults' last commit 2024-04-11, site certificate failing on 2026-12-05, its approved-proposal events set to expire after 7 days; Round Table last commit 2023-09-06. Why either stopped is [UNKNOWN]; no source reports a stranded group.

**Questions given:** if the author stopped, could a group with a pending proposal still sign and send? Could a 33-day wait survive a 7-day expiry rule?

**D1: Fixed.** No carrier is run by anyone: files, git, chat and the members' own copies; nothing carries a 7-day clock. A group with a pending proposal at the moment the author stops signs and sends from the app already installed (§3.6, U-10 met outright). Part: §3.6, §3.2. 8 days held, 33 days held: the sheet has no expiry field.

**D2: Fixed.** D2 is the Smart Vaults architecture (Nostr relays carrying approvals) built so that the failure doesn't repeat: no NIP-40 expiration on any wrap, local copies, republishing, files as fallback; relays are run by others and don't depend on the author (§2). Fixed on the question. Two cautions: why Smart Vaults stopped is [UNKNOWN], so D2 cannot claim to have avoided its cause; and relay retention is [UNKNOWN], so the 33-day hold rests on local copies, not relays.
- *New risk:* a group that treats relays as the store.

**D3: Partly.** The helper is a carrier run by one member; if the operator leaves or the account lapses, the apps fall back to files (§6) and the proposals survive. The gap is the quiet period: D3 has no signal that the helper has gone, so reminders stop without anyone being told (§2). Not Fixed for that reason; the proposals themselves are safe.

**M: Fixed.** D1's base with Nostr as one channel; the helper is opt-in.

---

### R-14 Lido's LEGO Committee Safe: slow and stale (4-of-8)

**Today.** Over 100 executed transactions the median from submission to execution was 118.6 h (p90 398.1 h, maximum about 99 days); 19 of 212 were unexecuted; a proposal at nonce 191 still showed 3 of 4 confirmations after a different transaction executed at that nonce.

**Question given:** how would an unexecuted proposal whose rival already committed appear to its signers, and would anyone have signed it?

**D1: Fixed (for the stale-rival question).**
- *Instead:* each app checks `node.unspent` whenever it opens; a proposal whose input is spent shows "dead" with the hash of the transaction that spent it, and the chat gets a "dead" post (§3.6, §3.5). The app shows two pending proposals spending the same input and says only one can commit (§3.4). Nobody is offered a dead sheet for signing.
- *Part that does it:* §3.4, §3.6.
- *The slowness (118.6 h median):* not touched except through notices, which is R-03's case. The reminder to non-signers depends on the chat and on open apps. The question as asked is the stale rival, which is answered.
- *Condition:* the app must be open for the check to run. Anyone who opens it sees the state before signing.

**D2: Fixed.** As D1; the receipts add each app's unsigned ids (§7), so two proposals spending the same input are flagged the same way.

**D3: Fixed.** As D1, plus the helper's index can mark a proposal dead without any app open.

**M: Fixed.** As D1.

---

### R-15 Signatures that die: Cosmos, Tron, Algorand, XRPL (rule)

**Today.** Signature validity is bound to a moving value: an account sequence (Cosmos, XRPL), a 24-hour window (Tron), 1,000 rounds (Algorand). On CKB the bound value is the inputs (CL-2): signatures never expire by time and die when an input is spent.

**Question given:** did this wallet import any expiry or sequence rule into CKB sheets, and what did it tell the group when a chain rule killed a half-signed proposal?

**D1: Fixed.** Nothing is imported: "The sheet has no expiry field", a CKB transaction stays valid while its inputs are live (§3.6), and a dead proposal is shown with the hash that killed it (§3.4, §3.6). A 33-day clock jump leaves the sheet verifying. The question is answered in full.

**D2: Fixed.** No NIP-40 expiration is ever set (§2). As D1.

**D3: Fixed.** "Nothing expires" (§2 (d)); the helper's index marks dead. As D1.

**M: Fixed.** As D1.

---

## 3. Summary table

F = Fixed, P = Partly, N = Not fixed, W = Worse. Today is the baseline and is Not fixed by definition.

| Case | Today | D1 | D2 | D3 | M | What separates them |
|---|---|---|---|---|---|---|
| R-01 Fiber v0.7.0, 6 d 18 h | N | P | P | P | P | All four lean on "send when ready" and on deploy-file support that doesn't exist yet |
| R-02 Fiber v0.6.0, nostr-binding | N | P | P | P | P | Nothing fixes people being away; D3 nudges daily |
| R-03 DAO payout, 14 days | N | P | **N** | P | P | D2 alone depends on two unknown Nostr facts for the notice |
| R-04 Volunteer notifier | N | P | **N** | P | P | D2 alone as R-03; D3 moves the volunteer to an operator |
| R-05 Can't sign with own wallet | N | P | P | P | P | Inherited from D1 §3.9; D2's binding adds a step Neuron can't do |
| R-06 9-of-15 and 7-of-12 | N | P | P | P | P | 2024 signing; D2 above NIP-17's advice of 10 |
| R-07 Maintainer goes quiet | N | F | F | F | F | D3 adds an operator who can also go quiet |
| R-08 Bybit | N | P | P | P | P | One shared app is the new single target |
| R-09 WazirX | N | P | P | P | P | A blind device plus one screen on 2024 and v2 |
| R-10 Radiant | N | P | P | P | P | M compromised machines still win |
| R-11 Drift | N | P | P | P | P | The cancel is a race; D3 lists old approvals |
| R-12 Nunchuk on Matrix | N | P | P | P | P | D2 keeps a second key; D3 needs a credential |
| R-13 Smart Vaults, Round Table | N | F | F | P | F | D3 has no signal when its helper stops |
| R-14 Lido's stale rival | N | F | F | F | F | The slowness half is R-03's |
| R-15 Signatures that die | N | F | F | F | F | |

## 4. Verdict counts, R-01 to R-15

| | Fixed | Partly | Not fixed | Worse |
|---|---|---|---|---|
| Today (baseline) | 0 | 0 | 15 | 0 |
| D1 | 4 | 11 | 0 | 0 |
| D2 | 4 | 9 | 2 | 0 |
| D3 | 3 | 12 | 0 | 0 |
| M | 4 | 11 | 0 | 0 |

- **No Worse verdicts.** Nothing in the designs makes a real case worse than it was. The closest are D3 in R-04 (the volunteer becomes an operator) and D2 in R-03 and R-04 (a silent alert path that looks like a working one), which are rated Partly or Not fixed.
- **M equals D1 on every verdict.** The real cases don't separate them. What M adds is not tested by these cases: no by-hand opening of files in a chat, privacy of pending payments (U-15 met), and a G13 and G14 position. What it costs is the binding signature and a Nostr module. The merge's case rests on friction and privacy, not on these 15 verdicts.
- **The Fixed cases are the ones where the failure was a carrier or a rule** (R-07, R-13, R-14, R-15). Every case where a person signs, or a wallet shows the payment, is Partly or worse.

## 5. Cases each design fails, and what it needs to pass

"Fails" means not Fixed.

### Failed by all four (D1, D2, D3, M): 11 cases

| Case | The part nobody fixes | What it would need |
|---|---|---|
| R-01 | Deploy files aren't covered; a group that wants to wait keeps "send when ready" off, and a git-only group gets no ready notice; the outside team sees nothing | Sigsheet support for ckb-cli deploy files (or an ordinary-transaction rebuild); a notice path for git-only groups (D1 §9, question 9, host push notices [UNKNOWN]); a read-only status a non-member can open |
| R-02 | Members away over a holiday | Nothing a tool can do; a daily reminder (D3) shortens the time to be told |
| R-03 (D1, D3, M) | Phone can't sign; reminders only while an app is open (D1, M); D3 needs an operator | A phone wallet that signs as a member; or a Neuron or ckb-cli screen that the member can sign on a phone; D1's reminders without an open app, which only D3 provides |
| R-04 (D1, D3, M) | The first notice is automatic, the follow-up isn't (D1, M); D3 moves the volunteer | A reminder that does not need an open app and does not need a person: only a group-run helper does it, so the operator is the cost |
| R-05 | Neuron can't sign 2024; the CCC wallet path is untested; blind signing becomes the daily path | Neuron and ckb-cli maintainers add the 2024 hash, or the group moves to v2; a tested P1 |
| R-06 | The 2024 signing problem at nine of fifteen people; D2 above NIP-17's advice | As R-05; relay rate limits for 15 wraps per item measured |
| R-08 | The app's release channel is one target for every group | Reproducible builds and signed releases that members actually check; an independent second implementation compared by members |
| R-09 | A blind device plus a screen the app controls | A device screen that decodes outputs on 2024 and v2; or a required second tool for every blind signature |
| R-10 | M compromised machines | Not a design property; a second device that computes the message |
| R-11 | The cancel is a race against M approvals already held | A short expiry the group sets on its own approvals is not available on CKB; the group must cancel early. The live-approvals list helps only if looked at |
| R-12 | A second key or credential must be re-issued | For D1, the card and passphrase from a peer; for D2, a peer's open app; for D3, the operator |

### Failed by one or more designs on their own

- **D2 alone fails R-03 and R-04.** Needs: a tested and sourced answer to "which Nostr apps push NIP-17 from keys the member doesn't follow", and a measured Nostr adoption among the signers; otherwise keep D1's webhook for notices. This is what M does, which is why M rates Partly there.
- **D3 alone fails R-13** (Partly, not Fixed). Needs: a signal inside the app that the helper has stopped answering ("no helper for 24 hours"), so reminders don't stop in silence.
- **D3 has no Fixed on R-13 and one fewer Fixed than the others (3 against 4)** for that reason.

### What would raise the most verdicts at once

1. A tested P1 and a run P2 on 2024 (R-05, R-06, R-08, R-09, R-10 all rest on the 2024 signing path).
2. A phone path that signs as a member, or a way to sign with the phone and a nearby computer (R-03, R-04, R-06).
3. Deploy-file support in Sigsheet (R-01, R-02).
4. A reminder that doesn't need an open app and doesn't need an operator (R-03, R-04). No design has it; D3 has it with an operator.

## 6. Friction per persona (design counts, not measured)

Steps from D1 §4, D2 §5 and D3 §4. M is D1 plus the binding (2 with P1, 3 with P2, 4 with P6); the binding is not available to a P3 or P4 member (unsourced, §0).

| Persona | Cases | D1 | D2 | D3 | M |
|---|---|---|---|---|---|
| **P-1** Spark committee member on a phone, another time zone | R-03 | Setup 4 to 5 (desktop); 2 on a phone for notices and review. Signer 4 (P1), 5 (P2). Phone: tap the notice 1, open 1, review 1; signing at a computer | Setup 6 to 9. Alert comes from Damus or Amethyst [UNKNOWN push]. Phone as D1 | Setup 5 to 6. Reminder posts daily without an app open. Phone as D1 | Setup 6 to 8. Notice from the chat on a phone. Phone as D1 |
| **P-2** Fiber deployer with a Ledger | R-01, R-02, R-09 | Setup 4 to 5, +3 with a Ledger (7 to 8). Signer 6 (P6, blind) or 8 (P5, genesis only, at most 4 outputs). Git channel setup 6 to 7 | As D1 +2 to 4 for the binding. Chunking a 733,078-byte sheet to 14 to 20 events | Setup 5 to 6 | As D2 without the Nostr alert app. Signer 5 (P2) with ckb-cli |
| **P-3** Member of a 9-of-15 | R-06 | Setup 4 to 5; signer 4 to 7; signs rarely, so relearning each time | Setup 6 to 9; 15 wraps per item | Setup 5 to 6; helper counts nine of fifteen | As D2 |
| **P-4** Grantee waiting to be paid (not a signer) | R-03, R-04 | No steps. Sees only the group's own "sent" post with the hash, if posted in a place the grantee reads | As D1 | As D1 | As D1 |
| **P-5** Member who lost a device | R-12 | Reinstall, import the card, find sheets in git or chat; passphrase from a peer if on | New binding (2 to 4 steps) and peers' open apps to resend | New credential from the operator | New binding, plus D1's card |
| **P-6** DAO treasury signer or steward | R-03, R-04, R-05 | Setup 4 to 5; genesis signing 7 (Neuron) or 5 (ckb-cli); the DAO's "No app download required" line no longer holds, the static build must be downloaded first (D1 §5, U-17) | As D1 +binding | As D1 +credential | As D1 +binding |
| **P-7** The member who starts and finalizes | R-01 | Proposer 6 (P1) to 9 (P4); finalizer 0 to 1; no chase | Finalizer 0; nothing by hand | Finalizer 0; operator's upkeep is one member's | Finalizer 0 |

## 7. Claims in the designs I could not confirm

- **P2 (ckb-cli sign-message) carries every blind 2024 signature in D1, D2, D3 and M.** It is the designer's own reading of the code, "not yet run" (D1 §3.9), and is not in `connectors.md`.
- **P1 on any deployment, and 28-byte args on P3 and P4,** are [UNKNOWN] in `connectors.md` §2.1, §4, §5.
- **D2's binding for P3, P4 members:** not covered by D2's step count; no source shows Neuron signing a bare hash.
- **D2 phone alerts, and whether committee members use Nostr at all:** [UNKNOWN] (D2 §4, §9).
- **D2's relay retention and rate limits for 15 wraps per item:** [UNKNOWN] (D2 §2, §9).
- **D3's helper on Workers Free:** whether 10 ms of CPU checks a signature is [UNKNOWN] (D3 §9).
- **D3's operator:** no source names one for any group (`C-paths.md` §2.0 part 10: "not settled anywhere I found").
- **D1's "send when ready" in R-01:** whether the group would want it on is [UNKNOWN]; whether the holder waited on purpose is [UNKNOWN] (`evid`).
- **USDI's script and decimals** for the signing screen: [UNKNOWN] (D1 §6.1). A USDI payment can't be signed on Ledger's transaction path (`connectors.md` §3).
- **Deploy files in Sigsheet v0.1:** not supported (D1 §3.13).
- **Whether the committee's tool is UTXO Global's:** [ASSUMPTION] (`A-users.md` §1.1).

## 8. What was not replayed

The stress cases S-01 to S-15 are outside this file's scope.

## Changes from the internal version

Some cases were left out of this public copy, as in [benchmark-cases.md](benchmark-cases.md). The cases are renumbered R-01 to R-15, and the summary table, the verdict counts and the lists of failed cases are recounted to match.
