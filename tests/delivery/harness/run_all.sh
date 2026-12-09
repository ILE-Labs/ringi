#!/bin/bash
# Re-runs every V2 test in sequence and stores the console output under ../raw/. Usage: bash run_all.sh   (from tests/delivery/harness)
cd "$(dirname "$0")"; . ./env.sh; R=../raw; mkdir -p $R
{ echo "node $(node -v); nostr-tools $(node -p "require('./node_modules/nostr-tools/package.json').version"); ws $(node -p "require('./node_modules/ws/package.json').version"); @ckb-ccc/core $(node -p "require('./node_modules/@ckb-ccc/core/package.json').version"); $("$CKB_CLI" --version)"; date -u +%FT%TZ; } > $R/versions.txt
node b1_spec.mjs > $R/b1-console.txt 2>&1
node b1b_legacycap.mjs > $R/b1b-console.txt 2>&1
node b5_rule.mjs > $R/b5-console.txt 2>&1
node b2_conformance.mjs > $R/b2-conformance-console.txt 2>&1
node b2_delivery.mjs > $R/b2-console.txt 2>&1
node b4_recovery.mjs > $R/b4-console.txt 2>&1
node b6_webhook.mjs > $R/b6-console.txt 2>&1
node b7_sim.mjs > $R/b7-sim-console.txt 2>&1
node b7_e2e.mjs > $R/b7-e2e-console.txt 2>&1
node b2_counts.mjs > $R/b2-counts-console.txt 2>&1
echo ALLDONE >> $R/versions.txt
