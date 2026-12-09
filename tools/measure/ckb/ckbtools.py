"""Read-only CKB helpers for part A. Every HTTP request goes through curl with a generic User-Agent.
RPC: https://mainnet.ckb.dev/ (public endpoint listed on docs.nervos.org)."""
import hashlib, json, os, subprocess, time

RPC = os.environ.get("RINGI_MAINNET_RPC", "https://mainnet.ckb.dev/")
UA = "research-check/1.0"
DEPLOY = {  # mainnet code hashes (CCC 1.23.1 table; confirmed on chain in the earlier X1)
    "genesis": ("0x5c5069eb0857efc65e1bca0c07df34c31663b3622fd3876c876320fc9634e2a8", "type"),
    "2024": ("0xd1a9f877aed3f5e07cb9c52b61ab96d06f250ae6883cc7f0a2423db0976fc821", "type"),
    "v2": ("0x36c971b8d41fbd94aabca77dc75e826729ac98447b46f91e00796155dddb0d29", "data1"),
}
BY_CODE = {v[0]: k for k, v in DEPLOY.items()}
SECP = ("0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8", "type")
_last = [0.0]

def curl_json(url, body=None, headers=(), timeout=120, min_gap=0.35):
    wait = _last[0] + min_gap - time.time()
    if wait > 0:
        time.sleep(wait)
    _last[0] = time.time()
    cmd = ["curl", "-s", "-f", "--max-time", str(timeout), "-A", UA]
    for h in headers:
        cmd += ["-H", h]
    if body is not None:
        cmd += ["-H", "Content-Type: application/json", "--data-binary", "@-"]
    cmd.append(url)
    for attempt in range(5):
        p = subprocess.run(cmd, input=(json.dumps(body).encode() if body is not None else None),
                           capture_output=True)
        if p.returncode == 0 and p.stdout:
            return json.loads(p.stdout)
        time.sleep(2 + 3 * attempt)
    raise RuntimeError(f"curl failed {p.returncode} for {url}: {p.stderr[:200]!r}")

def rpc(method, params):
    out = curl_json(RPC, {"jsonrpc": "2.0", "id": 1, "method": method, "params": params})
    if "error" in out:
        raise RuntimeError(f"{method}: {out['error']}")
    return out["result"]

def rpc_batch(calls):
    body = [{"jsonrpc": "2.0", "id": i, "method": m, "params": p} for i, (m, p) in enumerate(calls)]
    out = curl_json(RPC, body)
    out = sorted(out, key=lambda r: r["id"])
    res = []
    for r in out:
        if "error" in r:
            raise RuntimeError(str(r["error"]))
        res.append(r["result"])
    return res

def ckbhash(b):
    return hashlib.blake2b(b, digest_size=32, person=b"ckb-default-hash").digest()

def h2b(h):
    return bytes.fromhex(h[2:] if h.startswith("0x") else h)

# ---- bech32 / bech32m (RFC 0021 addresses) ----
CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l"
def _polymod(values):
    gen = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3]
    chk = 1
    for v in values:
        b = chk >> 25
        chk = (chk & 0x1ffffff) << 5 ^ v
        for i in range(5):
            chk ^= gen[i] if ((b >> i) & 1) else 0
    return chk
def _hrp_expand(hrp):
    return [ord(x) >> 5 for x in hrp] + [0] + [ord(x) & 31 for x in hrp]
def decode_address(addr):
    addr = addr.strip().lower()
    pos = addr.rfind("1")
    hrp, data = addr[:pos], [CHARSET.find(c) for c in addr[pos + 1:]]
    if -1 in data:
        raise ValueError("bad char")
    const = _polymod(_hrp_expand(hrp) + data)
    variant = "bech32m" if const == 0x2bc830a3 else ("bech32" if const == 1 else None)
    if variant is None:
        raise ValueError("bad checksum")
    acc, bits, out = 0, 0, []
    for v in data[:-6]:
        acc = (acc << 5) | v; bits += 5
        while bits >= 8:
            bits -= 8; out.append((acc >> bits) & 0xff)
    payload = bytes(out)
    fmt = payload[0]
    if fmt == 0x00:
        code_hash = "0x" + payload[1:33].hex()
        ht = {0: "data", 1: "type", 2: "data1", 4: "data2"}[payload[33]]
        args = "0x" + payload[34:].hex()
    elif fmt == 0x01:
        idx = payload[1]
        code_hash, ht = {0: SECP, 1: (DEPLOY["genesis"][0], "type")}.get(idx, ("short-index-%d" % idx, "type"))
        args = "0x" + payload[2:].hex()
    elif fmt in (0x02, 0x04):
        code_hash = "0x" + payload[1:33].hex(); ht = "data" if fmt == 0x02 else "type"; args = "0x" + payload[33:].hex()
    else:
        raise ValueError("unknown format %d" % fmt)
    return {"network": hrp, "format": fmt, "variant": variant, "code_hash": code_hash, "hash_type": ht,
            "args": args, "deployment": BY_CODE.get(code_hash, "secp256k1" if code_hash == SECP[0] else "other")}

# ---- WitnessArgs / multisig witness parsing ----
def parse_witness_args(wb):
    """Return dict lock/input_type/output_type (bytes or None) if wb is a molecule WitnessArgs table, else None."""
    if len(wb) < 16:
        return None
    total = int.from_bytes(wb[0:4], "little")
    if total != len(wb):
        return None
    offs = [int.from_bytes(wb[4 + 4 * i: 8 + 4 * i], "little") for i in range(3)]
    if offs[0] != 16:
        return None
    ends = offs[1:] + [total]
    fields = []
    for s, e in zip(offs, ends):
        if e < s or e > total:
            return None
        f = wb[s:e]
        if len(f) == 0:
            fields.append(None)
        else:
            n = int.from_bytes(f[0:4], "little")
            if n + 4 != len(f):
                return None
            fields.append(f[4:])
    return {"lock": fields[0], "input_type": fields[1], "output_type": fields[2]}

def parse_multisig_lock(lock):
    """S|R|M|N|N*20|M*65 -> dict, or None if the shape doesn't fit."""
    if lock is None or len(lock) < 4:
        return None
    s, r, m, n = lock[0], lock[1], lock[2], lock[3]
    if len(lock) != 4 + 20 * n + 65 * m:
        return None
    script = lock[: 4 + 20 * n]
    return {"S": s, "R": r, "M": m, "N": n, "blake160": "0x" + ckbhash(script)[:20].hex(),
            "keys": ["0x" + script[4 + 20 * i: 24 + 20 * i].hex() for i in range(n)],
            "sigs": ["0x" + lock[4 + 20 * n + 65 * i: 4 + 20 * n + 65 * (i + 1)].hex() for i in range(m)]}

def encode_full_address(code_hash, hash_type, args, hrp="ckb"):
    payload = bytes([0]) + h2b(code_hash) + bytes([{"data": 0, "type": 1, "data1": 2, "data2": 4}[hash_type]]) + h2b(args)
    acc, bits, data = 0, 0, []
    for b in payload:
        acc = (acc << 8) | b; bits += 8
        while bits >= 5:
            bits -= 5; data.append((acc >> bits) & 31)
    if bits: data.append((acc << (5 - bits)) & 31)
    pm = _polymod(_hrp_expand(hrp) + data + [0] * 6) ^ 0x2bc830a3
    return hrp + "1" + "".join(CHARSET[d] for d in data + [(pm >> 5 * (5 - i)) & 31 for i in range(6)])
