"""Writes answers.txt: what Sigsheet's own reader, which is in Python, says about each damaged file.

    node test/damage/print.ts 4000 | python3 -B test/damage/answers.py <Sigsheet> > test/damage/answers.txt

<Sigsheet> is a clone of https://github.com/ILE-Labs/Sigsheet at the commit in test/vectors-source.txt. Nothing here
knows this repository's engine, so the two readers can't share a mistake.

In a few known ways the Python reader isn't what the specification asks. Each has a correction below. The answer that's
written is the corrected one; where the reader itself says something else, that and the correction's name follow it.
"""

import base64
import contextlib
import hashlib
import json
import sys

sys.path.insert(0, sys.argv[1] + "/generator")
from sigsheet_vectors.ckb import rpc_json, scripts  # noqa: E402
from sigsheet_vectors.ckb.molecule import transaction_hash  # noqa: E402
from sigsheet_vectors.sigsheet import canonical, finalize, messages, reader, schema, signatures  # noqa: E402
from sigsheet_vectors.sigsheet.reader import Refused  # noqa: E402

DEEP = 100_000


# ---- The corrections ----


def configs_without_quantum(value):
    return schema._map(value, "schema.multisig-configs", "multisig_configs", 20, schema.config_from_json)


def size_without_quantum(signer):
    return schema.SECP256K1_SIGNATURE_SIZE if len(signer) == schema.KEY_HASH_SIZE else None


def groups_in_order(spent, development_chain, groups_as_they_are=reader._groups):
    """The first of checks 19 to 21 that any group fails, not the check that the first faulty group fails."""
    groups, failed = {}, []
    for i, cell in enumerate(spent):
        try:
            [(lock_hash, (lock, kind, _))] = groups_as_they_are((cell,), development_chain).items()
        except Refused as e:
            failed.append(e)
        else:
            groups.setdefault(lock_hash, (lock, kind, []))[2].append(i)
    for check in ("lock.hash-type", "lock.single-key-args", "lock.multisig-args"):
        for e in failed:
            if e.check_id == check:
                raise e
    return groups


def templates_in_order(sheet, groups, templates_as_they_are=reader._templates):
    """Check 28 for every group before check 29 for any."""
    for _, kind, inputs in groups.values():
        if kind is not None and inputs[0] >= len(sheet.transaction.witnesses):
            raise Refused("template.missing", "")
    templates_as_they_are(sheet, groups)


class Names(dict):
    """The names that a field may hold. A list or an object isn't one of them, though it can't be a dict's key either."""

    def __contains__(self, name):
        return isinstance(name, str) and super().__contains__(name)


CORRECTIONS = {
    # Section 6.3: a reader may leave the quantum-resistant lock out. The Python has it, this engine doesn't.
    "the quantum-resistant lock left out": [
        (schema, "_configs", configs_without_quantum),
        (schema, "signature_size", size_without_quantum),
    ],
    # Section 5: the checks run in their order, and the first that fails is named.
    "checks 19 to 21 in order": [(reader, "_groups", groups_in_order)],
    "checks 28 and 29 in order": [(reader, "_templates", templates_in_order)],
    # Section 5: a reader gives one of three outcomes. These stop the Python with an error of another kind.
    "a list or an object as a hash type": [
        (rpc_json, "HASH_TYPES", Names(rpc_json.HASH_TYPES)),
        (rpc_json, "DEP_TYPES", Names(rpc_json.DEP_TYPES)),
    ],
    "a number of over 4,300 digits": [],
    "100,000 lists in each other": [],
}


@contextlib.contextmanager
def corrected(names):
    before = [(module, name, getattr(module, name)) for key in names for module, name, _ in CORRECTIONS[key]]
    for key in names:
        for module, name, value in CORRECTIONS[key]:
            setattr(module, name, value)
    digits = sys.get_int_max_str_digits()
    if "a number of over 4,300 digits" in names:
        sys.set_int_max_str_digits(0)
    try:
        yield
    finally:
        sys.set_int_max_str_digits(digits)
        for module, name, value in before:
            setattr(module, name, value)


# ---- The answers ----


def found(accepted):
    """What the reader finds in a file it accepts; damage.test.ts writes the same of what the engine finds."""
    verified = signatures.verify(accepted)
    x = rpc_json.fmt_bytes
    groups = []
    for lock_hash, status in finalize.status(accepted, verified).items():
        group = accepted.groups[lock_hash]
        if status is None:
            groups.append([x(lock_hash), None, list(group.inputs)])
            continue
        message = messages.message(accepted, group)
        groups.append([x(lock_hash), group.kind, list(group.inputs), x(message), list(status.signed), status.ready])
    final = None
    if all(kind is None or rest[-1] for _, kind, *rest in groups):
        transaction, partial = finalize.finalize(accepted, verified)
        final = [rpc_json.transaction_to(transaction), partial]
    return {
        "unsigned id": x(accepted.unsigned_id),
        "transaction hash": x(transaction_hash(accepted.sheet.transaction.raw)),
        "groups": groups,
        "dropped": [[x(drop.group), x(drop.signer), drop.reason] for drop in verified.dropped],
        "normalized": [[x(group), x(signer)] for group, signer in verified.normalized],
        "final": final,
    }


def answer(file, development, corrections=()):
    if "100,000 lists in each other" in corrections:
        # Whatever refuses the outermost list refuses it with only two others in it.
        file = file.replace(b"[" * DEEP, b"[[[").replace(b"]" * DEEP, b"]]]")
    with corrected(corrections):
        try:
            text = canonical.encode(found(reader.read(file, development)))
        except Refused as e:
            return e.check_id
        except Exception as e:  # noqa: BLE001
            return type(e).__name__
        return "accepted " + hashlib.sha256(text).hexdigest()[:16]


def main():
    digest, lines = hashlib.sha256(), []
    for line in sys.stdin:
        item = json.loads(line)
        file, development = base64.b64decode(item["file"]), item["development"]
        digest.update(hashlib.sha256(file).digest())
        right, own = answer(file, development, tuple(CORRECTIONS)), answer(file, development)
        note = ""
        if own != right:
            why = [name for name in CORRECTIONS if answer(file, development, (name,)) == right]
            note = f"; the Python reader: {own} ({' or '.join(why) or 'several corrections'})"
        lines.append(f"{item['seed']} {right}{note}")
    print(f"files {digest.hexdigest()}")
    print("\n".join(lines))


main()
