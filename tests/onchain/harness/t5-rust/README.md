# T5's Rust check

`src/main.rs` computes each multisig lock group's signing message in two ways that share no code with CCC: ckb-cli's
own `build_signature`, and ckb-sdk's multisig signer.

ckb-cli's `build_signature` is third-party code (ckb-cli v2.0.0, MIT), so it isn't copied into this repository.
[`fetch-ckb-cli.sh`](fetch-ckb-cli.sh) writes it, unchanged, to `src/ckb_cli_build_signature.rs`, from
[`src/utils/tx_helper.rs` L507-L566 at `80efc21`](https://github.com/nervosnetwork/ckb-cli/blob/80efc21c30e9fc7847407a217034681b6e46c763/src/utils/tx_helper.rs#L507-L566),
with the `use` lines the function needs. Run it once before building.
