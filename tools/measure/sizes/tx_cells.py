import json, sys
sys.stdout.reconfigure(encoding="utf-8")
for path in sys.argv[1:]:
    j = json.load(open(path, encoding="utf-8"))
    r = j.get("result")
    if not r or not r.get("transaction"):
        print(path, "no result", str(j)[:200]); continue
    tx = r["transaction"]; st = r["tx_status"]
    print("tx", tx["hash"], "status", st["status"], "block", st.get("block_number"), "size(json rpc)", r.get("size"), "cycles", r.get("cycles"), "fee", r.get("fee"))
    for i, (o, d) in enumerate(zip(tx["outputs"], tx["outputs_data"])):
        data_len = (len(d) - 2) // 2
        lock_args = (len(o["lock"]["args"]) - 2) // 2
        t = o.get("type")
        type_args = (len(t["args"]) - 2) // 2 if t else None
        occ = 8 + 32 + 1 + lock_args + (32 + 1 + type_args if t else 0) + data_len
        print(f"  out{i}: capacity {int(o['capacity'],16)/1e8:.8f} CKB | lock args {lock_args} B | type {'yes args '+str(type_args)+' B' if t else 'none'} | data {data_len} B | occupied by rule {occ} CKB")
    wl = [ (len(w)-2)//2 for w in tx["witnesses"] ]
    print("  witnesses bytes:", wl)
