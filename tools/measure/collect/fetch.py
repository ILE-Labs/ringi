#!/usr/bin/env python3
"""Collect sources into raw/ with read-only requests, each saved unchanged with its URL and fetch time.

Adapted from ILE Labs' earlier collector (per-host pacing, backoff on
429/5xx, HTML saved with a derived text file) for the wallet-transport research. Differences: the User-Agent is
`research-check/1.0` (research/METHOD.md); GitHub is reached only through `gh api` and its stored login, so no token
is read, printed or saved here; Nervos Talk posts and topics have their own commands.

Usage (files are saved under raw/ in RINGI_MEASURE_DIR, default the current folder):
    python -I -X utf8 tools/measure/collect/fetch.py <list file> [--again]
    python -I -X utf8 tools/measure/collect/fetch.py --one <command line>
List-file lines (# starts a comment):
    web <folder> <url> [file name]                 any page; HTML also gets a derived .txt with its visible text
    gh-file <owner/repo> <ref> <path>              a file at a commit (a branch or tag is resolved to its sha first)
    gh-api <folder> <endpoint> <file name>         a GitHub REST answer saved as JSON (issues, comments, search)
    talk-raw <topic> <post>                        https://talk.nervos.org/raw/<topic>/<post> (one post's markdown)
    talk-json <topic>                              https://talk.nervos.org/t/<topic>.json
    rpc <folder> <endpoint> <method> <params JSON, no spaces> <file name>   a read-only JSON-RPC POST
A URL or file already saved is skipped unless --again. Prints one line per job and a summary.
"""
import collections
import concurrent.futures
import json
import os
import pathlib
import re
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import htmltext  # noqa: E402
import store  # noqa: E402

UA = "research-check/1.0"
MAX_BYTES = 25_000_000
_last = {}
_host_locks = collections.defaultdict(threading.Lock)
_sha_cache, _sha_lock = {}, threading.Lock()


def gap_for(host):
    return 2.0 if host == "talk.nervos.org" else 1.2


def http_get(url, accept=None):
    host = urllib.parse.urlparse(url).hostname or ""
    headers = {"User-Agent": UA, "Accept": accept or "text/html,application/json,text/plain,*/*;q=0.8"}
    with _host_locks[host]:
        net_errors = 0
        for attempt in range(5):
            wait = _last.get(host, 0) + gap_for(host) - time.time()
            if wait > 0:
                time.sleep(wait)
            _last[host] = time.time()
            try:
                req = urllib.request.Request(url, headers=headers)
                with urllib.request.urlopen(req, timeout=40) as r:
                    body = r.read(MAX_BYTES + 1)
                    return r.status, body[:MAX_BYTES], r.headers.get("Content-Type", ""), r.geturl()
            except urllib.error.HTTPError as e:
                if e.code in (429, 502, 503, 504):
                    pause = int(e.headers.get("Retry-After") or 0)
                    pause = min(max(pause, 15 * (attempt + 1)), 300)
                    print(f"  HTTP {e.code} on {url}; waiting {pause} s", flush=True)
                    time.sleep(pause)
                    continue
                try:
                    body = e.read()
                except Exception:  # noqa: BLE001
                    body = b""
                return e.code, body, e.headers.get("Content-Type", ""), url
            except Exception as e:  # noqa: BLE001
                net_errors += 1
                print(f"  error on {url}: {type(e).__name__}: {str(e)[:160]}", flush=True)
                if net_errors >= 2:
                    return 0, f"{type(e).__name__}: {str(e)[:300]}".encode(), "error", url
                time.sleep(5)
    return 0, b"gave up", "error", url


def ext_for(ctype, url):
    ct = ctype.split(";")[0].strip().lower()
    path = urllib.parse.urlparse(url).path.lower()
    if "html" in ct:
        return ".html"
    if "json" in ct:
        return ".json"
    if path.endswith((".md", ".markdown")) or ct in ("text/markdown", "text/x-markdown"):
        return ".md"
    if "xml" in ct:
        return ".xml"
    if ct == "application/pdf":
        return ".pdf"
    if ct.startswith("text/"):
        return ".txt"
    return ".bin"


def web(folder, url, name=None, again=False):
    if not again and store.find(folder, url):
        return "skip", store.find(folder, url)["path"]
    status, body, ctype, final = http_get(url)
    if not name:
        p = urllib.parse.urlparse(url)
        name = store.safe_name((p.hostname or "page") + (p.path if p.path not in ("", "/") else "")
                               + ("_" + p.query if p.query else ""), 90) + ext_for(ctype, url)
    note = f"final URL {final}" if final != url else ""
    path = store.save(folder, name, body, url, status, ctype, note)
    if name.endswith(".html") and body and status == 200:
        m = re.search(rb"charset=[\"']?([A-Za-z0-9_-]+)", body[:4000])
        hm = re.search(r"charset=([A-Za-z0-9_-]+)", ctype)
        enc = hm.group(1) if hm else (m.group(1).decode() if m else "utf-8")
        try:
            raw = body.decode(enc, errors="replace")
        except LookupError:
            raw = body.decode("utf-8", errors="replace")
        text = htmltext.html_to_text(raw, final)
        store.save(folder, pathlib.Path(path).name[:-5] + ".txt", text, url, status, "text/plain; derived",
                   f"derived: visible text of {pathlib.Path(path).name}")
    return status, path


def gh(args, raw=False):
    """Run `gh api` with its stored login. Never prints a token: only the answer body or a short error."""
    env = dict(os.environ)
    env.pop("GITHUB_TOKEN", None)
    env.pop("GH_TOKEN", None)
    cmd = ["gh", "api"] + (["-H", "Accept: application/vnd.github.raw"] if raw else []) + args
    for attempt in range(5):
        p = subprocess.run(cmd, capture_output=True, env=env)
        if p.returncode == 0:
            return True, p.stdout
        err = p.stderr.decode("utf-8", "replace")[-300:]
        if any(k in err.lower() for k in ("rate limit", "http 5", "timeout", "eof", "connection", "secondary")):
            time.sleep(min(20 * (attempt + 1), 120))
            continue
        return False, err.strip().encode()
    return False, b"gave up after 5 tries"


def resolve_sha(repo, ref):
    if re.fullmatch(r"[0-9a-f]{40}", ref):
        return ref
    with _sha_lock:
        if (repo, ref) in _sha_cache:
            return _sha_cache[(repo, ref)]
    ok, out = gh([f"repos/{repo}/commits/{ref}", "--jq", ".sha"])
    sha = out.decode().strip() if ok else ""
    if not re.fullmatch(r"[0-9a-f]{40}", sha):
        raise RuntimeError(f"could not resolve {repo}@{ref}: {out[:200]!r}")
    with _sha_lock:
        _sha_cache[(repo, ref)] = sha
    return sha


def gh_file(repo, ref, path, again=False):
    sha = resolve_sha(repo, ref)
    folder = f"gh/{repo.replace('/', '__')}/{sha[:10]}"
    url = f"https://github.com/{repo}/blob/{sha}/{path}"
    if not again and store.find(folder, url):
        return "skip", store.find(folder, url)["path"]
    ok, body = gh([f"repos/{repo}/contents/{urllib.parse.quote(path)}?ref={sha}"], raw=True)
    name = store.safe_name(path.replace("/", "__"), 150)
    if "." not in name:
        name += ".txt"
    path_saved = store.save(folder, name, body if ok else body, url, 200 if ok else 0,
                            "text/plain" if ok else "error",
                            f"gh api repos/{repo}/contents/{path}?ref={sha} (raw)" + ("" if ok else "; FAILED"))
    return (200 if ok else 0), path_saved


def gh_api(folder, endpoint, name, again=False):
    url = f"https://api.github.com/{endpoint}"
    if not again and store.find(folder, url):
        return "skip", store.find(folder, url)["path"]
    if endpoint.startswith("search/"):
        # GitHub allows about 10 code searches a minute: one search every 7 s, across threads.
        with _host_locks["api.github.com/search"]:
            wait = _last.get("gh-search", 0) + 7 - time.time()
            if wait > 0:
                time.sleep(wait)
            ok, body = gh([endpoint])
            _last["gh-search"] = time.time()
    else:
        ok, body = gh([endpoint])
    return (200 if ok else 0), store.save(folder, name, body, url, 200 if ok else 0,
                                          "application/json" if ok else "error",
                                          f"gh api {endpoint}" + ("" if ok else "; FAILED"))


def talk_raw(topic, post, again=False):
    url = f"https://talk.nervos.org/raw/{topic}/{post}"
    return web("talk", url, f"raw-{topic}-{post}.md", again)


def talk_json(topic, again=False):
    url = f"https://talk.nervos.org/t/{topic}.json"
    return web("talk", url, f"t-{topic}.json", again)


def http_post_json(url, payload):
    host = urllib.parse.urlparse(url).hostname or ""
    data = json.dumps(payload).encode()
    headers = {"User-Agent": UA, "Content-Type": "application/json", "Accept": "application/json"}
    with _host_locks[host]:
        for attempt in range(4):
            wait = _last.get(host, 0) + gap_for(host) - time.time()
            if wait > 0:
                time.sleep(wait)
            _last[host] = time.time()
            try:
                req = urllib.request.Request(url, data=data, headers=headers, method="POST")
                with urllib.request.urlopen(req, timeout=60) as r:
                    return r.status, r.read(MAX_BYTES), r.headers.get("Content-Type", "")
            except urllib.error.HTTPError as e:
                if e.code in (429, 502, 503, 504):
                    time.sleep(min(15 * (attempt + 1), 120))
                    continue
                return e.code, e.read() if hasattr(e, "read") else b"", e.headers.get("Content-Type", "")
            except Exception as e:  # noqa: BLE001
                print(f"  error on {url}: {type(e).__name__}: {str(e)[:160]}", flush=True)
                time.sleep(5)
    return 0, b"gave up", "error"


def rpc(folder, url, method, params, name, again=False):
    """A read-only JSON-RPC call (for example CKB's get_transaction). The saved row's URL is the endpoint; the
    note holds the method and params, so the request can be repeated exactly."""
    if not again and any(r["file"] == name for r in store.rows(folder)):
        return "skip", f"raw/{folder}/{name}"
    payload = {"id": 1, "jsonrpc": "2.0", "method": method, "params": json.loads(params)}
    status, body, ctype = http_post_json(url, payload)
    path = store.save(folder, name, body, url, status, ctype,
                      f"JSON-RPC POST {json.dumps({'method': method, 'params': json.loads(params)})}")
    return status, path


def run_line(line, again):
    parts = line.split()
    cmd, args = parts[0], parts[1:]
    if cmd == "rpc":
        return rpc(args[0], args[1], args[2], args[3], args[4], again)
    if cmd == "web":
        return web(args[0], args[1], args[2] if len(args) > 2 else None, again)
    if cmd == "gh-file":
        return gh_file(args[0], args[1], args[2], again)
    if cmd == "gh-api":
        return gh_api(args[0], args[1], args[2], again)
    if cmd == "talk-raw":
        return talk_raw(args[0], args[1], again)
    if cmd == "talk-json":
        return talk_json(args[0], again)
    raise ValueError(f"unknown command {cmd}")


def main():
    argv = [a for a in sys.argv[1:] if a != "--again"]
    again = "--again" in sys.argv
    if argv and argv[0] == "--one":
        jobs = [" ".join(argv[1:])]
    elif len(argv) == 1:
        jobs = [l.strip() for l in pathlib.Path(argv[0]).read_text(encoding="utf-8").splitlines()
                if l.strip() and not l.strip().startswith("#")]
    else:
        sys.exit(__doc__)
    counts = collections.Counter()
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        futs = {pool.submit(run_line, j, again): j for j in jobs}
        for fu in concurrent.futures.as_completed(futs):
            j = futs[fu]
            try:
                status, path = fu.result()
            except Exception as e:  # noqa: BLE001
                status, path = f"error {type(e).__name__}: {str(e)[:160]}", ""
            counts["skip" if status == "skip" else ("ok" if status == 200 else f"status-{status}")[:40]] += 1
            print(f"{status} {path} <- {j}", flush=True)
    print("summary:", dict(counts))


if __name__ == "__main__":
    main()
