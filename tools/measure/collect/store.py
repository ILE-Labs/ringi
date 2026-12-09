#!/usr/bin/env python3
"""Save fetched bytes unchanged under raw/ and keep an INDEX.md beside them.

Adapted from ILE Labs' earlier collector. ROOT is the data folder: RINGI_MEASURE_DIR, or the current folder.
Imported by the collectors; not run directly.

Each folder under raw/ has an INDEX.md with one row per saved file:
| File | Source URL | Fetched (UTC) | HTTP | Content type | Bytes | SHA-256 | Note |
Rows are only appended and saved files are never edited. A file whose Note starts with "derived:" is not a
download but text made from the saved file the note names (for example the visible text of an HTML page).
"""
import datetime
import hashlib
import os
import pathlib
import re
import threading

ROOT = pathlib.Path(os.environ.get("RINGI_MEASURE_DIR", ".")).resolve()
RAW = ROOT / "raw"
COLUMNS = ["file", "url", "fetched_at", "http_status", "content_type", "bytes", "sha256", "note"]
HEADER = ("| File | Source URL | Fetched (UTC) | HTTP | Content type | Bytes | SHA-256 | Note |\n"
          "|---|---|---|---|---|---|---|---|\n")
_lock = threading.Lock()


def now():
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def cell(value):
    return str(value).replace("|", "%7C").replace("\n", " ").strip()


def rows(folder):
    index = RAW / folder / "INDEX.md"
    if not index.exists():
        return []
    out = []
    for line in index.read_text(encoding="utf-8").splitlines():
        if not line.startswith("| ") or line.startswith("| File |"):
            continue
        parts = [p.strip() for p in line.strip().strip("|").split("|")]
        if len(parts) == len(COLUMNS):
            row = dict(zip(COLUMNS, parts))
            row["path"] = f"raw/{folder}/{row['file']}"
            out.append(row)
    return out


def all_rows():
    out = []
    for index in sorted(RAW.rglob("INDEX.md")):
        folder = index.parent.relative_to(RAW).as_posix()
        out += rows(folder)
    return out


def safe_name(s, limit=120):
    s = re.sub(r"[^A-Za-z0-9._-]+", "_", s).strip("_.")
    return s[:limit] or "file"


def save(folder, name, body, url, status=200, ctype="-", note="", fetched=None):
    """Write body to raw/<folder>/<name> (a new name if taken) and append its INDEX row. Returns the raw path."""
    fetched = fetched or now()
    with _lock:
        d = RAW / folder
        d.mkdir(parents=True, exist_ok=True)
        index = d / "INDEX.md"
        if not index.exists():
            index.write_text(
                f"# Saved records in raw/{folder}\n\n"
                "Saved by the collectors in tools/measure/collect/ with read-only requests (curl-style GET with the "
                "User-Agent `research-check/1.0`, or `gh api`). Saved files are never edited. A row whose Note starts "
                "with `derived:` is text made from another saved file, not a download.\n\n" + HEADER,
                encoding="utf-8")
        stem, dot, ext = name.rpartition(".")
        if not dot:
            stem, ext = name, "txt"
        n, final = 1, name
        while (d / final).exists():
            n += 1
            final = f"{stem}-{n}.{ext}"
        if isinstance(body, str):
            body = body.encode("utf-8")
        (d / final).write_bytes(body)
        row = {"file": final, "url": url, "fetched_at": fetched, "http_status": status, "content_type": ctype or "-",
               "bytes": len(body), "sha256": hashlib.sha256(body).hexdigest(), "note": note}
        with open(index, "a", encoding="utf-8") as f:
            f.write("| " + " | ".join(cell(row.get(c, "")) for c in COLUMNS) + " |\n")
    return f"raw/{folder}/{final}"


def find(folder, url):
    """The latest saved (non-derived) row for url in raw/<folder>, or None."""
    hits = [r for r in rows(folder) if r["url"] == url and not r["note"].startswith("derived:")]
    return hits[-1] if hits else None
