#!/usr/bin/env python3
"""B §11.2: Algorand's mean round time, from block headers saved in raw/algorand/ (no network).

Collect first (the list holds the latest round from algod-status.json, that round minus 1,000 and minus 100,000):
    python -I -X utf8 tools/measure/collect/fetch.py --one web algorand https://mainnet-api.algonode.cloud/v2/status algod-status.json
    python -I -X utf8 tools/measure/collect/fetch.py tools/measure/collect/lists/b-algorand.txt
Then: python -I -X utf8 tools/measure/derived/b_algorand.py [--save]
The mean is (ts of the last round - ts of the earlier round) / rounds between, with ts the block header's Unix time.
"""
import datetime
import json
import os
import pathlib
import sys

ROOT = pathlib.Path(os.environ.get("RINGI_MEASURE_DIR", ".")).resolve()
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "collect"))
import store  # noqa: E402

sys.stdout.reconfigure(encoding="utf-8")


def main():
    ts = {}
    for p in sorted((ROOT / "raw" / "algorand").glob("algod-block-*.json")):
        b = json.loads(p.read_text(encoding="utf-8"))["block"]
        ts[b["rnd"]] = (b["ts"], p.name)
    r = sorted(ts)
    last = r[-1]

    def iso(t):
        return datetime.datetime.fromtimestamp(t, datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    lines = ["# Algorand mainnet mean round time", "",
             f"derived: computed on {store.now()} by `python -I -X utf8 tools/measure/derived/b_algorand.py` from block "
             "headers saved in this folder (algod `GET /v2/blocks/<round>?header-only=true` on "
             "https://mainnet-api.algonode.cloud).", ""]
    for a in r[:-1]:
        n = last - a
        mean = (ts[last][0] - ts[a][0]) / n
        lines.append(f"- Rounds {a} ({iso(ts[a][0])}, {ts[a][1]}) to {last} ({iso(ts[last][0])}, {ts[last][1]}): "
                     f"{n:,} rounds in {ts[last][0] - ts[a][0]:,} s, a mean of {mean:.3f} s per round; 1,000 rounds "
                     f"(MaxTxnLife) at this mean is {1000 * mean / 60:.1f} minutes.")
    text = "\n".join(lines) + "\n"
    print(text)
    if "--save" in sys.argv:
        print(store.save("algorand", "round-time.derived.md", text, "https://mainnet-api.algonode.cloud/v2/blocks/",
                         200, "text/markdown; derived",
                         "derived: computed by tools/measure/derived/b_algorand.py from the algod-block-*.json files"))


if __name__ == "__main__":
    main()
