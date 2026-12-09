#!/usr/bin/env bash
# Write src/ckb_cli_build_signature.rs: ckb-cli v2.0.0's `build_signature` (MIT), unchanged, from the pinned commit.
set -euo pipefail
cd "$(dirname "$0")"
url=https://raw.githubusercontent.com/nervosnetwork/ckb-cli/80efc21c30e9fc7847407a217034681b6e46c763/src/utils/tx_helper.rs
{
  cat <<'EOF'
// ckb-cli v2.0.0's `build_signature` (MIT), fetched unchanged by fetch-ckb-cli.sh from
// https://github.com/nervosnetwork/ckb-cli/blob/80efc21c30e9fc7847407a217034681b6e46c763/src/utils/tx_helper.rs#L507-L566
// The `use` lines name what the function needs from that file's own imports.
#![allow(clippy::all)]
use ckb_hash::new_blake2b;
use ckb_jsonrpc_types as rpc_types;
use ckb_sdk::constants::SECP_SIGNATURE_SIZE;
use ckb_sdk::unlock::MultisigConfig;
use ckb_types::{
    bytes::{Bytes, BytesMut},
    core::TransactionView,
    packed::{self, WitnessArgs},
    prelude::*,
    H256,
};

EOF
  curl -fsSL "$url" | sed -n '507,566p'
} > src/ckb_cli_build_signature.rs
echo "wrote src/ckb_cli_build_signature.rs"
