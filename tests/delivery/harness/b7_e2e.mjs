// B7 end to end with real wallets, three real local relays and a local mock webhook. Time is scaled (jitter 10-60 s becomes 100-600 ms, settle 6 s becomes 60 ms).
// Functional check of the implemented policy; the statistics at real time scales come from b7_sim.mjs.
import { MockDiscord } from "./lib/webhook.js"; import { startRelays, makeNet } from "./lib/net.js"; import { sleep, saveRaw, stamp } from "./lib/util.js"; import { WsClient } from "./lib/relay.js";
const out = { ts: stamp(), rows: [] }; const REPS = +(process.env.REPS || 12); const PID = "ab".repeat(32);
async function trial({ N, mode, partitioned, openWindowMs }) {
  const mock = await new MockDiscord({ perWindow: 1000 }).start(); const hook = mock.create("2001", "tok-abc"); const relays = await startRelays(partitioned ? N : 3);
  const net = await makeNet({ N, M: Math.ceil(N / 2), relays, policy: { receiptCooldownMs: 50, receiptQuietMs: 50 } }); const W = net.wallets;
  if (partitioned) W.forEach((w, i) => (w.relayUrls = [relays[i].url]));
  W.forEach((w) => (w.webhook = hook));
  const outcomes = []; const t0 = Date.now();
  await Promise.all(W.map(async (w) => { await sleep(Math.random() * openWindowMs); await w.open(); outcomes.push(await w.remind(PID, 0, "Ringi reminder: proposal waiting", { mode, jitterMs: [100, 600], settleMs: 60, claimTimeoutMs: 5000 })); }));
  await sleep(300); const posts = mock.posts.length; W.forEach((w) => w.close()); for (const r of relays) await r.stop(); await mock.stop();
  return { posts, outcomes };
}
for (const N of [5, 15]) for (const [label, mode, partitioned] of [["no coordination (FR-30 as written)", "none", false], ["marker only, no jitter", "marker-only", false], ["marker + jitter", "jitter", false], ["marker + jitter + settle", "settle", false], ["marker + jitter + settle, wallets on separate relays (offline from each other)", "settle", true]]) {
  const posts = []; for (let k = 0; k < REPS; k++) posts.push((await trial({ N, mode, partitioned, openWindowMs: 1500 })).posts);
  const row = { N, policy: label, reps: REPS, openWindowMs: 1500, jitterMs: "100-600", settleMs: 60, postsPerRun: posts, meanPosts: +(posts.reduce((a, b) => a + b, 0) / REPS).toFixed(2), runsWithDuplicates: posts.filter((p) => p > 1).length, runsWithNoPost: posts.filter((p) => p === 0).length };
  out.rows.push(row); console.log(JSON.stringify(row));
}
saveRaw("b7-e2e.json", out);
