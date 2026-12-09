# Where the V2 harness keeps its throwaway state, and where it finds ckb-cli v2.0.0.
# Set RINGI_V2_WORK and CKB_CLI first, or accept these defaults.
W="${RINGI_V2_WORK:-${TMPDIR:-/tmp}/ringi-v2}"
export V2_SCRATCH="$W" CKB_CLI_HOME="$W/home" CKB_CLI="${CKB_CLI:-$W/bin/ckb-cli}"
