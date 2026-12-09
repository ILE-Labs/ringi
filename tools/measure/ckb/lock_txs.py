"""M2: every transaction in a block window that creates or consumes a cell under a multisig deployment's lock
(indexer get_transactions, prefix search on the code hash with args 0x, grouped by transaction).
Usage: python -I -X utf8 lock_txs.py <dl dir> <from block> <to block exclusive> <deployment ...>
Saves pages to dl/chain/txs/<deployment>-<from>-<to>-NNNN.json"""
import json, os, sys, datetime
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ckbtools as c
out = os.path.join(sys.argv[1], "chain", "txs"); os.makedirs(out, exist_ok=True)
lo, hi = int(sys.argv[2]), int(sys.argv[3])
for name in sys.argv[4:]:
    ch, ht = c.DEPLOY[name]
    key = {"script": {"code_hash": ch, "hash_type": ht, "args": "0x"}, "script_type": "lock",
           "script_search_mode": "prefix", "group_by_transaction": True,
           "filter": {"block_range": [hex(lo), hex(hi)]}}
    cursor, page, n = None, 0, 0
    while True:
        res = c.rpc("get_transactions", [key, "asc", "0x3e8", cursor])
        objs = res["objects"]
        json.dump({"rpc": c.RPC, "method": "get_transactions", "search_key": key, "after": cursor,
                   "fetched": datetime.datetime.now(datetime.timezone.utc).isoformat(), "result": res},
                  open(os.path.join(out, f"{name}-{lo}-{hi}-{page:04d}.json"), "w"))
        n += len(objs); page += 1
        print(name, "page", page, "txs so far", n, flush=True)
        if len(objs) < 1000:
            break
        cursor = res["last_cursor"]
