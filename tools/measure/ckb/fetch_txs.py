"""Fetch transactions by hash (get_transaction, batched) into dl/chain/tx/<hash>.json, skipping cached ones.
Usage: python -I -X utf8 fetch_txs.py <dl dir> <file with one hash per line>"""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ckbtools as c
d = os.path.join(sys.argv[1], "chain", "tx"); os.makedirs(d, exist_ok=True)
hashes = [h.strip() for h in open(sys.argv[2]) if h.strip()]
todo = [h for h in hashes if not os.path.exists(os.path.join(d, h + ".json"))]
print("to fetch", len(todo), "of", len(hashes), flush=True)
for i in range(0, len(todo), 20):
    chunk = todo[i:i + 20]
    res = c.rpc_batch([("get_transaction", [h]) for h in chunk])
    for h, r in zip(chunk, res):
        json.dump({"rpc": c.RPC, "result": r}, open(os.path.join(d, h + ".json"), "w"))
    if (i // 20) % 10 == 0:
        print("fetched", i + len(chunk), flush=True)
