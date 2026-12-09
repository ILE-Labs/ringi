# Designs summary: D1, D2 and D3

Stage 3, part A1, for ILE Labs, 2026-12-07. Details, sources and reasons are in `D1-app.md`, `D2-nostr.md` and `D3-helper.md`. Points are counted as in stage 2: 2 per SHOULD met and 1 per NICE met, half for "with conditions", out of 19.

**Friction** counts deliberate steps. "Signer" is one member's steps for one proposal. P1 is UTXO Global's extension (2024, once a testnet check passes), P2 is ckb-cli's message signing (blind), P4 is Neuron (genesis and v2) and P6 is Ledger's "sign hash" (blind).

| | D1: the merged app | D2: the Nostr inbox | D3: the group-run helper |
|---|---|---|---|
| **Gate** | Passes. MUSTs with conditions: U-01, U-03, U-05, U-06, U-07, U-13, U-22 | Passes. As D1; U-06 rests on members' Nostr apps | Passes. As D1; U-06's condition is lighter (scheduled reminders) |
| **Points** | 14.5 | 15 (U-15 met; U-21 with conditions) | 14.5 |
| **Setup, per member** | 4 to 5. +2 for ckb-cli (2024 members without a wallet that signs it); +3 for Ledger | 6 to 9: D1, plus a binding signature, plus a Nostr app for alerts if the member has none | 5 to 6. The operator also does about 4 to 6 once, then upkeep |
| **Signer, per proposal** | 4 (P1), 5 (P2), 7 (P4), 6 (P6). +1 to open the file in a chat-only group | 4, 5, 7, 6; nothing by hand | 4, 5, 7, 6; nothing by hand |
| **Finalizer** | 0 to 1; in a chat with parallel signing, also opening up to M − 1 copies | 0 to 1 | 0 |
| **Reminders** | Only while some member's app is open | Only while some member's app is open | On schedule, all apps closed |
| **Who runs what** | ILE Labs: nothing (publishes code and signed releases). Members: the app, their wallet, a folder, optionally git. Group: its chat and webhook, optionally a repository | ILE Labs: nothing. Members: as D1, plus a Nostr signer or transport key and a Nostr app for alerts. Others: public relay operators, and Damus's or Amethyst's push services; optionally a group relay | ILE Labs: nothing. One member operates the helper on a $4 to $6 droplet or a $0 to $5 function account, with the bot or webhook. Members: as D1 |
| **Running cost** | $0 for groups and ILE Labs | $0; optional paid relay | $0 to $6 a month, plus the operator's time |
| **Biggest risks** | A bad app release: the app's screen is the only place the payment, USDI and change are shown. 2024 members sign blind until P1 is tested. No reminder when every app is closed. Chats and git read payments unless the group turns on encryption | Relays drop items silently and keep them for an unknown time. A 733,078-byte sheet needs 14 to 20 chunks (210 to 300 events for 15 members). Alerts depend on Damus or Amethyst pushing NIP-17 messages from keys members don't follow, which is unconfirmed. Transport keys can be lost or stolen, with no forward secrecy | A central point inside the group: it can withhold items, show members different things, see metadata and stop reminders. It depends on one operator, and a free plan can be exhausted by spam. G14 is unclear on a provider's platform |

**Shared by all three:** no phone wallet can sign as a member, so phones only get alerts and show the payment. For 2024 groups, which include every Spark config, members sign blind or through an extension that hasn't been tested yet. And a malicious app release is the worst case, since members rely on the app's screen.

**Merge note** *(conclusion)*. The strongest merge looks like this:
- **D1 as the base.** It passes with the fewest outside parties, and every other piece falls back to it.
- **D2's Nostr inbox as the automatic channel,** for members who accept one binding signature. It removes the by-hand steps, meets the proposed gates G13 and G14 ([D1](D1-app.md) §9, question 15), and makes U-15 met.
- **D1's chat webhook kept for notices only,** with no payment in them. Phone alerts then don't depend on Nostr clients, and U-21 stays met.
- **D3's helper as an opt-in,** for groups with a willing operator that want scheduled reminders and auto-send. It isn't the default, because it adds a central point and an operator.

The merge would score 15.5 of 19: D1's 14.5, plus 1 for U-15. Its first gaps to close are the same as D1's: test UTXO Global's extension on 2024, and decide whether blind signing with a second-tool check is acceptable until a wallet shows the payment.
