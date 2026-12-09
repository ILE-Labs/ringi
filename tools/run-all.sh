#!/usr/bin/env bash
# One run that re-checks the evidence: the cited testnet transactions (read-only), the local test suites, and the
# scrub check. Usage, from anywhere in the repository:
#   bash tools/run-all.sh [--quick] [--no-network] [--relays] [--reproduce]
# Needs Node.js 20.11 or later, Python 3.8 or later, git and bash. See README.md, "How to re-check it".
set -euo pipefail
cd "$(dirname "$0")/.."
if ! command -v node >/dev/null 2>&1; then
  echo "run-all: Node.js 20.11 or later is needed" >&2
  exit 2
fi
exec node tools/one-run/run.mjs "$@"
