"""Molecule sizes and costs of CKB transaction shapes used by part C.

Usage:
  python -I ckb_sizes.py verify <tx_json_v2_file> <tx_raw_v0_file>
  python -I ckb_sizes.py costs <price_usd_per_ckb> <fee_rate_median> <fee_rate_mean>

Size rules follow ckb's Molecule schema (blockchain.mol): tables carry a 4-byte
total size plus 4 bytes per field offset; fixvecs carry a 4-byte count; dynvecs
carry a 4-byte total size plus 4 bytes per item offset. The fee-paying size of a
transaction is its serialized size plus 4 (serialized_size_in_block), and the
weight is max(size, cycles * 0.0001705714) (ckb util/types tx_pool.rs).
"""
import json
import sys

sys.stdout.reconfigure(encoding="utf-8")


def bytes_len(hexstr):
    return (len(hexstr) - 2) // 2


def script_size(args_len):
    return 4 + 3 * 4 + 32 + 1 + (4 + args_len)


def cell_output_size(lock_args, type_args=None):
    return 4 + 3 * 4 + 8 + script_size(lock_args) + (script_size(type_args) if type_args is not None else 0)


def dynvec(sizes):
    return 4 + 4 * len(sizes) + sum(sizes) if sizes else 4


def raw_tx_size(n_deps, n_hdeps, n_inputs, outputs, data_lens):
    return (4 + 6 * 4 + 4 + (4 + 37 * n_deps) + (4 + 32 * n_hdeps) + (4 + 44 * n_inputs)
            + dynvec(outputs) + dynvec([4 + d for d in data_lens]))


def tx_size(raw, witness_lens):
    return 4 + 2 * 4 + raw + dynvec([4 + w for w in witness_lens])


def witness_args_size(lock=None, input_type=None, output_type=None):
    return 4 + 3 * 4 + sum(4 + x for x in (lock, input_type, output_type) if x is not None)


def size_from_json(tx):
    outs = []
    for o in tx["outputs"]:
        t = o.get("type")
        outs.append(cell_output_size(bytes_len(o["lock"]["args"]), bytes_len(t["args"]) if t else None))
    raw = raw_tx_size(len(tx["cell_deps"]), len(tx["header_deps"]), len(tx["inputs"]), outs,
                      [bytes_len(d) for d in tx["outputs_data"]])
    return tx_size(raw, [bytes_len(w) for w in tx["witnesses"]])


def occupied(lock_args, data_len, type_args=None):
    """Occupied capacity in CKB: 8 (capacity) + lock (32+1+args) + type + data."""
    return 8 + 32 + 1 + lock_args + ((32 + 1 + type_args) if type_args is not None else 0) + data_len


def verify(json_path, raw_path):
    tx = json.load(open(json_path, encoding="utf-8"))["result"]["transaction"]
    raw_hex = json.load(open(raw_path, encoding="utf-8"))["result"]["transaction"]
    computed = size_from_json(tx)
    actual = bytes_len(raw_hex)
    print(f"tx {tx['hash']}: computed {computed} bytes, actual serialized {actual} bytes, match={computed == actual}")


def costs(price, fee_median, fee_mean):
    SIG = 65 + 20  # WitnessArgs with a 65-byte lock = 85 bytes
    w_sig = witness_args_size(lock=65)
    assert w_sig == SIG
    payloads = [("binary signature record (path F layout)", 121),
                ("one signature with its ids, canonical JSON", 367),
                ("DAO payout, smallest measured encoding", 1388),
                ("DAO payout, format C", 2371),
                ("PR #34, format A (binary)", 367378),
                ("PR #34, format C (hex JSON)", 733078)]
    print("price USD/CKB", price, "| fee rates shannons/KW: median", fee_median, "mean", fee_mean)
    print()
    print("Shape A: a cell holding the payload (sighash lock, 20-byte args, no type), 1 input, payload cell + change, 1 dep")
    for name, d in payloads:
        outs = [cell_output_size(20), cell_output_size(20)]
        raw = raw_tx_size(1, 0, 1, outs, [d, 0])
        size = tx_size(raw, [w_sig]) + 4
        cap = occupied(20, d)
        print(f"  {name}: data {d} B | locked {cap:,} CKB (${cap*price:,.2f}) | tx size {size:,} B | "
              f"fee {size*fee_median/1000/1e8:.8f} CKB at median, {size*fee_mean/1000/1e8:.8f} at mean | "
              f"fits tx pool limit 512,000: {size <= 512000}")
    print()
    print("Shape A2: the same cell with a type script (32-byte args), e.g. a type that marks the cell kind")
    for name, d in payloads[:4]:
        cap = occupied(20, d, 32)
        print(f"  {name}: locked {cap:,} CKB (${cap*price:,.2f})")
    print()
    print("Shape B: payload only in the poster's own witness (output_type field), 1 input -> 1 change output, 1 dep")
    for name, d in payloads:
        outs = [cell_output_size(20)]
        raw = raw_tx_size(1, 0, 1, outs, [0])
        size = tx_size(raw, [witness_args_size(lock=65, output_type=d)]) + 4
        print(f"  {name}: tx size {size:,} B | locked 0 CKB extra | fee {size*fee_median/1000/1e8:.8f} CKB at median "
              f"(${size*fee_median/1000/1e8*price:.10f}), {size*fee_mean/1000/1e8:.8f} at mean | fits 512,000: {size <= 512000}")
    print()
    print("Shape C: reclaim a payload cell: 1 input (the cell) -> 1 output to the owner, 1 dep")
    raw = raw_tx_size(1, 0, 1, [cell_output_size(20)], [0])
    size = tx_size(raw, [w_sig]) + 4
    print(f"  tx size {size} B | fee {size*fee_median/1000/1e8:.8f} CKB at median")
    print()
    print("Minimum cell (sighash lock, no data):", occupied(20, 0), "CKB")
    for n in (3, 5, 7):
        print(f"  notice cell to each of {n} members (61 CKB each, kept by the member): {61*n} CKB (${61*n*price:.2f})")


if __name__ == "__main__":
    if sys.argv[1] == "verify":
        verify(sys.argv[2], sys.argv[3])
    else:
        costs(float(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4]))
