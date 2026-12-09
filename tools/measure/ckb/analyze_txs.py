"""Analyse multisig transactions: per tx, the multisig lock groups spent (config from the witness: S,R,M,N, keys,
blake160 = args) and multisig outputs created; per args, activity and config.
Usage: python -I -X utf8 analyze_txs.py <dl dir> <deployment> <page prefix> <out json> [hash list file to restrict]"""
import json, os, sys, glob, datetime, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ckbtools as c
dl, dep, prefix, outp = sys.argv[1:5]
restrict = set(h.strip() for h in open(sys.argv[5])) if len(sys.argv) > 5 else None
ch, ht = c.DEPLOY[dep]
txd = os.path.join(dl, "chain", "tx"); hd = os.path.join(dl, "chain", "hdr"); os.makedirs(hd, exist_ok=True)
objs = []
for f in sorted(glob.glob(os.path.join(dl, "chain", "txs", prefix + "-*.json"))):
    objs += json.load(open(f))["result"]["objects"]
if restrict is not None:
    objs = [o for o in objs if o["tx_hash"] in restrict]
merged = {}
for o in objs:  # a transaction whose cells straddle a page boundary appears twice; merge its cells
    m = merged.setdefault(o["tx_hash"], {"tx_hash": o["tx_hash"], "block_number": o["block_number"], "cells": []})
    for cell in o["cells"]:
        if cell not in m["cells"]:
            m["cells"].append(cell)
objs = list(merged.values())
# headers for timestamps
need = sorted({json.load(open(os.path.join(txd, o["tx_hash"] + ".json")))["result"]["tx_status"]["block_hash"]
               for o in objs} - {f[:-5] for f in os.listdir(hd)})
for i in range(0, len(need), 20):
    for h, r in zip(need[i:i + 20], c.rpc_batch([("get_header", [h]) for h in need[i:i + 20]])):
        json.dump(r, open(os.path.join(hd, h + ".json"), "w"))
per_args = collections.defaultdict(lambda: {"spent_in": [], "created_in": [], "config": None, "deployment": dep})
txrows = []
for o in objs:
    h = o["tx_hash"]; rec = json.load(open(os.path.join(txd, h + ".json")))["result"]
    tx = rec["transaction"]; bh = rec["tx_status"]["block_hash"]
    hdr = json.load(open(os.path.join(hd, bh + ".json")))
    t = datetime.datetime.fromtimestamp(int(hdr["timestamp"], 16) / 1000, datetime.timezone.utc).isoformat()
    ins = sorted(int(x[1], 16) for x in o["cells"] if x[0] == "input")
    outs = sorted(int(x[1], 16) for x in o["cells"] if x[0] == "output")
    groups = []
    for i in ins:
        w = tx["witnesses"][i] if i < len(tx["witnesses"]) else "0x"
        wa = c.parse_witness_args(c.h2b(w)) if w != "0x" else None
        ms = c.parse_multisig_lock(wa["lock"]) if wa else None
        if ms:
            groups.append({"first_input": i, **{k: ms[k] for k in ("S", "R", "M", "N", "blake160", "keys")},
                           "nsigs_nonzero": sum(1 for s in ms["sigs"] if int(s, 16) != 0)})
    out_args = [tx["outputs"][i]["lock"]["args"] for i in outs]
    for g in groups:
        a = per_args[g["blake160"]]; a["spent_in"].append((h, t)); a["config"] = {k: g[k] for k in ("S", "R", "M", "N", "keys")}
    for a_ in set(out_args):
        per_args[a_[:42]]["created_in"].append((h, t))
    # other inputs/outputs (non-multisig of this deployment)
    txrows.append({"hash": h, "time": t, "block": int(hdr["number"], 16), "n_inputs": len(tx["inputs"]),
                   "n_outputs": len(tx["outputs"]), "ms_inputs": ins, "ms_outputs": outs, "groups": groups,
                   "out_args": out_args,
                   "other_output_locks": sorted({(x["lock"]["code_hash"][:10], x["lock"]["args"]) for j, x in enumerate(tx["outputs"]) if j not in outs})})
res = {"deployment": dep, "txs": txrows,
       "per_args": {a: {**v, "n_spent": len(v["spent_in"]), "n_created": len(v["created_in"])} for a, v in per_args.items()}}
json.dump(res, open(outp, "w"), indent=1)
cfg = collections.Counter()
for a, v in per_args.items():
    k = (v["config"]["M"], v["config"]["N"], v["config"]["R"]) if v["config"] else None
    cfg[k] += 1
print(dep, "txs", len(txrows), "| args active", len(per_args), "| spent (config known)", sum(1 for v in per_args.values() if v["config"]))
print("  configs (M,N,R) per args:", dict(cfg))
print("  txs with a multisig spend:", sum(1 for r in txrows if r["groups"]), "| only creating:", sum(1 for r in txrows if not r["ms_inputs"]))
