# Security

Ringi helps groups move funds, so security reports come first.

## Reporting a vulnerability

- **Email contact@ilelabs.org** with the steps to reproduce. Don't open a public issue.
- **Demonstrate on testnet,** and never send anyone a real key or seed phrase.
- **Expect a reply within 72 hours.**

## Scope

- **In scope:**
  - the wallet's code, once it exists;
  - the test harness and scripts in the `evidence` branch;
  - weaknesses in the design itself, as the `evidence` branch describes it.
- **Bugs in projects Ringi relies on** go to those projects. That includes CKB's multisig locks, CCC, Neuron, ckb-cli, UTXO Global's extension and Nostr relays. Please tell us too if a bug there affects Ringi.

## What Ringi never does

- **It never holds a key that can move funds,** never asks for a seed phrase, and never updates itself.
- **ILE Labs hosts no copy of Ringi on the web.** Anything that claims to be a hosted Ringi isn't Ringi.
