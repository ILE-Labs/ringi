"""M1: every live cell under each multisig deployment's lock (indexer get_cells, prefix search on code hash, args 0x).
Saves raw pages to dl/chain/cells/<deployment>-NNNN.json. Usage: python -I -X utf8 live_cells.py <dl dir> [deployment ...]"""
import json, os, sys, datetime
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ckbtools as c
out = os.path.join(sys.argv[1], "chain", "cells"); os.makedirs(out, exist_ok=True)
names = sys.argv[2:] or list(c.DEPLOY)
for name in names:
    ch, ht = c.DEPLOY[name]
    key = {"script": {"code_hash": ch, "hash_type": ht, "args": "0x"}, "script_type": "lock",
           "script_search_mode": "prefix", "with_data": False}
    cursor, page, n = None, 0, 0
    while True:
        res = c.rpc("get_cells", [key, "asc", "0x3e8", cursor])
        objs = res["objects"]
        rec = {"rpc": c.RPC, "method": "get_cells", "search_key": key, "order": "asc", "limit": "0x3e8",
               "after": cursor, "fetched": datetime.datetime.now(datetime.timezone.utc).isoformat(), "result": res}
        json.dump(rec, open(os.path.join(out, f"{name}-{page:04d}.json"), "w"))
        n += len(objs); page += 1
        print(name, "page", page, "cells so far", n, flush=True)
        if len(objs) < 1000:
            break
        cursor = res["last_cursor"]
