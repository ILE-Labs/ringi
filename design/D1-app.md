# D1: the merged app (the main design)

Stage 3, part A1, written for ILE Labs on 2026-12-07. D1 is the main design: one app through which members sign with their own wallets, sharing the sheet through channels the group already uses. It is rated without D2's Nostr channel, which it may list as an option.

**Conventions.**
- "The sheet" is a Sigsheet file. The spec is Sigsheet's [`spec/sigsheet.md`](https://github.com/ILE-Labs/Sigsheet/blob/1663d6c4f3e839eb767c48b4163555ac6c18e4b0/spec/sigsheet.md) (draft 0.1, read 2026-12-07), cited as "spec §n". "The app" is the app this file designs. Relative paths start from this folder (`design/`).
- Every fact has a source. *(conclusion)* marks what ILE Labs draws from cited facts; **[ASSUMPTION]** and **[UNKNOWN]** mark what has no source.
- Signing paths come from `connectors.md` (A3, 2026-12-07). One path it didn't trace, ckb-cli's message signing, was checked here in code (section 3.9).
- Constraint ids U-01 to U-23 are those of `../research/stage2/constraints-confirmed.md`.

## 1. Summary

1. One app (desktop, command line, or a static build a member opens from their own disk) that holds no keys: it builds and checks each sheet, shows the real payment, and hands the lock's message to the member's own wallet or device.
2. Sheets travel through channels the group already has: a file or text in any chat or email, a thin git channel (a folder the app syncs with the member's own git, on any host), QR codes or files for air-gapped devices, and the group's own chat webhooks, used send-only.
3. The proposer signs first, and every app refuses a sheet without a valid member signature; signatures merge in any order, and whichever app holds M signatures sends.
4. Notices are the group's own chat posts naming who hasn't signed; holding for 33 days rests on every member's local copy; ILE Labs runs nothing.
5. Weak points: no phone wallet can sign as a member, 2024 members sign blind or through an untested extension, and the app's own screen is the only place the full payment, USDI and change are shown.

## 2. Who runs what

**ILE Labs runs nothing.** No relay, server, bot, push service or update server, at any time and not as a default for groups. ILE Labs' words: "ile labs will not in any case run a relay server as we do not want to be a centralized point of transaction" (2026-12-07). ILE Labs writes and publishes the source code, signed release builds and the Sigsheet libraries; publishing software is not carrying proposals or signatures *(conclusion)*. The app never fetches code at run time and has no auto-update (section 6.4).

| Who | What they run | For how long | Required? |
|---|---|---|---|
| Each member | The app: the desktop build, the command-line build, or the static build opened from their own disk. Their own wallet or device. A local folder of sheets. Optionally their own git. | While a member; the folder for as long as the record is wanted | The app and a wallet that can sign (section 3.9) |
| The group | The channels it chooses: a chat group and a webhook it created there; a mailing list; a git repository on a host it picks. The group card (section 3.1). | While the group uses them | At least one channel, or files passed by hand |
| Third parties the group already uses | The chat platform, the mail providers, the git host. CKB peers, or a CKB RPC node the member picks. | As those services run | None alone: each can be swapped for another channel or for files (section 3.2) |

**How the app reaches CKB.** Creating a sheet, checking that inputs are unspent, sending, and the spend log need the chain (spec §10). The app uses the CKB light client by default, which "runs in a browser (wasm …); watches scripts, gets cells and transactions, fetches any transaction with proofs, sends transactions" (`../research/C-paths.md` §1.7), so no single RPC operator is needed *(conclusion)*. A member may point it at their own node or any public RPC instead. For a genesis group with N > 10, the sender "MUST run `test_tx_pool_accept` before `send_transaction`" (spec §10.2); whether the light client offers that call is **[UNKNOWN]**, so such groups send through a node RPC.

**Whether ILE Labs may host a static copy** of the app is open for ILE Labs to decide. D1 doesn't need one: every member can run a copy from their own disk.

## 3. Flows

### 3.1 The app's parts, and the group card

- **The reader.** The Sigsheet library runs the 31 offline checks in order and verifies every signature, dropping any that fails with its reason (spec §5, §7). The node checks run when the app creates or sends (spec §10).
- **The builder.** Builds a payment with CCC, with the multisig as the source, the fee and capacity taken from the multisig's own cells, and change back to it; then creates the sheet by the node steps of spec §10.1.
- **The signing screen** (3.4, and gap (c) in 6.1), **the connectors** to each member's wallet (3.9), **the channels** (3.2), and **the watcher** that keeps the record (3.10).
- **The group book:** every multisig config the member belongs to, from group cards and from the `multisig_configs` of sheets received.

**The group card** is a small JSON file per group, kept outside the sheet. It holds:
- the config (`public_key_hashes`, `require_first_n`, `threshold`, as in spec §2.6), the deployment and the resulting address;
- optional labels: each member's name and chat handle (for the notices in 3.5), and the group's channels (webhook URL, git remote).

The app checks a card before using it:
- the config hashes to the address's lock args, by the rule the reader applies to every sheet (spec §2.6, check 23 `multisig-configs.hash`);
- the member's own key hash is in it. Bitcoin's setup standard has each signer verify "that its KEY is included in the descriptor record" (BIP-129, `../research/B-other-chains.md` §2.2);
- after the group's first spend, the config in the spend's witness matches (`../research/C-paths.md` §1.2).

Labels are shown as unverified. A card that holds the webhook URL lets its holder post to the chat (3.2), so it is shared among members only.

**The unit that travels is the sheet itself, unchanged.** A reader "MUST refuse a file with any other field" (spec §2), so the app adds nothing to it. The group follows from the sheet's configs and inputs, and the proposal's id is its unsigned id (spec §4).
- **The proposer's note** travels beside the sheet: as the chat message's text, or a `note.txt` in the git folder. It holds, for example, the vote link (U-20). The spec says a reader "MUST show a signer only what it derives from the checked file, never a label or a description the file declares" (spec §9.1). So the app shows the note apart from the payment, labelled "the proposer's note, not checked" *(conclusion)*.
- **A signature can also travel alone,** as a record of 367 bytes with its ids in canonical JSON (`../research/C-paths.md` §1.1). This is the unit of Sigsheet's planned v0.2 relay: "an optional relay that carries one signature at a time, about 367 bytes" (application §11). An app that holds the sheet adds the record and verifies it. Passing whole copies always works too, since a merge gives one result "in any order and any grouping" (spec §8.1).

### 3.2 The channels

| Channel | What it carries | How the app uses it | Automatic? | Limits found |
|---|---|---|---|---|
| A file in any chat or email | The sheet as a `.json` file | "Share" writes the file, or passes it to the chat or mail app through the system's share menu; the receiver opens the file in the app | One action to send, one to open | Discord: 25 MiB per request (`../research/C-paths.md` §2.5). Telegram bots send files "of up to 50 MB" and download "up to 20MB" (Bot API, read 2026-12-07). Gmail: 25 MB (`../research/C-paths.md` §2.6). WeCom files expire after 3 days (`../research/C-paths.md` §2.5), so WeCom carries notices only |
| Text in any chat | A signature record, or a small sheet, as one block of text | "Copy" and "Paste" | One action each way | Discord message content: "up to 2000 characters" (`../research/C-paths.md` §2.5), so a 2,371-byte payout sheet goes as a file there |
| The thin git channel | Sheets, signature files, notes and sent hashes, in one folder per group | The app writes the files and runs the member's own `git pull` and `git push`; any host; no host API and no bot | Yes, while the app is open | The host's own limits. PR #34's 904,588-byte deploy file was committed to a branch on GitHub (`../research/C-paths.md` §1.1, §2.7) |
| QR codes and files, for air-gapped devices | One code: a signature (367 bytes) or a payout sheet (1,388 to 2,371 bytes). Larger sheets: animated codes or a file on a USB stick | The app shows and scans codes; writes and reads files | One hop, in the same room | One code holds 2,953 bytes in binary mode (`../research/C-paths.md` §6.2) |
| The group's own chat webhook | Notices, and files | Every member's app posts on each event (3.5) | Yes, send-only | As the chat |
| Nostr (D2), optional | | | | Not rated in D1 |

**The thin git channel.**
- The app runs the member's own git with the member's own credentials and remote. "Any host works, and ILE Labs holds no accounts" (ILE Labs, 2026-12-07).
- Layout: a folder per group, named by the address's args; a folder per proposal, named by its unsigned id, holding `sheet.json`, the proposer's `note.txt`, one `sig-<key hash>.json` per signer, and `sent.txt` with the transaction hash. Each signer writes only their own file, so two members never edit one file *(conclusion)*; a rejected push is retried after a pull.
- The app rebuilds the merged sheet from the folder each time; the files are only copies (spec §8.1).
- If a pull would drop commits the member already had, meaning the remote's history was rewritten, the app refuses it and warns: a host or a member could remove a proposal or a signature that way *(conclusion)*.
- Whether a host notifies watchers of a plain push is host-specific and **[UNKNOWN]** here. D1 doesn't rely on it: notices come from the chat (3.5).

**The group's own webhooks and bot tokens, used from members' apps with no server: is it safe when every member holds the token?**

- **Send-only incoming webhooks (Discord's, and the WeCom group robot, whose page "describes sending only", `../research/C-paths.md` §2.5).** From Discord's docs (`discord-api-docs` `developers/resources/webhook.mdx` at `bb6484953b729f0ce67e80caa5509e9ec25796ae`, read 2026-12-07):
  - a holder can post: "Incoming Webhooks can post messages to channels with a generated token" (L47), under any display name (`username` and `avatar_url` "override the default", L238-L239), with mentions (`allowed_mentions`, L242);
  - a holder can get, edit or delete "a previously-sent webhook message from the same token" (L288-L350), and can modify or delete the webhook itself, which "does not require authentication" beyond the token (L187-L204);
  - every message route acts on the webhook's own messages, so the URL doesn't let its holder read the rest of the channel *(conclusion from L288-L350)*.
  - **Verdict:** safe to share among members for notices and for posting files *(conclusion)*. The worst a member can do, or anyone who copies the URL from one member's machine, is spam, post under a false name, edit or delete the webhook's past posts, or delete the webhook. Those are drops and spam, gap (b); none can forge a signature or change a signed sheet (spec §13.2). The app never trusts a post's display name; it checks the proposer's signature (3.4). The group rotates the webhook when a member leaves (3.12).
- **A Telegram bot token.** From the Bot API page (core.telegram.org/bots/api, read 2026-12-07):
  - **It doesn't work as a shared read channel.** Updates are "stored on the server until the bot receives them either way, but they will not be kept longer than 24 hours", and "An update is considered confirmed as soon as getUpdates is called with an offset higher than its update_id". So N apps polling one token race for each update, an update one app confirms is gone for the others, and anything not fetched within 24 hours is lost *(conclusion)*.
  - **It isn't safe to share.** Any holder can set a webhook, after which "You will not be able to receive updates using getUpdates for as long as an outgoing webhook is set up", silently diverting every update to the holder's own server; and the token deletes the bot's messages sent "less than 48 hours ago" (deleteMessage).
  - **Verdict:** in D1 a bot token is used only to send ("Bots can currently send files of any type of up to 50 MB in size", sendDocument), or not at all. Reading replies through a bot belongs to D3, where one member's helper alone holds the token.
- **The rule D1 follows:** webhooks and tokens only send. Signatures come back through git, through the member's own post in the chat (opened in the app with one action), or as files.

### 3.3 (a) Who's in the group

- **A new group.** Each member's app exports "my member key": the key hash of the member's own wallet key. The creator's app builds the config (M, N, and R = 0 unless the group sets it), shows the address for the chosen deployment, and writes the group card. Every member imports the card, the app checks it (3.1), and members compare the address's short fingerprint in their chat before anyone funds it. That is the threat BIP-129 answers: "An attacker who can modify the multisig configuration can steal or hold funds for ransom by duping the user into sending funds to the wrong address" (`../research/B-other-chains.md` §2.2).
- **Which deployment.** The app shows, for each deployment, which members' wallets can sign it (3.9). A group whose members use Neuron or ckb-cli is better served by genesis or v2 than by 2024 (`connectors.md` §4, §5) *(conclusion)*.
- **An existing group,** such as a Spark project wallet. The card is built from the member list and checked against the address. If the group has spent before, the app reads the config from that spend's witness, where it "appears only" (`../research/C-paths.md` §1.2).
- **What the member sees (U-04).** All N key hashes, M and R, from the config bytes. Members without a label are shown as "unlabelled member", never hidden.
- **Every config holding the member's key (U-03).** The group book lists every config, from cards and sheets, that contains the member's key hash, and shows pending proposals across all of them in one list. The chain can't be searched by key hash, since a config is on chain only in a spend's witness (`../research/C-paths.md` §1.2). So a config the member was never given isn't listed *(conclusion)*.

### 3.4 (b) The proposal to every member

1. The proposer picks a multisig, adds the outputs (address, CKB amount, token and amount) and, optionally, a note such as the vote link.
2. The app builds the transaction, with the fee and capacity from the multisig's own cells (U-12), and creates the sheet: each input's previous transaction, a header for each header dep, the Nervos DAO proofs (spec §10.1).
3. The app shows the signing screen (gap (c), section 6.1), with the multisig's balance before and after.
4. **The proposer signs first,** through the proposer's own connector (3.9). The app won't share a sheet that lacks the proposer's verified signature (gap (a)).
5. The app shares the sheet: posts it with a notice to the webhook (3.5), writes it to the git folder and pushes, or saves it for the member to attach to an email or chat, or to show as QR codes.
6. **The arrival rule.** Each member's app runs the reader, then offers the sheet for signing only when:
   - every check passes;
   - at least one signature verifies and is filed under a member of the config (spec §7 checks membership "before any key recovery");
   - the config is in the member's group book, or hashes to the inputs' lock args.

   Otherwise it shows "not proposed by a member: not offered for signing".
7. When online, the app checks that the inputs are unspent (`node.unspent`, spec §5) and shows the proposal's fingerprint, the start of its unsigned id, for members to compare across channels (U-08, U-09).

If two pending proposals spend the same input, the app shows both and says that only one can commit. This is also what a proposer showing different versions to different members looks like *(conclusion)*.

### 3.5 (c) Telling a member

- **Each member's app posts to the group's chat webhook on every event:**
  - a new proposal;
  - each signature added ("2 of 3; waiting for @C");
  - ready, and sent with its hash;
  - dead, with the hash of the transaction that spent an input;
  - a cancel proposed (3.11).
- **Who is named.** Each post mentions the members who haven't signed, from the card's handle map. Discord webhook posts carry mentions (`allowed_mentions`, `webhook.mdx` L242).
- **Phones.** The chat app delivers these posts to phones: "The messenger delivers its own notifications to phones, so (c) on a phone needs no push server of the group's own" (`../research/C-paths.md` §2.5 part 6).
- **What a post says.** Only the fingerprint, the proposer's label and who is waited for, never amounts or addresses. The payment stays in the file, which is encrypted when the group turns that on (6.2).
- **Reminders.** When a member's app is open and a proposal has waited longer than the group's interval (3 days, say), the app posts a reminder naming who still hasn't signed. If every app stays closed, no reminder goes out: this is D1's limit without a helper (D3) *(conclusion)*.
- **Groups with no chat webhook** (email or git only) get no automatic notice, so U-06 isn't met for them (section 5).
- **The WeCom group robot** carries notices only: text up to 2,048 bytes, 20 messages a minute (`../research/C-paths.md` §2.5).
- **No push from ILE Labs.** Phone push needs "a server holding the app's authentication token or certificate" (`../research/C-paths.md` §1.5), which the app's publisher would have to run *(conclusion)*.

### 3.6 (d) Holding while members are offline

- Every member's app keeps every sheet it has seen, with every signature, in its local folder, and never deletes a pending one. The git clones, the chat history and the mailboxes hold more copies.
- **Nothing expires.** The sheet has no expiry field (spec §2 lists its seven fields), and a CKB transaction stays valid while its inputs are live: "A transaction can only use live cells as inputs" (RFC 0022 L57, quoted in the U-23 row of `../research/stage2/constraints-confirmed.md`) *(conclusion)*. Other chains do set limits: Tron's 24-hour expiry and Algorand's 1,000 rounds, about 47 minutes (`../research/B-other-chains.md` §11.1, §11.2).
- **A proposal can still die silently** when one of its inputs is spent elsewhere (CL-2, `../research/stage2/claims.md`). Each app checks `node.unspent` whenever it opens and posts "dead" (3.5).
- **33 days (U-05)** rest on the members' own disks *(conclusion)*. The condition is that members keep the app's folder.
- **Encryption** of sheets at rest and in channels is optional (6.2).

### 3.7 (e) Signatures back

1. The member opens the sheet from the notice: in the git folder it is already there; from the chat it takes one action.
2. The app runs the reader and the arrival rule (3.4), then shows the signing screen.
3. The member signs through their connector (3.9). The app verifies the new signature, so a wrong one is dropped with its reason (spec §7), and merges it into its copy.
4. The app returns it: commits `sig-<key hash>.json` and pushes; or posts the merged sheet to the webhook; or saves a file or shows a QR code.

Signing the latest copy in the thread chains the signatures, so the M-th signer's app holds all M. Signing in parallel also works, since copies merge "in any order and any grouping" (spec §8.1) *(conclusion)*.

### 3.8 (f) Finalizing and sending

- Whichever app first holds a ready sheet, with "at least M" usable verified signers including the first R (spec §8.2), finalizes it ("Anyone MAY finalize a ready file", spec §8.3) and sends it through the light client or an RPC.
- **"Send when ready"** is a group setting. When it is on, the app of the member who adds the M-th signature finalizes and sends at once. When it is off, the app shows "ready" and any member presses Send. Groups whose timing matters, such as a contract upgrade, turn it off: for them "enough signatures isn't done" (`../research/A-users.md` §4.3).
- **Before sending,** the app checks the inputs again and, for a genesis group with N > 10, runs `test_tx_pool_accept` (spec §10.2). A failed send shows the node's reason.
- **After sending,** the app posts "sent" with the hash (3.5), writes `sent.txt` in git, and the watcher confirms the commit (3.10).
- **What this changes.** Fiber v0.7.0 took about 6 days 18 hours from threshold to commit because "one person merges and applies" (U-11 in `../research/stage2/constraints-confirmed.md`; `../research/A-users.md` §4.3). In D1 the signature that reaches the threshold can send the transaction *(conclusion)*. Deploy files are a separate limit (3.13).

### 3.9 Signing with the member's own wallet

**What the wallet must produce.** A member's signature is "a 65-byte recoverable secp256k1 ECDSA signature over the lock's 32-byte message" (`connectors.md` §0). The app computes each lock group's message from the file (spec §6.2), shows the payment, and hands the message or the transaction to the member's wallet. A wallet that signs only prefixed messages can't do it: "the lock recovers from the bare message, so a prefixed signature recovers a different key" (`connectors.md` §0).

**The paths** (from `connectors.md` §2 to §8, except P2, checked here):

| Path | Deployments | What the member does | What the wallet shows | Status, and whose work |
|---|---|---|---|---|
| P1. UTXO Global wallet extension, through CCC (`signOnlyTransaction` on the multisig transaction, as UTXO Global's own site does) | 2024 is how UTXO Global's site uses it; genesis, v2 and 28-byte args **[UNKNOWN]** | Approves in the extension's popup | "Raw JSON of the transaction" | With work: a testnet check per deployment (ILE Labs) |
| P2. ckb-cli's message signing: `ckb-cli util sign-message --message 0x<lock message> --recoverable --from-account <account>` | All three: it signs the bare 32-byte message | Runs the command the app shows (or lets the app run it), types the keystore password, pastes the 65-byte signature back | Nothing about the payment: blind at the tool | Works as released, read in code, not yet run (ILE Labs to test) |
| P3. ckb-cli's tx file (`tx sign-inputs`, `add-signature`) | Genesis, v2; 28-byte args **[UNKNOWN]** | Exports the tx file, runs `sign-inputs`, imports the file | Nothing at signing; `tx info` shows addresses and CKB | Works as released; ckb-cli's tx commands "read live cells from a node" (`../research/C-paths.md` §1.6) |
| P4. Neuron's offline-sign file | Genesis, v2 | Exports Neuron's file, signs it in Neuron with the password (or Neuron's hardware wallet), imports the result | Each output as a shortened address and CKB amount; no token, no change label | Works as released. Neuron v0.204.1 leaves witnesses beyond the inputs out of its message, so the app holds such sheets back from Neuron signers (application §4.4) |
| P5. Ledger, transaction path | Genesis only: at most 4 outputs, no USDI, no other input source | Confirms each output and the fee on the device | `<amount> CKB -> <address>` per output, and the fee; "Amount" counts change (`../research/A-users.md` §5.2) | Needs a host library in the app (no Ledger signer in CCC), or goes through Neuron (P4) |
| P6. Ledger "sign hash" | All three, and USDI payments | Turns on "Allow sign hash" once; compares the device's `Message Hash:` with the app's | Only the hash | Host library (ILE Labs); U-19's warning |
| P7. OneKey | In principle all: the firmware doesn't look at the lock | Approves on the device | Its own address and the first data chunk: blind | With work: host library and a multisig witness test (ILE Labs or OneKey's SDK team). A group with other witnesses, or witnesses beyond the inputs, can't be signed correctly |
| P8. Air-gapped: an offline computer running the app's command-line or static build with ckb-cli (P2) | All three | Moves the sheet in by QR codes or USB, checks and signs offline, shows the signature as one QR code | The offline app's own screen | Works with P2; QR import and export are ILE Labs' work |

**Can't sign as a member:** JoyID; MetaMask and other EVM wallets; OKX, UniSat, Xverse; Nostr signers ("wrong curve or prefixed message"); Khie as released; and CCC's `SignerMultisigCkbPrivateKey`, which would put the key in the app, "Not allowed by rule 2" (`connectors.md` §8).

**P2, checked in code** (ckb-cli `src/subcommands/util.rs` at `523c33d01a18daec8356e329fc49bda16289cbf2`, read 2026-12-07):
- `sign-message` takes "The message to be signed (32 bytes)" (L156-L165);
- its `sign_message` function signs `secp256k1::Message::from_digest_slice(message.as_bytes())` with the key file or the keystore, recoverable when `--recoverable` is set (L882-L913);
- the "Nervos Message:" magic bytes belong to the separate `sign-data` command (L45, L146).
- So P2 yields a member's signature over any deployment's lock message, from the member's own ckb-cli key *(conclusion)*. It needs no node, which makes it the air-gapped path too.

**By deployment:**
- **Genesis** (the DAO treasury, `../research/A-users.md` §5.2): P3, P4 and P5 work as released and show outputs; P2, P6 and P7 sign blind. No path shows USDI or labels change (`connectors.md` §9).
- **v2** (Fiber, `../research/A-users.md` §3.3): P3 and P4 work as released; P2, P6 and P7 sign blind.
- **2024** (the 2024 lock "includes all 25 spent Spark configs": U-01 row of `../research/stage2/constraints-confirmed.md`, from `../research/A-users.md` §2.2 and §2.5). No wallet signs it with a payment view as released (`connectors.md` §9). D1's answer, in order:
  1. **Test P1 on testnet.** Spark members already sign with UTXO Global's tool **[ASSUMPTION, `../research/A-users.md` §1.1, §6.1]**, so if the extension signs a valid 2024 member signature through CCC, they keep their wallet. Its popup shows raw JSON, so they read the payment on the app's screen.
  2. **Today, with no one else's change:** blind signing of the lock message with the member's own key: P2 (ckb-cli), P6 (Ledger) or P7 (OneKey, with work). The app first shows the full payment and the message, warns that the wallet will show only a hash (U-19), and offers a check of the message in a second, independent tool (6.4).
  3. **A payment view in Neuron or ckb-cli** needs their maintainers to add the 2024 code hash (`connectors.md` §4, §5). That is other teams' work; whether to ask, and whether ILE Labs writes the pull request, is ILE Labs' call (`connectors.md` §10, question 2).
  4. **A group may move its funds to v2** with the same members, by the sweep in 3.12. It costs one last 2024 signing round and new addresses to announce; after that, Neuron and ckb-cli sign over files. Each group chooses *(conclusion)*.
- **In short:** for a 2024 group, the app's screen is the only place the payment is shown. The members' wallets show raw JSON or a hash *(conclusion)*. Sections 5 (U-07, U-19) and 6.4 rate this.

**Phones.** No phone wallet signs as a member as released: Khie "No as released", JoyID "No" (`connectors.md` §8). A member on a phone gets the notice and can read the payment in a phone build of the app **[ASSUMPTION: a phone build exists, section 8]**, but signs at a computer, or with a device attached to one *(conclusion)*.

**Hardware.** For "A browser connector for hardware", "none exists in CCC for Ledger or OneKey" (`connectors.md` §9). The app brings its own transport (USB or WebHID), which is ILE Labs' work, or a Ledger member signs through Neuron (P4). A USDI payment can't be signed on Ledger's transaction path, since the Nervos app refuses type scripts other than DAO's (`connectors.md` §3). And Ledger refuses "multi-input transaction with multisig input" (`connectors.md` §3), which shapes the sweep in 3.12.

**Air-gapped signers (P8).** The sheet carries what a signer needs "offline and from the file alone" (spec §1), so the offline computer needs no node. The sheet goes in by animated QR codes or a USB file, and the 367-byte signature comes back as one QR code (`../research/C-paths.md` §6.2). P3 can't be used offline, since ckb-cli's tx commands read cells from a node *(conclusion)*.

**Several proposals in one session (U-03).** Each proposal needs its own signature: one popup each with P1, one command each with P2 (the app lists them all), one device confirmation each with P6 *(conclusion)*.

### 3.10 (g) The record

- **The watcher** follows every multisig in the group book through the light client or an indexer's `get_transactions` by script (`../research/C-paths.md` §1.7). So the log includes spends made outside the app (U-13).
- **The spend log** gives the transaction hash, block time, each destination, and CKB and token amounts, with change labelled by the spec's rule (spec §9.1). It exports as CSV and JSON with Chinese and English headers (U-18), like the "交易哈希 / Tx Hash" column of Spark's completion tables (`../research/A-users.md` §4.1).
- **Other addresses can join the watch list.** Then the log also shows payments to or from them made outside the multisig *(conclusion)*.
- **Who signed what, and when.** The local folder keeps each sheet with its final signatures, and git history shows who added each signature and when. That separates "started" from "multisig completed", which the DAO records as two events (`../research/A-users.md` §4.2) *(conclusion)*.

### 3.11 Cancelling (U-23)

- **How.** Any member presses "Cancel" on a pending proposal. The app builds a transaction that spends one of its inputs (by default the smallest) back to the same multisig, paying the fee from it. That is an ordinary proposal: its proposer signs first, it travels like any other, and "The cancelling transaction itself needs M signatures" (U-23).
- **Why it works.** Once the cancel commits, "once any input of a proposal is spent, no signature made for it can complete a transaction that commits" (U-23 row of `../research/stage2/constraints-confirmed.md`; CL-2 in `../research/stage2/claims.md`). The app then marks the old proposal "cancelled", with the cancel's hash, and posts it (3.5).
- **If the old proposal was already sent but not committed,** the cancel replaces it in the pool if it pays enough, at least `sum(replaced_txs.fee) + extra_rbf_fee` (CL-3). That is a race the group can lose (CL-3, limits).
- **If the channel holding the old proposal is down,** the cancel travels by any other channel or by file. That was the stage 2 red team's fix wherever one channel could block a cancel (`../research/stage2/redteam.md`, U-23 rows).
- **Against Drift's lesson,** where "pre-signed approvals persisted indefinitely" (U-23): the app lists "your live approvals", every pending proposal holding the member's signature with its age, and prompts the group to cancel those older than its limit. A "reject" note without a cancel voids nothing, and the app says so *(conclusion)*.
- **The limit:** "until the cancel commits, M members could still complete the old proposal" (CL-2, limits).

### 3.12 Member change and sweep (U-14)

1. **The new config.** "Replace a member" takes the leaving key out and the new key in, with M and N as the group sets them. The new address is checked by every member as at creation (3.3). The address changes because "The lock args hash the member list" (U-14).
2. **What must move.** The app lists every live cell under every config in the group book that holds the leaving key. For Spark's committee keys, that is 25 configs, of which "13 still hold live cells (13 cells, 4,537,171.74 CKB)" (`../research/A-users.md` §5.6). It builds one sweep proposal per old config, to that config's new address.
   - One transaction could carry several configs, one lock group each, since signatures are "keyed by lock group" (spec §2.7). But Ledger refuses "multi-input transaction with multisig input" (`connectors.md` §3), so the app keeps one config per transaction when a Ledger member must sign *(conclusion)*.
3. **Signing.** Each sweep needs M signatures under its old config, which the leaving member may give.
4. **After the sweeps commit:**
   - the old configs are marked "retired" in the group book, and the watcher keeps watching their addresses for late deposits, since "the announced addresses go stale" (`../research/A-users.md` §5.6);
   - the group shares the new card and rotates the webhook URL and, if used, the encryption passphrase (6.2);
   - it updates the chat's and the repository's own member lists by hand, the condition stage 2 found for every channel (`../research/stage2/combinations.md`, U-14 rows).

The same wizard replaces a member who no longer signs, and moves a group to another deployment with the same members (3.9).

### 3.13 Sizes: a 1,388 to 2,371-byte payout and a 733,078-byte sheet

- **The DAO payout sheet,** 1,388 to 2,371 bytes (`../research/C-paths.md` §1.1), fits one QR code (2,953 bytes), any chat file, any email and git. As text it would be about 3,162 characters in base64 (2,371 × 4/3, *computed*), over Discord's 2,000 characters, so it goes there as a file. A 367-byte signature record goes anywhere as text or as one QR code.
- **PR #34's sheet,** 733,078 bytes in format C (`../research/C-paths.md` §1.1), fits:
  - Discord's 25 MiB, Telegram's bot limits (50 MB to send, 20 MB to download) and Gmail's 25 MB;
  - git: PR #34's 904,588-byte deploy file was committed to a branch on GitHub (`../research/C-paths.md` §1.1, §2.7).
- **Its air-gapped hop.** "Scan time for PR #34's 367,378-byte animated UR sequence" is **[UNKNOWN]** (`../research/C-paths.md` §6.2), and the 733,078-byte file is twice that. So a USB file is the practical hop *(conclusion)*.
- **Signatures stay small.** Each is 367 bytes, so in git each signer adds a small file instead of a new 733,078-byte copy *(conclusion)*.
- **The transaction** is 81,889 bytes when final (`../research/C-paths.md` §1.1), under the pool's 512,000-byte limit (spec §13.5).
- **Hardware.** The Ledger emulator gave up on PR #34's deploy: "649,900 bytes, 2,826 APDUs" (`../research/C-paths.md` §6.1). Hardware members sign it by hash (P6), or a member signs with ckb-cli (P2, P3) *(conclusion)*.
- **Deploy files.** Sigsheet v0.1 "works on the transactions ckb-cli, CCC apps and Neuron build, not yet on ckb-cli's deploy files" (application, "Who uses it first"). So a deployment like PR #34 is built as an ordinary transaction and made into a sheet, or waits for that support *(conclusion)*.

### 3.14 A 9-of-15 group

- **The config:** N = 15, M = 9, R = 0, inside Sigsheet's limit of 1 to 255 members (spec §2.6). The final lock is 4 + 20 × 15 + 65 × 9 = 889 bytes (spec §6.2's formula, *computed*).
- **The deployment.** The one 9-of-15 group found on chain uses the 2024 deployment ("Both use the 2024 deployment", `../research/A-users.md` §1.4), and "the 2024 and v2 binaries accept every set" of signers (spec §8.2). Its members sign as 2024 members do (3.9): blind, or through P1 once tested. "Their people, tools and time zones are **[UNKNOWN]**" (`../research/A-users.md` §1.4).
- **On genesis,** a 9-of-15 group would lose one signer: a set "fails exactly when the member at position 10 (the 11th) signs and M <= 10" (spec §8.2). The app would tell that member, count 9 of the other 14, and run `test_tx_pool_accept` before sending (spec §10.2).
- **Notices** mention up to 14 members per post.
- **Time zones.** Nine signers who sign in parallel and merge (git, or files in the chat) don't wait for each other, as a chain of signers would *(conclusion)*. The status line ("6 of 9; waiting for …") shows who is left.
- **Exposure.** The webhook URL and any passphrase sit on 15 machines, so a leak is likelier. The webhook only sends (3.2), and the passphrase is rotated on every member change (3.12).
- **Two groups at once.** The 7-of-12 and 9-of-15 groups "share 7 key hashes" (`../research/A-users.md` §1.4), so those seven members see both groups' proposals in one list (3.3).

## 4. Friction

**How steps are counted.** A step is one deliberate action: install, create an account, create or import a key, open, review, run a command, enter a password, paste, attach a file, or confirm on a device. Signing steps per path come from `connectors.md` (§2.1, §3 to §6) and section 3.9. "n" is the number of payment outputs the proposer types; a payout with change has n + 1 outputs. Counts are ILE Labs' design-stage estimates, not measurements *(conclusion)*.

**Signing steps per path (S):**

| Path | Deployments | Steps to sign (S) | What they are |
|---|---|---|---|
| P1. UTXO Global extension | 2024 if the testnet check passes | 2 | press Sign; approve the popup (raw JSON) |
| P2. ckb-cli message signing | All three, blind | 3 (2 if the app runs ckb-cli) | copy the command; run it and type the password; paste the signature |
| P3. ckb-cli tx file | Genesis, v2 | 3 | export the file; run `sign-inputs` with the password; import the file |
| P4. Neuron file | Genesis, v2 | 5 | export; open in Neuron; review and sign with the password; export; import |
| P5. Ledger transaction path | Genesis, at most 4 outputs, no USDI | (n + 1) + 4 | connect and open the Nervos app; press Sign; confirm each output, the fee, and approve |
| P6. Ledger "sign hash" | All three, blind | 4 | connect and open the app; press Sign; compare the hash; approve |

### 4.1 First-time setup

| Who, where | Installs | Accounts | Keys | Other steps | Total |
|---|---|---|---|---|---|
| A member on a desktop, chat channel, wallet already set up | 1: the app (+1 to verify the release's signature) | 0 | 0 new | import and check the card 1; compare the address fingerprint 1; connect the wallet 1 | 4 (5 with the check) |
| The same, git channel | as above, plus git if missing | 0, plus a host account if missing | 0 new | accept the repository invite 1; point the app at the clone 1 | 6 (7) |
| A 2024 member with no wallet that signs it (P2) | +1: ckb-cli | 0 | +1: import the member's key into ckb-cli | | +2 on the above |
| A member with a Ledger | +1: the Nervos app, through Ledger Live | 0 | 0 new | +1: turn on "Allow sign hash" (2024, v2, USDI); +1: allow USB or WebHID access | +3 on the above: 7 (8) |
| A member on a phone | 1: a phone build **[ASSUMPTION, section 8]** | 0 | none: no phone wallet signs as a member (`connectors.md` §8) | import the card 1 | 2, for notices and review only |
| The group's creator, once per group | 0 more | 0 | 0 | create the chat webhook 1; build the card 1; fill the handle map 1; share the card 1; git: create the repository 1, invite members 1 | 4 (6 with git) |
| With encryption on (6.2) | 0 | 0 | +1: keep the group passphrase | | +1 per member |

Each member also exports "my member key" once and sends it to the creator: 2 steps, when a group is created *(design)*.

### 4.2 Steps per proposal

| Role | Desktop | Phone | Hardware wallet |
|---|---|---|---|
| **Proposer** | open the app 1; new payment 1; outputs n; review 1; sign S; share 0 (webhook or git) or 1 (by hand). With n = 1: 6 with P1, 7 with P2 or P3, 9 with P4 | Can't propose: proposing includes signing first (3.4), and no phone wallet signs (`connectors.md` §8) | 10 with P5 (n = 1, 2 outputs on the device); 8 with P6 |
| **Signer** | open the sheet 1 (0 if git already shows it); review 1; sign S; return 0 (webhook or git) or 1 (by hand). So 4 with P1, 5 with P2 or P3, 7 with P4 | Notice and review: tap the notice 1, open the file in the app 1, review 1. Signing moves to a computer: the desktop count again *(conclusion)* | 8 with P5 (2 outputs); 6 with P6 |
| **Finalizer** | 0 more when "send when ready" is on: the member whose signature reaches M sends. 1 (press Send) when off. In a chat with parallel signing, also opening up to M − 1 copies; 0 with git, or when each signer signs the latest copy | 1 (press Send), if the phone build sends | as desktop |

**What the counts say** *(conclusion)*:
- With a CCC wallet that works (P1) and the git channel, a signer's whole round is 4 steps, and nobody forwards anything: the app posts and pulls.
- In a chat-only group, each member opens files by hand (1 step each); the app still posts the notices and the signatures by itself.
- The heavy cases are Neuron (7 steps per signature), the Ledger transaction path (8), and every 2024 member until P1 is tested, who signs blind (P2: 5, P6: 6).
- A phone gets the notice and shows the payment, but every signature still needs a computer.

## 5. Constraint check

Ratings: **met**, **met with conditions**, or **not met**. "Stage 2" names the rating `../research/stage2/combinations.md` gave the same part (files 6.1, chat 2.5, code host 2.7), reused where D1 doesn't change it.

| ID | Label | D1 | Reason | Evidence |
|---|---|---|---|---|
| U-01 | MUST | met with conditions | The app reads and builds all three deployments and both args lengths. Each member still needs a signer for the group's deployment: genesis and v2 sign as released (P3, P4, P5); 2024 signs only blind (P2, P6) or through P1 once tested; 28-byte args are untested in P3 and P4, and P2 signs whatever message the app computes | spec §6.1; `../research/C-paths.md` §1.7; `connectors.md` §8; 3.9 |
| U-02 | MUST | met | Configs up to 255 members; the genesis rule and `test_tx_pool_accept` for N > 10 are built in; channels have no member cap. Stage 2: K01 meets | spec §2.6, §8.2, §10.2; 3.14 |
| U-03 | MUST | met with conditions | One list of every config holding the member's key, from cards and sheets; one signature per proposal in one session. A config the member was never given can't be found on chain. Stage 2: with conditions | 3.3, 3.9; `../research/C-paths.md` §1.2 |
| U-04 | MUST | met | All N key hashes, M and R come from the config bytes, checked by hash against the lock args; unlabelled members are shown, never hidden. Stage 2: 6.1 meets | spec §2.6 (check 23); 3.1, 3.3 |
| U-05 | MUST | met with conditions | Every member's local copy, plus channel history; neither the sheet nor a CKB transaction expires. Conditions: members keep the app's folder, and WeCom carries notices only (its files expire after 3 days). Stage 2: with conditions | 3.6; `../research/C-paths.md` §2.5 |
| U-06 | MUST | met with conditions | Members' apps post every event to the group's own chat webhook, naming who hasn't signed; the chat app pushes to phones. Conditions: the group has a chat with a webhook, members turn its notifications on, and repeat reminders go out only when some member's app is open. A git-only or email-only group doesn't meet it. Stage 2's K01b needed a bot on a host; D1 needs none | 3.5; `../research/C-paths.md` §2.5 part 6; webhook.mdx L242 |
| U-07 | MUST | met with conditions | The app shows every output's address, CKB and token amount, and labels change, from the checked file, on all three deployments. Conditions: its token table holds USDI's script and decimals **[UNKNOWN]**; and the member reads the app's screen, since no wallet shows USDI or labelled change, and 2024 wallets show raw JSON or a hash. Stage 2: 6.1 meets | spec §9.1; `connectors.md` §9; 3.9, 6.1 |
| U-08 | MUST | met | The proposer signs first; no app offers a sheet without a verified member signature; one canonical byte string per content. Stage 2: with conditions (an initiator signature), now a rule | 3.4; spec §3, §7, §13.2 |
| U-09 | SHOULD | met with conditions | Fingerprints to compare across channels; status posts per signature; git refuses rewritten history; a second channel or one's own copies show a dropped item. Stage 2: with conditions | 3.2, 3.4, 3.5 |
| U-10 | MUST | met | No coordinating service: every app holds its copies, any channel can be replaced by files, and any member sends through the light client or an RPC. Stage 2: 6.1 meets | 3.6, 3.8 |
| U-11 | SHOULD | met | Any member proposes (signing first); any holder of M signatures finalizes, or the app sends when ready | 3.4, 3.8; spec §8.3 |
| U-12 | SHOULD | met | Fee and capacity come from the multisig's cells; signing is off chain, so a member needs 0 CKB | 3.4 |
| U-13 | MUST | met with conditions | The watcher follows every config in the group book, including spends made outside the app, and can add other addresses; exports CSV and JSON. Condition: the group's configs are in the book. Stage 2: with conditions | 3.10; `../research/C-paths.md` §1.7 |
| U-14 | SHOULD | met with conditions | The wizard builds the new config and one sweep per funded old config. Conditions: old configs are in the book; one config per transaction for Ledger members; chat and repository member lists change by hand | 3.12 |
| U-15 | SHOULD | met with conditions | With the group's encryption on, chat, git and mail carry only ciphertext, and notices carry no amounts. Without it, the platform, the git host and the mail providers read pending payments, the attack the red team called fatal for K01 and K01b | 6.2; `../research/stage2/redteam.md` |
| U-16 | NICE | met with conditions | There is no coordinator, but the chat platform, the git host and the CKB peers see members' IP addresses unless members connect through a proxy or Tor, which the app supports | `../research/C-paths.md` §2.0 part 5, §2.5 part 5 |
| U-17 | SHOULD | met with conditions | Deployers get the command-line build, files and the git channel, and ckb-cli signs with P2 or P3. Committee members sign in a browser through the static build, with no native app installed. Conditions: the build is downloaded first, since no hosted page is allowed (ILE Labs' design rules), and a wallet extension may need the 127.0.0.1 route (section 8) | 3.9; section 8 |
| U-18 | SHOULD | met | Interface, notices and exports in Chinese and English | 3.5, 3.10 |
| U-19 | SHOULD | met | The app warns before Ledger signs blind (2024, v2, USDI), that genesis "Amount" counts change, and before every other blind path (P2, P7) | 3.9; `../research/A-users.md` §5.2; `connectors.md` §3 |
| U-20 | NICE | met | The proposer's note (vote link, milestone) travels beside the sheet and is shown apart, marked unchecked. Sigsheet has no field for it, which corrects stage 2's condition "The Sigsheet format carries a reference field" (`../research/stage2/matrix.md`, path 6.1) | 3.1; spec §2, §9.1 |
| U-21 | NICE | met | The chat app delivers the notices to phones, with no desktop session. Same condition as U-06. Stage 2: 2.5 meets | 3.5 |
| U-22 | MUST | met with conditions | The plain sheet is the only unit that travels, so Neuron, ckb-cli and CCC users co-sign one file. Conditions: 2024 members sign through P1, P2 or P6; Neuron signers get no sheet with witnesses beyond the inputs. Stage 2: with conditions | 3.1, 3.9; application §4.4 |
| U-23 | MUST | met | Cancel is built in: a spend of one input, which any channel or a file carries; replace-by-fee when already sent; a list of live approvals. The remaining race and the M signatures are the chain's rules, not the design's | 3.11; `../research/stage2/claims.md` CL-2, CL-3 |

**Gate: passes.** No MUST is not met. Met outright: U-02, U-04, U-08, U-10, U-23. With conditions: U-01, U-03, U-05, U-06, U-07, U-13, U-22. U-10 and U-23 hold when any one channel fails: the local copies and files remain (3.6, 3.11).

**Points, as in stage 2** (2 per SHOULD met, 1 per NICE met, half for "with conditions", out of 19): U-09 1, U-11 2, U-12 2, U-14 1, U-15 1, U-17 1, U-18 2, U-19 2, U-16 0.5, U-20 1, U-21 1: **14.5 of 19**. Stage 2 gave N3 15.5, N1 15 and K01b 14.5 (`../research/stage2/combinations.md`).

**What moved since stage 2** *(conclusion)*:
- U-15 rises from not met (K01, K01b) to met with conditions, through encryption.
- U-17 falls from met to met with conditions, because a hosted page is no longer allowed.
- U-06 no longer needs a bot on a host: the members' apps post.
- U-01 and U-07 now carry the wallet facts from `connectors.md`: 2024 members sign blind or through an untested extension, and only the app shows the full payment.

## 6. Security

### 6.1 Sigsheet's three gaps

**(a) A swapped proposal.**
- **What closes it.** The proposer signs first, and every app refuses to offer a sheet for signing unless a member's signature verifies (3.4). The format already ensures that "Signatures are checked against the file's own message; files for different transactions don't merge", and that "The filed signer must be a member, checked before recovery" (spec §13.2). So a sheet changed in transit loses the proposer's signature, and a stranger's sheet is never offered *(conclusion)*. The proposer's signature also records who proposed, which a display name in a chat doesn't.
- **What stays open:**
  - **An old proposal, replayed.** A proposal its proposer abandoned stays signable until one of its inputs is spent (3.6). The app shows each proposal's age and the date it first saw it; the group cancels on chain what it won't pay (3.11) *(conclusion)*.
  - **A proposer who equivocates,** sending different proposals to different members. Each is properly signed. The app warns when two pending proposals spend the same input (3.4), and every app posts each proposal's fingerprint to the one shared chat, so members see two fingerprints where they expect one *(conclusion)*.

**(b) Bad channels that drop, delay or read.**
- **Drops and delays become visible.** Every app posts each event to the group's chat (3.5), so the status line names whose signature is missing. A member can re-share the sheet over another channel or by file, and any copy merges with any other (spec §8.1). Git history keeps each signature's commit, and the app refuses a rewritten history (3.2). And "Without a second channel, a member can't tell a withheld signature from a slow signer" (`../research/C-paths.md` §2.0 part 4), so D1 lets a group use two *(conclusion)*.
- **Reading** is blocked by the group's encryption (6.2) and by notices that carry no amounts (3.5). Without encryption, the chat platform, the git host and the mail providers read every pending payment: U-15 is then not met.
- **Tampering** fails. A changed transaction changes the unsigned id and drops the signatures (`drop.mismatch`), and "A swapped multisig config" fails `multisig-configs.hash` (spec §13.2).

**(c) The signing screen.**
- **What it shows.** It uses only "what it derives from the checked file" (spec §9.1): each output's address, CKB amount and token amount (sUDT and xUDT as u128, spec §9.1), and each output's data hash for code deployments. Change is labelled only when an output's lock equals an input's lock "with no type and no data" (spec §13.2). Warnings, such as a type script leaving or a since the lock will reject, come from spec §9.1. It also shows the multisig's balance before and after, and the proposer's note marked unchecked (3.1).
- **USDI.** The app's table of known tokens adds the symbol and decimals. Which script identifies USDI was not found **[UNKNOWN]**; an unknown token shows its type script hash and its raw amount.
- **Blind paths** (P2, P6, P7). The app shows the 32-byte message next to the payment, for the member to compare with the device or the second tool (6.4).
- **Why it matters.** "Our app's own screen is therefore the only place the payment, USDI and change can be shown" (`connectors.md` §9). That makes the app's integrity the centre of D1's security (6.4) *(conclusion)*.

### 6.2 Optional encryption

- **How.** The group turns it on when creating the group card. A passphrase the group shares among members gives a key through a memory-hard key derivation, and an authenticated cipher encrypts every sheet, signature record and note the app posts or pushes **[ASSUMPTION: Argon2id and XChaCha20-Poly1305, or equivalent from an audited library]**. Files exchanged by hand can stay plain, at the member's choice.
- **What it protects.** The contents of pending payments, from the chat platform, the git host, the mail providers and anyone who copies a webhook URL. That is U-15.
- **What it doesn't:**
  - who posts, when, and how often, or the size of each file;
  - the transaction, once it is on chain;
  - any member, or anyone holding a member's copy of the passphrase, who can read everything.
- **The passphrase is not a signing key:** it can't move funds or sign. It is rotated on every member change (3.12). Whether "the app holds no keys" also covers this channel key is open (section 9) **[ASSUMPTION: the rule is about keys that sign for the funds]**.

### 6.3 The four incidents, replayed on D1

| Incident | What happened (source) | On D1 | What still gets through *(conclusion)* |
|---|---|---|---|
| Bybit, 2025-02-21, about $1.5 billion | JavaScript "hosted on the AWS S3 bucket serving Safe{Wallet}'s web interface" was "injected with malicious code manipulating transactions", with "an activation condition", and "Two minutes following the malicious transaction, the attackers removed the malicious code" (`../research/B-other-chains.md` §1.1; `../research/A-users.md` §5.1) | No hosted page exists to modify. Each member runs a build already on their disk, checked against ILE Labs' release signature, and the app loads no code at run time. The screen comes from the file, not from a server's account of it | The attack moves to ILE Labs' release process or the members' machines (6.4) |
| WazirX, 2024-07-18, about $230 to $235 million | "the hardware device involved in signing does not display the token or the destination address", so signers "relied on the transfer details displayed on the Liminal website" (`../research/A-users.md` §5.1) | The app computes the message it hands to the wallet from the same checked file it displays, so the screen can't drift from the signed bytes unless the app itself is malicious | **For 2024 groups the shape is WazirX's:** wallets show a hash or raw JSON, so members rely on one interface. The defence is a second, independent tool computing the same message (6.4) |
| Radiant, 2024-10-16, about $50 million | "the front-end of Safe{Wallet} … displayed legitimate transaction data while malicious transactions were signed and executed in the background"; "resubmitting Safe transactions due to failures is a common and expected occurrence" (`../research/A-users.md` §5.1) | D1 can't stop M compromised machines; stage 2 accepted this for every combination (`../research/stage2/redteam.md`). Where the app itself is sound, D1 adds a rule: every request to sign is a proposal with its own fingerprint, posted to the chat. So a "please sign again" that carries a different transaction, from a proposer or a channel, shows as a second proposal *(design)* | M compromised machines still win, unless members compare the message on a second device or a hardware screen (P5 on genesis) |
| Drift, 2026-04-01, about $285.3 million | "pre-signed approvals persisted indefinitely"; two of five signers were induced "to pre-sign malicious governance transactions through phishing or misleading signing requests" (`../research/B-other-chains.md` §3) | A CKB signature also lasts until an input is spent (3.6), so the same exposure exists. D1 counters with the list of each member's live approvals, cancel by spending an input (3.11), and the arrival rule, which refuses a request from a non-member (3.4) | A phished member who signs a member's harmful proposal. M such signatures, held, can be sent at any time until the group cancels |

### 6.4 What a malicious channel, member, helper or app update could do

| Who | Could | Couldn't | D1's answer |
|---|---|---|---|
| **A channel**: chat platform, git host, mail provider, or an attacker on the network | Drop, delay, or replay an item; show different members different things; read everything if unencrypted; post under false names through a leaked webhook | Forge a signature; change a sheet without dropping its signatures; send without M signatures (spec §13.2) | 6.1 (b): status posts, a second channel, fingerprints, refusing rewritten git history, encryption |
| **A member** | Spam proposals (each carries the member's own signature, so each is attributable); propose a harmful payment (it needs M − 1 others); withhold a signature; leak the webhook URL or the passphrase; delete the webhook or its posts; propose different things to different members; send a ready sheet when the group wanted to wait | Sign for another member; change a payment others signed | The screen (6.1 (c)); the double-spend warning (3.4); sweep away from a silent member (3.12); rotation on member change; "send when ready" can't stop a member who holds M signatures, so a group that must time its send keeps the last signatures until then *(conclusion)* |
| **A helper** | D1 has none. A group that adds one is D3 (`D3-helper.md`) | | |
| **An app update**: a bad release, or an attacker in ILE Labs' build or signing keys | **The worst case:** one release can show one payment and pass a different message to every member's wallet at once, Bybit at the scale of every group. A blind wallet (2024: P2, P6, P7) can't catch it | Sign anything by itself, since the app holds no keys, or reach members who haven't installed the release | No auto-update, so members choose when to update (section 2). Releases are signed, and reproducible **[ASSUMPTION: achievable for the desktop and command-line builds]**. A group pins one version and updates one member at a time after a delay. Two independent implementations, the desktop app (TypeScript) and the command-line tool (Rust), compute the message from the same file, and a member can compare. Ledger shows outputs on genesis (P5). Dependencies (CCC, the light client) are pinned and reviewed |
| **The member's own wallet or device** | Show one thing and sign another | Anything without the member's approval | Outside D1. Members compare the message where the wallet shows one (P6) |
| **CKB peers or an RPC node** | Lie that an input is spent or unspent; withhold a sent transaction | Change what the sheet shows: a signer checks "offline and from the file alone" (spec §1), and "Each previous transaction must hash to its input's out point" (spec §13.2) | Send through more than one route; the watcher confirms commits (3.10) |

## 7. Running costs

| Who | What it costs | Source |
|---|---|---|
| **ILE Labs** | **$0 to run: no server, relay, bot or push service.** Publishing the source and the signed releases uses ILE Labs' existing code host, as the Sigsheet repository does today. People's time to maintain the app is a cost, but not of running anything | Section 2; application ("Two libraries implement the whole standard") |
| ILE Labs, optional publishing costs | Apple's "$99 annual membership" to sign and notarize macOS builds and to publish a phone build on iOS; a Windows code-signing certificate, price **[UNKNOWN]**. Without them, members accept the system's warning once at install (+1 setup step) | developer.apple.com/programs (read 2026-12-07) |
| **A group** | **$0 new.** The chat, mailing list and git host it already uses; a webhook costs nothing on Discord or WeCom **[ASSUMPTION: the group's current plans suffice]**. Transaction fees come from the multisig: at the default minimum of "1,000 shannons per KB" (`../research/C-paths.md` §1.3), a 1,000-byte payout pays about 0.00001 CKB, and PR #34's 81,889-byte transaction about 0.00082 CKB *(computed)* | `../research/C-paths.md` §1.3; 3.13 |
| A member | Their time (section 4). Optionally their own CKB node, or a paid RPC, which the light client makes unnecessary | Section 2 |

*(conclusion)* D1 adds no running cost for groups or for ILE Labs. Its cost is the members' steps, and the work of building and maintaining the app (section 8).

## 8. What gets built

**ILE Labs builds:**

| Part | What it does | Built on |
|---|---|---|
| The Sigsheet libraries, TypeScript and Rust | Read, check, show, sign, merge, finalize, create, send | The application's milestones 1 to 4 ("TypeScript reference implementation on CCC", "Rust library"); the spec's vectors |
| The desktop app | Everything in section 3, with the signing screen | The TypeScript library and CCC. Desktop shell **[ASSUMPTION: Tauri or Electron; open]** |
| The static build | The same screens, as a folder of files a member opens from disk or serves on 127.0.0.1 with the command-line tool | The desktop app's code. Whether wallet extensions run on a page opened from disk is **[UNKNOWN]**: browsers usually need the member to allow it **[ASSUMPTION]**, so the 127.0.0.1 route is the fallback |
| The command-line tool | Create, check, show, sign through ckb-cli (P2, P3), merge, finalize, send; the git channel; QR codes for air-gapped use (P8); comparing the message with the desktop app's (6.4) | The Rust library; it grows from the application's "Sigsheet tool" (milestone 5) |
| The group card | Its format and the checks in 3.1 | The spec's `multisig_configs` (spec §2.6) |
| The connectors | P1 through CCC's signers; P2 and P3 through ckb-cli; P4 through Neuron's offline file; P5 and P6 through a new Ledger host library; P7 through a OneKey host library, with work; QR codes | CCC; ckb-cli and Neuron as released; the Nervos Ledger app's protocol (LedgerHQ/app-nervos at `8c50034`, `connectors.md` §3); `bc-ur` (`../research/C-paths.md` §6.2) |
| The channels | Webhook posts (Discord, the WeCom robot; others **[UNKNOWN]**: not checked), Telegram send-only, the git channel through the member's own git, the share menu, the clipboard, files | Platform APIs; the member's git |
| The watcher and spend log | Section 3.10 | The CKB light client (wasm) or an RPC with an indexer (`../research/C-paths.md` §1.7) |
| The wizards | Cancel (3.11); member change, sweep and moving to another deployment (3.12) | The builder |
| Encryption, optional | Section 6.2 | An audited library **[ASSUMPTION]** |
| Releases | Signed builds, reproducible where the shell allows **[ASSUMPTION]**, no auto-update, guidance for pinning and staged updates | ILE Labs' code host |
| A phone build, optional | Notices and review only (3.9) | The static build **[ASSUMPTION]** |

**Reused as it is:** the Sigsheet spec, vectors and generator; CCC (`@ckb-ccc/core` and its signers); the CKB light client and RPC; `bc-ur`; ckb-cli and Neuron as released; the members' own wallets, git, chat and mail.

**Depends on others:**
- UTXO Global's extension and its behaviour on each deployment (P1).
- **Payment views for 2024** need Neuron's and ckb-cli's maintainers to add the 2024 code hash (`connectors.md` §4, §5); Neuron's signers also need its fix for witnesses beyond the inputs (application §4.4).
- The Ledger Nervos app's limits (4 outputs, no USDI, no other inputs: `connectors.md` §3) are Ledger's and that app's maintainers'; OneKey's host library is OneKey's SDK team's.
- Chat platforms' webhook APIs, git hosts and mail providers keep working as documented.
- CKB peers and RPC operators.
- USDI's issuer for the token's script and decimals.
- The Sigsheet milestones in the application, on which every part above rests.

## 9. Open questions

1. **[UNKNOWN]** Does UTXO Global's extension, called through CCC, produce a valid member signature on genesis, 2024, v2 and 28-byte args? A testnet check per deployment settles it (`connectors.md` §10). It decides whether 2024 members sign in a wallet they know.
2. Is blind signing (P2, P6, P7), with the message compared in a second tool, acceptable to the groups as the way 2024 members sign until a wallet shows the payment? (`connectors.md` §10)
3. Whether to ask Neuron's and ckb-cli's maintainers to add the 2024 code hash, or to offer the change: ILE Labs' call (`connectors.md` §10).
4. Should the app suggest that 2024 groups move to v2 (3.9, 3.12)? It costs one signing round and new announced addresses.
5. **[UNKNOWN]** Will committee signers install a desktop app, ckb-cli or a static build (`../research/A-users.md` §6.1)? And is a phone build worth making when no phone wallet can sign (`connectors.md` §8)?
6. May ILE Labs host a static copy of the app? D1 doesn't need one.
7. **[ASSUMPTION]** "The app holds no keys" means keys that sign for the funds, so the group passphrase (6.2) and the member's git credentials, held by the member's own git, are allowed.
8. **[UNKNOWN]** USDI's type script and decimals, for the signing screen (6.1).
9. **[UNKNOWN]** Whether git hosts notify members of a plain push (3.2). If they do, git-only groups would meet U-06.
10. **[UNKNOWN]** Whether the light client offers `test_tx_pool_accept`, for genesis groups with N > 10 (section 2).
11. **[UNKNOWN]** Whether wallet extensions run on a page opened from disk (section 8).
12. **[UNKNOWN]** The compressed size of PR #34's sheet (not in the Sigsheet working tree, checked 2026-12-07), and the scan time of a 733,078-byte animated QR sequence (`../research/C-paths.md` §6.2).
13. Deploy files: Sigsheet v0.1 doesn't cover ckb-cli's deploy files (application). Contract upgrades like PR #34 wait for that support, or are built as ordinary transactions (3.13).
14. Publishing costs: does ILE Labs pay for platform code signing (Apple's $99 a year; Windows **[UNKNOWN]**), or ship builds carrying only its own signature (section 7)?
15. ILE Labs proposed two gates on 2026-12-07, "to be stated as new gates" once their wording is confirmed: G13, "proposals and signatures reach every member without anyone forwarding them by hand", and G14, "proposals and signatures travel only over open networks that no single company controls". In D1 the git channel meets G13. Chat groups meet it for notices, but members open each signature by hand (one step, section 4). A chat platform is one company, so G14 would rule it out as a group's only channel. How G13 and G14 apply to D1, given that ILE Labs' design rules allow chat, email and git "as channels the group chooses", is for ILE Labs to settle.
