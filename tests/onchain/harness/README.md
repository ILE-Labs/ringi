# The V1 harness

Prototype code behind [V1-onchain.md](../V1-onchain.md). It sends transactions on CKB testnet only, and only reads mainnet.

## Set up

- **Node 24** (the runs used v24.11.1). In this folder: `npm ci --ignore-scripts`.
- **A work folder outside the repository,** named by `RINGI_V1_WORK` (default: `ringi-v1` in the system's temporary
  folder). It holds:
  - `keys/`: the throwaway keys that `keygen.mjs` and `keygen-humans.mjs` write. Never commit them.
  - `bin/ckb-cli.exe`: ckb-cli v2.0.0 (the runs used the Windows build; its SHA-256 is in V1-onchain.md §2).
  - `ckb-cli-home/` and `work/`, which the scripts make.
- **Raw outputs** are written to [../raw/](../raw/).

## Before T12

The test page loads a bundle that holds third-party libraries, so the bundle isn't in the repository. Build it with:

```
npx esbuild t12-page/src/main.js --bundle --outfile=t12-page/dist/bundle.js
```

## Before T5's Rust check

`t5-rust/` needs one function from ckb-cli. Run `t5-rust/fetch-ckb-cli.sh` first; [t5-rust/README.md](t5-rust/README.md)
says why.

## G-13

ckb-cli on Windows can't read a password from a pipe, so G-13 runs the keystore step on a Linux host over ssh. Set
`RINGI_V1_SSH_HOST` to that host. The throwaway folder in its home is `RINGI_V1_SSH_DIR` (default `ringi-v1`), with
ckb-cli v2.0.0 for Linux at `bin/ckb-cli` inside it.
