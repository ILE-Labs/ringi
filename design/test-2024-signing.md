# Test: does ckb-cli `util sign-message` (P2) give a member signature the 2024 multisig lock accepts?

Written for ILE Labs. Offline test, 2026-12-07. Throwaway key only (random 32 bytes, deleted at the end). No chain, no funds, no commits.

## Verdict

**Partly shown, not fully: the signature is the right kind (works for the format), the lock itself was not run (unknown for the last step).**

- Shown: `ckb-cli util sign-message --recoverable` outputs a 65-byte r||s||v signature over the raw 32-byte message, with no prefix and no extra hashing. v was 0 or 1 (never 2 or 3 in 41 signatures, as expected). It recovers, in an independent library, to the signer's public key. s was low in the known-message case.
- Not run: the deployed 2024 lock binary. The Sigsheet repository's harness ([`check/locks/run.py`](https://github.com/ILE-Labs/Sigsheet/blob/1663d6c4f3e839eb767c48b4163555ac6c18e4b0/check/locks/run.py)) does run the real lock binaries under ckb-debugger, but it needs a Linux ckb-debugger release and a mainnet fetch of the code cells (its `.work/` folder was absent), so it breaks the offline rule. It was not run and not modified. So "the lock accepts it" is **unknown**, though a signature of this exact form is what the harness's vectors contain (README: "every kept signature recovers to the member"; high-s twin accepted), and the lock only needs a recoverable 65-byte signature whose recovered key hashes to a listed member.
- `sign-data` is the wrong command: it hashes the input (blake2b, "ckb-default-hash") and by default prefixes "Nervos Message:". Its signature recovers to the member key only over that hashed message, not over the lock message.

## Environment and checksums

- ckb-cli v2.0.0, `ckb-cli 2.0.0 (80efc21 2025-12-03)`, from `gh release download v2.0.0 -R nervosnetwork/ckb-cli -p '*windows-msvc.zip'`. (The research pins commit 523c33d from 2026-11-18; the latest release is v2.0.0, so the binary and the code reading may differ.)
- `ckb-cli_v2.0.0_x86_64-pc-windows-msvc.zip` SHA-256 `74977644ac84652c8d2c7ecf983091b3ca9425c34a429eff25ebf8b01f51d2d1`. This equals the digest GitHub publishes for the asset. A detached `.asc` is also published; the PGP signature was not checked.
- Run with `CKB_CLI_HOME` set to a fresh temporary folder, and `--local-only` on every command (no network).
- Node v24.11.1; `@noble/curves` 2.5.0, `@noble/hashes` 2.5.0.

## Commands and outputs

Flags (`util sign-message --help`): `--message <32 bytes>`, `--recoverable`, `--privkey-path` or `--from-account`, `--output-format json`, `--local-only`. There is no prefix or hash flag: the command is always raw.

```
ckb-cli util sign-message --local-only --privkey-path key.txt \
  --message 0x00649914367fd70fa5e3e9fb427ed389fb60d42a1801af228df77b01c46c9d3b \
  --recoverable --output-format json
```
```
{"path":"","recoverable":true,"signature":"0x1e4a92555bfb27fae33c714a6738e6f779e8e18fc00cb5a872188a37816e505c118682255243adf8a806e66eb05c02231f1038fd4669152dfcbc1de2cdc535ee01"}
```
- Throwaway key's public key `03da353277c682a6daa5be6a4398038ccf2eed3fc344e3489b5d19636771de55c5`; lock arg (blake160) `84861ee555910b0e0398e18cc838b6662c7897c7`.
- Layout: bytes 0-31 r, 32-63 s, byte 64 v = `01`. Total 65 bytes. Node: recovers to the member's key, and `verify(r||s, message, pub, prehash:false)` is true, so the signature is over the raw message with no hashing.
- 40 more random 32-byte messages: 40/40 recovered to the member's key and verified over the raw message; v histogram `{0: 20, 1: 20}`.

Variants:

| Variant | Output | Usable for the lock? |
|---|---|---|
| `sign-message --recoverable` | 65 bytes, v 0 or 1, raw message | **Yes: this is the needed form** |
| `sign-message` without `--recoverable` | 64 bytes (r||s, same r and s), `recoverable: false` | No: the lock recovers the key and needs v |
| `sign-data --recoverable` (default, "Nervos Message:" magic) | signs `0xa8881492...883c` (blake2b of magic + data), not the input | No: recovers to the member key only over that hashed message, and not over the lock message (checked: false) |
| `sign-data --recoverable --no-magic-bytes` | signs `0xd57f2b03...0be5` (blake2b of the data) | No: still hashed |

## The member's exact steps on this path

1. The app shows the payment and the 32-byte lock message (`0x` plus 64 hex characters), and warns that ckb-cli shows nothing of the payment.
2. The member runs: `ckb-cli util sign-message --local-only --from-account <lock-arg or sighash address> --message 0x<message> --recoverable --output-format json` (for a key file: `--privkey-path <file>`). The keystore asks for the password.
3. The member copies the `signature` value (130 hex characters after `0x`; the last byte must be 00 or 01, rarely 02 or 03) back to the app. The app should check its length is 65 and that it recovers to a key whose blake160 is in the group's config.
4. Do not use `sign-data`, and do not drop `--recoverable`.

## Open points

- Run the Sigsheet `locks/run.py` harness with two of these signatures in a 2-of-3 on a machine allowed to fetch the code cells and a Linux ckb-debugger. This is the one step missing for a full "works".
- The message is not the same as the transaction hash: the app must build it as the lock does (the research's own message code). This test used an arbitrary 32 bytes.
- `--from-account` (keystore) was not exercised, only `--privkey-path`; both go through the same `sign_message` code per the code reading.
