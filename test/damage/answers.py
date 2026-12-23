"""Writes what Sigsheet's own reader, which is in Python, says about each damaged file, about each random valid one, and
about each one that the engine builds.

    node test/damage/print.ts damaged 4000 | python3 -B test/damage/answers.py <Sigsheet> > test/damage/answers.txt
    node test/damage/print.ts shown 3000 | python3 -B test/damage/answers.py <Sigsheet> > test/shown/answers.txt
    node test/damage/print.ts built 500 | python3 -B test/damage/answers.py <Sigsheet> > test/built/answers.txt

<Sigsheet> is a clone of https://github.com/ILE-Labs/Sigsheet at the commit in test/vectors-source.txt. Nothing here
knows this repository's engine, so the two readers can't share a mistake.

In a few known ways the Python reader isn't what the specification asks. Each has a correction below. The answer that's
written is the corrected one; where the reader itself says something else, that and the correction's name follow it.
"""

import base64
import contextlib
import dataclasses
import hashlib
import json
import sys

sys.path.insert(0, sys.argv[1] + "/generator")
from sigsheet_vectors.ckb import dao, rpc_json, scripts  # noqa: E402
from sigsheet_vectors.ckb.molecule import transaction_hash  # noqa: E402
from sigsheet_vectors.sigsheet import canonical, fee, finalize, messages, reader, schema, show, signatures  # noqa: E402
from sigsheet_vectors.sigsheet.reader import Refused  # noqa: E402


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


def amount_or_stop(output, data, deposit, withdraw, amount_as_it_is=dao.maximum_withdraw):
    """No amount where the script would stop: less capacity than the cell occupies, a rate of zero, over 2^64."""
    if output.capacity < dao.occupied_capacity(output, len(data)) or dao.accumulated_rate(deposit) == 0:
        return None
    amount = amount_as_it_is(output, data, deposit, withdraw)
    return amount if amount < 1 << 64 else None


def since_or_stop(deposit, withdraw, since_as_it_is=dao.minimal_since):
    """The script rejects an epoch whose index isn't below its length."""
    epochs = [dao.epoch_parts(header.epoch) for header in (deposit, withdraw)]
    return since_as_it_is(deposit, withdraw) if all(index < length for _, index, length in epochs) else None


def withdrawal_or_stop(accepted, i, deposit_number, withdrawal_as_it_is=fee._dao_input):
    found = withdrawal_as_it_is(accepted, i, deposit_number)
    if found.amount is not None or found.problem is not None:
        return found
    problem = "an amount the DAO script can't work out"
    return dataclasses.replace(found, exact=False, minimal_since=None, problem=problem)


CORRECTIONS = {
    # Section 6.3: a reader may leave the quantum-resistant lock out. The Python has it, this engine doesn't.
    "the quantum-resistant lock left out": [
        (schema, "_configs", configs_without_quantum),
        (schema, "signature_size", size_without_quantum),
    ],
    # Section 5: the checks run in their order, and the first that fails is named.
    "checks 19 to 21 in order": [(reader, "_groups", groups_in_order)],
    "checks 28 and 29 in order": [(reader, "_templates", templates_in_order)],
    # Section 9.2: a reader follows the DAO's script, and shows no fee where that would reject an input.
    "where the DAO's script stops": [
        (dao, "maximum_withdraw", amount_or_stop),
        (dao, "minimal_since", since_or_stop),
        (fee, "_dao_input", withdrawal_or_stop),
    ],
}


@contextlib.contextmanager
def corrected(names):
    before = [(module, name, getattr(module, name)) for key in names for module, name, _ in CORRECTIONS[key]]
    for key in names:
        for module, name, value in CORRECTIONS[key]:
            setattr(module, name, value)
    try:
        yield
    finally:
        for module, name, value in before:
            setattr(module, name, value)


# ---- The answers ----


def found(accepted):
    """What the reader finds in a file it accepts; compare.ts writes the same of what the engine finds."""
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
        "shown": show.view(accepted, verified),
    }


def answer(file, development, corrections=()):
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
