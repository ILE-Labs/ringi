// B2: "all relays down, files take over" and "every relay drops silently, detection, then files". Real local relays (stopped or silent).
import crypto from "node:crypto"; import * as P from "./lib/proto.js"; import { startRelays, makeNet, wrapTotals } from "./lib/net.js"; import { waitFor, sleep, saveRaw, stamp } from "./lib/util.js";
const out = { ts: stamp(), checks: [] }; const rec = (n, p, d = {}) => { out.checks.push({ name: n, pass: p, ...d }); console.log(p ? "PASS" : "FAIL", n, JSON.stringify(d).slice(0, 420)); };
const POL = { receiptCooldownMs: 300, receiptQuietMs: 300, resendStepMs: 900, resendRepeatMs: 4000, graceMs: 1500, tickMs: 0, receiptActiveOnly: true };
async function filesRound(W, pid, M, label) {
  // proposer shares the sheet as one file; each receiver opens it (1 action); each of M-1 signers returns the signature as one block of pasted text; the others paste it (1 action each)
  let actions = { share: 1, openFile: 0, copySig: 0, pasteSig: 0 };
  const t0 = performance.now(); const file = W[0].exportBundle();
  for (let i = 1; i < W.length; i++) { W[i].importBundle(file); actions.openFile++; }
  const sigs = [];
  for (let i = 1; i < M; i++) { const it = await W[i].sign(pid); sigs.push(JSON.stringify(it)); actions.copySig++; }
  for (const s of sigs) { const it = JSON.parse(s); for (let j = 0; j < W.length; j++) if (j !== it.m && W[j].ingest(it, -2)) actions.pasteSig++; }
  const ok = W.every((w) => w.isComplete(pid)); return { ok, ms: Math.round(performance.now() - t0), actions, totalActions: Object.values(actions).reduce((a, b) => a + b, 0), fileBytes: file.length, sigPasteBytes: sigs[0]?.length };
}
for (const [N, M] of [[5, 3], [15, 9]]) {
  // F1 all relays down
  { const relays = await startRelays(3); const net = await makeNet({ N, M, relays, policy: POL }); const W = net.wallets; for (const r of relays) await r.stop();
    const res = await Promise.all(W.map((w) => w.open())); const { pid } = await W[0].propose(crypto.randomBytes(1700));
    rec(`F1 ${M}-of-${N}: every relay down: wallets report 0 relays up and queue the proposal`, res.every((r) => r.up === 0) && W[0].outbox.length > 0, { up: res.map((r) => r.up).join(","), queuedWraps: W[0].outbox.length });
    const f = await filesRound(W, pid, M, "files"); rec(`F1 ${M}-of-${N}: with every relay down the same group finishes with files and pasted text`, f.ok, f);
    // relays come back: the queued wraps are published when the wallet reconnects
    for (const r of relays) await r.restart({ keep: true }); const q0 = W[0].outbox.length; W[0].close(); await W[0].open();
    rec(`F1 ${M}-of-${N}: when the relays return, the queue is published at the next open`, W[0].outbox.length === 0 && q0 > 0, { queuedBefore: q0, wrapsPublishedLater: W[0].stats.wraps.proposal });
    W.forEach((w) => w.close()); for (const r of relays) await r.stop(); }
  // F2 every relay drops silently
  { const relays = await startRelays(3, [0, 1, 2].map(() => ({ mode: "silent", dropRate: 1 }))); const net = await makeNet({ N, M, relays, policy: { ...POL, tickMs: 0 } }); const W = net.wallets; await Promise.all(W.map((w) => w.open()));
    const { pid } = await W[0].propose(crypto.randomBytes(1700)); await sleep(1500);
    const reached = W.slice(1).filter((w) => w.isOffered(pid)).length; const unc = W[0].unconfirmed(1000);
    rec(`F2 ${M}-of-${N}: every relay acknowledges and stores nothing: no member receives it, and the proposer's wallet lists the unconfirmed members`, reached === 0 && unc.length === N - 1, { reached, unconfirmed: unc.length, publishAck: W[0].stats.publishOk, note: "the relays said OK; only the missing receipts reveal it" });
    const f = await filesRound(W, pid, M, "files"); rec(`F2 ${M}-of-${N}: after the warning the group finishes with files`, f.ok, f);
    W.forEach((w) => w.close()); for (const r of relays) await r.stop(); }
}
saveRaw("b2-files.json", out); console.log(out.checks.every((c) => c.pass) ? "ALL PASS" : "SOME FAIL");
