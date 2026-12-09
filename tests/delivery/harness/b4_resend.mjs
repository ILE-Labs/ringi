// Resend-economy test: a wiped device re-binds; how many wraps do the peers send it for the items it lacks? (R1 generalised to 3-of-5 and 9-of-15.)
// Usage: node b4_resend.mjs <label> [reps]. Lacked items = 1 proposal + 2 signatures = 3. Ratio = items sent to the new device / 3 (ideal 1.0).
import crypto from "node:crypto"; import * as P from "./lib/proto.js"; import { Wallet } from "./lib/wallet.js"; import { WsClient } from "./lib/relay.js"; import { startRelays, makeNet } from "./lib/net.js"; import { waitFor, sleep, saveRaw, stamp } from "./lib/util.js";
const label = process.argv[2] || "run", REPS = +(process.argv[3] || 3);
const POL5 = { receiptCooldownMs: 300, receiptQuietMs: 300, resendStepMs: 900, resendRepeatMs: 4000, graceMs: 1500, tickMs: 1000, receiptHeartbeatMs: 0, receiptActiveOnly: true };
const POL15 = { ...POL5, receiptCooldownMs: 1500, receiptQuietMs: 1500, resendStepMs: 4000, resendRepeatMs: 15000, graceMs: 6000, tickMs: 2000 };
const rows = [];
for (const [N, M] of [[5, 3], [15, 9]].filter(([n]) => !process.env.ONLYN || +process.env.ONLYN === n)) for (let rep = 0; rep < REPS; rep++) {
  const POL = N > 5 ? POL15 : POL5; const relays = await startRelays(3); const net = await makeNet({ N, M, relays, policy: POL }); const W = net.wallets; const L = N - 1;
  await Promise.all(W.map((w) => w.open())); const { pid } = await W[0].propose(crypto.randomBytes(1700));
  await waitFor(() => W.every((w) => w.isOffered(pid)), 60000); await W[1].sign(pid); await waitFor(() => W.every((w) => w.sigsFor(pid).length >= 2), 60000);
  await sleep(N > 5 ? 8000 : 2500); W.forEach((w) => (w.events = []));
  W[L].close(); const card = W[0].exportCard(); const nw = new Wallet({ member: net.members[L], group: net.group, relays: card.relays, policy: POL, makeClient: (u) => new WsClient(u) }); nw.importCard(card);
  nw.bindings.set(L, await P.makeBinding(net.members[L], net.group, nw.nostrPk, "2026-12-08T11:00:00Z")); const t0 = performance.now(); await nw.open(); await nw.publishBinding();
  const ms = await waitFor(() => nw.isOffered(pid) && nw.sigsFor(pid).length >= 2, 90000); const msDone = Math.round(performance.now() - t0);
  await sleep(N > 5 ? 20000 : 6000);                               // let late duplicate resends show up
  const sent = {}; let toNew = 0; for (const w of W.slice(0, L)) for (const e of w.events) if (e.kind === "resend" && e.X === L && !e.k.startsWith("b:")) { toNew++; sent[e.k[0]] = (sent[e.k[0]] || 0) + 1; }
  const toOthers = W.slice(0, L).reduce((a, w) => a + w.events.filter((e) => e.kind === "resend" && e.X !== L).length, 0);
  rows.push({ label, group: `${M}-of-${N}`, rep, itemsLacked: 3, resentToNewDevice: toNew, ratio: +(toNew / 3).toFixed(2), byType: sent, resentToOthers: toOthers, msToRecovered: ms < 0 ? null : Math.round(ms), recovered: ms >= 0 });
  console.log(JSON.stringify(rows.at(-1))); nw.close(); W.forEach((w) => w.close()); for (const r of relays) await r.stop();
}
const mean = (g) => { const r = rows.filter((x) => x.group === g); return +(r.reduce((a, b) => a + b.ratio, 0) / r.length).toFixed(2); };
saveRaw(`b4-resend-${label}.json`, { ts: stamp(), node: process.version, label, rows, meanRatio3of5: mean("3-of-5"), meanRatio9of15: mean("9-of-15") }); console.log("mean ratio 3-of-5", mean("3-of-5"), "9-of-15", mean("9-of-15"));
