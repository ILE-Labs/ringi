# B: how other chains move a multisig proposal and its signatures

Part B of ILE Labs' wallet transport research, stage 1, 2026-12-05 and 06. The evidence standard is in [METHOD.md](METHOD.md). Read-only: no posts, sign-ups or contact. Pages were fetched with curl (`-A "research-check/1.0"`) or `gh api` and read through extraction scripts; GitHub links are pinned to a commit where the file came from a repository. Docs pages carry the date they were read (all 2026-12-05 unless stated).

**Scope.** Only the coordination layer: how the proposal and the signatures travel, who runs it, what it costs, trust, privacy, availability, what "done" means, failures and adoption. Signature schemes appear only where they change how many messages travel. The file formats of other chains (PSBT, PSBT v2, PSET, PSKT, PCZT, Cosmos, Cardano, Solana, Safe and Polkadot) are already summarised in the Sigsheet background notes ([`background.md` at commit `e4896d3`](https://github.com/ILE-Labs/Sigsheet/blob/e4896d399799786b8bf10dc9254c9b515aa48d18/background.md), sections 13 and 14) and are not repeated here.

**The functions** ([METHOD.md](METHOD.md)). Where a product combines mechanisms, each part is tagged with the function it serves:
- **(a)** knowing who's in the group;
- **(b)** getting the proposal to every member;
- **(c)** telling a member that something is waiting;
- **(d)** holding the proposal and signatures while members are offline;
- **(e)** getting each signature back to the group;
- **(f)** finalizing and sending the transaction;
- **(g)** keeping the record afterwards.

**Labels.** **[ASSUMPTION]** and **[UNKNOWN]** as in [METHOD.md](METHOD.md). "Conclusion:" marks a statement of ours, as opposed to what a source says. No ranking or recommendation.

## 1. Ethereum and EVM chains

### 1.1 Safe{Wallet} and the Safe Transaction Service

**How it travels.**
- The Safe contract holds the owners and the threshold. Owners sign an EIP-712 hash of the transaction fields plus the Safe's `nonce`, and executing increments the nonce ([Safe.sol v1.4.1 L52-L57, L170, L427](https://github.com/safe-global/safe-smart-account/blob/bf943f80fec5ac647159d26161446ac5d716a294/contracts/Safe.sol#L52-L57)).
- The signatures travel through a hosted service: "Transactions can also be sent to the service to allow offchain collecting of signatures or informing the owners about a transaction that is pending to be sent to the blockchain" ([service README](https://github.com/safe-global/safe-transaction-service/blob/8e6e057b5128b6992100d29907643d7af7169bfc/README.md)). Safe's CLI "has a `tx-service` mode to gather offchain signatures" (same README).
- **Who may post.** The service recomputes the transaction hash, accepts proposals only from owners or their delegates ("Sender=… is not an owner or delegate"), and checks each signature against the current owners ([serializers.py L241-L278, L137-L145](https://github.com/safe-global/safe-transaction-service/blob/8e6e057b5128b6992100d29907643d7af7169bfc/safe_transaction_service/history/serializers.py#L241-L278)).
- **Rival proposals.** Several proposals may share one nonce while pending ("We allow duplicated if existing tx is not executed"). One is refused only after a transaction at that nonce has executed (same file, L248-L265).
- **Executing.** `execTransaction` has no sender check, so any account holding enough signatures can execute it. It carries optional refund fields (`baseGas`, `gasPrice`, `gasToken`, `refundReceiver`) ([L140-L150](https://github.com/safe-global/safe-smart-account/blob/bf943f80fec5ac647159d26161446ac5d716a294/contracts/Safe.sol#L140-L150)). Signatures must be ordered by owner address (`currentOwner > lastOwner`, [L331](https://github.com/safe-global/safe-smart-account/blob/bf943f80fec5ac647159d26161446ac5d716a294/contracts/Safe.sol#L331)).

**Who runs it, and what it costs.**
- Safe hosts the service at `api.safe.global`. On 24 February 2026, Safe introduced "authenticated API access and usage-based plans", and "Unauthenticated access remains freely available for low-volume usage within shared limits" ([Safe blog, read 2026-12-05](https://safe.global/blog/introducing-authenticated-api-access-and-usage-based-plans)).
- The plans, as listed on [safe.global/api](https://safe.global/api) (read 2026-12-05):

  | Plan | Price | Monthly calls | Throughput |
  |---|---|---|---|
  | Unauthenticated | free | "Limited monthly usage" | "Up to 2 requests per second" |
  | Builder | free | 50K API calls | 5 requests per second |
  | Growth | €199 / month | 1M API calls | 15 requests per second |
  | Scale | "From €499 / month" | 3M API calls | |

  The per-second figures for Builder and Growth come from the blog.
- **Running it yourself.** The service is open source. The README's "recommended configuration for running a production Transaction service" uses an Ethereum node plus a tracing node. Its alternative is event indexing with the Safe L2 contract, "so a tracing node is not required". The process list in the README names web, Celery worker, Celery beat and Flower processes, and RabbitMQ events ([README](https://github.com/safe-global/safe-transaction-service/blob/8e6e057b5128b6992100d29907643d7af7169bfc/README.md)).
- **Gas.** Signing off chain costs nothing on chain. The executing account sends one transaction and pays its gas, unless the Safe refunds it through the fields above. Conclusion, from the contract.

**Trust.**
- The service can't forge an owner's signature (it checks them), and the contract checks them again at execution.
- What owners are *shown* comes from the app and the service.
- **Bybit, 21 February 2025.** JavaScript "hosted on the AWS S3 bucket serving Safe{Wallet}'s web interface" was "injected with malicious code manipulating transactions", with "an activation condition, set to execute the transaction manipulation only on a specific Bybit's cold wallet". "Two minutes following the malicious transaction, the attackers removed the malicious code" ([Sygnia, 16 March 2025](https://www.sygnia.co/blog/sygnia-investigation-bybit-hack/)).
  - Safe's statement: the attack "was achieved through a compromised Safe{Wallet} developer machine resulting in the proposal of a disguised malicious transaction" (quoted by [BleepingComputer, 2025-02-26](https://www.bleepingcomputer.com/news/security/lazarus-hacked-bybit-via-breached-safe-wallet-developer-machine/)).
  - The FBI put the theft at "approximately $1.5 billion" ([IC3 I-022625-PSA](https://www.ic3.gov/PSA/2025/PSA250226)).

**Privacy (measured).**
- **The query.** Lido publishes its LEGO Committee Safe, `0x12a43b049A7D330cB8aEAB5113032D18AE9a9030` ([lidofinance/docs](https://github.com/lidofinance/docs/blob/dcd7db4f922322dac23fd949d00ed82c0f787fbd/docs/multisigs/committees.md)). I queried it with no API key:
  `curl -A "research-check/1.0" "https://api.safe.global/tx-service/eth/api/v2/safes/0x12a43b049A7D330cB8aEAB5113032D18AE9a9030/multisig-transactions/?executed=false&limit=3"`
- **The result.** 212 transactions in all, 19 of them not executed. Each confirmation lists `owner`, `signature`, `signatureType` and `submissionDate`.
- **A rival left behind.** An unexecuted proposal at nonce 191 still shows 3 of 4 confirmations, although another transaction executed at nonce 191 on 2026-09-07.
- **Conclusion:** on the hosted service, pending proposals, who has signed and when are readable by anyone.

**Availability.**
- One hosted service per chain; the API path names the chain (`/tx-service/eth/`).
- **Outage history (2026-12-06, from the status page's RSS feed, [history.rss](https://status.safe.global/history.rss); its JSON feeds returned 403):**
  - The feed lists 7 incidents between 31 July and 30 November 2026: five on single networks (Base twice, BSC, Arbitrum, Stable) and two Safe Wallet disruptions, one of them with Safe Mobile. Each was resolved the same day.
  - Five entries give both an "Investigating" and a "Resolved" time. For those, the span was 6 min to 3 h 51 min (conclusion, from the update times).
  - Incidents before 31 July aren't in the feed: **[UNKNOWN]**.
- After Bybit, Safe "restored Safe{Wallet} on the Ethereum mainnet with a phased rollout that temporarily removed the native Ledger integration" ([BleepingComputer](https://www.bleepingcomputer.com/news/security/lazarus-hacked-bybit-via-breached-safe-wallet-developer-machine/)).

**What "done" means.**
- Executed on chain. The service indexes executions from events or traces (README).
- Gathering the threshold of signatures is not "done": anyone must still send `execTransaction`.
- **Time to done (measured).** For the same 4-of-8 Safe (Safe v1.3.0), from `submissionDate` to `executionDate` over its last 100 executed transactions (executed 2023-02-10 to 2026-11-05): median 118.6 h, p25 65.9 h, p75 233.8 h, p90 398.1 h, minimum 0.43 h, maximum 2,374.9 h.
  - Commands: `...multisig-transactions/?executed=true&limit=100` and `.../api/v1/safes/<address>/`, summarised by script.
  - This is one Safe, not a sample of Safes.

**Adoption.** Safe's homepage: "$1T+ TRANSACTION VOLUME | $60B+ ASSETS | 60M+ ACCOUNTS" ([safe.global](https://safe.global/), read 2026-12-05). These are vendor figures. The page doesn't say how many of these accounts have more than one owner **[UNKNOWN]**.

### 1.2 On-chain approval: `approveHash`

- **How it works.**
  - An owner calls `approveHash(hash)`, which records `approvedHashes[msg.sender][hash] = 1`. The source says: "IMPORTANT: The approved hash stays approved forever. There's no revocation mechanism" ([Safe.sol L336-L345](https://github.com/safe-global/safe-smart-account/blob/bf943f80fec5ac647159d26161446ac5d716a294/contracts/Safe.sol#L336-L345)).
  - At execution, a `v == 1` entry counts if the owner pre-approved the hash or is the sender. "Hashes are automatically approved by the sender of the message or when they have been pre-approved via a separate transaction" ([L316-L321](https://github.com/safe-global/safe-smart-account/blob/bf943f80fec5ac647159d26161446ac5d716a294/contracts/Safe.sol#L316-L321)). So the owner who executes needs no separate signature.
- **What still travels off chain (conclusion, from the code).** Only the 32-byte hash is stored on chain. The executor still needs the full transaction fields to rebuild the same hash, so the proposal itself must still travel some other way.
- **Cost and visibility (conclusion).** One chain transaction, with its gas, per approving owner. Each approval is public and permanent.
- **Cancelling (conclusion).** An approval can't be withdrawn. The only way to cancel is to use up the nonce with another transaction.
- **The older all-on-chain pattern.** In Gnosis's original MultiSigWallet (repository archived), `submitTransaction` stores the whole transaction on chain, and each owner sends `confirmTransaction`. The confirmation that reaches the threshold executes it at once ([MultiSigWallet.sol L184-L240](https://github.com/gnosis/MultiSigWallet/blob/90639984c960d281bed3e0a5d56dd4adcb9407c4/contracts/MultiSigWallet.sol#L184-L240)).

### 1.3 EIP-712 signatures made off chain

- **Free and channel-agnostic.** A Safe signature is an EIP-712 signature over the `SafeTx` type ([Safe.sol L57](https://github.com/safe-global/safe-smart-account/blob/bf943f80fec5ac647159d26161446ac5d716a294/contracts/Safe.sol#L57)). It costs nothing to make and can travel by any channel: the service, a file, or a chat.
- **What a device shows.** A signer's device that can't decode the fields shows a hash.
- **The tooling that followed Bybit.** It recomputes the hashes away from the interface. One such tool states its own dependence on the hosted service:
  - "This Bash script relies on the Safe transaction service API, which requires transactions to be proposed and logged in the service before they can be retrieved."
  - Its trust assumptions include "You trust the Safe transaction service API", which can be removed "by enabling `--interactive` mode and verifying the calldata independently" ([safe-tx-hashes-util README L697-L707](https://github.com/pcaversaccio/safe-tx-hashes-util/blob/bc6f2dbc8d4fefa28fde1e16879d77326c2356e8/README.md#L697-L707)).

### 1.4 Safe as a mixture: which part serves which function

| Function | Part that serves it (source above) |
|---|---|
| (a) who's in the group | owners and threshold in the Safe contract, read by the service and the app |
| (b) proposal to every member | owner or delegate posts it to the hosted service, and members open the web app (served from Safe's hosting) or the CLI |
| (c) telling a member | the app's queue; RabbitMQ events (README); webhooks on paid plans ([safe.global/api](https://safe.global/api)) |
| (d) holding while offline | the hosted service's database |
| (e) signatures back | EIP-712 signature posted to the service, *or* `approveHash` on chain, *or* the executor's own sender approval |
| (f) finalize and send | any account calls `execTransaction`, with signatures sorted by owner |
| (g) record | the chain, plus the service's indexed history (which keeps unexecuted rivals) |

**Failures caused by the combination:**
1. **The interface (part of b) decided what owners signed.**
   - Signatures (e) are hashes that the owners' devices couldn't decode. A modified interface therefore got valid signatures for a different transaction, and the service accepted them because they were valid (Bybit, above).
   - WazirX (July 2024, about $230 million): "there was a mismatch between the information displayed on Liminal's interface and what was actually signed" (WazirX statement quoted by [TechCrunch, 2024-07-18](https://techcrunch.com/2024/07/18/indias-wazirx-confirms-security-breach-after-230-million-suspicious-transfer/)). Liminal said "a wallet created outside its ecosystem had been compromised" (same article).
   - Radiant (October 2024): "the front-end of Safe{Wallet} … displayed legitimate transaction data while malicious transactions were signed and executed in the background" (Radiant's post-mortem as quoted by [Sygnia](https://www.sygnia.co/blog/sygnia-investigation-bybit-hack/)).
2. **The independent check reads from the same service** it is meant to check, unless run in interactive mode (1.3).
3. **On-chain approval separates the hash from its contents.** `approveHash` puts only the hash on chain (1.2), so the contents still travel off chain. Conclusion, from the code.

## 2. Bitcoin

### 2.1 PSBT (BIP-174): a standard payload, no standard channel

- **Purpose.** BIP-174 standardises the object that travels: "Creating unsigned or partially signed transactions to be passed around to multiple signers is currently implementation dependent … One of the goals of this document is to create a standard and extensible format that can be used between clients to allow people to pass around the same transaction to sign and combine their signatures" ([BIP-174 L32-L40](https://github.com/bitcoin/bips/blob/c597d68e983096f623817c9feb1692d46722eb89/bip-0174.mediawiki#L32-L40)).
- **Encoding.** "A PSBT can be represented in two ways: in binary (as a file) or as a Base64 string". "Binary PSBT files should use the .psbt file extension. A MIME type name will be added to this document once one has been registered" ([L535-L540](https://github.com/bitcoin/bips/blob/c597d68e983096f623817c9feb1692d46722eb89/bip-0174.mediawiki#L535-L540)).
- **Conclusion:** the BIP names no channel. Every coordinator below chooses its own, and the same PSBT moves through files, QR codes, Matrix, Nostr or vendor servers.
- The format rules (combining, conflicts, the fee attack) are in `background.md` section 13.

### 2.2 BSMS (BIP-129): a standard for function (a) only

- **Status and purpose.** Status "Complete". BIP-129 covers setting up the group, not spending ([BIP-129 L10, L30](https://github.com/bitcoin/bips/blob/c597d68e983096f623817c9feb1692d46722eb89/bip-0129.mediawiki#L30)).
- **The two roles** ([L56-L66](https://github.com/bitcoin/bips/blob/c597d68e983096f623817c9feb1692d46722eb89/bip-0129.mediawiki#L56-L66)):
  - "The Coordinator initiates the multisig setup … If encryption is enabled, the Coordinator also distributes a shared secret … gathers information from the Signers to generate a descriptor record … distributes the descriptor record back to the Signers."
  - A Signer must verify "that its KEY is included in the descriptor record" and persist it.
- **Encryption.** A `TOKEN` that is either absent (`NO_ENCRYPTION`) or a 64-bit (`STANDARD`) or 128-bit (`EXTENDED`) nonce. It is passed as a decimal number, BIP-39 words or a QR code. Encryption is AES-256-CTR with HMAC-SHA256 ([L118-L156](https://github.com/bitcoin/bips/blob/c597d68e983096f623817c9feb1692d46722eb89/bip-0129.mediawiki#L118-L156)).
- **Files.** Records are `.bsms` files, and encrypted data is `.dat` ([L52](https://github.com/bitcoin/bips/blob/c597d68e983096f623817c9feb1692d46722eb89/bip-0129.mediawiki#L52)).
- **The threat it answers:** "An attacker who can modify the multisig configuration can steal or hold funds for ransom by duping the user into sending funds to the wrong address. An attacker who cannot modify the configuration but can learn about the keys and/or the configuration can monitor transactions in the wallet, resulting in loss of privacy" ([L40](https://github.com/bitcoin/bips/blob/c597d68e983096f623817c9feb1692d46722eb89/bip-0129.mediawiki#L40)).
- **Conclusion:** the channel stays out of band here too: the token travels separately from the records.

### 2.3 Coordinators

**Nunchuk, phase 1: Matrix rooms (about 2022 to February 2025).**
- **What the room carries.** A Matrix room per group, with custom events ([nunchukmatriximpl.cpp](https://github.com/nunchuk-io/libnunchuk/blob/8e6480694e89494a8bfc3d1359894bb06ad88841/src/nunchukmatriximpl.cpp)):
  - wallet setup: `io.nunchuk.wallet.init`, `.join`, `.leave`, `.create`, `.cancel` and `.delete`;
  - spending: `io.nunchuk.transaction.init` carries the whole PSBT with the memo and fee rate ([L418-L432](https://github.com/nunchuk-io/libnunchuk/blob/8e6480694e89494a8bfc3d1359894bb06ad88841/src/nunchukmatriximpl.cpp#L418-L432));
  - each `io.nunchuk.transaction.sign` carries the whole updated PSBT plus the signing device's fingerprint ([L435-L450](https://github.com/nunchuk-io/libnunchuk/blob/8e6480694e89494a8bfc3d1359894bb06ad88841/src/nunchukmatriximpl.cpp#L435-L450));
  - `.reject`, `.cancel`, `.broadcast` and `.receive` events also exist (counted with `grep -o 'io\.nunchuk\.transaction\.[a-z_]*'`).
- **Air-gapped devices.** `SignAirgapTransaction` posts a PSBT that an air-gapped device signed and the app imported ([L452-L468](https://github.com/nunchuk-io/libnunchuk/blob/8e6480694e89494a8bfc3d1359894bb06ad88841/src/nunchukmatriximpl.cpp#L452-L468)). So files or QR codes feed the room.
- **Why Nunchuk replaced it** ([Nunchuk blog, 26 February 2025](https://nunchuk.io/blog/group-wallet)): "the reliance on separate Matrix encryption keys for end-to-end-encrypted (E2EE) communication turned out to be inconvenient and prone to issues when users switched devices or reinstalled the app. Additionally, the Matrix SDKs varied in reliability across platforms, adding further friction."

**Nunchuk, phase 2: Group Wallet on Nunchuk's server (from February 2025).**
- **Keys from the wallet.** "we eliminate the need for Matrix and separate chat keys by repurposing the wallet's Output Descriptors to derive a single, shared encryption key for the group." PBKDF2 turns the descriptors into keys. "Those same Output Descriptors are also used to derive a unique group wallet ID, which Nunchuk uses to establish a dedicated session with the server for each group wallet." "Best of all, it's available to all Nunchuk users — free or paid" ([blog](https://nunchuk.io/blog/group-wallet)).
- **What the library uploads.** Each PSBT is encrypted with a signer built from the wallet object (`SoftwareSigner(wallet)`) and signed at `m/45'/0'/0'/1/0`. It is posted to `/v1.1/shared-wallets/wallets/<walletGid>/transactions` under a hash of the txid ([groupservice.cpp, `TransactionToEvent` and `UpdateTransaction`](https://github.com/nunchuk-io/libnunchuk/blob/8e6480694e89494a8bfc3d1359894bb06ad88841/src/groupservice.cpp#L1809-L1818)).
- **Notification.** Through server-sent events (`/events/sse`) and registered devices (`/devices/register`). Members receive `transaction_updated`, `chat` and an `online` member count, and "broadcast transactions will be deleted from server" ([nunchukgroupwallet.cpp L268-L323](https://github.com/nunchuk-io/libnunchuk/blob/8e6480694e89494a8bfc3d1359894bb06ad88841/src/nunchukgroupwallet.cpp#L268-L323)).
- **Recovery.** Load the BSMS file. The blog adds: "In the future, we may add an extra security measure requiring a signed message during recovery. If implemented, recovering the group's communication channel would also require at least one private key in addition to the BSMS file." **Conclusion:** today, the wallet configuration file alone opens the group's channel.
- **Paid tier.** Nunchuk's paid "assisted" tier adds a platform key with policies (auto-broadcast, a delay, cosigning) ([groupservice.cpp L209-L221, L371-L382](https://github.com/nunchuk-io/libnunchuk/blob/8e6480694e89494a8bfc3d1359894bb06ad88841/src/groupservice.cpp#L209-L221); blog).

**Sparrow (desktop; no channel between members).**
- "Transaction signatures are collected in the PSBT directly in the transaction editor … USB and airgapped hardware wallet signing is supported, along with QR fountain codes implementing the UR standard that allows for any PSBT data length to be transmitted … The PSBT and final transaction can be saved for external use as necessary (or simply copied from the hexadecimal view!)" ([sparrowwallet.com/features](https://www.sparrowwallet.com/features/), read 2026-12-05).
- **Conclusion:** members exchange the PSBT themselves.

**Specter Desktop (self-hosted).**
- "a convenient and user-friendly User Interface around Bitcoin Core with a focus on multisignature setup with airgapped signing devices" ([README L53](https://github.com/cryptoadvance/specter-desktop/blob/f368605eab467d98b609663f4820166194302419/README.md#L53)). Signing devices are reached by QR code or SD card ([L57-L62](https://github.com/cryptoadvance/specter-desktop/blob/f368605eab467d98b609663f4820166194302419/README.md#L57-L62)).
- Pending PSBTs sit on the instance, served at `/v1alpha/wallets/<wallet_alias>/psbt` with "Auth required : Yes" and "Permissions required : Access to the wallet" ([API doc](https://github.com/cryptoadvance/specter-desktop/blob/f368605eab467d98b609663f4820166194302419/docs/api/ep_wallets_psbt.md)).
- Whether groups share one instance in practice is **[UNKNOWN]**.

**Caravan (stateless web app).**
- "Caravan is also stateless. It does not itself store any data. You must safekeep the addresses (and redeem scripts & BIP32 paths) you create."
- The simplest way to use it is "a copy of Caravan hosted on GitHub by Unchained Capital" ([coordinator README L1-L25](https://github.com/caravan-bitcoin/caravan/blob/dff6283972c8b6f8f6b9ac5cf44008555848e7a4/apps/coordinator/README.md#L1-L25)).
- **Conclusion:** nothing holds the proposal while members are offline (d), except the members themselves.

**Casa (hosted; holds one key).** Prices on [casa.io/pricing](https://casa.io/pricing) (read 2026-12-05):

| Plan | Price | Vault |
|---|---|---|
| Standard | $250 /yr | 3-key |
| Premium | $2,100 /yr | 5-key, with "Shared accounts" |
| Private Client | $7,500 /yr | 5-key or 6-key |

- The Casa Key is "A key held by Casa, used for recovery or to co-sign when your other keys are out of reach."
- How proposals move inside Casa's app wasn't read: **[UNKNOWN]**.

**Unchained (hosted; holds one key).**
- **Prices** ([unchained.com/pricing](https://www.unchained.com/pricing), read 2026-12-05):
  - Vaults: $250 per vault per year.
  - "Signature for Business": $7,500 a year, or $2,000 a quarter, with "approval quorum functionality".
- **The co-signing request** ([help article](https://help.unchained.com/i-would-like-unchained-to-sign-my-transaction-how-does-this-work), read 2026-12-05):
  - "We will sign the transaction typically within three business days based on volume and availability."
  - The client records a verification video: "We will sign with the Unchained key once multiple members of our signing team have reviewed the video."
  - "Broadcast your transaction after email confirmation of the Unchained signature."
  - "using Unchained as a second signer requires you to author and broadcast the transaction yourself."
- **Keys shared with another person:** "Follow the link in your email or click the notification bell", and "If you share a key with someone, they can request your key signature at any time" ([help article](https://help.unchained.com/how-do-i-sign-a-transaction-using-my-key-that-im-sharing-with-another-person)).

**Liana and Liana Connect (desktop app, optional hosted backend).**
- Liana 7.0 added "the Liana Connect service as a backend". "If using the Wizardsardine servers as remote backend, a user can provide access to a wallet to an other user by sending him an invitation with the invitee email in the wallet settings" ([CHANGELOG L497-L527](https://github.com/wizardsardine/liana/blob/5646a66553fa552a4698669a2c01a28abca40a2a/CHANGELOG.md#L497-L527)).
- The client calls `/v1/wallets/{}/psbts`, `/members`, `/invitations/{id}/accept` and others ([backend/mod.rs](https://github.com/wizardsardine/liana/blob/5646a66553fa552a4698669a2c01a28abca40a2a/liana-gui/src/services/connect/client/backend/mod.rs)). The server's PSBT record carries the raw PSBT (`raw: bitcoin::Psbt`, [api.rs L365-L379](https://github.com/wizardsardine/liana/blob/5646a66553fa552a4698669a2c01a28abca40a2a/liana-connect/src/wallets/api.rs#L365-L379)). **Conclusion:** the backend can read pending PSBTs.
- Liana Business adds a WebSocket protocol with users identified by email, and key types "Internal", "External", "Cosigner" and "SafetyNet" ([WSS_BUSINESS.md](https://github.com/wizardsardine/liana/blob/5646a66553fa552a4698669a2c01a28abca40a2a/liana-connect/WSS_BUSINESS.md)).
- Price: **[UNKNOWN]**.

**Smart Vaults, formerly Coinstr (Nostr).**
- "Smart Vaults uses `nostr` for discovering signers, saving policies & PSBTs, and orchestrating signatures with workflow" ([README L19](https://github.com/smartvaults/smartvaults/blob/be6fc3e1377a29942395c41fdd1ae7de86985286/README.md#L19)).
- **Event kinds** ([constants.rs L21-L34](https://github.com/smartvaults/smartvaults/blob/be6fc3e1377a29942395c41fdd1ae7de86985286/crates/smartvaults-protocol/src/v1/constants.rs#L21-L34)):
  - setup: shared key 9288, policy 9289, signers 9294 and 9295;
  - spending: proposal 9290, approved proposal 9291, completed proposal 9292;
  - plus labels and "key agent" kinds, and `APPROVED_PROPOSAL_EXPIRATION` of 7 days.
- Contents are AES-encrypted with a 32-byte key ([encryption.rs](https://github.com/smartvaults/smartvaults/blob/be6fc3e1377a29942395c41fdd1ae7de86985286/crates/smartvaults-protocol/src/v1/util/encryption.rs)).
- **Status.**
  - The README says "This project is in an ALPHA state, use at YOUR OWN RISK and, possibly, with only testnet coins until release" ([L61](https://github.com/smartvaults/smartvaults/blob/be6fc3e1377a29942395c41fdd1ae7de86985286/README.md#L61)).
  - The last commit is dated 2024-04-11 (`gh api repos/smartvaults/smartvaults/commits?per_page=1`).
  - On 2026-12-05, `curl -A "research-check/1.0" https://smartvaults.io/` failed with "SEC_E_WRONG_PRINCIPAL": the certificate didn't match the name.
  - The repository is not archived ([smartvaults/smartvaults](https://github.com/smartvaults/smartvaults), GitHub API, read 2026-12-06). Its last push was 2024-06-01, and its latest commit on `master` is from 2024-04-11 ("sdk: unfreeze UTXOs on proposal deletion"). The README still carries only its ALPHA warning, with no notice that the project stopped. Whether the web app or its relays still run is **[UNKNOWN]**.
  - Whether the service still runs is **[UNKNOWN]**.

### 2.4 Air-gapped QR codes: BC-UR and BBQr

- **Why QR.** Hardware wallet makers "deliberately elide wireless networking capability", and the data "can easily exceed human patience for manual transcription". "Version 40 QR codes, using the binary encoding mode and the lowest level of error correction have a capacity of 2,953 bytes" ([BCR-2020-005 L17-L19](https://github.com/BlockchainCommons/Research/blob/e4a4fbb186e2e7625ccdf7149aec4f0a5adaf850/papers/bcr-2020-005-ur.md#L17-L19)).
- **UR's multi-part form.** It "uses a hybrid of fixed-rate and rateless fountain codes", based on the Luby Transform code ([BCR-2024-001 L29](https://github.com/BlockchainCommons/Research/blob/e4a4fbb186e2e7625ccdf7149aec4f0a5adaf850/papers/bcr-2024-001-multipart-ur.md#L29)). Blockchain Commons says its papers "are _not_ standards" ([README L7](https://github.com/BlockchainCommons/Research/blob/e4a4fbb186e2e7625ccdf7149aec4f0a5adaf850/README.md)).
- **A second convention, Coinkite's BBQr.** It "can encode PSBT and signed transactions up to 500k long, and supports decoding the QR's in any order", using the alphanumeric QR mode and an 8-byte header ([BBQr.md L1-L20](https://github.com/coinkite/BBQr/blob/8dc7ef07d0d520763cc0001a885ca8d29ac8719a/BBQr.md)).
- **Conclusion:** QR carries (b) and (e) across one hop, between a computer and a device in the same room. It doesn't move anything between members who are apart. There are two animated-QR conventions.
- **For scale** ([numbers.md](https://github.com/ILE-Labs/Sigsheet/blob/e4896d399799786b8bf10dc9254c9b515aa48d18/numbers.md)): a CKB DAO payout file is 1,388 to 2,371 bytes, so one version-40 QR could hold it. PR #34's is 733,078 bytes.

### 2.5 Other Bitcoin designs found

- **BIP-77 (Async Payjoin), status Draft.** "An untrusted third-party 'directory server' replaces the requirement for a receiver to host a secure public endpoint". Parties "exchange asynchronous end-to-end encrypted messages by relaying them to a store-and-forward directory server", and "Requests use Oblivious HTTP (OHTTP) to prevent the directory and other Payjoin clients from linking requests to client IP addresses" ([BIP-77 L8, L28-L39, L82-L104](https://github.com/bitcoin/bips/blob/c597d68e983096f623817c9feb1692d46722eb89/bip-0077.md#L28-L39)).
  - Every message is padded to 7,168 bytes, and every OHTTP request to 8,192 bytes ([L308-L314, L449-L455](https://github.com/bitcoin/bips/blob/c597d68e983096f623817c9feb1692d46722eb89/bip-0077.md#L308-L314)).
  - It is a two-party PSBT exchange, not a multisig, but the problem has the same shape: a partly built transaction passed between parties who are not online together.
- **Bisq (P2P mailbox).** "Bisq uses peer-to-peer networking and multi-signature escrow" ([README L14](https://github.com/bisq-network/bisq/blob/94fe0f3e5618ccb7255c4c7d4bf097663273dd1a/README.md#L14)). Messages for an offline peer are stored on the P2P network as a payload where "the sender is permitted to do an add operation but only the receiver is permitted to remove the data. That is the typical requirement for a mailbox like system … Typical payloads are trade or dispute network_messages to be stored when the peer is offline. Size depends on payload but typical size is 2000-3000 bytes", with `TTL = TimeUnit.DAYS.toMillis(15)` ([MailboxStoragePayload.java L47-L60](https://github.com/bisq-network/bisq/blob/94fe0f3e5618ccb7255c4c7d4bf097663273dd1a/p2p/src/main/java/bisq/network/p2p/storage/payload/MailboxStoragePayload.java#L47-L60)).

### 2.6 Bitcoin mixtures: which part serves which function

| Product | (a) group | (b) proposal | (c) notice | (d) offline store | (e) signatures back | (f) finalize, send | (g) record |
|---|---|---|---|---|---|---|---|
| Nunchuk on Matrix | room events `wallet.*` | room event with PSBT | Matrix client **[ASSUMPTION]** | Matrix homeserver | room event with PSBT; air-gap PSBTs by file or QR, posted by the app | a member broadcasts; `.broadcast` event | room history and chain |
| Nunchuk Group Wallet | BSMS or descriptor and server group ID | encrypted PSBT on Nunchuk's server | server-sent events, device push | Nunchuk's server (ciphertext) | encrypted PSBT updates | a member, or the platform key's auto-broadcast (paid) | chain; the server deletes broadcast transactions |
| Unchained | vault on the platform | the platform | email, notification bell | the platform | client signs with own keys through the platform; Unchained key after video review | the client broadcasts | the platform and chain |
| Liana with Liana Connect | wallet members and email invitations | `/psbts` on Wizardsardine's server | **[UNKNOWN]** | Wizardsardine's server | PSBT updates | a member | the server and chain |
| Smart Vaults | policy and shared-key events | proposal event | relay subscription | Nostr relays | approved-proposal events, which expire after 7 days | completed-proposal event | relays and chain |
| Sparrow, Caravan, Specter | descriptor file passed by hand (BSMS optional) | file, QR or copy | out of band | the members (Specter: its instance) | file or QR | any member | each member's wallet and chain |

**Failures caused by the combination:**
1. **Nunchuk's Matrix design paired the wallet with a second key system.** Its own Matrix encryption keys were "prone to issues when users switched devices or reinstalled the app", and the SDKs "varied in reliability across platforms" ([Nunchuk](https://nunchuk.io/blog/group-wallet)). The redesign merged the channel key into the wallet configuration instead.
2. **Nunchuk's redesign turned the wallet file into a channel key** (conclusion). Whoever holds the BSMS file can rebuild the group's channel, until the "signed message" measure Nunchuk mentions exists ([blog](https://nunchuk.io/blog/group-wallet)).
3. **Coordinator-supplied configuration.** Key swapping by a compromised coordinator and PSBT rewriting by a USB host are recorded in `background.md` section 14 (BitBox 2020, Coldcard disclosures). That is why BIP-129 has a Signer verify "that its KEY is included".

## 3. Solana: Squads

**Why the chain itself is used.** Solana can collect signatures off chain, as summarised in `background.md` section 13. But a transaction carries a recent blockhash and expires within 150 slots unless it uses a durable nonce: "Durable nonce transactions replace the recent blockhash with a stored nonce value, removing the 150 slot expiry window for a transaction. This enables offline signing and delayed submission" ([Solana docs, durable-nonces.mdx L18-L20](https://github.com/solana-foundation/solana-com/blob/14537348c72053ef5cf46945762d2799679dbd78/apps/docs/content/docs/en/core/transactions/durable-nonces.mdx#L18-L20)). **Conclusion:** members who are hours apart can't pass one ordinary signed transaction around. Squads keeps the proposal and the votes on chain instead.

**How Squads v4 travels.**
- The transaction to run is stored on chain in a transaction account, with a `Proposal` account beside it. "Each `Proposal` has a 1:1 association with a transaction account … the latter can be executed only after the `Proposal` has been approved and its time lock is released" ([proposal.rs L9-L27](https://github.com/Squads-Protocol/v4/blob/3a39735d0c56249bf2ce4b16b3229d7be87ad55f/programs/squads_multisig_program/src/state/proposal.rs#L9-L27)).
- **Votes.** Each member votes by sending a chain transaction. The `Proposal` keeps `approved`, `rejected` and `cancelled` lists of keys, and each status carries a timestamp (same file). A member needs the `Vote` permission, and "CANNOT approve or reject a stale proposal" ([proposal_vote.rs L59-L96](https://github.com/Squads-Protocol/v4/blob/3a39735d0c56249bf2ce4b16b3229d7be87ad55f/programs/squads_multisig_program/src/instructions/proposal_vote.rs#L59-L96)).
- **Roles.** Members hold `Initiate`, `Vote` and `Execute` permissions, and at least one member must have Initiate and one Execute ([state/multisig.rs L158-L166](https://github.com/Squads-Protocol/v4/blob/3a39735d0c56249bf2ce4b16b3229d7be87ad55f/programs/squads_multisig_program/src/state/multisig.rs#L158-L166)).
- **Time lock.** "How many seconds must pass between transaction voting settlement and execution", at most `3 * 30 * 24 * 60 * 60` seconds, which is 3 months ([L9, L27-L28](https://github.com/Squads-Protocol/v4/blob/3a39735d0c56249bf2ce4b16b3229d7be87ad55f/programs/squads_multisig_program/src/state/multisig.rs#L9-L28)).
- **Staleness.** "All transactions up until this index are stale. This index is updated when multisig config (members/threshold/time_lock) changes" ([L31-L33](https://github.com/Squads-Protocol/v4/blob/3a39735d0c56249bf2ce4b16b3229d7be87ad55f/programs/squads_multisig_program/src/state/multisig.rs#L31-L33)).

**Cost.**
- **Fees (conclusion).** Each vote is a chain transaction with its fee.
- **Rent.** Accounts hold rent until closed. Rent comes back only if the multisig named a `rent_collector`: "If set to `None`, the rent reclamation feature is turned off" ([L34-L36](https://github.com/Squads-Protocol/v4/blob/3a39735d0c56249bf2ce4b16b3229d7be87ad55f/programs/squads_multisig_program/src/state/multisig.rs#L34-L36)). Accounts can be closed once a proposal is "`Executed`, `Rejected`, or `Cancelled`", or stale ([transaction_accounts_close.rs L62-L93](https://github.com/Squads-Protocol/v4/blob/3a39735d0c56249bf2ce4b16b3229d7be87ad55f/programs/squads_multisig_program/src/instructions/transaction_accounts_close.rs#L62-L93)).
- **Creation fee.** The program's global config holds "The lamports amount charged for creating a new multisig account", sent to a treasury ([program_config.rs L11-L15](https://github.com/Squads-Protocol/v4/blob/3a39735d0c56249bf2ce4b16b3229d7be87ad55f/programs/squads_multisig_program/src/state/program_config.rs#L11-L15)). On mainnet the fee is 0 lamports. The config account `BSTq9w3kZwNwpBXJEvTZz2G9ZTNyKBvoSeXMvwb4cNZr` (the PDA of seeds "multisig", "program_config") holds `multisig_creation_fee` = 0 (Solana RPC `getAccountInfo`, 2026-12-06, decoded from the account data).

**Who runs it.**
- The program is on chain. Squads Labs runs the app, "A multisig platform to secure and manage Solana assets" ([squads.xyz](https://squads.xyz/), read 2026-12-05).
- **Upgrades:** nobody can upgrade the program. `SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf` has no upgrade authority, so it is immutable. Its last deployment was at slot 302,582,236, on 2024-11-20 at 18:36 UTC (`getAccountInfo` on its program-data account, and `getBlockTime`, 2026-12-06; same script).

**Trust and privacy (conclusion).**
- The program enforces the threshold, the permissions and the time lock. What members believe they approve comes from the interface.
- Proposals and votes are public on chain.

**What "done" means.** Executed (`vaultTransactionExecute`) after the threshold and the time lock. A proposal can also end `Rejected` or `Cancelled`.

**Adoption.** "Trusted by 450+ teams to secure over $15 billion in value" ([squads.xyz/multisig](https://squads.xyz/multisig), read 2026-12-05). This is a vendor figure.

**Failure: Drift, 1 April 2026.** Drift's Security Council used Squads "under a 2-of-5 threshold configuration with zero timelock".
- **What happened.** "the attacker induced two of five Security Council multisig signers to pre-sign malicious governance transactions through phishing or misleading signing requests. The signed instructions were held until the attacker's chosen moment". "Durable nonces decouple signing from execution; pre-signed approvals persisted indefinitely, bypassing the implicit safety layer that short blockhash expiry normally provides." "once a signer approves a durable nonce transaction, they cannot revoke their signature unless the nonce authority manually advances the nonce account." The estimated loss was "approximately $285.3M" ([BlockSec, 3 April 2026](https://blocksec.com/blog/drift-protocol-incident-multisig-governance-compromise-via-durable-nonce-exploitation)).
- **Squads' statement** (on X, 2 April 2026, quoted by [Crypto Times](https://www.cryptotimes.io/2026/04/03/drift-protocol-exploit-linked-to-compromised-multisig-signers-squads/)): "Early evidence points to two compromised signers on Drift's admin multisig, which were used to execute a transaction modifying Drift's program configuration. Squads programs were not compromised."
- **Status of the record.** BlockSec notes that Drift had "not yet published a full post-mortem" when it wrote. A later post-mortem wasn't read here **[UNKNOWN]**.

**Squads as a mixture.**

| Function | Part that serves it |
|---|---|
| (a) group | the multisig account on chain (members, permissions, threshold, time lock) |
| (b) proposal | transaction and `Proposal` accounts on chain, displayed by the Squads app |
| (c) notice | the app; push or email not checked **[UNKNOWN]** |
| (d) offline store | the chain |
| (e) signatures back | each member's own vote transaction; a vote can be signed ahead of time with a durable nonce |
| (f) finalize, send | a member with `Execute` permission, after the time lock |
| (g) record | the chain; reclaiming rent closes the accounts, leaving the history only in past transactions (conclusion) |

**Failure caused by the combination (Drift).** Chain-held votes (e) were combined with durable-nonce transactions signed off chain. A vote signed ahead of time stayed valid and could be submitted later by someone else. The chain recorded only that a member approved, not what the member had been shown.

## 4. Cosmos

### 4.1 The multisig CLI: files passed by hand

- **The command** ([tx_multisign.go L32-L58, Cosmos SDK v0.55.2](https://github.com/cosmos/cosmos-sdk/blob/c65ac3c00905ba049e292a9a1e3370b931c4c5d0/x/auth/client/cli/tx_multisign.go#L32-L58)): "Sign transactions created with the --generate-only flag that require multisig signatures. Read one or more signatures from one or more [signature] file, generate a multisig signature compliant to the multisig key [name], and attach the key name to the transaction read from [file]. Example: `tx multisign transaction.json k1k2k3 k1sig.json k2sig.json k3sig.json`."
- **Offline signers** must supply the account number and sequence themselves: "Account number or sequence number lookups are not performed so you must set these parameters manually" (same lines). **Conclusion:** each signature is bound to the account's sequence, so another transaction from the same account invalidates the signatures being gathered.
- **Sign mode.** "The current multisig implementation defaults to amino-json sign mode. The SIGN_MODE_DIRECT sign mode is not supported" (same lines). Hardware-wallet display is covered in `background.md` section 13 (ADR-050).
- **Functions.**
  - (a) the multisig key (threshold and member public keys), held by every member;
  - (b) the unsigned JSON file and (e) the signature files travel out of band;
  - (c) and (d) are left to the members;
  - (f) anyone runs `multisign` and broadcasts;
  - (g) the chain.

### 4.2 On-chain proposals: CosmWasm cw3 and DAO DAO

- **cw3 multisig** ([cw3-fixed-multisig README L26-L45, cw-plus v2.0.0](https://github.com/CosmWasm/cw-plus/blob/d91c70ea53acf2ac694efa343f3697e7cd165534/contracts/cw3-fixed-multisig/README.md#L26-L45)):
  - "a registered voter must submit a proposal. This also includes the first 'Yes' vote … The proposer can set an expiration time for the voting process."
  - "Before the proposal has expired, any voter with non-zero weight can add their vote."
  - "Once a proposal is 'Passed', anyone may submit an 'Execute' message."
  - "Once a proposal has expired without passing, anyone can submit a 'Close' message to mark it closed. This has no effect beyond cleaning up the UI/database."
  - "Any address not in the voter set cannot submit a proposal" ([L23-L24](https://github.com/CosmWasm/cw-plus/blob/d91c70ea53acf2ac694efa343f3697e7cd165534/contracts/cw3-fixed-multisig/README.md#L23-L24)).
- **DAO DAO.**
  - "Every DAO is made up of three modules", among them "Any number of proposal modules", with voting power from tokens, NFTs or "membership" ([dao-contracts README L20-L32](https://github.com/DA0-DA0/dao-contracts/blob/f2b580b5589c859f818ca95af41328638d06c2b8/README.md#L20-L32)).
  - The UI can "create a governance token-based DAO, membership-based DAO (multisig)", and the open-source UI is "hosted at https://daodao.zone" ([dao-dao-ui README L6, L67](https://github.com/DA0-DA0/dao-dao-ui/blob/57722561fc717197683f5bdda26bce0f463ad9e0/README.md#L6)).
  - Latest contracts release: v2.7.1, published 2025-06-20 (`gh api repos/DA0-DA0/dao-contracts/releases/latest`).
  - On 2026-12-05, `curl -A "research-check/1.0" https://daodao.zone/` failed to connect from this machine (curl error 28). The cause is **[UNKNOWN]**.
- **Cost (conclusion).** Every proposal and every vote is a chain transaction paid in the chain's fee token by the member who sends it.
- **Privacy (conclusion).** Proposals and votes are public.
- **"Done"** means "Executed". Expired proposals are closed by anyone.
- **Adoption: [UNKNOWN]** (DAO DAO's site didn't load; no figures in either README).

### 4.3 The SDK's group module, now an "enterprise" module

- **What it does.** "This module allows the creation and management of on-chain multisig accounts and enables voting for message execution based on configurable decision policies" ([x/group README L13, SDK v0.55.2](https://github.com/cosmos/cosmos-sdk/blob/c65ac3c00905ba049e292a9a1e3370b931c4c5d0/enterprise/group/x/group/README.md#L13)).
- **Timing.** Policies have a voting window and a "minimum execution period", and chains set an "app-wide maximum execution period" ([L90-L98](https://github.com/cosmos/cosmos-sdk/blob/c65ac3c00905ba049e292a9a1e3370b931c4c5d0/enterprise/group/x/group/README.md#L90-L98)).
- **The record is pruned.** "Proposals and votes are automatically pruned to avoid state bloat" after a successful tally or at the end of the voting period ([Pruning](https://github.com/cosmos/cosmos-sdk/blob/c65ac3c00905ba049e292a9a1e3370b931c4c5d0/enterprise/group/x/group/README.md#pruning)). **Conclusion:** the chain's state keeps no record (g). Only events and past transactions do.
- **Licence.** In v0.55.2 the module sits under `enterprise/`, and "This module is licensed under the **Source Available Evaluation License** for non-commercial evaluation, testing, and educational purposes only. Commercial use requires a separate license" ([enterprise/group/README.md L167-L173](https://github.com/cosmos/cosmos-sdk/blob/c65ac3c00905ba049e292a9a1e3370b931c4c5d0/enterprise/group/README.md#L167-L173)).

### 4.4 Cosmos mixtures

| Mechanism | (a) | (b) | (c) | (d) | (e) | (f) | (g) |
|---|---|---|---|---|---|---|---|
| CLI `multisign` | shared multisig key | file by hand | out of band | members | signature files by hand | anyone combines and broadcasts | chain |
| cw3 or DAO DAO | voter set or membership module on chain | proposal on chain, shown by a hosted UI | the UI | chain | each voter's vote transaction | anyone sends `Execute` | chain and the UI's indexer |
| x/group | group and policy on chain | proposal on chain | **[UNKNOWN]** | chain, until pruned | vote transactions | `Msg/Exec` or `TRY_EXEC` | events only, after pruning |

**Failure caused by the combination (conclusion, from the CLI text).** Off-chain signature files are bound to the account sequence. Any on-chain activity of the same account during collection voids them.

## 5. Polkadot and Substrate: `pallet-multisig`

**How it travels** ([pallet-multisig lib.rs, polkadot-stable2611](https://github.com/paritytech/polkadot-sdk/blob/ab6dc25243abd566abec27f3024e80b104759edc/substrate/frame/multisig/src/lib.rs)):
- **The account.** A dispatch is made "from a deterministic composite account if approved by a total of `threshold - 1` of `other_signatories`" ([L368-L369](https://github.com/paritytech/polkadot-sdk/blob/ab6dc25243abd566abec27f3024e80b104759edc/substrate/frame/multisig/src/lib.rs#L368-L369)). The account is derived from the members and the threshold.
- **Approving.** Each signatory sends their own extrinsic. `as_multi` carries the whole call. "**If the approval threshold is met (including the sender's approval), this will immediately execute the call.** This is the only way to execute a multisig call - `approve_as_multi` will never trigger execution." Also: "For intermediate approvals (not the final approval), you should generally use `approve_as_multi` instead, since it only requires a hash of the call" ([L371-L391](https://github.com/paritytech/polkadot-sdk/blob/ab6dc25243abd566abec27f3024e80b104759edc/substrate/frame/multisig/src/lib.rs#L371-L391)).
- **The timepoint.** `maybe_timepoint`: "If this is the first approval, then this must be `None`. If it is not the first approval, then it must be `Some`, with the timepoint (block number and transaction index) of the first approval transaction" ([L384-L386](https://github.com/paritytech/polkadot-sdk/blob/ab6dc25243abd566abec27f3024e80b104759edc/substrate/frame/multisig/src/lib.rs#L384-L386)).
- **What is stored.** One storage map, `Multisigs`, keyed by the call hash ([L216](https://github.com/paritytech/polkadot-sdk/blob/ab6dc25243abd566abec27f3024e80b104759edc/substrate/frame/multisig/src/lib.rs#L216)). It holds the depositor, the deposit and "The approvals achieved so far, including the depositor" ([L126-L130](https://github.com/paritytech/polkadot-sdk/blob/ab6dc25243abd566abec27f3024e80b104759edc/substrate/frame/multisig/src/lib.rs#L126-L130)). The call itself isn't stored. **Conclusion:** whoever executes must obtain the call from somewhere.
- **Cancelling.** Only the depositor can cancel: `ensure!(m.depositor == who, Error::<T>::NotOwner)` ([L504-L547](https://github.com/paritytech/polkadot-sdk/blob/ab6dc25243abd566abec27f3024e80b104759edc/substrate/frame/multisig/src/lib.rs#L504-L547)).

**Cost.**
- "`DepositBase` will be reserved if this is the first approval, plus `threshold` times `DepositFactor`. It is returned once this dispatch happens or is cancelled" ([L375-L377](https://github.com/paritytech/polkadot-sdk/blob/ab6dc25243abd566abec27f3024e80b104759edc/substrate/frame/multisig/src/lib.rs#L375-L377)).
- **The values in the Polkadot runtimes** (polkadot-fellows/runtimes v2.7.0, released 2026-11-30):
  - **Relay chain:** `DepositBase = deposit(1, 88)` and `DepositFactor = deposit(0, 32)` ([relay lib.rs L1016-L1022](https://github.com/polkadot-fellows/runtimes/blob/cec3194db707123041a20ad9105987cf7eec1971/relay/polkadot/src/lib.rs#L1016-L1022)), with `deposit = items * 20 * DOLLARS + bytes * 100 * MILLICENTS` and `DOLLARS = UNITS` = 1 DOT ([constants L32-L40](https://github.com/polkadot-fellows/runtimes/blob/cec3194db707123041a20ad9105987cf7eec1971/relay/polkadot/constants/src/lib.rs#L32-L40)). That is 20.088 DOT base and 0.032 DOT per threshold unit.
  - **Asset Hub Polkadot:** `system_para_deposit`, "1/100th of the Relay Chain's deposit rate" ([system-parachain constants L98-L103](https://github.com/polkadot-fellows/runtimes/blob/cec3194db707123041a20ad9105987cf7eec1971/system-parachains/constants/src/polkadot.rs#L98-L103)), with `MaxSignatories = 100` ([asset-hub-polkadot lib.rs L522-L537](https://github.com/polkadot-fellows/runtimes/blob/cec3194db707123041a20ad9105987cf7eec1971/system-parachains/asset-hubs/asset-hub-polkadot/src/lib.rs#L522-L537)). That is 0.20088 DOT base and 0.00032 DOT per threshold unit.
  - **Computed:** threshold 2 reserves 0.20152 DOT on Asset Hub and 20.152 DOT on the relay chain. Command: `python -I -c "U=10**10;MC=U//100//1000;dep=lambda i,b:i*20*U+b*100*MC;print((dep(1,88)+2*dep(0,32))/U/100)"`.
- Each approval is also an extrinsic with its fee (conclusion). The first approver alone holds the deposit.

**Multix (indexer plus web front end).**
- "Multix an interface to easily manage complex multisigs", at https://multix.cloud. "This repo contains the code to run an indexer … and a front-end" ([README L5-L11](https://github.com/ChainSafe/Multix/blob/2e80e7ec207a04b91675022fcf87d60e8787d05b/README.md#L5-L11)).
- The indexer stores each multisig call as a pointer (`blockHash`, `timestamp`, `callIndex`), not the call ([schema.graphql L16-L22](https://github.com/ChainSafe/Multix/blob/2e80e7ec207a04b91675022fcf87d60e8787d05b/squid/schema.graphql#L16-L22)).
- The UI fetches the block body through an archive node (`archive_…_body`), decodes the extrinsic, and takes the call data when the extrinsic is `as_multi` ([PendingTxContext.tsx L59-L69, L135-L143](https://github.com/ChainSafe/Multix/blob/2e80e7ec207a04b91675022fcf87d60e8787d05b/packages/ui/src/contexts/PendingTxContext.tsx#L59-L69)). A separate component accepts pasted call data (`EasySetup/FromCallData.tsx`).

**Trust, privacy, done (conclusions from the code above).**
- The chain enforces membership and the threshold.
- Approvals, the call hash, and the call (when it was posted with `as_multi`) are public.
- "Done" means the final `as_multi` executed the call and the deposit was returned.

**Adoption: [UNKNOWN].** No figures were read.

**Polkadot as a mixture.**

| Function | Part that serves it |
|---|---|
| (a) group | derived from members and threshold; Multix's indexer finds multisigs from calls |
| (b) proposal | the call inside the first approver's `as_multi` extrinsic (block body), *or* call data passed off chain and pasted |
| (c) notice | the Multix UI reading its indexer; push or email **[UNKNOWN]** |
| (d) offline store | chain storage (`Multisigs`: approvals and deposit) plus archive nodes for the call |
| (e) signatures back | each signatory's own extrinsic, usually `approve_as_multi` with the hash |
| (f) finalize, send | the last signatory's `as_multi` with the full call executes it |
| (g) record | chain events plus the indexer |

**Failures caused by the combination (conclusions from the code).**
1. Approvals hold only the hash, while the call lives in a block body or off chain. Execution therefore depends on an archive node, or on someone still holding the call data. This is the same split as Safe's `approveHash` (1.2).
2. Only the depositor can cancel. If that member disappears, the deposit stays reserved until the call executes.

## 6. Cardano

- **Shared CBOR between wallets.** The Cardano Foundation's wallet documentation describes the hand-off: "The owner of 'Cosigner#0 wallet' will construct and sign a transaction on their end, and then provide a CBOR blob of this transaction to the owner of 'Cosigner#1 wallet'". Then: "Now 'Cosigner#0' can hand over the CBOR of the partially-signed transaction to 'Cosigner#1', who can then sign it on their own" ([cardano-wallet, Shared wallets, L327-L362 of the page text](https://cardano-foundation.github.io/cardano-wallet/user/common-use-cases/shared-wallets.html), read 2026-12-06). The witness formats (CIP-30 `partialSign`, CIP-21) are in `background.md` section 13. The channel is left to the users.
- **Round Table (ADAO Community).**
  - "Round Table is ADAO Community's open-source wallet on Cardano blockchain. It aims at making multisig easy and intuitive for everyone."
  - Signatures sync through GUN peers: "To sync signatures automatically, set `NEXT_PUBLIC_GUN` to the URIs of the peers … We use GUN to sync" ([README L1-L37](https://github.com/ADAOcommunity/round-table/blob/ce1963822e3021230a885fd3ffd250ef8332c3ef/README.md#L30-L37)).
  - The transaction itself travels inside a link: the app has `/base64/[base64CBOR]` and `/hex/[hexCBOR]` pages, and `/multisig/[policy]` for the wallet ([src/pages](https://github.com/ADAOcommunity/round-table/tree/ce1963822e3021230a885fd3ffd250ef8332c3ef/src/pages)).
  - Who runs the GUN peers is the deployer's choice (an environment variable).
  - The last commit is dated 2023-09-06 (`gh api repos/ADAOcommunity/round-table/commits?per_page=1`).
- **Eternl.** No Eternl documentation on multisig was found **[UNKNOWN]**. A Project Catalyst Fund 10 proposal titled "Eternl - Accessible Multi-sig - F10" exists ([lidonation page title](https://lidonation.com/en/proposals/eternl-accessible-multi-sig-f10-f10), read 2026-12-06). Its delivery status couldn't be read from the page.
- **Cost, trust and "done" (conclusions).** Signing is free. The transaction fee is paid at submission. The wallet setup is set by a native script that all members hold. "Done" means submitted and on chain. A GUN peer sees the transaction and witnesses it relays.
- **Adoption: [UNKNOWN].**

| Mechanism | (a) | (b) | (c) | (d) | (e) | (f) | (g) |
|---|---|---|---|---|---|---|---|
| Shared CBOR (cardano-wallet, CLI) | native script or template held by each member | CBOR blob by hand | out of band | members | witnesses added to the blob, or witness files | whoever completes it submits | chain |
| Round Table | policy in a link (`/multisig/[policy]`) | transaction CBOR in a link | out of band (the link) | GUN peers set by the deployer | signatures synced through GUN | any member submits through a configured node | chain |

## 7. Stellar: Refractor, StellarGuard and SEP-7

**Refractor (hosted, free, open source).** From its own page ([refractor.space](https://refractor.space/), read 2026-12-06):
- **What it is.** "Refractor is a pending transaction storage and multisig aggregator for Stellar Network." "Signatures are gathered and merged server-side, avoiding concurrent-signing conflicts and submission errors. Every signature is validated."
- **Cost and links.** "Store any pending transaction at no cost. Once uploaded it's lives there until it is fully singed and executed." "Share a direct web link where anyone can sign".
- **The flow.** The uploader can "set an expiration date, and decide whether it should be submitted automatically once signed", and can "Set a callback URL that will received a fully signed transaction". "Refractor can analyze a configured multisig scheme and determine eligible signers automatically."
- **Running it yourself.** The code is public, with MongoDB, file-system and in-memory storage back ends ([api/storage](https://github.com/stellar-expert/refractor/tree/f2550955f869656fd4c9b6665da37eb8adb2c55a/api/storage)).
- **Conclusions:**
  - Refractor serves (b), (d), (e) and (f), and its link is also (c) when someone sends it.
  - Anyone holding the link can see the pending transaction.
  - "Done" is on-chain execution, or the callback receiving the fully signed transaction.

**StellarGuard (hosted co-signer).**
- "protect your Stellar Lumens with multisig and two factor auth" ([README L3](https://github.com/stellarguard/stellarguard/blob/0d687bcfa5c4e49c7dd5d5b6afbd5c9d636fd5cd/README.md#L3)).
- Last commit 2025-02-17. On 2026-12-06, https://stellarguard.me/ served an app shell titled "StellarGuard".
- Its current operation and flow details are **[UNKNOWN]**.

**SEP-7 (a URI for signing requests).** Status "Active", version 2.1.0 ([SEP-0007 L7-L10](https://github.com/stellar/stellar-protocol/blob/f00668e450b9df6f541061f78d104d095cce8ee9/ecosystem/sep-0007.md#L7-L10)).
- **The callback.** A `web+stellar:tx?xdr=…` request may carry a `callback`. If it is present, "the URI handler should send the signed XDR to this url in a `POST` request" ([L113-L124](https://github.com/stellar/stellar-protocol/blob/f00668e450b9df6f541061f78d104d095cce8ee9/ecosystem/sep-0007.md#L113-L124)).
- **Multisig is delegated.** "For multisig accounts the wallet is responsible for coordinating the collection of signatures and submitting to the network/callback. _Supporting multisig accounts would require the wallet to have a backend service to support this coordination or to use a third-party service_."
- **The coordinator's duties.** "The multisig coordination service should replace/add a `callback` to the URI Request using an endpoint in it's own backend service so the signer's wallet can return the signature to it. The multisig service should **always** sign the URI Request it is _forwarding_ and include it's own domain as the `origin_domain` and the _orignal_ `origin_domain` as the `msg`" ([L490-L505](https://github.com/stellar/stellar-protocol/blob/f00668e450b9df6f541061f78d104d095cce8ee9/ecosystem/sep-0007.md#L490-L505)).
- **Forwarding.** A `chain` parameter wraps a forwarded request, because "You cannot mutate a SEP-0007 request as it would break its signature" ([L127-L139](https://github.com/stellar/stellar-protocol/blob/f00668e450b9df6f541061f78d104d095cce8ee9/ecosystem/sep-0007.md#L127-L139)).

**Adoption: [UNKNOWN].** No usage figures were found on Refractor's page.

| Mechanism | (a) | (b) | (c) | (d) | (e) | (f) | (g) |
|---|---|---|---|---|---|---|---|
| Refractor | signers read from the account on chain | upload, then a link | the link, or a callback | Refractor's storage until signed or expired | signatures posted and merged server-side | auto-submit or callback | chain |
| SEP-7 with a coordinator | the coordinator | a signed URI, re-signed by the coordinator | the URI itself | the coordinator's backend | the wallet POSTs to the callback | the coordinator | chain |

**Failure risk created by the combination (conclusion, from SEP-7's own rule).** A forwarding coordinator becomes the visible `origin_domain`, and the original requester survives only in `msg`. Signers must read both to know who started the request.

## 8. Tezos: TzSafe and native multisig accounts

**TzSafe (contract with on-chain approvals).**
- "Each owner can create a proposal … Signer provides approval stored on-chain by performing Tezos transaction. Once gathering the minimal approvals, the multisig will perform the proposal" ([README L2-L4, release-0.3](https://github.com/marigold-dev/tzsafe/blob/a729e5e22c964f59cdfbbe9a3781130f3dc578b2/README.md#L2-L4)).
- The entry points are `create_proposal`, `sign_proposal` and `resolve_proposal`. For `resolve_proposal`: "Whether the proposal is executed, rejected, or expires, the allocated storage space will consequently be freed" ([L16-L23](https://github.com/marigold-dev/tzsafe/blob/a729e5e22c964f59cdfbbe9a3781130f3dc578b2/README.md#L16-L23)).
- It follows TZIP-27 ("proof of event") for signing messages ([L2, L25-L26](https://github.com/marigold-dev/tzsafe/blob/a729e5e22c964f59cdfbbe9a3781130f3dc578b2/README.md#L25-L26)).
- **Status.** The contract repository was last pushed 2024-04-03, and the UI repository (`marigold-dev/tzsafe-ui`) 2024-11-28 (`gh api repos/marigold-dev/tzsafe`). Who hosts the app today is **[UNKNOWN]**.
- **Conclusions:**
  - Each approval is a chain transaction with its fee, plus storage held until the proposal is resolved.
  - Approvals are public.
  - "Done" means resolved, and resolving frees the storage, so the state keeps no record (g). Only events and past operations do.

**Native multisig accounts (Octez, from protocol S).** "Native multisig accounts address the above limitations with a cryptographic solution based on BLS multi-signature schemes" ([Octez docs, native_multisig](https://octez.tezos.com/docs/alpha/native_multisig.html), read 2026-12-06).
- **N-of-N.** "All N members must sign every operation … users derive a multisig account by aggregating the public keys of their existing tz4 addresses without the need for sharing secrets or trusted parties."
- **M-of-N.** "users generate a new unencrypted secret for the multisig account, which is then split into secret shares that need to be distributed among the participants … all participants must trust the honesty of the party in charge of" splitting it.
- **Combining.** Signatures are combined off chain with `octez-client aggregate bls signatures` or `threshold bls signatures`, or the RPCs `/bls/aggregate_signatures` and `/bls/threshold_signatures` (same page).
- **Conclusion:** the chain sees one signature, but the shares still have to travel to whoever combines them. The transport problem is unchanged.

## 9. NEAR: the multisig contract

- **How it works** ([core-contracts multisig README](https://github.com/near/core-contracts/blob/1b0436c96379c63aee7d2429c6d5d24019031ab8/multisig/README.md)):
  - "Set K out of N multi sig scheme". "Any of the access keys can confirm, until the required number of confirmation achieved."
  - "Mutlisig uses set of `FunctionCall` `AccessKey`s as a set of allowed N keys" ([L1-L12](https://github.com/near/core-contracts/blob/1b0436c96379c63aee7d2429c6d5d24019031ab8/multisig/README.md#L1-L12)). The members are access keys on the multisig account itself, limited to `["add_request","delete_request","confirm"]` ([L153](https://github.com/near/core-contracts/blob/1b0436c96379c63aee7d2429c6d5d24019031ab8/multisig/README.md#L153)).
- **Storage.** Requests live in the contract's state. `confirm` "either adds new confirmation to list of confirmations or if there is more than `num_confirmations` confirmations … switches to execution of request", and "when all transactions are executed, remove request from `requests`". `delete_request` "deletes request and ends state machine" ([L110-L118](https://github.com/near/core-contracts/blob/1b0436c96379c63aee7d2429c6d5d24019031ab8/multisig/README.md#L110-L118)).
- **Spam limit.** "Default is 12 unconfirmed requests at a time. The REQUEST_COOLDOWN for requests is 15min. Worst gas attack a malicious keyholder could do is 12 requests every 15min" ([L52-L56](https://github.com/near/core-contracts/blob/1b0436c96379c63aee7d2429c6d5d24019031ab8/multisig/README.md#L52-L56)).
- **Cost.** Each confirmation is a transaction signed by the member's access key on the multisig account. Gas is therefore drawn from the multisig account, not from the member's own account. NEAR's docs, read 2026-12-06, confirm this: a call's gas is "deducted from your account's balance" ([gas.mdx L175](https://github.com/near/docs/blob/85b2b902c62b0afd9d2e1e2614eeaeafdace6ea2/protocol/transactions/gas.mdx#L175)). A function-call key's `allowance` caps what it can spend, and once a finite allowance is used up the key is "unusable" ([access-keys.mdx L110](https://github.com/near/docs/blob/85b2b902c62b0afd9d2e1e2614eeaeafdace6ea2/protocol/accounts-contracts/access-keys.mdx#L110)). Whether `near/core-contracts` multisig gives member keys a finite allowance is **[UNKNOWN]**.
- **Conclusions:**
  - Requests and confirmations are public.
  - "Done" means executed, and the request is then removed from state. The record (g) is in past transactions only.
- **Adoption: [UNKNOWN].**

| Mechanism | (a) | (b) | (c) | (d) | (e) | (f) | (g) |
|---|---|---|---|---|---|---|---|
| TzSafe | owners in the contract | `create_proposal` on chain | the app **[UNKNOWN]** | contract storage, until resolved | `sign_proposal` transactions | `resolve_proposal` | events and past operations |
| Tezos native BLS | aggregated key (N-of-N) or dealt shares (M-of-N) | off chain | off chain | off chain | signature shares off chain | anyone aggregates and injects one operation | chain (one signature) |
| NEAR multisig | access keys on the account | `add_request` on chain | **[UNKNOWN]** | contract state | `confirm` transactions | the confirming call that reaches K | past transactions (requests are removed) |

## 10. XRP Ledger: multi-signing

All pages are from xrpl-dev-portal at commit `6da04d59`, read 2026-12-06.

- **The group (a) is on chain.** "The SignerListSet transaction defines a _signer list_ … You can include 1 to 32 addresses", each with a weight, and a quorum ([multi-signing.md L22-L32](https://github.com/XRPLF/xrpl-dev-portal/blob/6da04d59c4ce2be1eb1bb40be3b87c1f454e8b6f/docs/concepts/accounts/multi-signing.md#L22-L32)).
- **How it travels.**
  - "you need to specify _all_ the details of the transaction before collecting signatures, so that the signers are signing the exact same transaction instructions" ([send-a-multi-signed-transaction.md L82](https://github.com/XRPLF/xrpl-dev-portal/blob/6da04d59c4ce2be1eb1bb40be3b87c1f454e8b6f/docs/tutorials/best-practices/key-management/send-a-multi-signed-transaction.md#L82)).
  - "Provide the same prepared transaction JSON to each signer" ([L104](https://github.com/XRPLF/xrpl-dev-portal/blob/6da04d59c4ce2be1eb1bb40be3b87c1f454e8b6f/docs/tutorials/best-practices/key-management/send-a-multi-signed-transaction.md#L104)). Then "combine them into a single transaction, and submit the transaction to the network" ([L120](https://github.com/XRPLF/xrpl-dev-portal/blob/6da04d59c4ce2be1eb1bb40be3b87c1f454e8b6f/docs/tutorials/best-practices/key-management/send-a-multi-signed-transaction.md#L120)).
  - The channel is left to the users.
  - Before collecting, the tutorial uses the client library's autofill "to set auto-fillable transaction fields like the `Fee`, `Sequence`, and `LastLedgerSequence`" ([L82](https://github.com/XRPLF/xrpl-dev-portal/blob/6da04d59c4ce2be1eb1bb40be3b87c1f454e8b6f/docs/tutorials/best-practices/key-management/send-a-multi-signed-transaction.md#L82)).
- **A timing hazard.** "If you send any other transactions from the same account while you are collecting signatures, this transaction becomes invalid because you can't reuse or skip sequence numbers. If collecting signatures may take a while, you should use a ticket instead" ([L86-L88](https://github.com/XRPLF/xrpl-dev-portal/blob/6da04d59c4ce2be1eb1bb40be3b87c1f454e8b6f/docs/tutorials/best-practices/key-management/send-a-multi-signed-transaction.md#L86-L88)).
- **Cost.** A multi-signed transaction costs the base fee "× (1 + Number of Signatures Provided)" ([transaction-cost.md L31](https://github.com/XRPLF/xrpl-dev-portal/blob/6da04d59c4ce2be1eb1bb40be3b87c1f454e8b6f/docs/concepts/transactions/transaction-cost.md#L31)).
- **Conclusions:**
  - "Done" means validated in a ledger.
  - The signatures travel inside the final transaction, so who signed becomes public.
  - Holding and notification (c, d) belong to whatever tool passes the JSON around. No such tool was checked **[UNKNOWN]**.

## 11. Tron and Algorand

### 11.1 Tron: account permissions

- **The group (a) is on chain** ([wallet-cli multisig concepts L9-L23](https://github.com/tronprotocol/documentation-en/blob/785200645caca820f62fb52fda964efc677cd550/docs/clients/wallet-cli/java/concepts/multisig.md#L9-L23)).
  - The permissions are `owner` and `active`.
  - "A permission lists one or more keys, each with a **weight**, and a **threshold**. A transaction under that permission is valid once the combined weight of the collected signatures meets the threshold."
- **How it travels.** "Signatures can be gathered on the same CLI, or across multiple CLIs using `addTransactionSign` on the transaction hex string — after which the final transaction is broadcast manually." `getTransactionSignWeight` shows the "current accumulated weight vs the permission threshold" (same page).
- **Deadline.** A broadcast is refused (`TRANSACTION_EXPIRATION_ERROR`) when the "Expiration precedes the next block slot, is at or before the head block timestamp, or is more than 24 hours after the head block timestamp" ([broadcasttransaction.md L89-L91](https://github.com/tronprotocol/documentation-en/blob/785200645caca820f62fb52fda964efc677cd550/docs/api/http/tx-build-and-broadcast/broadcasttransaction.md#L89-L91)).
- **Cost.** "Modify Account Permission | 100 TRX"; "Transaction (2 or more signatures) | Additional 1 TRX"; "The above fees can be adjusted through proposals" ([multi-signatures.md L157-L164](https://github.com/tronprotocol/documentation-en/blob/785200645caca820f62fb52fda964efc677cd550/docs/mechanism-algorithm/multi-signatures.md#L157-L164)).
- **Conclusion:** a hex string goes from member to member by any channel, and collection must end within 24 hours of the transaction's creation.
- Wallet or explorer services that hold pending Tron multisig transactions weren't checked **[UNKNOWN]**.

### 11.2 Algorand: multisig accounts

- **Members need the group's definition** ([signatures.md, commit `2d0b80e8`](https://github.com/algorandfoundation/docs/blob/2d0b80e81dbddf533612924f5da9ac09a4ea3911/docs/get-details/transactions/signatures.md#L44-L84)):
  - "Upon signing, either the signing agent or the transaction needs to know the composition of the multisignature account, i.e. the ordered addresses, threshold, and version" (L44).
  - The `msig` template is "highly recommended, particularly in cases where the transaction is signed by multiple parties or offline" (L81).
- **How signatures come back.** "Sub-signatures can be added to the transaction one at a time, cumulatively, or merged together from multiple transactions" (L84).
- **Deadline.** `MaxTxnLife`, "the maximum difference between LastValid and FirstValid", is `1000` rounds ([go-algorand v5.1.1-stable consensus.go L74-L79, L907](https://github.com/algorand/go-algorand/blob/0cb826e3fb62ccb5666cbb1552d840585ac3cfe5/config/consensus.go#L74-L79)). The measured mean on mainnet was 2.802 s per round over rounds 67,630,999 to 67,631,999 (2026-12-06), and 2.820 s over the 100,000 rounds before that. So 1,000 rounds is about 47 minutes (block headers from algod `GET /v2/blocks/<round>?header-only=true` on https://mainnet-api.algonode.cloud).
  - This is the only numeric assignment in the file. Later protocol versions therefore inherit it **[ASSUMPTION: consensus versions copy earlier parameters unless changed]**.
  - The wall-clock length wasn't measured.
- **Conclusion:** the transaction travels as a file or blob, sequentially or in parallel, and must be merged and sent within 1,000 rounds. There is no native place to hold pending transactions.

## 12. Zcash: the FROST server (frostd)

- **What it is.** "It is a JSON-HTTP server with a small API to allow participants to create signing sessions and to communicate with one another" ([FROST book, server.md L1-L22](https://github.com/ZcashFoundation/frost/blob/0966bd1529aa062ad3b621af99e277f976b1c0f0/book/src/zcash/server.md#L1-L22)).
- **The flow** (same lines):
  1. Clients authenticate "using a key pair, which will likely be the same key pair they use to end-to-end encrypt messages".
  2. "The Coordinator creates a session, specifying the public keys of the participants."
  3. "Participants list sessions they're participating in."
  4. Both sides run FROST, "end-to-end encrypting messages and sending them to the server".
  5. "The Coordinator closes the session."
- **What the server checks.** "the server doesn't really care about the particular key pair being used; it is only used to enforce who can send messages to who" ([L24-L25](https://github.com/ZcashFoundation/frost/blob/0966bd1529aa062ad3b621af99e277f976b1c0f0/book/src/zcash/server.md#L24-L25)).
- **Who runs it.** Anyone: it's installed with `cargo install`. "To deploy the FROST Server, **you need TLS/HTTPS certificates**", with an nginx reverse proxy and rate limits recommended ([L42-L48, L80-L83](https://github.com/ZcashFoundation/frost/blob/0966bd1529aa062ad3b621af99e277f976b1c0f0/book/src/zcash/server.md#L42-L48)).
  - Two projects document public relays (read 2026-12-06). zcli's guide is titled "Running a FROST relay (frostd) at relay.zafu.pro" and says "That is what makes it reasonable to run one for other people" ([frostd-relay.md L1-L8](https://github.com/rotkonetworks/zcli/blob/96ff05a660b42ee53ee7089c2c4c02d50c254d16/deploy/frostd-relay.md#L1-L8)). Zipher's deploy notes give "Production target: `frost.atmospherelabs.dev`" ([README.md L3](https://github.com/atmospherelabs-dev/zipher-app/blob/0172a90e65c3f0e135e4495b09d6d3e3c07e6785/deploy/frostd/README.md#L3)). Both were found through GitHub code search. Whether they run today wasn't checked, since no request was sent to either host.
  - The README says "This tool has been audited", linking Least Authority's audit of the Zcash FROST demo ([frostd README](https://github.com/ZcashFoundation/frost-tools/blob/53df99c2bd61f7cb60a0d1f634822a76be3799cf/frostd/README.md)).
- **Where it holds things** (measured in the code, [state.rs L1-L55](https://github.com/ZcashFoundation/frost-tools/blob/53df99c2bd61f7cb60a0d1f634822a76be3799cf/frostd/src/state.rs#L1-L55)):
  - State is held in in-memory maps (`HashMap`, `VecDeque` behind `RwLock`), with a message queue per session participant.
  - Timeouts: `SESSION_TIMEOUT` = 24 hours, `ACCESS_TOKEN_TIMEOUT` = 1 hour, `CHALLENGE_TIMEOUT` = 10 seconds.
- **Conclusions:**
  - The server serves (b), (d) and (e) for one session at most 24 hours long. (a) is the coordinator's list of public keys. (f) is the coordinator's.
  - Nothing persists (g), and a restart drops open sessions.
  - The server sees who talks to whom and when, but not the contents.

## 13. MPC and threshold custody (for contrast)

**Fireblocks** (pages read 2026-12-06).
- **Who holds the shares.** "Fireblocks utilizes MPC-CMP signing via three Co-Signers, each holding a third of the key shares. In the default SaaS MPC model, you hold one third of the key shares and Fireblocks holds the other two thirds" ([Hosted MPC Overview](https://support.fireblocks.io/hc/en-us/articles/12901739472924-Hosted-MPC-Overview)). In the Hosted MPC model, "you own, host, and deploy all three key shares via three Co-Signers" (same page).
- **Approvals are separate from signing.** "Each user has their own approval key that the Co-signer uses to sign the approval; approvals do not run through MPC" ([Co-signer architecture overview](https://developers.fireblocks.com/docs/cosigner-architecture-overview)).
- **How requests travel.** Requests pass "through Fireblocks' Policy Service, Configuration Manager, Signing Services, and Approval Service". A customer "Callback Handler" HTTPS server can receive each signing or approval request (same page).
- **Price.** Pricing is through sales **[UNKNOWN]**.
- **Conclusion:** the coordination layer, meaning who must approve, holding requests and notifying approvers, is the vendor's policy and approval service. The chain sees one key and one signature, so (a) and (g) exist only in the vendor's records.

**Failures** (BitGo and others weren't checked).
- **Multichain, July 2023.** Multichain's statement, as quoted by [Cointelegraph, 2023-07-14](https://cointelegraph.com/news/multichain-stops-operations-over-lack-of-funds): "Since the inception of the project, all operational funds and investments from investors have been under Zhaojun's control. This also means that all the team's funds and access to the servers are with Zhaojun and the police." The embedded post adds that MPC node operators reported the team's "operational access keys to MPC node servers had…" (truncated in the page).
- **BitForge, August 2023.** "zero-day vulnerabilities in implementations used by more than 15 digital asset wallet providers, blockchains, and open-source projects, that would allow an attacker with privileged access to drain funds". For GG18 and GG20 this meant "exfiltrating the full private key due to a missing zero-knowledge proof" ([Fireblocks blog, 2023-08-09](https://www.fireblocks.com/blog/bitforge-fireblocks-researchers-uncover-vulnerabilities-in-over-15-major-wallet-providers)).
- **Conclusion:** neither failure was in moving messages. One was control of the share servers, the other the protocol implementation.

## 14. Others found

**Hedera scheduled transactions (the network holds everything)** ([hedera-docs scheduled.mdx](https://github.com/hashgraph/hedera-docs/blob/e5694da33c2f7f2fa8758ebe3422d05e183c6a62/learn/core-concepts/transactions/scheduled.mdx#L9-L62), commit `e5694da3`):
- "A scheduled transaction is a type of transaction that allows you to publicly collect all the required signatures on the network" (L9).
- "Transaction A will automatically execute once it receives the minimum required signatures. However, if the required signatures are not received by the specified expiry time, Transaction A will not execute" (L11).
- The expiration's "maximum allowed value is 62 days" (L53). Without an admin key, "the transaction cannot be deleted" (L49).
- **Fees** (read 2026-12-06): base fees of $0.01 for ScheduleCreate and $0.001 each for ScheduleSign and ScheduleDelete ([fees.mdx L117-L119](https://github.com/hashgraph/hedera-docs/blob/e5694da33c2f7f2fa8758ebe3422d05e183c6a62/networks/fees.mdx#L117-L119)). "Fees are charged in HBAR, converted from USD at the live exchange rate", from a schedule that "may change" ([fees.mdx L204](https://github.com/hashgraph/hedera-docs/blob/e5694da33c2f7f2fa8758ebe3422d05e183c6a62/networks/fees.mdx#L204)).
- **Conclusion:** the network serves (b), (d), (e) and (f). Notification (c) is still outside it.

**Monero MMS over PyBitmessage (peer-to-peer store and forward)** ([monero-site MMS guide](https://github.com/monero-project/monero-site/blob/9fa09908cebb22db1c0c46b9fdf97f7988a13b3a/_i18n/en/resources/user-guides/multisig-messaging-system.md), commit `9fa09908`):
- The MMS exchanges "key sets and sync data between wallets" (L62). It "encrypts any message contents itself as well", on top of Bitmessage, where "it's completely invisible who sends messages to whom" (L117).
- "PyBitmessage will keep messages for up to 2 days" (L135).
- "The manager receives from all other signers their addresses over channels outside the MMS" (L352).
- Monero wallets also need "multisig sync data" exchanged after sending or receiving (L90).
- Current use and PyBitmessage's health are **[UNKNOWN]**.
- **Conclusion:** setup (a) needed a second channel, and offline holding (d) lasts 2 days.

**WalletConnect relay (a wallet-to-app mailbox)** ([walletconnect-specs, commit `ecbbf6e1`](https://github.com/WalletConnect/walletconnect-specs/tree/ecbbf6e114687812fd0366fb59dff8c0a8e3c9ec/docs/specs)):
- It "routes messages between clients using publish-subscribe pattern with topic-based routing" (servers/relay/readme.md).
- Each message carries a `ttl`, "a storage duration for the message to be cached server-side in **seconds**" (relay-server-rpc.md L14).
- Clients authenticate with a JWT signed by an Ed25519 key (relay-client-auth.md L13-L25). Envelopes use ChaCha20-Poly1305 (crypto-envelopes.md L13-L37).
- **Conclusion:** it connects a wallet to an application. No multisig product using it between members was found **[UNKNOWN]**.

**Not checked:** Aptos and Sui native multisig, BitGo, Copper, Hyperliquid, and wallet-level Tron and XRPL coordinators.

## 15. Mechanisms table

The rows below come from §1-§14 of this file, and each row names its section.

| Mechanism | Section | Transport | Who runs it | Cost | Trust | Privacy | Availability | What "done" means | Adoption | Functions served |
|---|---|---|---|---|---|---|---|---|---|---|
| Safe Transaction Service | §1.1, §1.3, §1.4 | Hosted REST API (`/tx-service/...`) for EIP-712 `SafeTx` signatures; web app, CLI `tx-service` mode, RabbitMQ, webhooks | Safe (`api.safe.global`, S3 web UI); open source to self-host (node + tracing or L2 events, web, Celery, Flower, RabbitMQ) | Unauthenticated free (up to 2 req/s); Builder free (50K calls, 5 req/s); Growth €199/month (1M calls, 15 req/s); Scale from €499/month (3M calls); executor pays gas unless Safe refunds | Service and contract check signatures; UI/service sets what owners see (compromised S3 web JS/dev machine led to $1.5 billion Bybit theft; WazirX ~$230 million; Radiant) | Pending proposals, signers, signatures, and `submissionDate` readable by anyone without API key; unexecuted rivals stay visible | One hosted service per chain; the status feed lists 7 incidents from July to November 2026, each resolved the same day (§1.1); phased rollout after Bybit paused Ledger integration | `execTransaction` executed on chain with signatures sorted by owner; median 118.6 h on one 4-of-8 Safe | $1T+ transaction volume, $60B+ assets, 60M+ accounts ([safe.global](https://safe.global/), vendor figure); multisig accounts **[UNKNOWN]** | (b), (c), (d), (e), (g) |
| `approveHash` | §1.2, §1.4 | On-chain `approveHash(hash)` call; full transaction fields still travel off chain | Safe contract on chain | One chain transaction with gas per approving owner | Contract enforces approval; permanent with no revocation (cancel only by using nonce); separates hash from content | Public and permanent on chain | not found | `execTransaction` on chain using `v == 1` pre-approval or sender approval | not found | (e) |
| Gnosis MultiSigWallet | §1.2 | All on chain: `submitTransaction` stores full transaction, owners call `confirmTransaction` | On-chain contract (repository archived) | not found | On-chain contract | not found | Repository archived; contract on chain | Threshold-reaching `confirmTransaction` executes at once | not found | (b), (d), (e), (f) (from §1.2 text; not in §1.4 table) |
| PSBT by hand (Sparrow, Specter, Caravan) | §2.1, §2.3, §2.6 | `.psbt` binary or Base64 files, QR codes, SD card, hex copy; Specter serves pending PSBTs on its instance | Members themselves; Caravan hosted on GitHub by Unchained Capital; Specter self-hosted around Bitcoin Core | not found | Coordinator-supplied config risks; Specter API requires wallet auth | No central server for Sparrow/Caravan; Specter holds pending PSBTs on its instance | Members hold offline state; Caravan is stateless; whether groups share one Specter instance is **[UNKNOWN]** | Any member combines signatures and broadcasts on chain | not found | (b), (e), (f), (g); Specter also (d) |
| BSMS | §2.2, §2.6 | `.bsms` records and `.dat` encrypted files (AES-256-CTR + HMAC-SHA256); out-of-band `TOKEN` (nonce via decimal, BIP-39 words, or QR) | Coordinator and Signers (BIP-129 standard, status Complete) | not found | Signer must verify its key is in the descriptor record; token travels out of band | Optional encryption with out-of-band `TOKEN` | Out-of-band files kept by participants | Signers verify keys and persist descriptor record (setup only) | not found | (a) |
| BC-UR and BBQr | §2.4, §2.6 | Animated QR codes over one air-gapped hop: BC-UR (fountain codes) and BBQr (alphanumeric QR, 8-byte header, up to 500k) | Local wallet software and air-gapped signing devices | not found | No wireless networking on hardware wallet; depends on device verification | Local optical hop in the same room | Same-room hop only; does not move data between remote members | QR payload scanned and decoded (2,953 bytes in one Version 40 binary QR, or multi-part) | not found | (b), (e) across one local hop |
| Nunchuk on Matrix | §2.3, §2.6 | Matrix room per group with `io.nunchuk.*` events carrying full PSBTs; air-gap PSBTs via file/QR | Matrix homeserver and Nunchuk app (about 2022 to February 2025) | not found | Matrix E2EE with separate Matrix encryption keys | End-to-end encrypted Matrix room | Key loss on device switch/reinstall and varying cross-platform Matrix SDK reliability; replaced Feb 2025 | Member broadcasts transaction and posts `.broadcast` event | not found | (a), (b), (c) **[ASSUMPTION]**, (d), (e), (g) |
| Nunchuk Group Wallet | §2.3, §2.6 | Encrypted PSBTs uploaded under txid hash; server-sent events (`/events/sse`) and device push (`/devices/register`) | Nunchuk server (from February 2025) | Free for all users; paid assisted tier adds platform key (price not found) | Encrypted with PBKDF2 key from Output Descriptors; today the BSMS file alone opens the channel | Server stores ciphertext only and deletes broadcast transactions | Hosted by Nunchuk; BSMS file recovers channel | Member broadcasts (or paid platform key auto-broadcasts); server deletes broadcast transaction | not found | (b), (c), (d), (e); paid tier also (f) |
| Unchained | §2.3, §2.6 | Hosted web platform, email, notification bell, and client verification video for co-signing | Unchained (hosts platform and holds one key) | Vaults $250/vault/year; Signature for Business $7,500/year or $2,000/quarter | Unchained holds one key; multiple team members review verification video before co-signing | Platform sees vault, proposals, and verification video | Unchained typically signs within three business days based on volume and availability | Client authors and broadcasts transaction after email confirmation of Unchained signature | not found | (a), (b), (c), (d), (e), (g) |
| Casa | §2.3 | Hosted app; how proposals move inside Casa's app is **[UNKNOWN]** | Casa (hosts app and holds one recovery/co-signing key) | Standard $250/yr (3-key); Premium $2,100/yr (5-key); Private Client $7,500/yr (5-key or 6-key) | Casa holds one key for recovery or co-signing | not found | not found | not found | not found | **[UNKNOWN]** |
| Liana Connect | §2.3, §2.6 | Optional hosted REST API (`/psbts`, `/members`, `/invitations/{id}/accept`) and email invites; Liana Business adds WebSocket | Wizardsardine servers | **[UNKNOWN]** | Server holds raw `bitcoin::Psbt` and can read pending PSBTs; Business identifies users by email | Backend can read pending PSBTs and knows member emails | not found | Member finalizes and broadcasts; server and chain keep record | not found | (a), (b), (d), (e), (g); (c) **[UNKNOWN]** |
| Smart Vaults | §2.3, §2.6 | Nostr relays with custom event kinds (9288–9295) for keys, policies, proposals, approvals, completions | Nostr relays and Smart Vaults client (formerly Coinstr) | not found | AES-encrypted with 32-byte key; README warns ALPHA state, use at own risk | Payloads AES-encrypted; relays see event metadata | Last commit 2024-04-11; `smartvaults.io` failed TLS on 2026-12-05; whether service still runs is **[UNKNOWN]**; approvals expire after 7 days | Completed-proposal event and transaction on chain | not found | (a), (b), (c), (d), (e), (f), (g) |
| BIP-77 directory | §2.5 | Two-party async E2E-encrypted PSBT messages sent via Oblivious HTTP (OHTTP) to store-and-forward directory | Untrusted third-party directory server | not found | Untrusted directory; E2E encrypted; OHTTP prevents linking requests to client IP addresses | E2E encrypted; OHTTP hides IPs; messages padded to 7,168 bytes and OHTTP requests to 8,192 bytes | Draft BIP; directory stores messages asynchronously | not found | not found | (b), (d), (e) (from §2.5 text; two-party) |
| Bisq mailbox | §2.5 | P2P network `MailboxStoragePayload` (typically 2000-3000 bytes) for offline trade or dispute messages | Bisq P2P network nodes | not found | Sender can add payload; only receiver can remove it | not found | Stored on P2P network with 15-day TTL | Receiver removes payload (or 15-day TTL expires) | not found | (d) (from §2.5 text) |
| Squads v4 | §3 | On-chain Solana transaction + `Proposal` accounts; vote transactions; Squads web app | On-chain Solana program (immutable: no upgrade authority, §3); Squads Labs runs web app | Chain fee per vote; rent reclaimed on close only if `rent_collector` set; creation fee 0 lamports on mainnet (§3) | Program enforces threshold, roles, and time lock (up to 3 months); UI/phished durable-nonce approvals led to ~$285.3M Drift exploit (full post-mortem **[UNKNOWN]**) | Proposals and votes are public on chain | On chain; config change makes prior proposals stale; push/email notice **[UNKNOWN]** | `vaultTransactionExecute` after threshold and time lock, or `Rejected` / `Cancelled` | 450+ teams, over $15 billion in value ([squads.xyz/multisig](https://squads.xyz/multisig), vendor figure) | (a), (b), (c) (app; push/email **[UNKNOWN]**), (d), (e), (f), (g) |
| Cosmos CLI `multisign` | §4.1, §4.4 | Unsigned `--generate-only` JSON and signature files passed out of band; combined via `tx multisign` (amino-json only) | Members locally with Cosmos SDK CLI | not found | Bound to account number and sequence; another account tx voids collected signatures | Out-of-band files until broadcast | Left to members; no offline store | Anyone combines with `multisign` and broadcasts on chain | not found | (a), (f), (g) (via chain) |
| cw3 and DAO DAO | §4.2, §4.4 | On-chain CosmWasm proposals and votes; open-source UI hosted at `daodao.zone` | CosmWasm contracts on chain; UI at `daodao.zone` | Chain fee per proposal and per vote paid by sender | Contract enforces voter set/membership and proposal expiry | Proposals and votes are public on chain | On chain; `daodao.zone` failed to connect on 2026-12-05 (**[UNKNOWN]** cause) | Executed by anyone once Passed (or closed on expiry) | **[UNKNOWN]** | (a), (b), (c), (d), (e), (f), (g) |
| x/group | §4.3, §4.4 | On-chain SDK module proposals and votes; executed via `Msg/Exec` or `TRY_EXEC` | Chain module (SDK v0.55.2 moved it under `enterprise/` with Source Available Evaluation License) | Commercial use requires separate license; tx fees not found | Module enforces group, decision policy, voting window, and execution periods | Public on chain | Proposals and votes stored on chain until pruned after tally or voting end | Executed via `Msg/Exec` or `TRY_EXEC`, or pruned at voting end | not found | (a), (b), (d) (until pruned), (e), (f), (g) (events only); (c) **[UNKNOWN]** |
| pallet-multisig with Multix | §5 | On-chain `approve_as_multi` (hash) and `as_multi` (full call); Multix indexes block pointers and fetches call from archive node | Polkadot/Substrate chain pallet; Multix indexer and web front end (`multix.cloud`) | Extrinsic fees + refundable deposit by first approver (Relay: 20.088 DOT + 0.032 DOT/threshold; Asset Hub: 1/100th) | Chain enforces membership/threshold; only depositor can cancel; execution needs archive node or off-chain call data | Approvals, call hash, and posted calls are public on chain | On chain + archive nodes; Multix push/email notice **[UNKNOWN]** | Final `as_multi` executes call and returns deposit | **[UNKNOWN]** | (a), (b), (c) (Multix UI; push/email **[UNKNOWN]**), (d), (e), (f), (g) |
| Cardano shared CBOR | §6 | Partially signed CBOR blob or witness files passed by hand out of band | Members' own wallets (`cardano-wallet`, CLI) with shared native script | Signing free; transaction fee paid at submission | Native script held by all members enforces setup | Out of band until submitted | Members hold proposals while offline | Submitted and on chain | **[UNKNOWN]** | (a), (e), (f), (g) |
| Round Table | §6 | Policy and transaction CBOR inside URLs; signatures synced via GUN peers (`NEXT_PUBLIC_GUN`) | Deployer configures GUN peers and submission node; ADAO Community repo (last commit 2023-09-06) | Signing free; transaction fee paid at submission | Native script enforces wallet; GUN peer sees transaction and witnesses | GUN peers see relayed transaction and witnesses; URL holds policy/CBOR | Depends on deployer's GUN peers; last commit 2023-09-06 | Any member submits via configured node onto chain | **[UNKNOWN]** | (a), (b), (d), (e), (f), (g) |
| Refractor | §7 | Pending transactions uploaded to web service; direct web link for signing; server merges signatures; optional callback URL | Hosted at `refractor.space`; open source with MongoDB, file-system, or in-memory storage | Free | Server validates and merges signatures and reads on-chain multisig scheme | Anyone with the direct web link can see the pending transaction | Hosted until signed and executed or uploader's expiration date | On-chain execution (auto-submit or manual) or callback receives signed tx | **[UNKNOWN]** | (b), (c), (d), (e), (f) |
| StellarGuard | §7 | Hosted co-signer with 2FA; operation and flow details **[UNKNOWN]** | StellarGuard (`stellarguard.me`); last commit 2025-02-17 | not found | Co-signer with 2FA; details **[UNKNOWN]** | not found | `stellarguard.me` served an app shell on 2026-12-06; operation **[UNKNOWN]** | **[UNKNOWN]** | not found | **[UNKNOWN]** |
| SEP-7 | §7 | Signed `web+stellar:tx?xdr=…` URI (`chain` wrapper when forwarded) and HTTP `POST` to `callback` | Active standard (version 2.1.0) delegated to wallet backend or third-party coordinator | not found | Forwarding coordinator re-signs URI with its `origin_domain` and puts original in `msg`; signers must read both | not found | Depends on coordinator backend | Coordinator collects callbacks and submits to network | not found | (a), (b), (c), (d), (e), (f) (via coordinator + URI/callback) |
| TzSafe | §8, §9 | On-chain contract entry points `create_proposal`, `sign_proposal`, `resolve_proposal` (TZIP-27) | Tezos contract (last pushed 2024-04-03); UI repo (`tzsafe-ui`, 2024-11-28); current app host **[UNKNOWN]** | Chain fee per approval plus storage held until resolved | On-chain contract enforces owners and threshold | Approvals are public on chain | Contract on chain; app host **[UNKNOWN]** | `resolve_proposal` (executed, rejected, or expired), freeing storage | not found | (a), (b), (d), (e), (f), (g) (events/past ops); (c) **[UNKNOWN]** |
| Tezos native BLS | §8, §9 | Proposal and BLS shares travel off chain; combined via `octez-client` or RPC into one operation | Octez protocol S tz4 accounts; any party aggregates off chain | One on-chain operation fee after aggregation | N-of-N aggregates tz4 keys with no trusted party; M-of-N requires trusting the secret-share dealer | Chain sees only one aggregated signature | Off-chain transport/holding left to participants | Aggregated signature injected as one on-chain operation | not found | (a), (f), (g) |
| NEAR multisig | §9 | On-chain `FunctionCall` `AccessKey` calls (`add_request`, `confirm`, `delete_request`) on multisig account | Multisig contract on NEAR account | Gas per confirmation drawn from the multisig account, as NEAR's docs confirm (§9) | Contract enforces K-of-N access keys and 12-request/15min cooldown | Requests and confirmations are public on chain | On-chain contract state; notice (c) **[UNKNOWN]** | Confirming call reaching K executes and removes request from state (or `delete_request`) | **[UNKNOWN]** | (a), (b), (d), (e), (f), (g) (past txs); (c) **[UNKNOWN]** |
| XRPL multisign | §10 | On-chain `SignerListSet` (1–32 weighted addresses); autofilled transaction JSON passed off chain, signed, combined, and submitted | XRPL ledger; external tools/users pass JSON (no tool checked **[UNKNOWN]**) | Base fee × (1 + Number of Signatures Provided) | Other account transactions invalidate sequence number unless tickets are used | Signatures sit in final tx, making signers public on chain | Holding and notice belong to external tool (**[UNKNOWN]**) | Validated in an XRPL ledger | not found | (a), (f), (g); (c), (d) **[UNKNOWN]** |
| Tron | §11.1 | On-chain `owner`/`active` permissions (weights, threshold); hex string passed across CLIs (`addTransactionSign`) | Tron chain; CLIs/users pass hex (wallet/explorer holding services **[UNKNOWN]**) | 100 TRX to modify permissions; +1 TRX for 2 or more signatures (adjustable) | Chain enforces weights/threshold; 24-hour expiration from head block timestamp | not found | Must finish within 24 hours; holding services **[UNKNOWN]** | Broadcast manually within 24 hours onto chain | not found | (a), (b), (e), (f); (c), (d) **[UNKNOWN]** |
| Algorand | §11.2 | Ordered addresses, threshold, version (`msig` template) + transaction blob passed sequentially or in parallel and merged off chain | Participants off chain; Algorand verifies merged sub-signatures | not found | Signing agent or tx needs full multisig composition | not found | No native store; `MaxTxnLife` 1,000 rounds (about 47 min at the measured 2.8 s per round) **[ASSUMPTION: consensus versions copy earlier parameters unless changed]** | Merged and submitted within 1,000 rounds | not found | (a), (b), (e), (f) |
| frostd | §12 | JSON-HTTP server with per-participant message queues for E2E-encrypted FROST sessions | Self-hosted (`cargo install` + TLS/HTTPS); two projects document public relays, not probed (§12) | not found | Key pairs enforce who messages whom; E2E encrypted; Least Authority demo audit linked | Server sees who talks to whom and when, not message contents | In-memory state lost on restart; 24-hour `SESSION_TIMEOUT`, 1-hour token, 10-second challenge | Coordinator closes session (nothing persists afterwards) | not found | (b), (d), (e) (for up to 24 hours); (a), (f) on coordinator |
| Fireblocks | §13 | Requests pass through Fireblocks Policy, Configuration, Signing, and Approval Services (+ optional customer HTTPS Callback Handler) | Fireblocks SaaS (holds two thirds of shares, customer one third) or Hosted MPC (customer deploys 3 Co-Signers) | Sales pricing **[UNKNOWN]** | Separate per-user approval keys + vendor policy/approval service; BitForge (Aug 2023) found zero-day bugs in GG18/GG20 elsewhere | Chain sees one key and one signature; vendor holds group and records | Vendor services (Multichain July 2023 showed server/key-control risk) | Approved, MPC-signed across 3 Co-Signers, and submitted as one signature | not found | (a), (b), (c), (d), (e), (g) |
| Hedera scheduled transactions | §14 | On-chain scheduled transaction collecting signatures publicly on Hedera network | Hedera network | Base fees $0.01 per ScheduleCreate and $0.001 per ScheduleSign, paid in HBAR (§14) | Network enforces required signatures and expiry; undeletable without admin key | Signatures collected publicly on the network | Held on network up to 62 days | Automatically executes when minimum signatures arrive, or expires (up to 62 days) | not found | (b), (d), (e), (f) |
| Monero MMS | §14 | Key sets, tx data, and post-tx sync data exchanged over PyBitmessage; initial addresses sent outside MMS | Monero wallets + PyBitmessage P2P network | not found | MMS encrypts contents on top of Bitmessage; setup needs separate channel | Bitmessage hides who sends to whom; MMS encrypts contents | PyBitmessage keeps messages up to 2 days; current use and health **[UNKNOWN]** | Key sets, signatures, and post-tx sync data exchanged | **[UNKNOWN]** | (b), (d) (2 days), (e) |
| WalletConnect relay | §14 | Topic-based pub-sub relay routing ChaCha20-Poly1305 encrypted envelopes between wallet and app (Ed25519 JWT auth) | WalletConnect relay server | not found | Ed25519 JWT auth and ChaCha20-Poly1305 envelopes | Server routes by topic; payloads encrypted | Server-side cache per message `ttl` in seconds | Wallet-to-app message delivered or `ttl` expires (**[UNKNOWN]** multisig use) | **[UNKNOWN]** | **[UNKNOWN]** (connects wallet to app; no multisig use between members found) |

## 16. Lessons, stated as facts

These lessons state facts observed in §1-§14, with no recommendation.

1. **Large losses occurred through compromised or misleading signing interfaces and pre-signed approvals, while contract and protocol signature checks held (§1.1, §1.4, §3).**
   - In Bybit (21 February 2025, "approximately $1.5 billion", [IC3 I-022625-PSA](https://www.ic3.gov/PSA/2025/PSA250226)), JavaScript "hosted on the AWS S3 bucket serving Safe{Wallet}'s web interface" was "injected with malicious code manipulating transactions" ([Sygnia, 16 March 2025](https://www.sygnia.co/blog/sygnia-investigation-bybit-hack/)), and in Radiant (October 2024) "the front-end of Safe{Wallet} … displayed legitimate transaction data while malicious transactions were signed and executed in the background" ([Sygnia](https://www.sygnia.co/blog/sygnia-investigation-bybit-hack/); §1.1, §1.4).
   - In WazirX (July 2024, about $230 million), "there was a mismatch between the information displayed on Liminal's interface and what was actually signed" ([TechCrunch, 2024-07-18](https://techcrunch.com/2024/07/18/indias-wazirx-confirms-security-breach-after-230-million-suspicious-transfer/); §1.4).
   - In Drift (1 April 2026, "approximately $285.3M" on a "2-of-5 threshold configuration with zero timelock"), "the attacker induced two of five Security Council multisig signers to pre-sign malicious governance transactions through phishing or misleading signing requests", and "Durable nonces decouple signing from execution; pre-signed approvals persisted indefinitely, bypassing the implicit safety layer that short blockhash expiry normally provides." ([BlockSec, 3 April 2026](https://blocksec.com/blog/drift-protocol-incident-multisig-governance-compromise-via-durable-nonce-exploitation); §3).

2. **Pairing a web signing interface with a verification script still trusts the same hosted service unless run in interactive mode (§1.3, §1.4).**
   - A signer's device that cannot decode EIP-712 fields displays only a hash (§1.3).
   - Post-Bybit verification tooling states: "This Bash script relies on the Safe transaction service API, which requires transactions to be proposed and logged in the service before they can be retrieved.", and assumes trust in that API unless run "by enabling `--interactive` mode and verifying the calldata independently" ([safe-tx-hashes-util README L697-L707](https://github.com/pcaversaccio/safe-tx-hashes-util/blob/bc6f2dbc8d4fefa28fde1e16879d77326c2356e8/README.md#L697-L707); §1.3, §1.4).

3. **Hash-only on-chain approvals separate consent from transaction content, so execution depends on an off-chain channel or archive nodes (§1.2, §1.4, §5).**
   - Safe's `approveHash` records only the 32-byte hash (`approvedHashes[msg.sender][hash] = 1`), so the full transaction fields must still travel off chain for the executor to rebuild the hash (§1.2, §1.4).
   - In Polkadot's `pallet-multisig`, the `Multisigs` storage map is keyed by the call hash and does not store the call itself; intermediate approvals generally use `approve_as_multi`, which "only requires a hash of the call" ([L371-L391](https://github.com/paritytech/polkadot-sdk/blob/ab6dc25243abd566abec27f3024e80b104759edc/substrate/frame/multisig/src/lib.rs#L371-L391); §5).
   - Multix's indexer stores only a pointer (`blockHash`, `timestamp`, `callIndex`) ([schema.graphql L16-L22](https://github.com/ChainSafe/Multix/blob/2e80e7ec207a04b91675022fcf87d60e8787d05b/squid/schema.graphql#L16-L22)), so execution depends on an archive node (`archive_…_body`) or someone still holding the pasted call data (§5).

4. **Some on-chain approval designs have no revocation or restrict cancellation to one party, locking approvals or deposits until execution or nonce replacement (§1.2, §3, §5).**
   - Safe's `approveHash` states: "IMPORTANT: The approved hash stays approved forever. There's no revocation mechanism" ([Safe.sol L336-L345](https://github.com/safe-global/safe-smart-account/blob/bf943f80fec5ac647159d26161446ac5d716a294/contracts/Safe.sol#L336-L345)), leaving nonce consumption by another transaction as the only way to cancel (§1.2).
   - On Solana, "once a signer approves a durable nonce transaction, they cannot revoke their signature unless the nonce authority manually advances the nonce account." ([BlockSec, 3 April 2026](https://blocksec.com/blog/drift-protocol-incident-multisig-governance-compromise-via-durable-nonce-exploitation); §3).
   - In Polkadot's `pallet-multisig`, the first approver reserves `DepositBase` plus `threshold` times `DepositFactor` (20.152 DOT on the relay chain or 0.20152 DOT on Asset Hub at threshold 2) and only that depositor can cancel ([L504-L547](https://github.com/paritytech/polkadot-sdk/blob/ab6dc25243abd566abec27f3024e80b104759edc/substrate/frame/multisig/src/lib.rs#L504-L547)); if the depositor disappears, the deposit stays reserved until execution (§5).

5. **Hosted coordinators and public chains expose pending proposals and signer activity, while multi-party execution can span days (§1.1, §2.3, §7, §12).**
   - An unauthenticated query to Lido's LEGO Committee Safe ([lidofinance/docs](https://github.com/lidofinance/docs/blob/dcd7db4f922322dac23fd949d00ed82c0f787fbd/docs/multisigs/committees.md)) on `api.safe.global` returned 212 transactions (19 unexecuted), listing `owner`, `signature`, `signatureType`, and `submissionDate` per confirmation plus a left-behind rival at nonce 191; pending proposals, who signed, and when are readable by anyone (§1.1).
   - Across that 4-of-8 Safe's last 100 executed transactions (2023-02-10 to 2026-11-05), time from `submissionDate` to `executionDate` had a median of 118.6 h, p25 65.9 h, p75 233.8 h, p90 398.1 h, minimum 0.43 h, and maximum 2,374.9 h (§1.1).
   - Liana Connect's server stores raw PSBTs (`raw: bitcoin::Psbt`, [api.rs L365-L379](https://github.com/wizardsardine/liana/blob/5646a66553fa552a4698669a2c01a28abca40a2a/liana-connect/src/wallets/api.rs#L365-L379); §2.3), Refractor links let anyone holding the link see the pending transaction (§7), and Zcash's `frostd` encrypts payloads while still observing who talks to whom and when (§12).

6. **Every holding window and deadline found is bounded, from about a minute to 62 days (§2.3, §2.5, §3, §11.1, §11.2, §12, §14).**
   - The windows include 24 hours for `frostd` sessions (also lost on restart) and for a Tron transaction, about 47 minutes for Algorand's 1,000 rounds, and up to 62 days for Hedera scheduled transactions (§11.1, §11.2, §12, §14).
   - On Solana, ordinary transactions carry a recent blockhash and expire within 150 slots unless durable nonces are used ([Solana docs, durable-nonces.mdx L18-L20](https://github.com/solana-foundation/solana-com/blob/14537348c72053ef5cf46945762d2799679dbd78/apps/docs/content/docs/en/core/transactions/durable-nonces.mdx#L18-L20); §3).

   | Mechanism | Window | Section |
   |---|---|---|
   | Bitmessage | 2 days | §14 |
   | Smart Vaults | approvals expire after 7 days | §2.3 |
   | Bisq | 15 days | §2.5 |
   | frostd | 24-hour sessions | §12 |
   | Tron | 24 hours | §11.1 |
   | Algorand | 1,000 rounds, about 47 min at the measured 2.8 s per round | §11.2 |
   | Hedera | up to 62 days | §14 |

7. **Sequence-bound signatures are voided by any other activity on the same account during collection (§1.1, §3, §4.1, §10).**
   - In Cosmos CLI `tx multisign`, offline signers supply account number and sequence manually, so another transaction from the same account invalidates the signatures being gathered (§4.1, §4.4).
   - In XRP Ledger, "If you send any other transactions from the same account while you are collecting signatures, this transaction becomes invalid because you can't reuse or skip sequence numbers. If collecting signatures may take a while, you should use a ticket instead" ([send-a-multi-signed-transaction.md L86-L88](https://github.com/XRPLF/xrpl-dev-portal/blob/6da04d59c4ce2be1eb1bb40be3b87c1f454e8b6f/docs/tutorials/best-practices/key-management/send-a-multi-signed-transaction.md#L86-L88); §10).
   - In Safe, executing one transaction increments the nonce and causes the service to refuse rival proposals at that nonce (§1.1); in Squads, changing multisig configuration updates the stale index and marks earlier proposals stale (§3).

8. **Published standards cover the payload or group setup rather than the multi-party transport channel (§2.1, §2.2, §2.4, §2.5, §7).**
   - PSBT ([BIP-174 L32-L40](https://github.com/bitcoin/bips/blob/c597d68e983096f623817c9feb1692d46722eb89/bip-0174.mediawiki#L32-L40)) defines the transaction payload without naming a channel (§2.1), BSMS ([BIP-129 L10, L30](https://github.com/bitcoin/bips/blob/c597d68e983096f623817c9feb1692d46722eb89/bip-0129.mediawiki#L30)) covers setup only (§2.2), and animated-QR conventions (BC-UR and BBQr) cross one local hop to an air-gapped device rather than between remote members (§2.4).
   - Stellar's SEP-7 defines a signing URI with a `callback` URL and states: "_Supporting multisig accounts would require the wallet to have a backend service to support this coordination or to use a third-party service_." ([SEP-0007 L490-L505](https://github.com/stellar/stellar-protocol/blob/f00668e450b9df6f541061f78d104d095cce8ee9/ecosystem/sep-0007.md#L490-L505); §7).
   - BIP-77 (Async Payjoin) is the only specification found that defines an untrusted store-and-forward directory server (with OHTTP and padded 7,168-byte / 8,192-byte messages), and it is a "Draft" for two-party PSBT exchange rather than multisig ([BIP-77 L8, L28-L39, L82-L104](https://github.com/bitcoin/bips/blob/c597d68e983096f623817c9feb1692d46722eb89/bip-0077.md#L28-L39); §2.5).

9. **Forwarding signed SEP-7 requests through a multisig coordinator replaces the visible requester domain with the coordinator's (§7).**
   - SEP-7 forbids altering a signed request because "You cannot mutate a SEP-0007 request as it would break its signature" ([L127-L139](https://github.com/stellar/stellar-protocol/blob/f00668e450b9df6f541061f78d104d095cce8ee9/ecosystem/sep-0007.md#L127-L139); §7).
   - A forwarding coordinator therefore wraps and re-signs the request, putting its own domain in `origin_domain` and the original `origin_domain` inside `msg` ([L490-L505](https://github.com/stellar/stellar-protocol/blob/f00668e450b9df6f541061f78d104d095cce8ee9/ecosystem/sep-0007.md#L490-L505)), requiring signers to check both fields to see who started the request (§7).

10. **Separate channel keys caused device-recovery friction in Nunchuk, while deriving channel keys from the wallet descriptor turns the setup file into channel access (§2.3, §2.6).**
    - Nunchuk's Matrix phase relied on separate Matrix encryption keys, which Nunchuk described as "inconvenient and prone to issues when users switched devices or reinstalled the app", alongside Matrix SDKs that "varied in reliability across platforms" ([Nunchuk blog, 26 February 2025](https://nunchuk.io/blog/group-wallet); §2.3, §2.6).
    - Nunchuk replaced Matrix with Group Wallet on its own server, using PBKDF2 on Output Descriptors to derive a shared encryption key and group wallet ID ([blog](https://nunchuk.io/blog/group-wallet); §2.3).
    - Today, anyone holding the BSMS configuration file alone can rebuild the group's communication channel until a future "signed message" recovery measure is implemented ([blog](https://nunchuk.io/blog/group-wallet); §2.3, §2.6).

11. **Group setup `(a)` often requires a second channel outside the main transport (§2.2, §2.6, §14).**
    - In BSMS (BIP-129), when encryption is enabled, the Coordinator distributes a shared `TOKEN` out of band (decimal number, BIP-39 words, or QR code) separately from the `.bsms` and `.dat` files, and each Signer must verify "that its KEY is included in the descriptor record" ([L56-L66](https://github.com/bitcoin/bips/blob/c597d68e983096f623817c9feb1692d46722eb89/bip-0129.mediawiki#L56-L66), [L118-L156](https://github.com/bitcoin/bips/blob/c597d68e983096f623817c9feb1692d46722eb89/bip-0129.mediawiki#L118-L156); §2.2, §2.6).
    - In Monero's Multisig Messaging System (MMS), "The manager receives from all other signers their addresses over channels outside the MMS" ([monero-site MMS guide](https://github.com/monero-project/monero-site/blob/9fa09908cebb22db1c0c46b9fdf97f7988a13b3a/_i18n/en/resources/user-guides/multisig-messaging-system.md); §14).

12. **Reaching the approval threshold does not always execute the transaction, and pruning or rent reclamation removes proposal records from chain state (§1.1, §1.2, §3, §4.2, §4.3, §5, §8, §9, §14).**
    - Safe (§1.1), Squads (§3), CosmWasm `cw3` (§4.2), and Tezos TzSafe (§8) require a separate execution transaction after threshold, whereas Gnosis `MultiSigWallet` (§1.2), Polkadot `as_multi` (§5), NEAR `confirm` (§9), and Hedera scheduled transactions (§14) execute when the final approval arrives.
    - Reclaiming rent or pruning state—Squads closing accounts when `rent_collector` is set (§3), Cosmos `x/group` pruning after tally or voting expiry (§4.3), TzSafe `resolve_proposal` freeing storage (§8), and NEAR removing executed requests from `requests` (§9)—leaves the historical record `(g)` only in events or past transactions (§3, §4.3, §8, §9).

13. **Notification `(c)` is commonly left outside the core transport or storage mechanism (§1.4, §2.3, §2.6, §4.4, §6, §10, §11.1, §11.2, §14).**
    - Hedera scheduled transactions serve `(b)`, `(d)`, `(e)`, and `(f)` on the network while leaving notification `(c)` outside it (§14).
    - Safe relies on its web app queue, RabbitMQ events, or paid-plan webhooks ([safe.global/api](https://safe.global/api); §1.4), Nunchuk Group Wallet uses server-sent events and device push (§2.3), Unchained uses email and a notification bell (§2.3), and manual/CLI workflows leave `(c)` out of band (§2.6, §4.4, §6, §10, §11.1, §11.2).

14. **Single-signature cryptographic schemes hide the group on chain without removing off-chain coordination (§8, §12, §13).**
    - Tezos native BLS multisig accounts aggregate signatures off chain (`octez-client aggregate bls signatures` or `threshold bls signatures`) into one on-chain operation, leaving share transport off chain; M-of-N setups also require trusting the party splitting the unencrypted secret ([Octez docs, native_multisig](https://octez.tezos.com/docs/alpha/native_multisig.html); §8).
    - Zcash `frostd` routes end-to-end encrypted FROST messages through an HTTP server (§12), and Fireblocks MPC routes approvals and signing requests through vendor Policy, Configuration, Signing, and Approval services, keeping `(a)` and `(g)` in vendor records (§13).

15. **Hosted and open-source coordinators show operational, licensing, and maintenance shifts over time (§1.1, §2.3, §4.3, §6, §8).**
    - On 24 February 2026, Safe introduced authenticated API access and paid plans (Growth €199/month, Scale "From €499 / month", with webhooks on paid plans; [Safe blog, read 2026-12-05](https://safe.global/blog/introducing-authenticated-api-access-and-usage-based-plans), [safe.global/api](https://safe.global/api)), while self-hosting in its recommended configuration requires an Ethereum node, a tracing node (or Safe L2 event indexing), web, Celery worker, Celery beat, Flower, and RabbitMQ processes ([README](https://github.com/safe-global/safe-transaction-service/blob/8e6e057b5128b6992100d29907643d7af7169bfc/README.md); §1.1, §1.4).
    - In Cosmos SDK v0.55.2, `x/group` sits under `enterprise/` with a "Source Available Evaluation License" for non-commercial evaluation, testing, and educational use only ([enterprise/group/README.md L167-L173](https://github.com/cosmos/cosmos-sdk/blob/c65ac3c00905ba049e292a9a1e3370b931c4c5d0/enterprise/group/x/group/README.md#L167-L173); §4.3).
    - Several open-source coordinators showed older commits or broken endpoints: Smart Vaults' last commit was 2024-04-11 and `smartvaults.io` returned a TLS `"SEC_E_WRONG_PRINCIPAL"` error on 2026-12-05 (§2.3), Round Table's last commit was 2023-09-06 (§6), and TzSafe's contract and UI repositories were last pushed in 2024 (§8).

16. **The only adoption figures found in the surveyed sources are vendor claims for Safe and Squads (§1.1, §3, §4.2, §5, §6, §7, §9).**
    - Safe's homepage reports "$1T+ TRANSACTION VOLUME | $60B+ ASSETS | 60M+ ACCOUNTS" ([safe.global](https://safe.global/), read 2026-12-05), without stating how many accounts have multiple owners (§1.1).
    - Squads' site reports "Trusted by 450+ teams to secure over $15 billion in value" ([squads.xyz/multisig](https://squads.xyz/multisig), read 2026-12-05), while no adoption figures were found in the sources read for DAO DAO, Polkadot, Cardano, Refractor, or NEAR (§3, §4.2, §5, §6, §7, §9).

## 17. Unknowns

### Ethereum and EVM chains (§1)
- **Safe Transaction Service outage history before 31 July 2026 (§1.1):** **[UNKNOWN]** — checked [history.rss](https://status.safe.global/history.rss), which lists 7 incidents from 31 July to 30 November 2026; earlier records may sit on https://status.safe.global/, which is script-rendered and whose `/history.json` and `/api/v2/incidents.json` feeds returned HTTP 403.
- **Safe multisig account share (§1.1, §15):** **[UNKNOWN]** — checked [safe.global](https://safe.global/), which lists vendor totals of 60M+ accounts without stating how many have more than one owner.
- **`approveHash` availability and Gnosis `MultiSigWallet` cost and privacy (§1.2, §15):** not found — checked [Safe.sol L336-L345](https://github.com/safe-global/safe-smart-account/blob/bf943f80fec5ac647159d26161446ac5d716a294/contracts/Safe.sol#L336-L345) and [MultiSigWallet.sol L184-L240](https://github.com/gnosis/MultiSigWallet/blob/90639984c960d281bed3e0a5d56dd4adcb9407c4/contracts/MultiSigWallet.sol#L184-L240) (repository archived); adoption figures for both were also not found (§15).

### Bitcoin (§2)
- **Nunchuk on Matrix notification `(c)` (§2.6, §15):** **[ASSUMPTION]** that the Matrix client handles notifications — checked [nunchukmatriximpl.cpp](https://github.com/nunchuk-io/libnunchuk/blob/8e6480694e89494a8bfc3d1359894bb06ad88841/src/nunchukmatriximpl.cpp) and Nunchuk's [blog](https://nunchuk.io/blog/group-wallet); cost and adoption were not found (§15).
- **Nunchuk Group Wallet paid assisted tier price (§15):** price not found — checked [groupservice.cpp L209-L221, L371-L382](https://github.com/nunchuk-io/libnunchuk/blob/8e6480694e89494a8bfc3d1359894bb06ad88841/src/groupservice.cpp#L209-L221) and Nunchuk's [blog](https://nunchuk.io/blog/group-wallet); adoption was also not found (§15).
- **Specter Desktop shared-instance usage (§2.3, §15):** whether groups share one self-hosted instance in practice is **[UNKNOWN]** — checked Specter's [README L53](https://github.com/cryptoadvance/specter-desktop/blob/f368605eab467d98b609663f4820166194302419/README.md#L53) and `/v1alpha/wallets/<wallet_alias>/psbt` [API doc](https://github.com/cryptoadvance/specter-desktop/blob/f368605eab467d98b609663f4820166194302419/docs/api/ep_wallets_psbt.md); cost and adoption for PSBT-by-hand tools (Sparrow, Specter, Caravan), BSMS, and BC-UR/BBQr were not found (§15).
- **Casa proposal flow and operational details (§2.3, §15):** how proposals move inside Casa's app and which functions it serves are **[UNKNOWN]**, with privacy, availability, completion, and adoption not found — checked [casa.io/pricing](https://casa.io/pricing) for prices only; Casa's flow pages were not located.
- **Liana Connect price, notifications `(c)`, availability, and adoption (§2.3, §2.6, §15):** price and notification `(c)` mechanisms are **[UNKNOWN]**, and availability and adoption were not found — checked [CHANGELOG L497-L527](https://github.com/wizardsardine/liana/blob/5646a66553fa552a4698669a2c01a28abca40a2a/CHANGELOG.md#L497-L527), [backend/mod.rs](https://github.com/wizardsardine/liana/blob/5646a66553fa552a4698669a2c01a28abca40a2a/liana-gui/src/services/connect/client/backend/mod.rs), [api.rs L365-L379](https://github.com/wizardsardine/liana/blob/5646a66553fa552a4698669a2c01a28abca40a2a/liana-connect/src/wallets/api.rs#L365-L379), and [WSS_BUSINESS.md](https://github.com/wizardsardine/liana/blob/5646a66553fa552a4698669a2c01a28abca40a2a/liana-connect/WSS_BUSINESS.md); no price page was located.
- **Smart Vaults service status (§2.3, §15):** whether the web app or its Nostr relays still run is **[UNKNOWN]** — checked [smartvaults/smartvaults](https://github.com/smartvaults/smartvaults) (not archived; last push 2024-06-01; last commit 2024-04-11; README holds only an ALPHA warning) and https://smartvaults.io/, which failed TLS with a wrong-principal certificate error on 2026-12-05; cost and adoption were not found (§15).
- **Unchained, BIP-77 directory, and Bisq mailbox gaps (§2.5, §15):** cost and adoption for BIP-77 and Bisq (plus BIP-77 completion, Bisq privacy, and Unchained adoption) were not found — checked [BIP-77 L8, L28-L39, L82-L104](https://github.com/bitcoin/bips/blob/c597d68e983096f623817c9feb1692d46722eb89/bip-0077.md#L28-L39) and [MailboxStoragePayload.java L47-L60](https://github.com/bisq-network/bisq/blob/94fe0f3e5618ccb7255c4c7d4bf097663273dd1a/p2p/src/main/java/bisq/network/p2p/storage/payload/MailboxStoragePayload.java#L47-L60).

### Solana (§3)
- **Drift full post-mortem (§3, §15):** **[UNKNOWN]** — checked [BlockSec, 3 April 2026](https://blocksec.com/blog/drift-protocol-incident-multisig-governance-compromise-via-durable-nonce-exploitation) and [Crypto Times](https://www.cryptotimes.io/2026/04/03/drift-protocol-exploit-linked-to-compromised-multisig-signers-squads/); CoinDesk (`https://www.coindesk.com/tech/2026/04/02/how-a-solana-feature-designed-for-convenience-let-an-attacker-drain-usd270-million-from-drift`, HTTP 429) and The Block (`https://www.theblock.co/post/396183/drift-280m-exploit-zachxbt-circle`, HTTP 403) returned errors.
- **Squads push or email notifications `(c)` (§3, §15):** **[UNKNOWN]**, not checked. The sources read for §3 were the Squads v4 program source ([proposal.rs L9-L27](https://github.com/Squads-Protocol/v4/blob/3a39735d0c56249bf2ce4b16b3229d7be87ad55f/programs/squads_multisig_program/src/state/proposal.rs#L9-L27), [state/multisig.rs L158-L166](https://github.com/Squads-Protocol/v4/blob/3a39735d0c56249bf2ce4b16b3229d7be87ad55f/programs/squads_multisig_program/src/state/multisig.rs#L158-L166)) and [squads.xyz](https://squads.xyz/) / [squads.xyz/multisig](https://squads.xyz/multisig).

### Cosmos (§4)
- **Cosmos CLI `multisign` cost and adoption (§4.1, §15):** not found — checked [tx_multisign.go L32-L58, Cosmos SDK v0.55.2](https://github.com/cosmos/cosmos-sdk/blob/c65ac3c00905ba049e292a9a1e3370b931c4c5d0/x/auth/client/cli/tx_multisign.go#L32-L58).
- **DAO DAO site reachability and `cw3` / DAO DAO adoption (§4.2, §15):** why https://daodao.zone/ timed out (curl error 28 on 2026-12-05) and adoption are **[UNKNOWN]** — checked [cw3-fixed-multisig README L26-L45, cw-plus v2.0.0](https://github.com/CosmWasm/cw-plus/blob/d91c70ea53acf2ac694efa343f3697e7cd165534/contracts/cw3-fixed-multisig/README.md#L26-L45), [dao-contracts README L20-L32](https://github.com/DA0-DA0/dao-contracts/blob/f2b580b5589c859f818ca95af41328638d06c2b8/README.md#L20-L32), [dao-dao-ui README L6, L67](https://github.com/DA0-DA0/dao-dao-ui/blob/57722561fc717197683f5bdda26bce0f463ad9e0/README.md#L6), and https://daodao.zone/ (where adoption figures may sit).
- **Cosmos `x/group` notifications `(c)`, transaction fees, and adoption (§4.3, §4.4, §15):** notification `(c)` is **[UNKNOWN]**, and transaction fees and adoption were not found — checked [x/group README L13, SDK v0.55.2](https://github.com/cosmos/cosmos-sdk/blob/c65ac3c00905ba049e292a9a1e3370b931c4c5d0/enterprise/group/x/group/README.md#L13) and [enterprise/group/README.md L167-L173](https://github.com/cosmos/cosmos-sdk/blob/c65ac3c00905ba049e292a9a1e3370b931c4c5d0/enterprise/group/README.md#L167-L173).

### Polkadot and Substrate (§5)
- **Multix push or email notifications `(c)` and Polkadot multisig adoption (§5, §15):** **[UNKNOWN]** — checked [pallet-multisig lib.rs, polkadot-stable2611](https://github.com/paritytech/polkadot-sdk/blob/ab6dc25243abd566abec27f3024e80b104759edc/substrate/frame/multisig/src/lib.rs), `polkadot-fellows/runtimes` v2.7.0, and Multix ([README L5-L11](https://github.com/ChainSafe/Multix/blob/2e80e7ec207a04b91675022fcf87d60e8787d05b/README.md#L5-L11), [PendingTxContext.tsx L59-L69, L135-L143](https://github.com/ChainSafe/Multix/blob/2e80e7ec207a04b91675022fcf87d60e8787d05b/packages/ui/src/contexts/PendingTxContext.tsx#L59-L69)) at https://multix.cloud.

### Cardano (§6)
- **Eternl multisig documentation and Catalyst delivery status (§6):** **[UNKNOWN]** — no Eternl multisig documentation was found; checked the [lidonation page title](https://lidonation.com/en/proposals/eternl-accessible-multi-sig-f10-f10) for Project Catalyst Fund 10, whose delivery status could not be read from the page.
- **Cardano multisig adoption (§6, §15):** **[UNKNOWN]** — checked [cardano-wallet, Shared wallets, L327-L362 of the page text](https://cardano-foundation.github.io/cardano-wallet/user/common-use-cases/shared-wallets.html) and Round Table's [README L1-L37](https://github.com/ADAOcommunity/round-table/blob/ce1963822e3021230a885fd3ffd250ef8332c3ef/README.md#L30-L37).

### Stellar (§7)
- **StellarGuard operation, completion, cost, privacy, and adoption (§7, §15):** current operation, flow details, completion, and functions served are **[UNKNOWN]**, and cost, privacy, and adoption were not found — checked [README L3](https://github.com/stellarguard/stellarguard/blob/0d687bcfa5c4e49c7dd5d5b6afbd5c9d636fd5cd/README.md#L3) and https://stellarguard.me/, which served only an app shell on 2026-12-06.
- **Refractor adoption and SEP-7 cost, privacy, and adoption (§7, §15):** Refractor adoption is **[UNKNOWN]**, and SEP-7 cost, privacy, and adoption were not found — checked [refractor.space](https://refractor.space/) and [SEP-0007 L7-L10](https://github.com/stellar/stellar-protocol/blob/f00668e450b9df6f541061f78d104d095cce8ee9/ecosystem/sep-0007.md#L7-L10).

### Tezos (§8)
- **TzSafe hosting, notifications `(c)`, and adoption (§8, §9, §15):** who hosts the TzSafe app today and how notifications `(c)` work are **[UNKNOWN]**, and adoption for TzSafe and Tezos native BLS was not found (§15) — checked TzSafe's [README L2-L4, release-0.3](https://github.com/marigold-dev/tzsafe/blob/a729e5e22c964f59cdfbbe9a3781130f3dc578b2/README.md#L2-L4), `marigold-dev/tzsafe` and `marigold-dev/tzsafe-ui` GitHub metadata, and [Octez docs, native_multisig](https://octez.tezos.com/docs/alpha/native_multisig.html).

### NEAR (§9)
- **NEAR multisig key allowance, notifications `(c)`, and adoption (§9, §15):** whether `near/core-contracts` multisig gives member `FunctionCall` `AccessKey`s a finite `allowance`, how notifications `(c)` work, and adoption are **[UNKNOWN]** — checked [core-contracts multisig README](https://github.com/near/core-contracts/blob/1b0436c96379c63aee7d2429c6d5d24019031ab8/multisig/README.md), [gas.mdx L175](https://github.com/near/docs/blob/85b2b902c62b0afd9d2e1e2614eeaeafdace6ea2/protocol/transactions/gas.mdx#L175), and [access-keys.mdx L110](https://github.com/near/docs/blob/85b2b902c62b0afd9d2e1e2614eeaeafdace6ea2/protocol/accounts-contracts/access-keys.mdx#L110).

### XRP Ledger (§10)
- **XRPL external holding and notification tools `(c, d)`, and adoption (§10, §14, §15):** **[UNKNOWN]**: no wallet-level XRPL coordinator was checked (§14), and adoption was not found. The sources read were XRPL's developer docs ([multi-signing.md L22-L32](https://github.com/XRPLF/xrpl-dev-portal/blob/6da04d59c4ce2be1eb1bb40be3b87c1f454e8b6f/docs/concepts/accounts/multi-signing.md#L22-L32), [send-a-multi-signed-transaction.md L82](https://github.com/XRPLF/xrpl-dev-portal/blob/6da04d59c4ce2be1eb1bb40be3b87c1f454e8b6f/docs/tutorials/best-practices/key-management/send-a-multi-signed-transaction.md#L82), [transaction-cost.md L31](https://github.com/XRPLF/xrpl-dev-portal/blob/6da04d59c4ce2be1eb1bb40be3b87c1f454e8b6f/docs/concepts/transactions/transaction-cost.md#L31)).

### Tron and Algorand (§11)
- **Tron wallet or explorer holding services `(c, d)`, privacy, and adoption (§11.1, §14, §15):** **[UNKNOWN]**: no wallet-level Tron coordinator was checked (§14), and privacy and adoption were not found. The sources read were Tron's documentation ([wallet-cli multisig concepts L9-L23](https://github.com/tronprotocol/documentation-en/blob/785200645caca820f62fb52fda964efc677cd550/docs/clients/wallet-cli/java/concepts/multisig.md#L9-L23), [broadcasttransaction.md L89-L91](https://github.com/tronprotocol/documentation-en/blob/785200645caca820f62fb52fda964efc677cd550/docs/api/http/tx-build-and-broadcast/broadcasttransaction.md#L89-L91), [multi-signatures.md L157-L164](https://github.com/tronprotocol/documentation-en/blob/785200645caca820f62fb52fda964efc677cd550/docs/mechanism-algorithm/multi-signatures.md#L157-L164)).
- **Algorand `MaxTxnLife` across later protocol versions, cost, privacy, and adoption (§11.2, §15):** **[ASSUMPTION]** that later consensus versions inherit `MaxTxnLife` = `1000` rounds unless changed (and §11.2 notes the wall-clock length was not measured directly, while computing about 47 minutes from measured mainnet round times); cost, privacy, and adoption were not found — checked [go-algorand v5.1.1-stable consensus.go L74-L79, L907](https://github.com/algorand/go-algorand/blob/0cb826e3fb62ccb5666cbb1552d840585ac3cfe5/config/consensus.go#L74-L79), [signatures.md, commit `2d0b80e8`](https://github.com/algorandfoundation/docs/blob/2d0b80e81dbddf533612924f5da9ac09a4ea3911/docs/get-details/transactions/signatures.md#L44-L84), and `https://mainnet-api.algonode.cloud` round headers.

### Zcash (§12)
- **Live status of public `frostd` relays, cost, and adoption (§12, §15):** whether the two documented public relays run today was not checked (no request sent to either host), and cost and adoption were not found — checked [FROST book, server.md L1-L22](https://github.com/ZcashFoundation/frost/blob/0966bd1529aa062ad3b621af99e277f976b1c0f0/book/src/zcash/server.md#L1-L22), [state.rs L1-L55](https://github.com/ZcashFoundation/frost-tools/blob/53df99c2bd61f7cb60a0d1f634822a76be3799cf/frostd/src/state.rs#L1-L55), [frostd-relay.md L1-L8](https://github.com/rotkonetworks/zcli/blob/96ff05a660b42ee53ee7089c2c4c02d50c254d16/deploy/frostd-relay.md#L1-L8) (`relay.zafu.pro`), and [README.md L3](https://github.com/atmospherelabs-dev/zipher-app/blob/0172a90e65c3f0e135e4495b09d6d3e3c07e6785/deploy/frostd/README.md#L3) (`frost.atmospherelabs.dev`).

### MPC and threshold custody (§13)
- **Fireblocks pricing and adoption (§13, §15):** pricing is **[UNKNOWN]** (through sales) and adoption was not found — checked [Hosted MPC Overview](https://support.fireblocks.io/hc/en-us/articles/12901739472924-Hosted-MPC-Overview) and [Co-signer architecture overview](https://developers.fireblocks.com/docs/cosigner-architecture-overview).
- **BitGo and other custody providers (§13, §14):** BitGo (architecture, coordination flow, failures, and pricing), Copper, and Hyperliquid were not checked.

### Other systems and unchecked ecosystems (§14)
- **Hedera scheduled transactions adoption (§14, §15):** not found — checked [hedera-docs scheduled.mdx](https://github.com/hashgraph/hedera-docs/blob/e5694da33c2f7f2fa8758ebe3422d05e183c6a62/learn/core-concepts/transactions/scheduled.mdx#L9-L62) and [fees.mdx L117-L119](https://github.com/hashgraph/hedera-docs/blob/e5694da33c2f7f2fa8758ebe3422d05e183c6a62/networks/fees.mdx#L117-L119).
- **Monero MMS current use, PyBitmessage health, and cost (§14, §15):** current use and PyBitmessage's health are **[UNKNOWN]**, and cost was not found — checked [monero-site MMS guide](https://github.com/monero-project/monero-site/blob/9fa09908cebb22db1c0c46b9fdf97f7988a13b3a/_i18n/en/resources/user-guides/multisig-messaging-system.md).
- **WalletConnect relay multisig use, cost, and adoption (§14, §15):** whether any multisig product uses the relay between members is **[UNKNOWN]** (none found), and cost and adoption were not found — checked [walletconnect-specs, commit `ecbbf6e1`](https://github.com/WalletConnect/walletconnect-specs/tree/ecbbf6e114687812fd0366fb59dff8c0a8e3c9ec/docs/specs).
- **Aptos and Sui native multisig (§14):** not checked.

**Resolved on 2026-12-06:**
- **Safe outage history (§1.1, in part):** [history.rss](https://status.safe.global/history.rss) lists 7 incidents between 31 July and 30 November 2026, each resolved the same day (6 min to 3 h 51 min across the five with both timestamps); incidents before 31 July remain **[UNKNOWN]**.
- **Squads creation fee and upgrade authority (§3):** mainnet `multisig_creation_fee` is 0 lamports, and program `SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf` has no upgrade authority (immutable; last deployed at slot 302,582,236 on 2024-11-20 at 18:36 UTC).
- **Smart Vaults' status (§2.3, in part):** GitHub API metadata confirmed [smartvaults/smartvaults](https://github.com/smartvaults/smartvaults) is not archived (last push 2024-06-01, latest commit 2024-04-11, ALPHA warning only); whether the web app or relays still run remains **[UNKNOWN]**.
- **NEAR's access-key and gas rules (§9, in part):** [gas.mdx L175](https://github.com/near/docs/blob/85b2b902c62b0afd9d2e1e2614eeaeafdace6ea2/protocol/transactions/gas.mdx#L175) and [access-keys.mdx L110](https://github.com/near/docs/blob/85b2b902c62b0afd9d2e1e2614eeaeafdace6ea2/protocol/accounts-contracts/access-keys.mdx#L110) confirm gas is deducted from the multisig account and a function-call key's `allowance` caps spending; whether `near/core-contracts` multisig sets a finite allowance remains **[UNKNOWN]**.
- **TzSafe hosting (§8, in part):** GitHub API metadata showed `marigold-dev/tzsafe` last pushed 2024-04-03 and `marigold-dev/tzsafe-ui` 2024-11-28; who hosts the app today remains **[UNKNOWN]**.
- **Hedera schedule fees (§14):** [fees.mdx L117-L119](https://github.com/hashgraph/hedera-docs/blob/e5694da33c2f7f2fa8758ebe3422d05e183c6a62/networks/fees.mdx#L117-L119) sets base fees of $0.01 for `ScheduleCreate` and $0.001 each for `ScheduleSign` and `ScheduleDelete`, paid in HBAR at the live USD rate.
- **Public `frostd` instances (§12, in part):** GitHub code search found two documented public relays (`relay.zafu.pro` in [frostd-relay.md L1-L8](https://github.com/rotkonetworks/zcli/blob/96ff05a660b42ee53ee7089c2c4c02d50c254d16/deploy/frostd-relay.md#L1-L8) and `frost.atmospherelabs.dev` in [README.md L3](https://github.com/atmospherelabs-dev/zipher-app/blob/0172a90e65c3f0e135e4495b09d6d3e3c07e6785/deploy/frostd/README.md#L3)); whether either runs today was not checked.
- **Algorand's round time (§11.2):** mainnet headers averaged 2.802 s per round (rounds 67,630,999 to 67,631,999) and 2.820 s over the prior 100,000 rounds, putting `MaxTxnLife` (1,000 rounds) at about 47 minutes (**[ASSUMPTION]** remains on later protocol versions inheriting `1000` rounds).
