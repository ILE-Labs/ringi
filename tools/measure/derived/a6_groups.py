#!/usr/bin/env python3
"""A item 6: decode the three large 2024-lock multisig transactions saved in raw/ckb-rpc/ (no network).

For each transaction: the input cells' locks (from the saved transactions that created them), the multisig script in
each witness (S, R, M, N and the N public-key hashes), a check that blake160(script) equals the input lock's args,
and the CKB addresses (full format, bech32m) of the multisig locks and of the receiving locks. Prints a markdown
summary and saves it as raw/ckb-rpc/a6-groups.derived.md with a derived: row in the INDEX. With --searches it also
prints fetch.py lines for forum and GitHub searches of the addresses, lock args and key hashes.

Usage (the data folder is RINGI_MEASURE_DIR, default the current folder):
    python -I -X utf8 tools/measure/derived/a6_groups.py [--funding] [--save] [--searches]
--funding adds the transactions that created the inputs (fetch them first: tools/measure/collect/lists/a-item6-prev.txt).
"""
import hashlib
import json
import os
import pathlib
import sys

ROOT = pathlib.Path(os.environ.get("RINGI_MEASURE_DIR", ".")).resolve()
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "collect"))
import store  # noqa: E402

sys.stdout.reconfigure(encoding="utf-8")
RPC = ROOT / "raw" / "ckb-rpc"
TXS = {
    "0x9c00c8563505cd24360b30a772b130373a06623991742f0b5ea08560874129e7": "2026-09-23 (A §1.4)",
    "0x8bb28c1b6c8353ffb7fea43c77caa99e5549d94b7d89a94b2d2129a4a33ed892": "2026-10-12 (A §1.4)",
    "0x6e886a04a367d153225baa0f0b928d7b82ffe708e5fe2e8fe335cb28495f77ec": "2026-11-05 (A §1.4)",
}
HASH_TYPE = {"data": 0, "type": 1, "data1": 2, "data2": 4}
SIGHASH = "0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8"
CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l"


def blake160(b):
    return hashlib.blake2b(b, digest_size=32, person=b"ckb-default-hash").digest()[:20]


def _polymod(values):
    gen = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3]
    chk = 1
    for v in values:
        b = chk >> 25
        chk = (chk & 0x1ffffff) << 5 ^ v
        for i in range(5):
            chk ^= gen[i] if ((b >> i) & 1) else 0
    return chk


def _convertbits(data, frm, to):
    acc, bits, out, maxv = 0, 0, [], (1 << to) - 1
    for v in data:
        acc = (acc << frm) | v
        bits += frm
        while bits >= to:
            bits -= to
            out.append((acc >> bits) & maxv)
    if bits:
        out.append((acc << (to - bits)) & maxv)
    return out


def address(lock, hrp="ckb"):
    """Full-format CKB address (RFC 0021): 0x00 | code_hash | hash_type | args, bech32m."""
    payload = bytes([0]) + bytes.fromhex(lock["code_hash"][2:]) + bytes([HASH_TYPE[lock["hash_type"]]]) \
        + bytes.fromhex(lock["args"][2:])
    data = _convertbits(payload, 8, 5)
    hrp_exp = [ord(x) >> 5 for x in hrp] + [0] + [ord(x) & 31 for x in hrp]
    pm = _polymod(hrp_exp + data + [0] * 6) ^ 0x2bc830a3
    checksum = [(pm >> 5 * (5 - i)) & 31 for i in range(6)]
    return hrp + "1" + "".join(CHARSET[d] for d in data + checksum)


def witness_lock(w):
    """The lock field of a WitnessArgs molecule table, or None."""
    b = bytes.fromhex(w[2:])
    if len(b) < 16:
        return None
    off_lock, off_in = int.from_bytes(b[4:8], "little"), int.from_bytes(b[8:12], "little")
    if off_in == off_lock:
        return None
    field = b[off_lock:off_in]
    n = int.from_bytes(field[:4], "little")
    return field[4:4 + n]


def multisig(lock_bytes):
    s, r, m, n = lock_bytes[:4]
    script = lock_bytes[:4 + 20 * n]
    keys = ["0x" + lock_bytes[4 + 20 * i:24 + 20 * i].hex() for i in range(n)]
    sigs = (len(lock_bytes) - len(script)) // 65
    return {"S": s, "R": r, "M": m, "N": n, "keys": keys, "blake160": "0x" + blake160(script).hex(), "sigs": sigs}


def load(h):
    return json.loads((RPC / f"tx-{h}.json").read_text(encoding="utf-8"))["result"]


def funding(text_lines):
    """The saved transactions that created the inputs: who signed them (multisig script or a 65-byte single-key
    signature) and where their outputs went."""
    out = ["", "## The transactions that created the inputs", ""]
    seen = []
    for h in TXS:
        for i in load(h)["transaction"]["inputs"]:
            ph = i["previous_output"]["tx_hash"]
            if ph not in TXS and ph not in seen:
                seen.append(ph)
    for ph in seen:
        r = load(ph)
        tx = r["transaction"]
        signers = []
        for w in tx["witnesses"]:
            wl = witness_lock(w) if len(w) > 34 else None
            if wl and wl[0] == 0 and len(wl) > 4 and len(wl) >= 4 + 20 * wl[3]:
                m = multisig(wl)
                signers.append(f"{m['M']}-of-{m['N']} multisig (blake160 {m['blake160']})")
            elif wl and len(wl) == 65:
                signers.append("a single-key signature (65 bytes)")
        outs = []
        for o in tx["outputs"]:
            kind = "single-key" if o["lock"]["code_hash"] == SIGHASH else f"lock {o['lock']['code_hash'][:12]}…"
            outs.append(f"{int(o['capacity'], 16) / 1e8:,.8f} CKB to {kind} args {o['lock']['args']}")
        out.append(f"- {ph} (block {int(r['tx_status']['block_number'], 16)}; {len(tx['inputs'])} inputs): signed by "
                   f"{'; '.join(sorted(set(signers))) or 'no lock in its witnesses'}. Outputs: {'; '.join(outs)}")
    return text_lines + out


def main():
    lines = ["# A item 6: the three large 2024-lock multisig transactions, decoded", "",
             "derived: decoded on " + store.now() + " by `python -I -X utf8 tools/measure/derived/a6_groups.py` from the "
             "transactions saved in raw/ckb-rpc/ (JSON-RPC `get_transaction` on https://mainnet.ckb.dev/). Addresses "
             "are full-format CKB addresses (RFC 0021) built from the lock scripts.", ""]
    groups, receivers, searches = {}, {}, []
    for h, label in TXS.items():
        r = load(h)
        tx = r["transaction"]
        lines += [f"## {h} ({label})", "",
                  f"- Block {int(r['tx_status']['block_number'], 16)}; {len(tx['inputs'])} inputs, "
                  f"{len(tx['outputs'])} outputs. Explorer: https://explorer.nervos.org/transaction/{h}"]
        for k, (i, w) in enumerate(zip(tx["inputs"], tx["witnesses"])):
            po = i["previous_output"]
            prev = load(po["tx_hash"])["transaction"]
            cell = prev["outputs"][int(po["index"], 16)]
            lock = cell["lock"]
            ms = multisig(witness_lock(w)) if witness_lock(w) else None
            cap = int(cell["capacity"], 16) / 1e8
            lines.append(f"- Input {k}: {cap:,.8f} CKB from {po['tx_hash']}#{int(po['index'], 16)}; lock code_hash "
                         f"{lock['code_hash']} ({lock['hash_type']}), args {lock['args']}; address "
                         f"{address(lock)}")
            if ms:
                ok = lock["args"][:42] == ms["blake160"]
                lines.append(f"  - Witness multisig script: S={ms['S']}, R={ms['R']}, M={ms['M']}, N={ms['N']}; "
                             f"{ms['sigs']} signatures; blake160(script) = {ms['blake160']} "
                             f"({'equals' if ok else 'does NOT equal'} the input lock args)")
                key = f"{ms['M']}-of-{ms['N']}"
                groups.setdefault(key, {"keys": ms["keys"], "args": set(), "addresses": set()})
                groups[key]["args"].add(lock["args"])
                groups[key]["addresses"].add(address(lock))
        for k, o in enumerate(tx["outputs"]):
            lock = o["lock"]
            kind = "single-key (secp256k1_blake160_sighash_all)" if lock["code_hash"] == SIGHASH else "other lock"
            lines.append(f"- Output {k}: {int(o['capacity'], 16) / 1e8:,.8f} CKB to {kind}, args {lock['args']}; "
                         f"address {address(lock)}")
            if lock["code_hash"] == SIGHASH:
                receivers.setdefault(lock["args"], {"address": address(lock), "txs": []})["txs"].append(h)
        lines.append("")
    lines += ["## The groups", ""]
    for key, g in groups.items():
        lines.append(f"- **{key}**: lock args {', '.join(sorted(g['args']))}; address(es) "
                     f"{', '.join(sorted(g['addresses']))}")
        lines.append(f"  - Key hashes (blake160 of each public key): {', '.join(g['keys'])}")
    names = list(groups)
    if len(names) == 2:
        a, b = (set(groups[n]["keys"]) for n in names)
        lines.append(f"- Shared key hashes between {names[0]} and {names[1]}: {len(a & b)}: "
                     f"{', '.join(sorted(a & b))}")
    lines += ["", "## The receiving single-key locks", ""]
    for args, v in receivers.items():
        lines.append(f"- args {args}, address {v['address']}: received in {', '.join(x[:10] + '…' for x in v['txs'])}")
    if "--funding" in sys.argv:
        lines = funding(lines)
    text = "\n".join(lines) + "\n"
    print(text)
    if "--save" in sys.argv and "--funding" in sys.argv:
        print(store.save("ckb-rpc", "a6-groups-with-funding.derived.md", text, "https://mainnet.ckb.dev/", 200,
                         "text/markdown; derived", "derived: decoded by tools/measure/derived/a6_groups.py --funding from "
                         "the tx-*.json files in this folder; supersedes a6-groups.derived.md"))
    elif "--save" in sys.argv:
        print(store.save("ckb-rpc", "a6-groups.derived.md", text, "https://mainnet.ckb.dev/", 200,
                         "text/markdown; derived", "derived: decoded by tools/measure/derived/a6_groups.py from the "
                         "tx-*.json files in this folder"))
    if "--searches" in sys.argv:
        terms = []
        for g in groups.values():
            terms += sorted(g["addresses"]) + sorted(g["args"]) + g["keys"]
        for args, v in receivers.items():
            terms += [v["address"], args]
        seen = []
        for t in terms:
            if t not in seen:
                seen.append(t)
        out = ["# A item 6 (2026-12-06): forum and GitHub code searches for the group and receiver addresses, lock "
               "args and key hashes"]
        for t in seen:
            out.append(f"web talk-search https://talk.nervos.org/search.json?q={t} search-{t[:60]}.json")
            out.append(f"gh-api gh-search search/code?q={t} code-{t[:60]}.json")
        lists = ROOT / "lists"
        lists.mkdir(parents=True, exist_ok=True)
        (lists / "a-item6-searches.txt").write_text("\n".join(out) + "\n", encoding="utf-8")
        print(f"wrote {len(out) - 1} search lines to {lists / 'a-item6-searches.txt'}")


if __name__ == "__main__":
    main()
