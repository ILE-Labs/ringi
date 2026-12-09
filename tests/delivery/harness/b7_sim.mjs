// B7: discrete-event simulation of reminder deduplication (FR-30). Pure policy model, seeded PRNG, seconds as the unit.
// Policy: when a wallet opens and a proposal is older than the interval with no reminder marker for this slot, it waits a random jitter,
// re-checks what it has received, and if there is still no valid claim it publishes a claim marker, posts to the webhook, then publishes a done marker.
// A claim with no done marker after CLAIM_TIMEOUT is void (claimant crashed/closed), so a lost claimant delays the reminder instead of silencing it.
import { saveRaw, stamp } from "./lib/util.js";
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const SETTLE = 6, CLAIM_TIMEOUT = 120, SYNC = [0.5, 2], WEBHOOK_LAT = 0.3;

function trial(rand, { N, W, L, vis, jmin, jmax, policy, fail = 0, crash = 0 }) {
  const open = Array.from({ length: N }, () => rand() * W);
  if (policy === "none") return { posts: N, missed: 0 };       // FR-30 as written: no coordination, every open wallet posts
  const q = open.map((o, i) => ({ t: o + SYNC[0] + rand() * (SYNC[1] - SYNC[0]) + (policy === "marker" ? 0 : jmin + rand() * (jmax - jmin)), i })); // marker: check right after sync
  const claims = []; // {by, t, done:t|null, void:t|null}
  const seenBy = (c, j, at) => (c.by === j) || (vis(c.by, j) && at >= c.t + L);          // claim visible to j at time `at`
  const doneSeenBy = (c, j, at) => c.done !== null && (c.by === j || (vis(c.by, j) && at >= c.done + L));
  const voidSeenBy = (c, j, at) => c.void !== null && (c.by === j || (vis(c.by, j) && at >= c.void + L));
  let posts = 0, satisfied = new Set(); let guard = 0;
  while (q.length && guard++ < 10000) {
    q.sort((a, b) => a.t - b.t); const { t, i, decide } = q.shift(); if (satisfied.has(i)) continue;
    if (decide) { // settle phase: the lowest visible claim (time, wallet id) is the one that posts
      const mine = decide, rivals = claims.filter((c) => c !== mine && c.void === null && seenBy(c, i, t) && (c.done !== null || t < c.t + CLAIM_TIMEOUT) && (c.t < mine.t || (c.t === mine.t && c.by < mine.by)));
      const rivalsDone = claims.some((c) => c !== mine && doneSeenBy(c, i, t));
      if (rivals.length || rivalsDone) { mine.void = t; q.push({ t: t + CLAIM_TIMEOUT + 1 + jmin + rand() * (jmax - jmin), i }); continue; }
      if (rand() < crash) continue;
      if (rand() < fail) { mine.void = t + WEBHOOK_LAT; q.push({ t: t + WEBHOOK_LAT + L + jmin + rand() * (jmax - jmin), i }); continue; }
      posts++; mine.done = t + WEBHOOK_LAT; satisfied.add(i); continue;
    }
    let doneVisible = false, pendingClaim = null;
    for (const c of claims) { if (voidSeenBy(c, i, t)) continue; if (doneSeenBy(c, i, t)) doneVisible = true; else if (seenBy(c, i, t) && t < c.t + CLAIM_TIMEOUT) pendingClaim = c; }
    if (doneVisible) { satisfied.add(i); continue; }
    if (pendingClaim) { q.push({ t: pendingClaim.t + CLAIM_TIMEOUT + 1 + (policy === "marker" ? 0 : jmin + rand() * (jmax - jmin)), i }); continue; }
    const c = { by: i, t, done: null, void: null }; claims.push(c);
    if (policy === "settle") { q.push({ t: t + SETTLE, i, decide: c }); continue; }
    if (rand() < crash) continue;                                   // wallet closed between claim and post: no post, no done, no release
    if (rand() < fail) { c.void = t + WEBHOOK_LAT; q.push({ t: t + WEBHOOK_LAT + L + jmin + rand() * (jmax - jmin), i }); continue; } // post failed: release, retry later
    posts++; c.done = t + WEBHOOK_LAT; satisfied.add(i);
  }
  return { posts, missed: posts === 0 ? 1 : 0 };
}
export function run(cfg, trials, seed = 1) {
  const rand = rng(seed); let dupTrials = 0, extra = 0, missed = 0, maxPosts = 0; const hist = {};
  const visFn = cfg.v >= 1 ? () => true : cfg.v <= 0 ? () => false : (() => { const m = new Map(); return (a, b) => { const k = a * 100 + b; if (!m.has(k)) m.set(k, rand() < cfg.v); return m.get(k); }; })();
  for (let k = 0; k < trials; k++) {
    const vf = cfg.v > 0 && cfg.v < 1 ? (() => { const m = new Map(); return (a, b) => { const kk = a * 100 + b; if (!m.has(kk)) m.set(kk, rand() < cfg.v); return m.get(kk); }; })() : visFn;
    const r = trial(rand, { ...cfg, vis: vf });
    if (r.posts > 1) { dupTrials++; extra += r.posts - 1; } missed += r.missed; maxPosts = Math.max(maxPosts, r.posts); hist[r.posts] = (hist[r.posts] || 0) + 1;
  }
  return { pDuplicate: dupTrials / trials, meanExtraPosts: extra / trials, pMissed: missed / trials, maxPosts, hist };
}
if (process.argv[1].endsWith("b7_sim.mjs")) {
  const TR = +(process.env.TRIALS || 20000), rows = [];
  const policies = [["none (FR-30 as written)", "none", 0, 0], ["marker, no jitter", "marker", 0, 0], ["marker + jitter 1-5 s", "jitter", 1, 5], ["marker + jitter 10-60 s", "jitter", 10, 60], ["marker + jitter 10-60 s + 6 s settle", "settle", 10, 60]];
  for (const N of [5, 15]) for (const W of [60, 600, 3600, 86400]) for (const [vname, v] of [["connected", 1], ["lossy 90%", 0.9], ["offline from each other", 0]]) for (const L of [0.5, 3]) for (const [pname, policy, jmin, jmax] of policies) {
    if (policy === "none" && (L !== 0.5 || v !== 1)) continue;
    const r = run({ N, W, L, v, jmin, jmax, policy }, TR, 7); rows.push({ N, openWindowS: W, links: vname, relayLatencyS: L, policy: pname, trials: TR, ...r });
  }
  // failure handling: webhook fails 5% / claimant closes 2% between claim and post
  const fr = [];
  for (const N of [5, 15]) for (const [fname, fail, crash] of [["no failures", 0, 0], ["5% webhook post failures", 0.05, 0], ["2% claimant closes after claiming", 0, 0.02], ["both", 0.05, 0.02]]) {
    const r = run({ N, W: 600, L: 0.5, v: 1, jmin: 10, jmax: 60, policy: "jitter", fail, crash }, TR, 11); fr.push({ N, openWindowS: 600, case: fname, policy: "marker + jitter 10-60 s", ...r });
    const r2 = run({ N, W: 600, L: 0.5, v: 1, jmin: 10, jmax: 60, policy: "settle", fail, crash }, TR, 11); fr.push({ N, openWindowS: 600, case: fname, policy: "marker + jitter 10-60 s + 6 s settle", ...r2 });
  }
  saveRaw("b7-reminder-sim.json", { ts: stamp(), node: process.version, trialsPerRow: TR, claimTimeoutS: CLAIM_TIMEOUT, syncDelayS: SYNC, webhookLatencyS: WEBHOOK_LAT, rows, failureRows: fr });
  const f = (x) => (x * 100).toFixed(2) + "%";
  console.log("N  window  links  L  policy | P(dup) meanExtra P(missed) max");
  for (const r of rows) console.log(r.N, r.openWindowS, r.links, r.relayLatencyS, r.policy, "|", f(r.pDuplicate), r.meanExtraPosts.toFixed(3), f(r.pMissed), r.maxPosts);
  console.log("--- failures"); for (const r of fr) console.log(r.N, r.case, r.policy, f(r.pDuplicate), r.meanExtraPosts.toFixed(3), f(r.pMissed));
}
