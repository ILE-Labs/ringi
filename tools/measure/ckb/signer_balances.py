"""Do the signer keys of the DAO treasury and the Fiber deployers also hold CKB as single-key (secp256k1_blake160_sighash_all) accounts?
A multisig member key hash is blake160(pubkey), which is also the args of that key's single-key lock.
Usage: python -I -X utf8 signer_balances.py <dl/chain dir> <out json>
Prints counts per group only (no per-key balances)."""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ckbtools as c
SIGHASH = "0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8"
d, out = sys.argv[1], sys.argv[2]
groups = {"dao-treasury": set(), "fiber-3of5": set()}
for o in json.load(open(os.path.join(d, "sig-genesis-1y-nonoracle.json"))):
    if o["args"] == "0x31a2b2498ea428bfad41a6963298f7422f017b4f": groups["dao-treasury"] |= set(o["keys"])
for o in json.load(open(os.path.join(d, "sig-v2-1y.json"))):
    if o["args"].startswith("0x66712ae3"): groups["fiber-3of5"] |= set(o["keys"])
keys = sorted({k for g in groups.values() for k in g})
def lock(k): return {"code_hash": SIGHASH, "hash_type": "type", "args": k}
calls = []
for k in keys:
    calls.append(("get_cells_capacity", [{"script": lock(k), "script_type": "lock", "script_search_mode": "exact"}]))
    calls.append(("get_transactions", [{"script": lock(k), "script_type": "lock", "script_search_mode": "exact", "group_by_transaction": True}, "desc", "0x1", None]))
res = c.rpc_batch(calls)
per = {}
for i, k in enumerate(keys):
    cap = res[2 * i]; txs = res[2 * i + 1]
    capv = int(cap["capacity"], 16) if cap else 0
    last = int(txs["objects"][0]["block_number"], 16) if txs and txs["objects"] else None
    per[k] = {"capacity_shannons": capv, "last_tx_block": last}
json.dump({"tip_note": "see fetched", "groups": {g: sorted(v) for g, v in groups.items()}, "per_key": per}, open(out, "w"), indent=1)
for g, v in groups.items():
    n = len(v); hist = sum(1 for k in v if per[k]["last_tx_block"] is not None)
    ge61 = sum(1 for k in v if per[k]["capacity_shannons"] >= 61 * 10**8)
    recent = sum(1 for k in v if (per[k]["last_tx_block"] or 0) >= 20361343)
    print(f"{g}: keys {n} | single-key address ever used {hist} | holds >= 61 CKB now {ge61} | used in last 90 days (block >= 20,361,343) {recent}")
