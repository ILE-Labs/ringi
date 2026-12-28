# Ringi

Ringi is a multisig wallet for groups on CKB. It's for the grant committees, treasuries and project teams that pay from a shared multisig.

The name comes from *ringi* (稟議): the practice of passing a proposal around so that each approver adds a seal. Ringi does that for a multisig group, with no one carrying the paper.

## What it is

- **A multisig account wallet.** The group's multisig address is the account.
  - Any member can propose a payment, and every member sees it.
  - It's sent once enough members have signed.
- **We run no server.**
  - Each member runs Ringi on their own computer.
  - ILE Labs runs no relay, server or bot.
  - Proposals and signatures travel over public Nostr relays run by others, as files, or through git.
  - Alerts go to the group's own chat.
- **No keys.** Ringi never holds a key that can move funds. Each member signs with the wallet they already use: UTXO Global's extension, Neuron or ckb-cli.
- **The real payment, shown first.** Before anyone signs, Ringi shows every output, amount and token, with the change labelled.
- **Built on Sigsheet.** Every proposal is a [Sigsheet](https://github.com/ILE-Labs/Sigsheet) file, an open standard for CKB multisig transactions.

## Status

The design is tested on testnet: payments signed with ckb-cli, Neuron and UTXO Global's extension went through ([results](https://github.com/ILE-Labs/ringi/blob/evidence/tests/onchain/V1-onchain.md)).

**The app is being built.** On its pages a group can be set up, the others join, and a payment goes all the way from the request until it has landed. So far only tests have done all of that together. Please wait with your own group until we've done it with real relays and a real chat.

To try it, with Node.js 26:
1. Run `npm ci --omit=dev`, then `npm start`. Ringi's page opens in your browser.
2. At the bottom of the page, choose "Open a payment file", and open one, such as this [real testnet payment](test/payments/testnet.json).

What works:
- **A payment, from the request until it has landed** ([`src/program`](src/program)). Anyone in the group asks. Each member's Ringi builds the same payment by itself, the members sign in Neuron, and all of them see the same. In the tests, three programs do this while they're closed, started again or killed at any moment: nothing is lost, and each payment lands once.
- **Setting a group up** ([`src/setup`](src/setup)) from the settings file that Neuron exports, or from addresses typed in. Each of the others joins with one line of text that works once, for a day. Everybody compares the group's addresses with Neuron's, and its code with somebody else in the group. Whoever set it up can take somebody out, and change the names and the chat.
- **Delivery** ([`src/post`](src/post)), encrypted, over Nostr relays that others run. The members don't have to be online at the same time.
- **The group's chat on Discord** ([`src/chat`](src/chat)) hears whose turn it is and what has landed, but never an amount, an address or a link.
- **The page** ([`src/page`](src/page)) says in plain words who gets how much, what the fee is and who has signed, or why Ringi refuses the file. It also compares the payee's address with one that you paste.
- **The program behind it** runs on your computer only, and sends no payment file anywhere that you open there. It checks each file in a process of its own.
- **The engine** ([`src/engine`](src/engine)) checks a payment file, joins the copies that members signed, and finishes the payment. It agrees with Sigsheet's own reader on every [test vector](test/vectors), and on thousands of damaged files.

What doesn't:
- **The real world:** the tests bring nodes, relays, a chat and a Neuron of their own. The real Neuron has signed ten test payments, and all of them landed on testnet. Everything together, with real relays and a real chat, is still to come.
- **Mainnet:** Ringi refuses mainnet payments for now.
- **CKB's quantum-resistant lock:** no group with this lock can be set up in Ringi yet. The engine builds, checks and finishes its payments, and a test group has made two of them on testnet ([one of the two](test/payments/quantum.json)), signed in a wallet made for this lock. The [library](https://github.com/paulmillr/noble-post-quantum) that checks the signatures says itself that nobody independent has audited it.
- **Real money:** nobody outside the project has reviewed Ringi yet, so use it on testnet only.

To run the tests: `npm ci`, then `npm test`. Those of the page need Chrome or Chromium, and are left out without it.

**All of Ringi in one file:** `npm run pack` makes `dist/ringi.mjs`, which needs nothing but Node.js: `node dist/ringi.mjs`. The same source gives the same bytes on every computer, so anyone can check a release against the code. `npm run test:packed` runs all the tests against that file.

Deliverables and milestones will be published here once they are settled.

## Branches

- **`main`:** the wallet's code as it's built, plus the project files.
- **`evidence`:** the research, designs, benchmarks and test results behind the design.
  - It includes the testnet transactions.
  - One script re-runs the checks: `bash tools/run-all.sh` ([how to run it](https://github.com/ILE-Labs/ringi/blob/evidence/README.md#everything-at-once-bash-toolsrun-allsh)).

## Installing (planned)

Ringi will ship three ways, all from one tagged release:
- **npm,** for members who have Node.js;
- **from source with git,** for anyone who wants to run exactly the reviewed code;
- **a desktop download,** for members with neither.

The details will come with the first release.

## Contributing and security

- [CONTRIBUTING.md](CONTRIBUTING.md) explains how to contribute.
- Report security issues privately, as [SECURITY.md](SECURITY.md) describes.

## License

[MIT](LICENSE). Contact: contact@ilelabs.org
