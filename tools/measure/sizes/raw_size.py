import json, os, sys
sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ckb_sizes as k
for p in sys.argv[1:]:
    tx = json.load(open(p, encoding="utf-8"))["result"]["transaction"]
    total = k.size_from_json(tx)
    wl = [k.bytes_len(w) for w in tx["witnesses"]]
    wit_part = k.dynvec([4 + w for w in wl])
    raw = total - 12 - wit_part
    data = sum(k.bytes_len(d) for d in tx["outputs_data"])
    print(tx["hash"][:12], "total", total, "| witnesses", wl, "| raw tx", raw, "| outputs_data bytes", data, "| inputs", len(tx["inputs"]), "outputs", len(tx["outputs"]))
