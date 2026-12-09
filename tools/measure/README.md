# Measurement scripts

The scripts behind the measured numbers in [research/](../../research/) and [design/](../../design/). They are
read-only: they query public endpoints with a generic User-Agent and send nothing. Run them with Python 3.8 or later
and `-I`. The chain scripts call `curl`; the collector reaches GitHub only through `gh api`.

**Where data goes.** Nothing is written into the repository.
- `ckb/*.py` take the data folder as their first argument (`<dl dir>` below) and write under `<dl dir>/chain/`.
- `collect/fetch.py` and `derived/*.py` use `RINGI_MEASURE_DIR` (default: the current folder); saved answers go to
  `raw/`, each folder with an `INDEX.md` of URL, time, size and SHA-256.
- The mainnet RPC is `https://mainnet.ckb.dev/`, or `RINGI_MAINNET_RPC`.

| Script | Reproduces |
|---|---|
| `ckb/live_cells.py <dl dir>`, then `ckb/summ_cells.py <dl dir>` | Live cells and capacity per deployment ([A §2.2](../../research/A-users.md)) |
| `ckb/lock_txs.py <dl dir> <from> <to> <deployment ...>`, `ckb/list_hashes.py`, `ckb/fetch_txs.py`, `ckb/analyze_txs.py` | Activity in the last 365 days, and M-of-N read from the witnesses of spends (A §2.3, §2.4) |
| `ckb/args_txs.py <dl dir> <deployment> <args> <from> <to>` | The transactions of one lock args, listed exactly (A §2.1) |
| `ckb/signers.py <dl dir> <analysis json> <out json>` | The signing message of each lock group, and the member each signature recovers to: every signature matched a member (A §2.1); the deployers' shared keys (A §2.5) |
| `ckb/signer_balances.py <dl/chain dir> <out json>` | Whether the DAO treasury's and the Fiber deployers' keys also hold CKB as single-key accounts (A §6.2) |
| `collect/fetch.py collect/lists/a-item6-txs.txt` (and `-prev`, `-headers`, `-controls`), then `derived/a6_groups.py --funding` | The 9-of-15 and 7-of-12 groups, decoded (A §1.4) |
| `collect/fetch.py collect/lists/b-algorand.txt`, then `derived/b_algorand.py` | Algorand's mean round time (B §11.2) |
| `derived/b_squads.py list`, `collect/fetch.py` on the list it writes, then `derived/b_squads.py decode` | Squads v4's creation fee and upgrade authority (B §3) |
| `sizes/ckb_sizes.py`, `sizes/raw_size.py <tx json ...>`, `sizes/tx_cells.py <tx json ...>` | Transaction sizes and posting costs ([C §1.1, §1.3, §11](../../research/C-paths.md)) |
| `designs/nip17size.py` | The size of a NIP-17 gift wrap for each group size ([D2 §2](../../design/D2-nostr.md)) |
