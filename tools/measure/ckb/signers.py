"""Which members signed each multisig spend: compute the lock's signing message (blake2b over tx hash, the group's first
witness with signatures zeroed, the group's other witnesses, witnesses beyond the inputs; each with a u64 LE length),
recover each signature's public key (secp256k1, pure Python), and match blake160(pubkey) to the member key hashes.
Usage: python -I -X utf8 signers.py <dl dir> <analysis json from analyze_txs.py> <out json>"""
import json, os, sys, hashlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ckbtools as c
P = 2**256 - 2**32 - 977
N = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141
G = (0x79BE667EF9DCBBAC55A06295CE870B07029BFCDB2DCE28D959F2815B16F81798,
     0x483ADA7726A3C4655DA4FBFC0E1108A8FD17B448A68554199C47D08FFB10D4B8)
def add(p, q):
    if p is None: return q
    if q is None: return p
    if p[0] == q[0] and (p[1] + q[1]) % P == 0: return None
    if p == q: l = 3 * p[0] * p[0] * pow(2 * p[1], -1, P) % P
    else: l = (q[1] - p[1]) * pow(q[0] - p[0], -1, P) % P
    x = (l * l - p[0] - q[0]) % P
    return (x, (l * (p[0] - x) - p[1]) % P)
def mul(k, p):
    r = None
    while k:
        if k & 1: r = add(r, p)
        p = add(p, p); k >>= 1
    return r
def recover(msg32, sig65):
    r = int.from_bytes(sig65[:32], "big"); s = int.from_bytes(sig65[32:64], "big"); v = sig65[64]
    x = r + (N if v & 2 else 0)
    y2 = (pow(x, 3, P) + 7) % P; y = pow(y2, (P + 1) // 4, P)
    if (y & 1) != (v & 1): y = P - y
    R = (x, y); e = int.from_bytes(msg32, "big")
    Q = mul(pow(r, -1, N), add(mul(s, R), mul((-e) % N, G)))
    return bytes([2 + (Q[1] & 1)]) + Q[0].to_bytes(32, "big")
def le64(n): return n.to_bytes(8, "little")
dl, anp, outp = sys.argv[1:4]
an = json.load(open(anp))
txd = os.path.join(dl, "chain", "tx")
def prev_lock(op):
    p = os.path.join(txd, op["tx_hash"] + ".json")
    if not os.path.exists(p):
        r = c.rpc("get_transaction", [op["tx_hash"]]); json.dump({"rpc": c.RPC, "result": r}, open(p, "w"))
    t = json.load(open(p))["result"]["transaction"]
    return t["outputs"][int(op["index"], 16)]["lock"]
out = []
for row in an["txs"]:
    if not row["groups"]:
        continue
    tx = json.load(open(os.path.join(txd, row["hash"] + ".json")))["result"]["transaction"]
    wit = [c.h2b(w) for w in tx["witnesses"]]
    nin = len(tx["inputs"])
    if len(row["groups"]) == 1:
        members = {row["groups"][0]["blake160"]: row["ms_inputs"]}
    else:  # map inputs to args through the previous outputs
        members = {}
        for i in row["ms_inputs"]:
            members.setdefault(prev_lock(tx["inputs"][i]["previous_output"])["args"][:42], []).append(i)
    for g in row["groups"]:
        idxs = sorted(members.get(g["blake160"], [g["first_input"]]))
        first = idxs[0]
        wa = c.parse_witness_args(wit[first]); lock = wa["lock"]
        ms = c.parse_multisig_lock(lock)
        zero_lock = lock[:4 + 20 * ms["N"]] + bytes(65 * ms["M"])
        # rebuild WitnessArgs with zeroed signatures: replace the lock bytes in place (same length)
        w0 = wit[first]; pos = w0.find(lock); w0z = w0[:pos] + zero_lock + w0[pos + len(lock):]
        hsh = hashlib.blake2b(digest_size=32, person=b"ckb-default-hash")
        hsh.update(c.h2b(tx["hash"])); hsh.update(le64(len(w0z))); hsh.update(w0z)
        for i in idxs[1:]:
            w = wit[i] if i < len(wit) else b""; hsh.update(le64(len(w))); hsh.update(w)
        for i in range(nin, len(wit)):
            hsh.update(le64(len(wit[i]))); hsh.update(wit[i])
        msg = hsh.digest()
        positions = []
        for sg in ms["sigs"]:
            try:
                pk = recover(msg, c.h2b(sg)); kh = "0x" + c.ckbhash(pk)[:20].hex()
                positions.append(ms["keys"].index(kh) if kh in ms["keys"] else "nonmember")
            except Exception as e:
                positions.append("err")
        out.append({"hash": row["hash"], "time": row["time"], "args": g["blake160"], "M": ms["M"], "N": ms["N"],
                    "R": ms["R"], "keys": ms["keys"], "signer_positions": positions,
                    "signer_keys": [ms["keys"][p] if isinstance(p, int) else p for p in positions],
                    "group_inputs": idxs})
json.dump(out, open(outp, "w"), indent=1)
bad = sum(1 for o in out if any(not isinstance(p, int) for p in o["signer_positions"]))
print("groups", len(out), "with any unmatched signature:", bad)
