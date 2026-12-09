"""G-06: Sigsheet's own reader and `show` view (spec section 9.1) decode the committed token spend from chain data.
Run: python -I g06_sigsheet_show.py <Sigsheet generator folder> <chain-data.json> <out.json>"""
import json
import sys

sys.path.insert(0, sys.argv[1])
from sigsheet_vectors.ckb.hashing import blake160  # noqa: E402
from sigsheet_vectors.ckb import molecule  # noqa: E402
from sigsheet_vectors.sigsheet import canonical, reader, show, signatures  # noqa: E402

item = json.load(open(sys.argv[2], encoding="utf-8"))["items"][0]
tx = {k: v for k, v in item["tx"].items() if k != "hash"}
w = molecule.decode_witness_args(bytes.fromhex(tx["witnesses"][0][2:]))
lock = w.lock
n, m = lock[3], lock[2]
keys = [lock[4 + 20 * k : 24 + 20 * k] for k in range(n)]
script = lock[: 4 + 20 * n]
tx["witnesses"] = ["0x"] + tx["witnesses"][1:]
sheet = {"version": "0x1", "transaction": tx, "context": item["context"], "headers": {}, "inclusion_proofs": {},
         "multisig_configs": {"0x" + blake160(script).hex(): {"public_key_hashes": ["0x" + k.hex() for k in keys], "require_first_n": lock[1], "threshold": m}},
         "signatures": {}}
acc = reader.read(canonical.encode(sheet))
v = show.view(acc, signatures.verify(acc))
json.dump(v, open(sys.argv[3], "w", encoding="utf-8"), indent=2)
for o in v["outputs"]:
    print(o["index"], o.get("label"), o["capacity"], o["lock"]["addresses"]["testnet"][:24] + "...", json.dumps(o.get("token")))
print("tokens", json.dumps(v["tokens"]))
print("fee", json.dumps(v["fee"]))
