// G-14 (a): ckb-cli's transaction-file signing (P3) on a 2024 multisig cell. Each ckb-cli step is run as a member
// would, with CKB_CLI_HOME in scratch and the testnet node; stdout, stderr and exit code are recorded.
// Criterion (stated before the run): ckb-cli refuses or fails somewhere in config, add-input or sign-inputs for the
// 2024 deployment, with its exact words recorded; nothing is sent. Control: the same steps on a v2 cell work.
// G-14 (b) (a `util sign-data` signature fails the lock) was run in T4, case a2, on all three deployments.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { CKB_CLI, CKB_CLI_HOME, WORK, keyFile, keyInfo, writeRaw, nowIso } from "./lib.mjs";
import { loadState } from "./state.mjs";

const state = loadState();
const URL_ = "https://testnet.ckb.dev/";
const steps = [];
function run(label, args) {
  const utc = nowIso();
  const r = spawnSync(CKB_CLI, args, { cwd: WORK, env: { ...process.env, CKB_CLI_HOME }, encoding: "utf8", timeout: 120000 });
  const shown = args.map((a) => (a.startsWith(path.join(path.dirname(CKB_CLI_HOME), "keys")) ? `<scratch>/keys/${path.basename(a)}` : a.startsWith(WORK) ? `<scratch>/work/${path.basename(a)}` : a));
  const rec = { label, utc, command: `CKB_CLI_HOME=<scratch>/ckb-cli-home ckb-cli ${shown.join(" ")}`, exit: r.status, stdout: (r.stdout ?? "").trim().slice(0, 4000), stderr: (r.stderr ?? "").trim().slice(0, 4000) };
  steps.push(rec);
  console.log(`[${label}] exit ${r.status}`, (rec.stderr || rec.stdout).split("\n").slice(0, 4).join(" | ").slice(0, 400));
  return rec;
}

const addrs = ["A", "B", "C"].map((n) => keyInfo(n).address);
for (const [tag, label, codeHashArg] of [["2024", "T6-cancel-change", "0x765b3ed6ae264b335d07e73ac332bf2c0f38f8d3340ed521cb447b4c42dd5f09"], ["2024-as-v2", "T6-cancel-change", "v2"], ["v2-control", "T4-v2-20-change", "v2"]]) {
  const cell = state.cells[label];
  if (!cell) { console.log("skip", tag, "(no cell)"); continue; }
  const txFile = path.join(WORK, `g14-${tag}.json`);
  if (fs.existsSync(txFile)) fs.rmSync(txFile);
  run(`${tag}: tx init`, ["--url", URL_, "tx", "init", "--tx-file", txFile]);
  const cfg = run(`${tag}: tx add-multisig-config (code hash ${codeHashArg})`, ["--url", URL_, "tx", "add-multisig-config", ...addrs.flatMap((a) => ["--sighash-address", a]), "--threshold", "2", "--multisig-code-hash", codeHashArg, "--tx-file", txFile]);
  if (cfg.exit !== 0) continue;
  const add = run(`${tag}: tx add-input ${cell.outPoint.txHash}:${cell.outPoint.index}`, ["--url", URL_, "tx", "add-input", "--tx-hash", cell.outPoint.txHash, "--index", String(cell.outPoint.index), "--tx-file", txFile]);
  if (add.exit !== 0) continue;
  run(`${tag}: tx add-output`, ["--url", URL_, "tx", "add-output", "--to-sighash-address", keyInfo("F").address, "--capacity", "100", "--tx-file", txFile]);
  run(`${tag}: tx info`, ["--url", URL_, "tx", "info", "--tx-file", txFile]);
  run(`${tag}: tx sign-inputs (A, key file)`, ["--url", URL_, "tx", "sign-inputs", "--privkey-path", keyFile("A"), "--tx-file", txFile, "--output-format", "json"]);
}
writeRaw("G14/result.json", { utc: nowIso(), ckbCli: "2.0.0 (80efc21 2025-12-03)", node: URL_, steps });
