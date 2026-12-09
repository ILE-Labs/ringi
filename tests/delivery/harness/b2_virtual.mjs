// B2 in virtual time: the same failure scenarios as b2_delivery.mjs, for 3-of-5 and 9-of-15, with the wallet logic and relay logic unchanged but
// no CPU-bound wall-clock effects (15 wallets and 3 relays in one process made the real-time 9-of-15 runs time out). Policy values are the real ones:
// receipt quiet period and cooldown 5 min, grace 30 s, re-send step 30 s, repeat gap 10 min with doubling, heartbeat 10 min where stated.
import crypto from "node:crypto";
import * as P from "./lib/proto.js"; import { RelayCore, MemClient } from "./lib/relay.js"; import { Wallet } from "./lib/wallet.js"; import { saveRaw, stamp } from "./lib/util.js";
const S = 1000, MIN = 60 * S, H = 60 * MIN;
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
class SimClock { constructor() { this.t = Date.UTC(2026, 11, 8); this.t0 = this.t; this.q = []; this.n = 0; } now() { return this.t; }
  after(ms, fn) { const e = { t: this.t + ms, fn, n: this.n++, dead: false }; let lo = 0, hi = this.q.length; while (lo < hi) { const m = (lo + hi) >> 1; const x = this.q[m]; if (x.t < e.t || (x.t === e.t && x.n < e.n)) lo = m + 1; else hi = m; } this.q.splice(lo, 0, e); return () => { e.dead = true; }; }
  async runUntil(T, stop) { while (this.q.length && this.q[0].t <= T) { const e = this.q.shift(); if (e.dead) continue; this.t = Math.max(this.t, e.t); await e.fn(); await new Promise((r) => setImmediate(r)); if (stop?.()) return; } this.t = Math.max(this.t, T); } }
const base = { receipts: "throttled", receiptActiveOnly: true, receiptCooldownMs: 5 * MIN, receiptQuietMs: 5 * MIN, graceMs: 30 * S, resendStepMs: 30 * S, resendRepeatMs: 10 * MIN, activeMs: 2 * H, tickMs: 0, receiptHeartbeatMs: 0, receiptTtlMs: 0 };

async function scenario({ name, N, M, relayOpts = [], setup, lateOpen = [], lateAtMin = 10, hb = 0, big = false, seed = 3 }) {
  const rand = rng(seed); const clock = new SimClock();
  const relays = [0, 1, 2].map((i) => new RelayCore({ name: "mem" + i, now: () => clock.now(), rng: rand, ...(relayOpts[i] || {}) })); const by = Object.fromEntries(relays.map((r, i) => ["mem" + i, r]));
  const members = [...Array(N).keys()].map(P.makeMember); const group = P.makeGroup(members, M);
  const W = members.map((m) => new Wallet({ member: m, group, relays: Object.keys(by), clock, policy: { ...base, receiptHeartbeatMs: hb }, makeClient: (u) => new MemClient(by[u]) }));
  for (const w of W) await w.bindSelf("2026-12-08T10:00:00Z"); for (const w of W) for (const o of W) if (o !== w) w.acceptBinding(o.bindings.get(o.member.idx), null);
  const tick = (w) => { if (w.isOpen) { w.tick(); clock.after(base.resendStepMs * 2, () => tick(w)); } };       // virtual timer in place of setInterval
  const openW = async (w) => { await w.open(); clock.after(base.resendStepMs * 2, () => tick(w)); };
  let pid = null; const sheet = big ? crypto.randomBytes(366_500).toString("hex") : crypto.randomBytes(1700).toString("base64"); let tProp = null, tSigStart = null, tOffered = null, tDone = null;
  if (setup) await setup({ relays, W, clock });
  const early = W.filter((_, i) => !lateOpen.includes(i));
  for (const w of early) await openW(w);
  clock.after(10 * S, async () => { const r = await W[0].propose(Buffer.from(sheet), { maxMsgBytes: 131072 }); pid = r.pid; tProp = clock.now(); });
  for (const i of lateOpen) clock.after(lateAtMin * MIN, async () => { await openW(W[i]); });
  // each other member signs two minutes after they hold the offered sheet (people, not machines)
  const signed = new Set(); const watch = () => { if (pid) for (let i = 1; i < M; i++) if (!signed.has(i) && W[i].isOpen && W[i].isOffered(pid)) { signed.add(i); clock.after(2 * MIN, async () => { if (W[i].isOpen) await W[i].sign(pid); else signed.delete(i); }); } clock.after(20 * S, watch); };
  clock.after(20 * S, watch);
  const check = () => { if (pid) { if (tOffered === null && W.every((w) => w.isOffered(pid))) tOffered = clock.now(); if (tDone === null && W.every((w) => w.isComplete(pid))) tDone = clock.now();   // every wallet, including the ones that open late } if (tDone === null) clock.after(10 * S, check); };
  clock.after(10 * S, check);
  await clock.runUntil(clock.t0 + 12 * H, () => tDone !== null);
  const wraps = {}; let total = 0, resend = 0, dup = 0; for (const w of W) { for (const [k, v] of Object.entries(w.stats.wraps)) { wraps[k] = (wraps[k] || 0) + v; total += v; } resend += w.stats.resendItems; dup += w.stats.recvDupWraps; }
  const m = (t0) => (t0 === null || tProp === null ? null : +((t0 - tProp) / MIN).toFixed(1));
  return { scenario: name, group: `${M}-of-${N}`, converged: tDone !== null, proposalAllMin: m(tOffered), signaturesAllMin: m(tDone), wraps, wrapsTotal: total, idealWraps: N + N * M, resendItems: resend, duplicateWrapsReceived: dup, unconfirmedByProposer: W[0].unconfirmed(10 * MIN).length };
}
const rows = []; const t0 = performance.now();
for (const [N, M] of [[5, 3], [15, 9]]) {
  const S_ = [
    { name: "baseline: 3 relays up" },
    { name: "one relay down", setup: async ({ relays }) => { relays[0].down = true; } },
    { name: "two relays down", setup: async ({ relays }) => { relays[0].down = true; relays[1].down = true; } },
    { name: "one relay drops silently (acks OK)", relayOpts: [{ mode: "silent", dropRate: 1 }] },
    { name: "two relays drop silently", relayOpts: [{ mode: "silent", dropRate: 1 }, { mode: "silent", dropRate: 1 }] },
    { name: "all 3 relays drop 50% silently (heartbeat 10 min)", relayOpts: [0, 1, 2].map(() => ({ mode: "silent", dropRate: 0.5 })), hb: 10 * MIN },
    { name: "two wallets open 10 min after the proposal", lateOpen: [N - 2, N - 1] },
    { name: "relays lose every event before a late wallet opens", lateOpen: [N - 1], lateAtMin: 30, setup: async ({ relays, clock }) => { clock.after(20 * MIN, () => relays.forEach((r) => r.wipe())); } },
    { name: "all 3 relays silently drop everything (no wrap ever arrives)", relayOpts: [0, 1, 2].map(() => ({ mode: "silent", dropRate: 1 })) },
  ];
  for (const sc of S_) { const r = await scenario({ ...sc, N, M }); rows.push(r); console.log(JSON.stringify({ ...r, wraps: undefined, w: r.wraps })); }
}
rows.push(await scenario({ name: "733 KB sheet in chunks (relays cap 131,072 bytes)", N: 5, M: 3, big: true, relayOpts: [0, 1, 2].map(() => ({ maxEventBytes: 131072 })) })); console.log(JSON.stringify(rows.at(-1)));
saveRaw("b2-virtual.json", { ts: stamp(), node: process.version, policy: base, runMs: Math.round(performance.now() - t0), rows });
