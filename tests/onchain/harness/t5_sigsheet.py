"""Stage 4, V1, T5: the second, independent message computation, with ILE Labs' Sigsheet code (Python, standard
library only: its own molecule encoding, blake2b and secp256k1 recovery; it shares no code with CCC).

For each committed multisig transaction collected by t5-collect.mjs (from the testnet node):
  1. build a Sigsheet file from the chain data alone: the transaction with each multisig group's first witness turned
     back into its template, the spent transactions as context, and the config read from the committed witness lock;
  2. the Sigsheet reader accepts it; Sigsheet computes each group's message (`messages.message`);
  3. each committed signature is filed under the member it recovers to (Sigsheet's own `check_entry`);
  4. Sigsheet verifies the signatures and finalizes; the finalized transaction must equal the committed one byte for
     byte.
Run: python -I t5_sigsheet.py <Sigsheet generator folder> <chain-data.json> <out.json>
"""

import json
import sys

sys.path.insert(0, sys.argv[1])

from sigsheet_vectors.ckb import molecule, rpc_json  # noqa: E402
from sigsheet_vectors.ckb.hashing import blake160  # noqa: E402
from sigsheet_vectors.sigsheet import canonical, finalize, messages, reader, signatures  # noqa: E402

MULTISIG = {
    "0x5c5069eb0857efc65e1bca0c07df34c31663b3622fd3876c876320fc9634e2a8",
    "0x765b3ed6ae264b335d07e73ac332bf2c0f38f8d3340ed521cb447b4c42dd5f09",
    "0x36c971b8d41fbd94aabca77dc75e826729ac98447b46f91e00796155dddb0d29",
}


def lock_parts(witness_hex):
    w = molecule.decode_witness_args(bytes.fromhex(witness_hex[2:]))
    lock = w.lock
    n = lock[3]
    m = lock[2]
    r = lock[1]
    keys = [lock[4 + 20 * k : 24 + 20 * k] for k in range(n)]
    script = lock[: 4 + 20 * n]
    sigs = [lock[4 + 20 * n + 65 * k : 4 + 20 * n + 65 * (k + 1)] for k in range(m)]
    return script, keys, r, m, sigs


def sheet_for(item, sigs_by_group):
    tx = {k: v for k, v in item["tx"].items() if k != "hash"}
    tx["witnesses"] = list(tx["witnesses"])
    configs = {}
    groups = {}
    for i, inp in enumerate(tx["inputs"]):
        op = inp["previous_output"]
        lock = item["context"][op["tx_hash"]]["outputs"][int(op["index"], 16)]["lock"]
        if lock["code_hash"] not in MULTISIG:
            continue
        key = json.dumps(lock, sort_keys=True)
        groups.setdefault(key, (lock, []))[1].append(i)
    for lock, inputs in groups.values():
        script, keys, r, m, _ = lock_parts(item["tx"]["witnesses"][inputs[0]])
        configs["0x" + blake160(script).hex()] = {
            "public_key_hashes": ["0x" + k.hex() for k in keys],
            "require_first_n": r,
            "threshold": m,
        }
        tx["witnesses"][inputs[0]] = "0x"
    return {
        "version": "0x1",
        "transaction": tx,
        "context": item["context"],
        "headers": {},
        "inclusion_proofs": {},
        "multisig_configs": configs,
        "signatures": sigs_by_group,
    }, groups


def main():
    _, _, data_path, out_path = sys.argv
    items = json.load(open(data_path, encoding="utf-8"))["items"]
    out = []
    for item in items:
        sheet, groups = sheet_for(item, {})
        accepted = reader.read(canonical.encode(sheet))
        sigs_by_group = {}
        msgs = {}
        for g in accepted.groups.values():
            if g.kind is None:
                continue
            msg = messages.message(accepted, g)
            msgs["0x" + g.lock_hash.hex()] = "0x" + msg.hex()
            _, keys, _, _, committed = lock_parts(item["tx"]["witnesses"][g.inputs[0]])
            entries = {}
            for s in committed:
                for k in keys:
                    if signatures.check_entry(g, msg, k, s) is None:
                        entries["0x" + k.hex()] = "0x" + s.hex()
            sigs_by_group["0x" + g.lock_hash.hex()] = entries
        sheet2, _ = sheet_for(item, sigs_by_group)
        accepted2 = reader.read(canonical.encode(sheet2))
        verified = signatures.verify(accepted2)
        final, partial = finalize.finalize(accepted2, verified)
        chain = rpc_json.transaction_from({k: v for k, v in item["tx"].items() if k != "hash"}, "chain")
        same_bytes = molecule.encode_transaction(final) == molecule.encode_transaction(chain)
        rec = {
            "label": item["label"],
            "tx_hash": item["hash"],
            "sigsheet_tx_hash": "0x" + molecule.transaction_hash(final.raw).hex(),
            "groups": [
                {
                    "lock_hash": lh,
                    "kind": accepted.groups[bytes.fromhex(lh[2:])].kind,
                    "inputs": list(accepted.groups[bytes.fromhex(lh[2:])].inputs),
                    "sigsheet_message": m,
                    "signed_message_from_harness": item.get("signedMessage"),
                    "signers_verified": ["0x" + k.hex() for k in sorted(verified.signatures.get(bytes.fromhex(lh[2:]), {}))],
                    "dropped": [[d.group.hex(), d.signer.hex(), d.reason] for d in verified.dropped],
                    "normalized_to_low_s": len(verified.normalized),
                }
                for lh, m in msgs.items()
            ],
            "finalized_equals_committed_bytes": same_bytes,
            "partial": partial,
        }
        out.append(rec)
        g0 = rec["groups"][0]
        match = g0["signed_message_from_harness"] in (None, g0["sigsheet_message"])
        print(
            item["label"],
            g0["kind"],
            "inputs", g0["inputs"],
            "message", g0["sigsheet_message"],
            "| harness/CCC message matches:", match if g0["signed_message_from_harness"] else "n/a",
            "| verified signers:", len(g0["signers_verified"]),
            "| finalize == committed bytes:", same_bytes,
        )
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(out, f, indent=2)
        f.write("\n")


main()
