#!/usr/bin/env node
// One run that re-checks the evidence. Usage (from the repository): bash tools/run-all.sh [flags]
//   A  every testnet transaction the evidence and the proposal cite (tools/one-run/manifest.json), read-only
//   B  the local test suites: delivery (V2) and the local page's attack tests (V3)
//   C  the scrub check, tools/ev-scrub.sh
//   D  with --relays: which public relays still serve the V2 test events
// Flags: --quick, --no-network (B and C only), --relays, --reproduce (print how to re-run the testnet tests).
// Writes one-run-results.json (or RINGI_ONE_RUN_OUT) and exits 0 only if every required check passes.
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..", "..");
const ONCHAIN = path.join(REPO, "tests", "onchain", "harness");
const DELIVERY = path.join(REPO, "tests", "delivery", "harness");
const CLAIMS = path.join(REPO, "tests", "claims-and-security", "harness");
const FLAGS = ["--quick", "--no-network", "--relays", "--reproduce", "--help"];
const argv = process.argv.slice(2);
const bad = argv.filter((a) => !FLAGS.includes(a));
if (bad.length || argv.includes("--help")) {
  console.log("Usage: bash tools/run-all.sh [--quick] [--no-network] [--relays] [--reproduce]");
  process.exit(bad.length ? 2 : 0);
}
const QUICK = argv.includes("--quick");
const NONET = argv.includes("--no-network");
const RELAYS = argv.includes("--relays");
const RPC = (process.env.RINGI_TESTNET_RPC || "https://testnet.ckb.dev/").replace(/\/*$/, "/");
const OUT = path.resolve(process.env.RINGI_ONE_RUN_OUT || "one-run-results.json");
const CACHE = path.join(os.tmpdir(), "ringi-one-run-cache");
// Third-party files the delivery tests read (b1): fetched from pinned commits, checked against their SHA-256, cached.
const PINNED = [
  ["dl-nip44/nip44.vectors.json", "https://raw.githubusercontent.com/paulmillr/nip44/671a1f04bcfacaf125b0db68adc45bc9ce0e763b/nip44.vectors.json", "269ed0f69e4c192512cc779e78c555090cebc7c785b609e338a62afc3ce25040"],
  ["dl-nips/README-master.md", "https://raw.githubusercontent.com/nostr-protocol/nips/7b2b4633a305db26e8356bb5454a6c190ad6083e/README.md", "35d7b488a9132c250839532d3621af5d37a7e8accda8e1dac92ca39da4a607df"],
  ["dl-nips/schema-204f47c.yaml", "https://raw.githubusercontent.com/nostr-protocol/registry-of-kinds/204f47cd83d488f3486fae82ef421b13517e0d80/schema.yaml", "1e2bf468dc891f17fe69637a8611d2a76a37579bbf31d1aa2bb6683f8a19eb7d"],
];

if (argv.includes("--reproduce")) {
  console.log(`To re-run the testnet tests themselves, with throwaway keys and testnet CKB:

1. cd tests/onchain/harness && npm ci --ignore-scripts
2. Choose a work folder outside the repository and set RINGI_V1_WORK to it. Put ckb-cli v2.0.0 at
   $RINGI_V1_WORK/bin/ckb-cli.exe (or edit CKB_CLI in lib.mjs); its SHA-256 is in tests/onchain/V1-onchain.md, section 2.
3. node keygen.mjs A B C D F      throwaway keys in $RINGI_V1_WORK/keys (public data goes to raw/T2-keys-public.json)
   node faucet.mjs A B C D F      testnet CKB from the Nervos faucet: no login, no captcha
   node fund.mjs                  fresh multisig cells for the tests (the cells used before are spent)
4. Run the test you want, for example node t3.mjs, node t6.mjs, node t7.mjs r1 ... Each section of
   tests/onchain/V1-onchain.md names its script, its criterion and its raw output.
5. T11 (Neuron) and T12 (UTXO Global's extension) need a person: follow tests/onchain/V1-T11-neuron-instructions.md
   and tests/onchain/V1-T12-extension-instructions.md. G-13 needs a Linux host over ssh (RINGI_V1_SSH_HOST).

Never commit the keys, and never reuse them. See tests/onchain/harness/README.md.`);
  process.exit(0);
}

const t0 = Date.now();
const checks = [];
const fmtMs = (ms) => (ms >= 60000 ? `${Math.floor(ms / 60000)} min ${Math.round((ms % 60000) / 1000)} s` : ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`);
function record(part, id, name, status, required, detail = "", ms = null) {
  checks.push({ part, id, name, status, required, detail, ms });
  console.log(`[${part}] ${status.padEnd(4)} ${name}${detail ? `: ${detail}` : ""}${ms != null ? ` (${fmtMs(ms)})` : ""}`);
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ringi-one-run-"));
fs.mkdirSync(CACHE, { recursive: true });

// ------------------------------------------------------------------ environment
// 20.11 is the first Node.js 20 with --test-timeout, which the V3 attack tests' published command uses.
const [nodeMajor, nodeMinor] = process.versions.node.split(".").map(Number);
record("env", "node", `Node.js 20.11 or later (${process.version})`, nodeMajor > 20 || (nodeMajor === 20 && nodeMinor >= 11) ? "PASS" : "FAIL", true);
const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: "utf8", windowsHide: true, ...opts });
// On Windows, "python3" and "python" can be the Microsoft Store's stand-ins, which only point to the Store. Running one
// makes Node.js 20 abort at its next child process, so they are recognised by their link and skipped, never run.
function storeStandIn(cmd) {
  if (process.platform !== "win32") return false;
  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    const f = path.join(dir, `${cmd}.exe`);
    try { fs.lstatSync(f); } catch { continue; }
    try { return /DesktopAppInstaller|AppInstallerPython/i.test(fs.readlinkSync(f)); } catch { return false; }
  }
  return false;
}
let python = null;
for (const c of ["python3", "python", "py"]) {
  if (storeStandIn(c)) continue;
  const r = run(c, ["-I", "-c", "import sys; print(sys.version.split()[0]); sys.exit(sys.version_info < (3, 8))"]);
  if (r.status === 0) { python = `${c} ${r.stdout.trim()}`; break; }
}
record("env", "python", `Python 3.8 or later${python ? ` (${python})` : ""}`, python ? "PASS" : "FAIL", true);
const git = run("git", ["--version"]);
record("env", "git", `git${git.status === 0 ? ` (${git.stdout.trim().replace("git version ", "")})` : ""}`, git.status === 0 ? "PASS" : "FAIL", true);
const bash = run("bash", ["--version"]);
record("env", "bash", "bash, for the scrub check", bash.status === 0 ? "PASS" : "FAIL", true);
const cargo = run("cargo", ["--version"]);
record("env", "cargo", `cargo, optional${cargo.status === 0 ? ` (${cargo.stdout.trim()})` : ": not found, and not needed by this run"}`, cargo.status === 0 ? "PASS" : "SKIP", false);

function npmCi(dir, label) {
  if (fs.existsSync(path.join(dir, "node_modules"))) return record("env", `deps-${label}`, `dependencies of ${label} (already installed)`, "PASS", true);
  if (NONET) return record("env", `deps-${label}`, `dependencies of ${label}`, "FAIL", true, "not installed; run once without --no-network");
  const s = Date.now();
  const r = run("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund", "--omit=dev", "--loglevel=error"], { cwd: dir, shell: true });
  record("env", `deps-${label}`, `npm ci in ${label}`, r.status === 0 ? "PASS" : "FAIL", true, r.status === 0 ? "" : (r.stderr || r.stdout).trim().split("\n").slice(-2).join(" "), Date.now() - s);
}
if (!NONET) npmCi(ONCHAIN, "tests/onchain/harness");
npmCi(DELIVERY, "tests/delivery/harness");

// ------------------------------------------------------------------ A: the chain
const manifest = JSON.parse(fs.readFileSync(path.join(HERE, "manifest.json"), "utf8"));
const groupNames = (g, hashes) => hashes.map((h) => g.names[g.members.indexOf(h)] ?? h.slice(0, 10)).join(",");

async function rpc(method, params) {
  let last;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const r = await fetch(RPC, {
        method: "POST",
        headers: { "content-type": "application/json", "user-agent": "ringi-one-run/1.0" },
        body: JSON.stringify({ id: 1, jsonrpc: "2.0", method, params }),
        signal: AbortSignal.timeout(30000),
      });
      const j = await r.json();
      if (j.error) throw new Error(`${method}: ${j.error.message}`);
      return j.result;
    } catch (e) {
      last = e;
      await new Promise((res) => setTimeout(res, 400 * 2 ** attempt));
    }
  }
  throw last;
}

async function partA() {
  const req = createRequire(path.join(ONCHAIN, "package.json"));
  const { ccc } = req("@ckb-ccc/core");
  const { JsonRpcTransformers } = req("@ckb-ccc/core/advanced");
  const client = new ccc.ClientPublicTestnet({ url: RPC });
  const prevCache = new Map();
  const prevTx = (h) => {
    if (!prevCache.has(h)) prevCache.set(h, rpc("get_transaction", [h]).then((r) => r.transaction));
    return prevCache.get(h);
  };
  const hex = (b) => "0x" + Buffer.from(b).toString("hex");
  const unhex = (s) => Buffer.from(s.slice(2), "hex");
  const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
  const blake160 = (bytes) => ccc.hashCkb(bytes).slice(0, 42);

  async function checkTx(t) {
    const s = Date.now();
    const res = await rpc("get_transaction", [t.hash]);
    const st = res?.tx_status?.status ?? "unknown";
    const block = res?.tx_status?.block_number ? Number(BigInt(res.tx_status.block_number))
      : res?.tx_status?.block_hash ? Number(BigInt((await rpc("get_header", [res.tx_status.block_hash])).number)) : null;
    const where = block != null ? `block ${block.toLocaleString("en-US")}` : st;
    if (st !== "committed") return { ok: false, detail: `status ${st}`, ms: Date.now() - s };
    if (t.kind !== "multisig") return { ok: true, detail: `committed, ${where}`, ms: Date.now() - s, block };
    const problems = [];
    const raw = res.transaction;
    const tx = JsonRpcTransformers.transactionTo(raw);
    if (tx.hash() !== t.hash) problems.push("CCC recomputes a different transaction hash");
    const dep = manifest.deployments[t.deployment];
    const locks = [];
    for (const inp of raw.inputs) {
      const p = await prevTx(inp.previous_output.tx_hash);
      locks.push(p.outputs[Number(BigInt(inp.previous_output.index))].lock);
    }
    const idx = locks.map((l, i) => (l.code_hash === dep.codeHash && l.hash_type === dep.hashType && l.args === t.lockArgs ? i : -1)).filter((i) => i >= 0);
    if (!idx.length) problems.push(`no input under ${t.deployment} with args ${t.lockArgs.slice(0, 12)}...`);
    if ((t.lockArgs.length - 2) / 2 !== t.argsBytes) problems.push(`args are ${(t.lockArgs.length - 2) / 2} bytes, expected ${t.argsBytes}`);
    let signers = [];
    if (idx.length) {
      const i0 = idx[0];
      const wa = ccc.WitnessArgs.fromBytes(raw.witnesses[i0]);
      const lock = unhex(wa.lock ?? "0x");
      const [S, R, M, N] = lock.subarray(0, 4);
      const keys = [...Array(N).keys()].map((k) => hex(lock.subarray(4 + 20 * k, 24 + 20 * k)));
      const config = lock.subarray(0, 4 + 20 * N);
      const sigs = [...Array(M).keys()].map((k) => hex(lock.subarray(4 + 20 * N + 65 * k, 4 + 20 * N + 65 * (k + 1))));
      const g = manifest.groups[t.group];
      if (S !== 0) problems.push(`witness format byte ${S}`);
      if (M !== t.threshold || R !== t.requireFirstN) problems.push(`M=${M}, R=${R}; expected M=${t.threshold}, R=${t.requireFirstN}`);
      if (keys.join() !== t.expectedMembers.join()) problems.push("the witness's member list differs from the recorded config");
      if (blake160(config) !== t.lockArgs.slice(0, 42)) problems.push("blake160 of the witness config is not the lock args");
      if (lock.length !== 4 + 20 * N + 65 * M) problems.push(`lock field is ${lock.length} bytes, expected ${4 + 20 * N + 65 * M}`);
      // The signing message with CCC: the group's first witness with the signatures zeroed, then sighash-all.
      const zeroed = Buffer.concat([config, Buffer.alloc(65 * M)]);
      const tz = JsonRpcTransformers.transactionTo(raw);
      tz.witnesses[i0] = hex(ccc.WitnessArgs.from({ lock: hex(zeroed), inputType: wa.inputType, outputType: wa.outputType }).toBytes());
      const script = ccc.Script.from({ codeHash: dep.codeHash, hashType: dep.hashType, args: t.lockArgs });
      const info = await tz.getSignHashInfo(script, client);
      // The same message, computed independently: tx hash, then each group witness and every witness past the inputs.
      const parts = [unhex(t.hash)];
      tz.witnesses.forEach((w, i) => {
        if (i >= raw.inputs.length || idx.includes(i)) { const b = unhex(w); parts.push(u64(b.length), b); }
      });
      const mine = ccc.hashCkb(Buffer.concat(parts));
      if (!info || info.message !== mine) problems.push("CCC's message and the independent computation differ");
      const message = info?.message ?? mine;
      for (const sg of sigs) {
        try { signers.push(blake160(unhex(ccc.recoverMessageSecp256k1(message, sg)))); } catch (e) { problems.push(`a signature doesn't recover: ${e.message}`); }
      }
      const outsiders = signers.filter((h) => !t.expectedMembers.includes(h));
      if (outsiders.length) problems.push(`${outsiders.length} signature(s) recover to non-members`);
      if (new Set(signers).size !== M) problems.push("signers are not M distinct members");
      if (t.expectedSigners && [...signers].sort().join() !== [...t.expectedSigners].sort().join()) problems.push("signers differ from the recorded signers");
      return { ok: !problems.length, detail: problems.length ? problems.join("; ") : `committed, ${where}, ${t.deployment} ${t.argsBytes}-byte args, signed by ${groupNames(g, signers)}`, ms: Date.now() - s, block, signers };
    }
    return { ok: false, detail: problems.join("; "), ms: Date.now() - s };
  }

  const list = manifest.transactions.filter((t) => !QUICK || t.citedInProposal);
  const results = new Array(list.length);
  let next = 0;
  async function worker() {
    while (next < list.length) {
      const i = next++;
      const t = list[i];
      try { results[i] = await checkTx(t); } catch (e) { results[i] = { ok: false, detail: `error: ${e.message}` }; }
      record("A", t.id, `${t.id}${t.citedInProposal ? " (in the proposal)" : ""}`, results[i].ok ? "PASS" : "FAIL", true, results[i].detail, results[i].ms);
    }
  }
  await Promise.all([1, 2, 3, 4].map(worker));
  // G-03: the genesis lock refuses member 10 (position 10); the 2024 and v2 locks accept it.
  const g03 = manifest.transactions.filter((t) => t.id.startsWith("G03-"));
  const rej = manifest.recordedOnly.filter((r) => r.id.startsWith("G03-"));
  const ok = g03.filter((t) => checks.find((c) => c.id === t.id)?.status === "PASS").length;
  const onGenesis = g03.filter((t) => t.deployment === "genesis").length;
  const why = [...new Set(rej.map((r) => r.result))].join("; ");
  record("A", "G03-rule", "The genesis rule for member 10 (G-03)", QUICK ? "SKIP" : g03.length && ok === g03.length && rej.length ? "PASS" : "FAIL", !QUICK,
    QUICK ? "not in --quick" : `${ok} of ${g03.length} committed controls pass above (${onGenesis} on genesis without member 10, ${g03.length - onGenesis} on 2024 and v2 with member 10); ` +
      `${rej.length} genesis attempts with member 10 are recorded only, not re-sent: ${why}`);
}

// ------------------------------------------------------------------ B: local suites
const v2Raw = path.join(tmp, "v2raw"), v2Scr = path.join(tmp, "v2scratch");
fs.mkdirSync(v2Raw, { recursive: true });
fs.mkdirSync(path.join(v2Scr, "home"), { recursive: true });
let ckbCli = process.env.CKB_CLI && fs.existsSync(process.env.CKB_CLI) ? process.env.CKB_CLI : null;
if (!ckbCli) {
  const w = run(process.platform === "win32" ? "where" : "which", ["ckb-cli"]);
  if (w.status === 0 && w.stdout.trim()) ckbCli = w.stdout.trim().split(/\r?\n/)[0];
}
const v2env = { ...process.env, V2_RAW: v2Raw, V2_SCRATCH: v2Scr, CKB_CLI_HOME: path.join(v2Scr, "home"), CKB_CLI: ckbCli ?? "" };

function runNode(dir, args, env, timeoutMs = 15 * 60 * 1000) {
  return new Promise((resolve) => {
    const s = Date.now();
    const p = spawn(process.execPath, args, { cwd: dir, env, windowsHide: true });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    const timer = setTimeout(() => p.kill(), timeoutMs);
    p.on("close", (code) => { clearTimeout(timer); resolve({ code, out, ms: Date.now() - s }); });
  });
}
const readRaw = (name) => JSON.parse(fs.readFileSync(path.join(v2Raw, name), "utf8"));
const recorded = (name) => JSON.parse(fs.readFileSync(path.join(REPO, "tests", "delivery", "raw", name), "utf8"));
const lastLine = (s) => s.trim().split(/\r?\n/).pop().slice(0, 120);

async function pinnedFiles() {
  for (const [rel, url, sha] of PINNED) {
    const dest = path.join(v2Scr, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const cached = path.join(CACHE, sha);
    const good = (b) => crypto.createHash("sha256").update(b).digest("hex") === sha;
    if (!(fs.existsSync(cached) && good(fs.readFileSync(cached)))) {
      if (NONET) return `${rel} is not cached; run once without --no-network`;
      const r = await fetch(url, { headers: { "user-agent": "ringi-one-run/1.0" }, signal: AbortSignal.timeout(30000) });
      const b = Buffer.from(await r.arrayBuffer());
      if (!good(b)) return `${url} doesn't match its SHA-256`;
      fs.writeFileSync(cached, b);
    }
    fs.copyFileSync(cached, dest);
  }
  return null;
}

function sameRows(fresh, rec, keys) {
  if (fresh.length !== rec.length) return `row count ${fresh.length}, recorded ${rec.length}`;
  for (let i = 0; i < fresh.length; i++) for (const k of keys) {
    if (JSON.stringify(fresh[i][k]) !== JSON.stringify(rec[i][k])) return `row ${i} ${k}: ${JSON.stringify(fresh[i][k])} vs recorded ${JSON.stringify(rec[i][k])}`;
  }
  return null;
}

async function partB() {
  let r;
  // Wraps, sizes, chunking and bindings (b1). The official NIP-44 vectors are fetched from a pinned commit.
  const missing = await pinnedFiles().catch((e) => e.message);
  if (!missing) {
    r = await runNode(DELIVERY, ["b1_spec.mjs"], v2env);
    try {
      const c = readRaw("b1-spec.json").checks;
      const failed = c.filter((x) => x.pass === false), skipped = c.filter((x) => x.skipped);
      record("B", "B-wraps-bindings", "NIP-44/59 wraps, sizes, chunking and the member binding (b1)", r.code === 0 && !failed.length ? "PASS" : "FAIL", true,
        `${c.length - failed.length - skipped.length} of ${c.length} checks pass${skipped.length ? `, ${skipped.length} skipped (ckb-cli not installed)` : ""}${failed.length ? `; failed: ${failed.map((x) => x.name).join(" | ").slice(0, 160)}` : ""}`, r.ms);
    } catch { record("B", "B-wraps-bindings", "NIP-44/59 wraps and bindings (b1)", "FAIL", true, lastLine(r.out), r.ms); }
  } else record("B", "B-wraps-bindings", "NIP-44/59 wraps and bindings (b1)", "FAIL", true, missing);

  r = await runNode(DELIVERY, ["b2_files.mjs"], v2env);
  try {
    const c = readRaw("b2-files.json").checks;
    record("B", "B-file-fallback", "Files finish the group when every relay is down or dropping (b2_files)", c.every((x) => x.pass) ? "PASS" : "FAIL", true, `${c.filter((x) => x.pass).length} of ${c.length} checks pass`, r.ms);
  } catch { record("B", "B-file-fallback", "File fallback (b2_files)", "FAIL", true, lastLine(r.out), r.ms); }

  r = await runNode(DELIVERY, ["b4_resend.mjs", "one-run", QUICK ? "1" : "3"], { ...v2env, ONLYN: "5" });
  try {
    const d = readRaw("b4-resend-one-run.json");
    record("B", "B-resend-election", "The resend election re-sends only what is missing (b4_resend, 3-of-5)", d.meanRatio3of5 === 1 ? "PASS" : "FAIL", true, `mean ratio ${d.meanRatio3of5} over ${d.rows.length} run(s); recorded after the fix: 1`, r.ms);
  } catch { record("B", "B-resend-election", "Resend election (b4_resend)", "FAIL", true, lastLine(r.out), r.ms); }

  const trials = QUICK ? "2000" : "20000";
  for (const [id, script, file, keys, name] of [
    ["B-dedup-reminders", "b7_sim.mjs", "b7-reminder-sim.json", ["N", "openWindowS", "links", "relayLatencyS", "policy", "pDuplicate", "meanExtraPosts", "pMissed", "maxPosts"], "Reminders are not posted twice (b7_sim)"],
    ["B-dedup-notices", "b7_notices.mjs", "b7-notices-sim.json", ["N", "event", "delay", "links", "policy", "pDuplicate", "meanPosts", "pNoPost", "maxPosts"], "'Ready' and 'dead' notices are not posted twice (b7_notices)"],
  ]) {
    r = await runNode(DELIVERY, [script], { ...v2env, TRIALS: trials });
    try {
      const fresh = readRaw(file).rows;
      if (QUICK) {
        const policyRows = fresh.filter((x) => /settle/.test(x.policy) && x.links === "connected");
        const bad = policyRows.filter((x) => x.pDuplicate !== 0);
        record("B", id, `${name}, ${trials} trials`, policyRows.length && !bad.length ? "PASS" : "FAIL", true, `${policyRows.length - bad.length} of ${policyRows.length} rows with the settle policy and connected wallets: 0 duplicates`, r.ms);
      } else {
        const diff = sameRows(fresh, recorded(file).rows, keys);
        record("B", id, `${name}, ${trials} seeded trials`, diff ? "FAIL" : "PASS", true, diff ?? `all ${fresh.length} rows equal the recorded run`, r.ms);
      }
    } catch { record("B", id, name, "FAIL", true, lastLine(r.out), r.ms); }
  }

  if (QUICK) record("B", "B-virtual-delivery", "Delivery over three relays in virtual time (b2_virtual)", "SKIP", false, "not in --quick (about 2 minutes)");
  else {
    r = await runNode(DELIVERY, ["b2_virtual.mjs"], v2env);
    try {
      const fresh = readRaw("b2-virtual.json").rows, rec = recorded("b2-virtual.json").rows;
      const diff = sameRows(fresh, rec, ["scenario", "group", "converged"]);
      const counts = sameRows(fresh, rec, ["wrapsTotal", "resendItems", "duplicateWrapsReceived"]);
      const conv = fresh.filter((x) => x.converged).length;
      const stuck = [...new Set(fresh.filter((x) => !x.converged).map((x) => x.scenario))].join("; ");
      record("B", "B-virtual-delivery", "Delivery over three relays in virtual time (b2_virtual)", diff ? "FAIL" : "PASS", true,
        diff ?? `${conv} of ${fresh.length} scenarios converge, as recorded; the ${fresh.length - conv} that don't are "${stuck}", which files finish (b2_files). ` +
          (counts ? "Re-send and wrap counts differ from the table in V2 (B2.1b), which was run before the resend fix (B4.5)" : "Counts equal the recorded run"), r.ms);
    } catch { record("B", "B-virtual-delivery", "Virtual-time delivery (b2_virtual)", "FAIL", true, lastLine(r.out), r.ms); }
  }

  r = await runNode(CLAIMS, ["--test", "--test-timeout=15000", "attack-tests.js"], { ...process.env });
  const pass = (r.out.match(/^\S* ?pass (\d+)/m) || [])[1], fail = (r.out.match(/^\S* ?fail (\d+)/m) || [])[1];
  record("B", "B-localhost-attacks", "The local page refuses other pages in the browser (V3 attack tests)", r.code === 0 ? "PASS" : "FAIL", true, `${pass ?? "?"} pass, ${fail ?? "?"} fail`, r.ms);
}

// ------------------------------------------------------------------ C: the scrub check
function partC() {
  const s = Date.now();
  const r = run("bash", [path.join("tools", "ev-scrub.sh")], { cwd: REPO });
  const last = (r.stdout || "").trim().split(/\r?\n/).pop() ?? "";
  record("C", "C-scrub", "Nothing private in the repository (tools/ev-scrub.sh)", r.status === 0 && last === "0 hits" ? "PASS" : "FAIL", true, last || (r.stderr || "").trim().slice(0, 120), Date.now() - s);
}

// ------------------------------------------------------------------ D: public relays
let relaysOut;
async function partD() {
  // b3_recheck re-reads, by id, every test event that a public relay accepted in V2 (B3), and counts what comes back.
  const rawDir = path.join(REPO, "tests", "delivery", "raw");
  const pubs = fs.readdirSync(rawDir).filter((f) => f.startsWith("b3-public-publish"));
  for (const f of pubs) fs.copyFileSync(path.join(rawDir, f), path.join(v2Raw, f));
  const published = pubs.map((f) => Date.parse(JSON.parse(fs.readFileSync(path.join(rawDir, f), "utf8")).startedUtc)).filter(Number.isFinite);
  const r = await runNode(DELIVERY, ["b3_recheck.mjs"], v2env, 10 * 60 * 1000);
  try {
    const f = fs.readdirSync(v2Raw).filter((x) => x.startsWith("b3-recheck-")).sort().pop();
    const d = JSON.parse(fs.readFileSync(path.join(v2Raw, f), "utf8"));
    const rel = Object.entries(d.relays);
    const serving = rel.filter(([, v]) => v.returned > 0).length;
    const hours = published.length ? ((Date.now() - Math.min(...published)) / 3600000).toFixed(1) : null;
    relaysOut = { publishedUtc: published.map((t) => new Date(t).toISOString()), hoursSincePublishing: hours && Number(hours), recheck: d };
    record("D", "D-relays", `Public relays still serving the V2 test events: ${serving} of ${rel.length}${hours ? `, ${hours} hours after publishing` : ""}`, "PASS", false,
      rel.map(([h, v]) => `${h} ${v.returned}/${v.accepted}${v.err ? " (no connection)" : ""}`).join(", "), r.ms);
  } catch { record("D", "D-relays", "Public relays still serving the V2 test events", "FAIL", false, lastLine(r.out), r.ms); }
}

// ------------------------------------------------------------------ run
console.log(`Ringi evidence, one run: ${QUICK ? "quick" : "full"}${NONET ? ", no network" : ""}${RELAYS ? ", with relays" : ""}. Testnet RPC: ${NONET ? "not used" : RPC}`);
let aMs = null;
if (NONET) record("A", "A-chain", "The cited testnet transactions", "SKIP", false, "--no-network");
else {
  const sA = Date.now();
  await partA().catch((e) => record("A", "A-chain", "The cited testnet transactions", "FAIL", true, e.message));
  aMs = Date.now() - sA;
}
await partB().catch((e) => record("B", "B-error", "Local suites", "FAIL", true, e.message));
partC();
if (RELAYS && !NONET) await partD().catch((e) => record("D", "D-relays", "Public relays (optional)", "FAIL", false, e.message));
fs.rmSync(tmp, { recursive: true, force: true });

const req = checks.filter((c) => c.required), opt = checks.filter((c) => !c.required);
const count = (xs, s) => xs.filter((c) => c.status === s).length;
const durMs = Date.now() - t0;
console.log("\nSummary");
console.log("| Part | Check | Result | Time |");
console.log("|---|---|---|---|");
const groups = [["env", "Environment"], ["A", "A, chain"], ["B", "B, local"], ["C", "C, scrub"], ["D", "D, relays"]];
for (const [p, label] of groups) {
  const xs = checks.filter((c) => c.part === p);
  if (!xs.length) continue;
  if (p === "A" && xs.length > 3) {
    const nTx = xs.filter((c) => c.id !== "G03-rule").length;
    console.log(`| ${label} | ${nTx} testnet transactions${QUICK ? " (those the proposal cites)" : ""}, and the G-03 rule | ${count(xs, "PASS")} PASS, ${count(xs, "FAIL")} FAIL${count(xs, "SKIP") ? `, ${count(xs, "SKIP")} SKIP` : ""} | ${aMs != null ? fmtMs(aMs) : ""} |`);
    continue;
  }
  for (const c of xs) console.log(`| ${label} | ${c.name} | ${c.status} | ${c.ms != null ? fmtMs(c.ms) : ""} |`);
}
console.log(`\nRequired: ${count(req, "PASS")} PASS, ${count(req, "FAIL")} FAIL. Optional: ${count(opt, "PASS")} PASS, ${count(opt, "FAIL")} FAIL, ${count(opt, "SKIP")} SKIP.`);
console.log(`Recorded only, not on chain: ${manifest.recordedOnly.length} transactions that were rejected, refused or lost a race, listed in tools/one-run/manifest.json.`);
const shown = path.relative(process.cwd(), OUT);
console.log(`Duration: ${fmtMs(durMs)}. Results: ${shown && !shown.startsWith("..") && !path.isAbsolute(shown) ? shown : OUT}`);
fs.writeFileSync(OUT, JSON.stringify({
  startedUtc: new Date(t0).toISOString(), finishedUtc: new Date().toISOString(), durationSeconds: Math.round(durMs / 1000),
  flags: argv, node: process.version, platform: `${process.platform} ${os.release()}`, rpc: NONET ? null : RPC,
  summary: { required: { pass: count(req, "PASS"), fail: count(req, "FAIL") }, optional: { pass: count(opt, "PASS"), fail: count(opt, "FAIL"), skip: count(opt, "SKIP") } },
  checks, recordedOnly: manifest.recordedOnly, relays: relaysOut,
}, null, 2) + "\n");
process.exit(count(req, "FAIL") ? 1 : 0);
