"""Print tx hashes (and block numbers) from saved get_transactions pages for a deployment/window prefix.
Usage: python -I -X utf8 list_hashes.py <dl dir> <prefix e.g. v2-18014069-21190410> [--with-blocks]"""
import json, os, sys, glob
d = os.path.join(sys.argv[1], "chain", "txs")
for f in sorted(glob.glob(os.path.join(d, sys.argv[2] + "-*.json"))):
    for o in json.load(open(f))["result"]["objects"]:
        print(o["tx_hash"], int(o["block_number"], 16) if "--with-blocks" in sys.argv else "")
