"""Summarise dl/chain/cells/*.json: per deployment, cells, capacity, distinct args, args length, since kinds,
type scripts, creation-block distribution, top args by capacity. Writes dl/chain/cells-summary.json."""
import json, os, sys, glob, collections
d = os.path.join(sys.argv[1], "chain", "cells")
DAO = "0x82d76d1b75fe2fd9a27dfbaa65a039221a380d76c926f378d3f81cf3e7e13f2e"
KNOWN_TYPES = {DAO: "NervosDAO", "0x50bd8d6680b8b9cf98b73f3c08faf8b2a21914311954118ad6609be6e78a1b95": "xUDT",
               "0x5e7a36a77e68eecc013dfa2fe6a23f3b6c344b04005808694ae6dd45eea4cfd5": "sUDT"}
summary = {}
for name in ("genesis", "2024", "v2"):
    cells = []
    for f in sorted(glob.glob(os.path.join(d, f"{name}-*.json"))):
        rec = json.load(open(f))
        cells += rec["result"]["objects"]
        tipinfo = (rec["fetched"], rec["result"].get("last_cursor", "")[:10])
    by_args = collections.defaultdict(lambda: {"cells": 0, "cap": 0, "types": collections.Counter(), "blocks": []})
    since_kind = collections.Counter(); types = collections.Counter(); cap_total = 0
    for o in cells:
        args = o["output"]["lock"]["args"]; cap = int(o["output"]["capacity"], 16)
        t = o["output"].get("type"); tname = None
        if t:
            tname = KNOWN_TYPES.get(t["code_hash"], "other:" + t["code_hash"][:10])
        types[tname or "none"] += 1
        b = by_args[args]; b["cells"] += 1; b["cap"] += cap; b["types"][tname or "none"] += 1
        b["blocks"].append(int(o["block_number"], 16)); cap_total += cap
        alen = (len(args) - 2) // 2
        if alen == 28:
            since = int.from_bytes(bytes.fromhex(args[42:]), "little")
            rel = since >> 63; metric = (since >> 61) & 3
            since_kind[("rel" if rel else "abs") + ":" + {0: "block", 1: "epoch", 2: "time"}.get(metric, "?")] += 1
        else:
            since_kind["args%d" % alen] += 1
    a20 = {a: v for a, v in by_args.items() if len(a) == 42}
    a28 = {a: v for a, v in by_args.items() if len(a) == 58}
    top = sorted(by_args.items(), key=lambda kv: -kv[1]["cap"])[:15]
    summary[name] = {
        "cells": len(cells), "capacity_ckb": cap_total / 1e8, "distinct_args": len(by_args),
        "distinct_args_20": len(a20), "cap_args_20_ckb": sum(v["cap"] for v in a20.values()) / 1e8,
        "cells_args_20": sum(v["cells"] for v in a20.values()),
        "distinct_args_28": len(a28), "cap_args_28_ckb": sum(v["cap"] for v in a28.values()) / 1e8,
        "cells_args_28": sum(v["cells"] for v in a28.values()),
        "since_kinds_by_cell": dict(since_kind), "type_scripts_by_cell": dict(types),
        "max_block": max((max(v["blocks"]) for v in by_args.values()), default=None),
        "top": [{"args": a, "cells": v["cells"], "capacity_ckb": v["cap"] / 1e8, "types": dict(v["types"]),
                 "first_block": min(v["blocks"]), "last_block": max(v["blocks"])} for a, v in top],
        "fetched": tipinfo[0],
    }
    s = summary[name]
    print(f'{name}: cells {s["cells"]}, {s["capacity_ckb"]:,.2f} CKB, distinct args {s["distinct_args"]} '
          f'(20-byte {s["distinct_args_20"]}: {s["cells_args_20"]} cells, {s["cap_args_20_ckb"]:,.2f} CKB; '
          f'28-byte {s["distinct_args_28"]}: {s["cells_args_28"]} cells, {s["cap_args_28_ckb"]:,.2f} CKB)')
    print("   since kinds:", s["since_kinds_by_cell"], "| types:", s["type_scripts_by_cell"])
    for t in s["top"][:10]:
        print(f'   {t["args"]} cells {t["cells"]} {t["capacity_ckb"]:,.2f} CKB types {t["types"]} blocks {t["first_block"]}-{t["last_block"]}')
json.dump(summary, open(os.path.join(sys.argv[1], "chain", "cells-summary.json"), "w"), indent=1)
