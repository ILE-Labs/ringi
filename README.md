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

The design is tested on testnet: payments signed with ckb-cli, Neuron and UTXO Global's extension went through ([results](https://github.com/ILE-Labs/ringi/blob/evidence/tests/onchain/V1-onchain.md)). The app isn't built yet.

**Built so far: the engine** ([`src/engine`](src/engine)). It checks a payment file, joins the copies that members signed, and finishes the payment.
- **Checked against Sigsheet:** it agrees with Sigsheet's own reader on every [test vector](test/vectors) of the locks it knows, and on thousands of damaged files.
- **Left out for now:** CKB's quantum-resistant lock. The engine refuses its files, as the specification allows.
- **Not reviewed yet** by anyone outside the project, so don't use it with real money.

To run its tests, with Node.js 26: `npm ci`, then `npm test`.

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
