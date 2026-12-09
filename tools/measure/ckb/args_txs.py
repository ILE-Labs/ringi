"""Transactions in a block window touching one multisig lock (exact args). Saves pages to dl/chain/txs-args/.
Usage: python -I -X utf8 args_txs.py <dl dir> <deployment> <args> <from> <to exclusive>"""
import json, os, sys, datetime
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ckbtools as c
dl, dep, args, lo, hi = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4]), int(sys.argv[5])
out = os.path.join(dl, "chain", "txs-args"); os.makedirs(out, exist_ok=True)
ch, ht = c.DEPLOY[dep]
key = {"script": {"code_hash": ch, "hash_type": ht, "args": args}, "script_type": "lock",
       "script_search_mode": "exact", "group_by_transaction": True, "filter": {"block_range": [hex(lo), hex(hi)]}}
cursor, page, n = None, 0, 0
while True:
    res = c.rpc("get_transactions", [key, "asc", "0x3e8", cursor])
    json.dump({"rpc": c.RPC, "search_key": key, "after": cursor,
               "fetched": datetime.datetime.now(datetime.timezone.utc).isoformat(), "result": res},
              open(os.path.join(out, f"{dep}-{args[:12]}-{lo}-{hi}-{page:04d}.json"), "w"))
    n += len(res["objects"]); page += 1
    if len(res["objects"]) < 1000:
        break
    cursor = res["last_cursor"]
print(dep, args, "txs", n)
