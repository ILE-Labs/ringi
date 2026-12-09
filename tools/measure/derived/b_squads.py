#!/usr/bin/env python3
"""B: Squads v4's mainnet creation fee and upgrade authority, from Solana RPC answers saved in raw/solana-rpc/.

    python -I -X utf8 tools/measure/derived/b_squads.py plan      # derive the program-config address, write the RPC list
    python -I -X utf8 tools/measure/collect/fetch.py tools/measure/collect/lists/b-squads-rpc.txt
    python -I -X utf8 tools/measure/derived/b_squads.py plan2     # after the first answers: the program-data query
    python -I -X utf8 tools/measure/derived/b_squads.py decode    # decode and save raw/solana-rpc/squads.derived.md

The program id is from lib.rs (`declare_id!`, not the "testing" one) and the config account's seeds and layout are
from state/seeds.rs, state/program_config.rs and instructions/program_config_init.rs, all at Squads v4 commit
3a39735d0c56249bf2ce4b16b3229d7be87ad55f (saved in raw/gh/Squads-Protocol__v4/3a39735d0c/).
The config account is an Anchor account: 8-byte discriminator, authority (32), multisig_creation_fee (u64 LE), treasury
(32), reserved (64). The upgradeable loader's ProgramData account starts with a u32 tag (3), the deploy slot (u64 LE)
and an Option<Pubkey> upgrade authority (1 + 32 bytes).
"""
import base64
import hashlib
import json
import os
import pathlib
import sys

ROOT = pathlib.Path(os.environ.get("RINGI_MEASURE_DIR", ".")).resolve()
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "collect"))
import store  # noqa: E402

sys.stdout.reconfigure(encoding="utf-8")
PROGRAM = "SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf"
RPC_URL = "https://api.mainnet-beta.solana.com"
FOLDER = ROOT / "raw" / "solana-rpc"
LIST = ROOT / "lists" / "b-squads-rpc.txt"
LIST.parent.mkdir(parents=True, exist_ok=True)
B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"


def b58decode(s):
    n = 0
    for ch in s:
        n = n * 58 + B58.index(ch)
    raw = n.to_bytes((n.bit_length() + 7) // 8, "big") if n else b""
    return b"\0" * (len(s) - len(s.lstrip("1"))) + raw


def b58encode(b):
    n = int.from_bytes(b, "big")
    out = ""
    while n:
        n, r = divmod(n, 58)
        out = B58[r] + out
    return "1" * (len(b) - len(b.lstrip(b"\0"))) + out


# ed25519 point decompression, to tell whether 32 bytes are a curve point (a PDA must not be one).
P = 2 ** 255 - 19
D = (-121665 * pow(121666, P - 2, P)) % P
I_SQRT = pow(2, (P - 1) // 4, P)


def on_curve(b):
    y = int.from_bytes(b, "little") & ((1 << 255) - 1)
    if y >= P:
        return False
    x2 = (y * y - 1) * pow(D * y * y + 1, P - 2, P) % P
    if x2 == 0:
        return True
    x = pow(x2, (P + 3) // 8, P)
    if (x * x - x2) % P != 0:
        x = x * I_SQRT % P
    return (x * x - x2) % P == 0


def find_pda(seeds, program):
    pid = b58decode(program)
    for bump in range(255, -1, -1):
        h = hashlib.sha256(b"".join(seeds) + bytes([bump]) + pid + b"ProgramDerivedAddress").digest()
        if not on_curve(h):
            return b58encode(h), bump
    raise RuntimeError("no PDA")


def rpc_line(method, params, name):
    return f"rpc solana-rpc {RPC_URL} {method} {json.dumps(params, separators=(',', ':'))} {name}"


def load(name):
    return json.loads((FOLDER / name).read_text(encoding="utf-8"))


def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 else "decode"
    cfg, bump = find_pda([b"multisig", b"program_config"], PROGRAM)
    if cmd == "plan":
        lines = ["# B (2026-12-06): Squads v4 program config and upgrade authority, Solana mainnet public RPC",
                 rpc_line("getAccountInfo", [cfg, {"encoding": "base64"}], "squads-program-config.json"),
                 rpc_line("getAccountInfo", [PROGRAM, {"encoding": "jsonParsed"}], "squads-program.json")]
        LIST.write_text("\n".join(lines) + "\n", encoding="utf-8")
        print(f"program config PDA {cfg} (bump {bump}); wrote {LIST.relative_to(ROOT)}")
        return
    if cmd == "plan2":
        prog = load("squads-program.json")["result"]["value"]
        pdata = prog["data"]["parsed"]["info"]["programData"]
        line = rpc_line("getAccountInfo", [pdata, {"encoding": "base64", "dataSlice": {"offset": 0, "length": 45}}],
                        "squads-programdata-head.json")
        with open(LIST, "a", encoding="utf-8") as f:
            f.write(line + "\n")
        print(f"program data account {pdata}; appended its query to {LIST.relative_to(ROOT)}")
        return
    conf = load("squads-program-config.json")["result"]
    data = base64.b64decode(conf["value"]["data"][0])
    authority, fee, treasury = b58encode(data[8:40]), int.from_bytes(data[40:48], "little"), b58encode(data[48:80])
    prog = load("squads-program.json")["result"]
    pdata = prog["value"]["data"]["parsed"]["info"]["programData"]
    head = load("squads-programdata-head.json")["result"]
    hb = base64.b64decode(head["value"]["data"][0])
    tag, slot = int.from_bytes(hb[:4], "little"), int.from_bytes(hb[4:12], "little")
    upgrade = b58encode(hb[13:45]) if hb[12] == 1 else "None (immutable)"
    text = f"""# Squads v4 on Solana mainnet: creation fee and upgrade authority

derived: decoded on {store.now()} by `python -I -X utf8 tools/measure/derived/b_squads.py decode` from the Solana RPC answers
saved in this folder (`getAccountInfo` on {RPC_URL}; the requests are in each file's INDEX note).

- Program id: {PROGRAM} (lib.rs `declare_id!`, Squads v4 commit 3a39735d0c56249bf2ce4b16b3229d7be87ad55f).
- Program-config account: {cfg} (PDA of seeds "multisig", "program_config"; bump {bump}). Answer at slot
  {conf['context']['slot']}: owner {conf['value']['owner']}, {len(data)} bytes, {conf['value']['lamports']} lamports.
  - authority: {authority}
  - multisig_creation_fee: {fee} lamports ({fee / 1e9:.9f} SOL)
  - treasury: {treasury}
- Program account: executable {prog['value']['executable']}, owner {prog['value']['owner']}; program data account {pdata}.
- Program data (first 45 bytes, answer at slot {head['context']['slot']}): tag {tag}, last deploy slot {slot},
  upgrade authority: {upgrade}
"""
    print(text)
    if "--save" in sys.argv:
        print(store.save("solana-rpc", "squads.derived.md", text, RPC_URL, 200, "text/markdown; derived",
                         "derived: decoded by tools/measure/derived/b_squads.py from the squads-*.json files in this folder"))


if __name__ == "__main__":
    main()
