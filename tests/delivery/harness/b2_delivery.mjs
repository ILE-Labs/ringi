// B2: delivery over three local relays (real WebSocket, 127.0.0.1), failures, re-sending and convergence.
import crypto from "node:crypto";
import * as P from "./lib/proto.js"; import { WsClient } from "./lib/relay.js"; import { startRelays, makeNet, allHave, wrapTotals, relayTotals } from "./lib/net.js"; import { waitFor, sleep, saveRaw, stamp } from "./lib/util.js";
const POL5 = { receiptCooldownMs: 300, receiptQuietMs: 300, resendStepMs: 900, resendRepeatMs: 4000, graceMs: 1500, tickMs: 1000, receiptHeartbeatMs: 0, receipts: "throttled", receiptActiveOnly: true };
const POL15 = { ...POL5, receiptCooldownMs: 1500, receiptQuietMs: 1500, resendStepMs: 4000, resendRepeatMs: 15000, graceMs: 6000, tickMs: 2000 };
let POL = POL5;
const sheet2k = crypto.randomBytes(1700);               // base64 JSON-ish stand-in for a 1,388 to 2,371-byte payout sheet
const results = [];

async function scenario(name, { N, M, relayOpts = [], setup, big = false, lateOpen = [], sizeLimit, timeoutMs = 20000, policy = {} }) {
  if (process.env.ONLY && !(name + " " + N + "-" + M).includes(process.env.ONLY)) return;
  POL = N > 5 ? POL15 : POL5; const relays = await startRelays(3, relayOpts); const net = await makeNet({ N, M, relays, policy: { ...POL, ...policy } }); const { wallets, group } = net;
  const t0 = performance.now(); const row = { scenario: name, group: `${M}-of-${N}`, startedUtc: stamp() };
  try {
    const early = wallets.filter((_, i) => !lateOpen.includes(i));
    if (setup) await setup({ relays, wallets, net, row });
    const openRes = await Promise.all(early.map((w) => w.open()));
    row.relaysUpAtOpen = openRes.map((r) => r.up);
    const sheet = big ? crypto.randomBytes(366_500).toString("hex") : sheet2k.toString("base64");
    const tProp = performance.now(); const { pid, items } = await wallets[0].propose(Buffer.from(sheet), { maxMsgBytes: sizeLimit ?? 131072 });
    row.proposalItems = items; row.pid = pid.slice(0, 12);
    // late wallets open after the proposal is out
    for (const i of lateOpen) { await sleep(200); await wallets[i].open(); }
    const t1 = await waitFor(() => allHave(wallets.filter((w) => w.isOpen), pid, 1), timeoutMs);
    row.proposalConvergedMs = t1 < 0 ? null : Math.round(performance.now() - tProp);
    // M-1 further members sign, in order
    const tSign = performance.now();
    for (let i = 1; i < M; i++) { await waitFor(() => wallets[i].isOffered(pid), timeoutMs); await wallets[i].sign(pid); }
    const t2 = await waitFor(() => allHave(wallets.filter((w) => w.isOpen), pid, M), timeoutMs);
    row.signaturesConvergedMs = t2 < 0 ? null : Math.round(performance.now() - tSign);
    row.totalMs = Math.round(performance.now() - t0);
    row.allConverged = t1 >= 0 && t2 >= 0;
    row.wraps = wrapTotals(wallets);
    row.resendItems = wallets.reduce((a, w) => a + w.stats.resendItems, 0);
    row.publishOk = wallets.reduce((a, w) => a + w.stats.publishOk, 0); row.publishFail = wallets.reduce((a, w) => a + w.stats.publishFail, 0);
    row.dupWrapsReceived = wallets.reduce((a, w) => a + w.stats.recvDupWraps, 0);

    row.relays = relayTotals(relays).map((r) => ({ n: r.name, stored: r.stored_now, rejSize: r.rejectedSize, silentDrops: r.droppedSilently, rejRate: r.rejectedRate }));
    row.pass = row.allConverged;
  } finally { wallets.forEach((w) => w.close()); for (const r of relays) await r.stop(); }
  results.push(row); console.log(JSON.stringify({ ...row, relays: undefined }));
  return row;
}

for (const [N, M] of [[5, 3], [15, 9]]) {
  await scenario("baseline: 3 relays up", { N, M });
  await scenario("one relay down before the proposal", { N, M, setup: async ({ relays }) => relays[0].stop() });
  await scenario("two relays down before the proposal", { N, M, setup: async ({ relays }) => { await relays[0].stop(); await relays[1].stop(); } });
  await scenario("one relay silently drops everything (acks OK)", { N, M, relayOpts: [{ mode: "silent", dropRate: 1 }] });
  await scenario("two relays silently drop everything", { N, M, relayOpts: [{ mode: "silent", dropRate: 1 }, { mode: "silent", dropRate: 1 }] });
  await scenario("all 3 relays drop 50% of events silently", { N, M, relayOpts: [0, 1, 2].map(() => ({ mode: "silent", dropRate: 0.5 })), timeoutMs: 40000, policy: { receiptHeartbeatMs: N > 5 ? 8000 : 2000 } });
  await scenario("last 2 wallets open only after the proposal is out (relays kept events)", { N, M, lateOpen: [N - 2, N - 1] });
}
// relays that lose retention: restart empty after the proposal; late wallets must be served by peers' re-sends
for (const [N, M] of [[5, 3], [15, 9]]) {
  await scenario("relays lose all events (restart empty) before late wallets open", { N, M, lateOpen: [N - 1], setup: async ({ relays, wallets, row }) => { row.note = "relays wiped after proposal publish"; setTimeout(() => relays.forEach((r) => r.core.wipe()), 400); } });
}
// a big sheet through relays that cap messages at 131,072 bytes (3-of-5)
await scenario("733 KB sheet (synthetic), relays cap messages at 131,072 B", { N: 5, M: 3, big: true, relayOpts: [0, 1, 2].map(() => ({ maxMessageLength: 131072, maxEventBytes: 131072 })), timeoutMs: 40000 });
saveRaw("b2-delivery.json", { tool: { node: process.version }, policy3of5: POL5, policy9of15: POL15, results });
const bad = results.filter((r) => !r.pass); console.log(bad.length ? "NOT CONVERGED: " + bad.map((b) => b.scenario).join("; ") : "all scenarios converged");
