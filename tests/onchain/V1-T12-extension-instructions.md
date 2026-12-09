# T12: UTXO Global's wallet extension signs as one member of a testnet multisig (instructions for ILE Labs)

Prepared 2026-12-08 by track V1. Testnet only, throwaway key, throwaway browser profile. This tests the harness and
the extension, not Ringi (Ringi isn't built yet).

**What it shows:** whether UTXO Global's extension, asked through CCC the way UTXO Global's own multisig site asks it
(`signer.signOnlyTransaction`, CCC's `@ckb-ccc/utxo-global` 1.2.8), returns a signature that the 2024 multisig lock
accepts, and the same for genesis and v2. This is path P1 (`../../design/D1-app.md` §3.9), an open risk for phase 1, and
question 1 of `../../design/connectors.md` §10.

**Time needed:** about 15 minutes. **Files:** `tests/onchain/harness/t12-server.mjs`, `tests/onchain/harness/t12-page/`.

## The test material (prepared, funded on testnet)

| Item | Value |
|---|---|
| Extension member U | `ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqty3tutgugnwn734erg4kdcucf5nn6868s3lx34u` (lock args `0x648af8b4711374fd1ae468ad9b8e61349cf47d1e`) |
| U's private key (hex, throwaway) | the `U.key` file you were given (it isn't in this repository) (64 hex characters; never reuse) |
| The group | 2-of-3, R = 0, members U, A, B. A (the proposer) has already signed each proposal with ckb-cli |
| 2024 proposal (the main test) | `ckt1qpm9k0kk4cnykv6aqlnn4sejhukq7w8c6v6qa4fpedz8knzzm40sjqt7czgdnppl43l0cvfwf33h0gnfa7gpuzqs5l7l2`, transaction `0x515280a9af52403db7d5f496c3ce45074f1295b5ae048eb05287f19a1b960a4c` |
| genesis proposal | `ckt1qpw9q60tppt7l3j7r09qcp7lxnp3vcanvgha8pmvsa3jplykxn32sqt7czgdnppl43l0cvfwf33h0gnfa7gpuzq9wak5m`, transaction `0xe1d236b302ce4188ec5702ea8f2939938eb6248cbdfb9e4deaf3d341fa3278d1` |
| v2 proposal | `ckt1qqmvjudc6s0mm992hjnhm367sfnjntycg3a5d7g7qpukz4wamvxjjqn7czgdnppl43l0cvfwf33h0gnfa7gpuzqfz234c`, transaction `0xf59c92494812fb14fef312a47770f90d1a036169f78ea1b70feee32677d854ad` |

Each proposal pays 100 testnet CKB to the throwaway address
`ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqvd5mtpxh5hvkv9gkfj9gmcrdg32fswrrc3cj4xs` and returns the
rest, minus a fee under 0.00001 CKB, to the same multisig.

**Pass criterion (stated before the session), per deployment:** the extension returns a signature that recovers to
U over the message CCC computes for the multisig lock, and the transaction with A's signature added commits on
testnet. The page checks the first part and sends; the commit is checked on chain.

**What the code reading predicts (to be confirmed or refuted):** the extension's signing code
(`src/background/services/keyring/index.ts` L298-L309 at `02f1584`) uses lumos 0.23's `prepareSigningEntries` with
the predefined testnet config, whose only multisig entry is the genesis code hash `0x5c5069eb...`
(lumos `config-manager/src/predefined.ts` L102-L110 at v0.23.0). So genesis may work, and 2024 and v2 may fail with an
error from the extension, unless the published extension differs from that commit. The research records UTXO
Global's site as the way Spark members sign on 2024 (an assumption in `A-users.md` §1.1), so only the test can settle
this.

## Steps

1. **A throwaway browser profile.** In Chrome (or another Chromium browser): profile menu → Add → name it
   `Ringi T12 test`. Use this profile only for this test: no real wallet, no other extension.
2. **Install UTXO Global Wallet** from its official Chrome Web Store listing (the one UTXO Global's website links
   to). Note its version number (Extensions → Details).
3. **Import the throwaway key.** Open the extension → create the extension password → choose to restore an existing
   wallet → **Private key** → format **hex** (the "wif" option is disabled for CKB) → paste the 64 hex characters from
   `U.key` (with or without `0x`) → confirm.
4. **Switch to testnet.** In the extension's network menu choose Nervos (CKB) **Testnet**. The account address must
   be the U address in the table. If it differs, stop and report it.
5. **Start the local page.** In a terminal: `cd tests/onchain/harness` then `node t12-server.mjs`. It prints
   `T12 page: http://127.0.0.1:8765/` (or the next free port up to 8775). It listens on 127.0.0.1 only.
6. **Open the page** in the test profile at that address. The page shows the three proposals.
7. **Connect.** Press "1. Connect UTXO Global (testnet)" and approve the connection in the extension. The page must
   show `MATCH` next to the connected address.
8. **Sign the 2024 proposal.** Press "2. Sign as U with the extension, check, send (d2024)".
   - The extension opens its approval window. Take a screenshot of it (it shows the transaction as raw JSON, per the
     code reading). Approve.
   - The page then reports one of: `PASS` and `sent`, then `COMMITTED in block ...` with an explorer link; or `FAIL`
     with what the extension returned; or `error:` with the extension's message.
9. **Repeat for genesis and v2** (press their buttons). Even a failure here is a result.
10. **Stop the server** (Ctrl+C in the terminal).
11. **Clean up.** Remove the extension from the test profile, or delete the profile.
12. **Send back:** the screenshots, the extension version, the page log (copy it), and the files the server saved in
    `tests/onchain/raw/T12/session/` (one per step; they hold the returned witnesses, the recovered keys, the
    hashes and the times).

## How to read the results

- `signatureForUValid: true` and a commit: P1 works for that deployment, as released, through CCC.
- `signatureForUValid: false` with `diagnostics.candidatesOverIt` equal to U's lock args: the extension signed the
  single-key style message (a lock of 65 zero bytes), not the multisig message. P1 doesn't work for that deployment
  without a change in the extension.
- `error: ...`: the extension refused or failed; the text is the evidence.
- `returnedTxHashMatches: false`: the extension changed the transaction (for example its inputs or outputs).

## Why the harness can't do this itself

The extension needs a person to approve each request in its own window. The harness checked everything around it: the
page's logic ran in Node against two simulated wallet behaviours (`t12-selftest.mjs`: a signature over the multisig
message is accepted and passes `test_tx_pool_accept`; a signature over the single-key style message is detected), and
the server refused a wrong Host header (421), a request without its token (403) and a cross-origin request (403).
None of that says anything about the extension itself.
