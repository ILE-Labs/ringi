# Contributing to Ringi

Thanks for your interest. Ringi is at an early stage: the design and its evidence are in the `evidence` branch, and the wallet is being built on `main`. The most useful contributions right now are questions and reports about how your group signs multisig payments today.

## Issues

- **Open an issue before a large change,** so the approach can be agreed first.
- **For a bug,** include:
  - the wallet you sign with (UTXO Global's extension, Neuron or ckb-cli) and its version;
  - the network, and the multisig deployment (genesis, 2024 or v2);
  - a file or transaction that reproduces it, with any private data removed.
- **For a question about the design or the evidence,** name the file in the `evidence` branch it's about.

## Pull requests

- **Use the right branch:** `main` for the wallet, `evidence` for research, benchmarks and tests.
- **Keep each pull request to one change,** split into small commits that each make sense on their own.
- **Write plain commit messages** that say what changed.
- **Test every change:** add or update tests, and run the full test suite before opening the pull request.
- **Never commit secrets,** even for testnet: no keys, seed phrases or webhook URLs.

## Security

Don't report security issues in public issues. See [SECURITY.md](SECURITY.md).

## License

By contributing, you agree that your contributions are licensed under the MIT License in [LICENSE](LICENSE).
