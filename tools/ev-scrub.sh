#!/usr/bin/env bash
# ev-scrub.sh: check the files staged for the evidence branch for anything
# that must never be published.
#
#   tools/ev-scrub.sh            check every file in the index, which is
#                                what the next commit will contain
#   tools/ev-scrub.sh PATH...    check files or folders on disk instead
#
# It prints one line per hit, then "N hits", and exits 0 only on "0 hits".
# Matching ignores case. It needs git and Python 3.8 or later.
#
# What it catches:
#   secret          webhook URLs, GitHub tokens, 64-hex strings in a file
#                   whose name has "key" or on a line that says "private",
#                   12- to 24-word seed phrases, and the contents of the
#                   project's test key files, kept here as SHA-256 hashes
#   local path      absolute paths from a developer's machine
#   internal file   working files that are never published
#   internal note   text tagged [INTERNAL
#   term            extra terms read from tools/.scrub-terms.local, if that
#                   file exists. It isn't in git. One term per line; "#"
#                   starts a comment. A term matches where a word starts; a
#                   term of four characters or fewer that ends in a letter
#                   or digit must also end where a word ends. Links to
#                   ILE-Labs repositories on GitHub are allowed to contain
#                   a term.
set -euo pipefail

py=""
for c in python3 python py; do
  if command -v "$c" >/dev/null 2>&1 &&
     "$c" -I -c 'import sys; sys.exit(sys.version_info < (3, 8))' >/dev/null 2>&1; then
    py="$c"
    break
  fi
done
if [ -z "$py" ]; then
  echo "ev-scrub: Python 3.8 or later is needed" >&2
  exit 2
fi

here="$(cd "$(dirname "$0")" && pwd)"
top="$(git rev-parse --show-toplevel 2>/dev/null || true)"
EV_SCRUB_TOP="$top" EV_SCRUB_TERMS="$here/.scrub-terms.local" \
  exec "$py" -I - "$@" <<'PYEOF'
import bisect, hashlib, os, re, subprocess, sys

sys.stdout.reconfigure(errors="backslashreplace")

# Known secrets: (words, first 16 hex digits of SHA-256). One word is a
# 64-hex key in lowercase; more is a seed phrase in lowercase with single
# spaces.
SECRETS = [
    (1, "12a9ad4917e265f2"),
    (1, "1ada22cb1219b284"),
    (1, "1e281f5a6200d039"),
    (1, "3cbc9edd4262e597"),
    (1, "3d094b33d2871404"),
    (1, "3d63c00fe4120848"),
    (1, "4852dbd93383be9a"),
    (1, "5087d7272c654999"),
    (1, "556559f3ee59efe2"),
    (1, "5577bc2b7f9fdd4e"),
    (1, "5c4589af55fdb699"),
    (1, "6e3d01c93a7626ad"),
    (1, "8258eb5a05688812"),
    (1, "8c8b6ab76a7b4da1"),
    (1, "8e6505946984c679"),
    (1, "91dcda9f346c4444"),
    (1, "970e4e6a60b0a53e"),
    (1, "9f06faf8d62d5d48"),
    (1, "acb7c16638b09e5a"),
    (1, "ad2cb96c6c37a833"),
    (1, "afa6607b75d8839d"),
    (1, "b4a637d38206fa2e"),
    (1, "b5dbe513ef902e67"),
    (1, "c640e5894ddcbb1d"),
    (1, "d0e25b981e63b08f"),
    (1, "d2eacf5dbedade21"),
    (12, "2147d798d3368619"),
]

SELF = "tools/ev-scrub.sh"
TERMS_FILE = "tools/.scrub-terms.local"

PLAIN = [
    ("secret", re.compile(
        r"webhooks/|discord(?:app)?\.com/api|github_pat_|\bgh[opusr]_[a-z0-9]"
        r"|inputs/discord-webhook", re.I)),
    ("local path", re.compile(
        r"\b[a-z]:[\\/]|(?:^|[\s\"'(\[<=`])/(?:[a-z]|home|users)/[a-z]"
        r"|appdata|scratchpad", re.I)),
    ("internal note", re.compile(r"\[internal", re.I)),
]
HEX64 = re.compile(r"(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])", re.I)
SEED_WORD = re.compile(r"[a-z]{3,8}")
LIST_MARK = re.compile(r"^\s*(?:[-*+>]\s+)*(?:\d+[.)]\s+)?")
INTERNAL_NAME = re.compile(
    r"^(?:decisions\.md|tracker\.md|log[^/]*\.md|brief[^/]*\.md|[^/]*-brief\.md)$", re.I)
ILE_LINK = re.compile(r"https?://github\.com/ILE-Labs/[^\s)\]>\"'`]*", re.I)


def sha(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


KEYS = {h for n, h in SECRETS if n == 1}
PHRASES = {}
for n, h in SECRETS:
    if n > 1:
        PHRASES.setdefault(n, set()).add(h)


def load_terms(path):
    if not os.path.isfile(path):
        return None
    terms = []
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            t = line.strip()
            if t and not t.startswith("#"):
                terms.append(t.lower())
    if not terms:
        return []
    parts = []
    for t in sorted(set(terms), key=len, reverse=True):
        p = r"(?<![^\W_])" + re.escape(t)
        if len(t) <= 4 and t[-1].isalnum():
            p += r"(?![^\W_])"
        parts.append(p)
    return terms, re.compile("|".join(parts), re.I)


def term_hits(text):
    if not TERMS:
        return
    masked = ILE_LINK.sub(lambda m: " " * len(m.group(0)), text)
    for m in TERMS[1].finditer(masked):
        yield m.start(), m.end(), "term"


def seed_like(s):
    words = s.split()
    return (12 <= len(words) <= 24 and len(words) % 3 == 0
            and all(SEED_WORD.fullmatch(w) for w in words))


def seed_hits(lines):
    for no, line in enumerate(lines, 1):
        if "|" in line:
            continue
        parts = [LIST_MARK.sub("", line)]
        parts += re.findall(r"[`\"']([^`\"']+)[`\"']", line)
        parts += re.split(r"[:=]", line)[1:]
        for p in parts:
            if seed_like(re.sub(r"[`\"',;\[\]]", " ", p)):
                yield no, p.strip()
                break
    run = 0
    for no, line in enumerate(lines, 1):
        if re.fullmatch(r"\s*(?:[-*+]\s+)?(?:\d+[.)]?\s+)?[a-z]{3,8}\s*", line):
            run += 1
            if run == 12:
                yield no, "12 or more lines of single words"
        else:
            run = 0


def path_hits(path):
    parts = path.lower().split("/")
    dirs = parts[:-1]
    if INTERNAL_NAME.match(parts[-1]):
        yield "internal file", parts[-1]
    for d in ("tasks", "prd"):
        if d in dirs:
            yield "internal file", d + "/"
    if "raw" in dirs and parts[0] != "tests":
        yield "internal file", "raw/ outside tests/"
    if "stage4/inputs/" in "/".join(dirs) + "/":
        yield "internal file", "stage4/inputs/"
    for a, b, label in term_hits(path):
        yield label, path[a:b]


def content_hits(path, text):
    starts = [0] + [m.end() for m in re.finditer("\n", text)]

    def line_of(pos):
        return bisect.bisect_right(starts, pos)

    lines = text.split("\n")
    for label, rx in PLAIN:
        for m in rx.finditer(text):
            yield line_of(m.start()), label, m.group(0)
    keyfile = "key" in path.lower().rsplit("/", 1)[-1]
    for m in HEX64.finditer(text):
        line = lines[line_of(m.start()) - 1]
        if sha(m.group(0).lower()) in KEYS:
            yield line_of(m.start()), "secret", "a known test key"
        elif keyfile or "private" in line.lower():
            yield line_of(m.start()), "secret", m.group(0)[:12] + "..."
    for no, s in seed_hits(lines):
        yield no, "secret", "seed phrase? " + s[:40]
    if PHRASES:
        words = [(m.start(), m.group(0)) for m in re.finditer(r"[a-z]+", text.lower())]
        for n, hs in PHRASES.items():
            for i in range(len(words) - n + 1):
                if sha(" ".join(w for _, w in words[i:i + n])) in hs:
                    yield line_of(words[i][0]), "secret", "a known seed phrase"
    for a, b, label in term_hits(text):
        yield line_of(a), label, text[a:b]


def staged_files(top):
    out = subprocess.run(["git", "ls-files", "-s", "-z"], cwd=top,
                         check=True, capture_output=True).stdout
    entries = []
    for rec in out.split(b"\0"):
        if not rec:
            continue
        meta, path = rec.split(b"\t", 1)
        mode, sha1, _ = meta.split(b" ")
        if mode != b"160000":
            entries.append((path.decode("utf-8", "replace"), sha1))
    cat = subprocess.Popen(["git", "cat-file", "--batch"], cwd=top,
                           stdin=subprocess.PIPE, stdout=subprocess.PIPE)
    for path, sha1 in entries:
        cat.stdin.write(sha1 + b"\n")
        cat.stdin.flush()
        size = int(cat.stdout.readline().split()[2])
        data = cat.stdout.read(size)
        cat.stdout.read(1)
        yield path, data
    cat.stdin.close()
    cat.wait()


def clean(p):
    return os.path.normpath(p).replace("\\", "/")


def disk_files(args):
    for arg in args:
        if os.path.isdir(arg):
            for root, dirs, files in os.walk(arg):
                dirs[:] = [d for d in dirs if d != ".git"]
                for f in sorted(files):
                    p = os.path.join(root, f)
                    with open(p, "rb") as fh:
                        yield clean(p), fh.read()
        else:
            with open(arg, "rb") as fh:
                yield clean(arg), fh.read()


def skipped(path):
    return any(path == x or path.endswith("/" + x) for x in (SELF, TERMS_FILE))


def main(argv):
    if TERMS is None:
        print("ev-scrub: no %s, so only the generic checks run" % TERMS_FILE)
    else:
        print("ev-scrub: loaded %d terms from %s" % (len(TERMS[0]) if TERMS else 0, TERMS_FILE))
    if argv:
        files, kind = disk_files(argv), "files"
    else:
        top = os.environ.get("EV_SCRUB_TOP")
        if not top:
            print("ev-scrub: not inside a git repository", file=sys.stderr)
            return 2
        files, kind = staged_files(top), "staged files"
    hits = checked = 0
    for path, data in files:
        checked += 1
        for label, what in path_hits(path):
            hits += 1
            print('%s: %s: "%s"' % (path, label, what))
        if skipped(path) or b"\0" in data[:8000]:
            continue
        text = data.decode("utf-8", "replace")
        for no, label, what in sorted(content_hits(path, text), key=lambda x: x[0]):
            hits += 1
            print('%s:%d: %s: "%s"' % (path, no, label, what))
    print("ev-scrub: checked %d %s" % (checked, kind))
    print("%d hits" % hits)
    return 0 if hits == 0 else 1


TERMS = load_terms(os.environ.get("EV_SCRUB_TERMS", ""))
sys.exit(main(sys.argv[1:]))
PYEOF
