// B2 event counts: one proposal, members open the wallet at random times over 72 virtual hours; counts of gift wraps published with
// receipts "always" (FR-26 as written) versus "throttled" (receipt only when the inventory changed, after a quiet period and a cooldown).
// Virtual clock, in-memory transport over the same RelayCore code as the WebSocket relays. Seeded.
import crypto from "node:crypto";
import * as P from "./lib/proto.js"; import { RelayCore, MemClient } from "./lib/relay.js"; import { Wallet } from "./lib/wallet.js"; import { saveRaw, stamp } from "./lib/util.js";
const H = 3600e3, MIN = 60e3;
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
class SimClock { constructor() { this.t = Date.UTC(2026, 11, 8); this.t0 = this.t; this.q = []; this.n = 0; } now() { return this.t; }
  after(ms, fn) { const e = { t: this.t + ms, fn, n: this.n++, dead: false }; let lo = 0, hi = this.q.length; while (lo < hi) { const m = (lo + hi) >> 1; const x = this.q[m]; if (x.t < e.t || (x.t === e.t && x.n < e.n)) lo = m + 1; else hi = m; } this.q.splice(lo, 0, e); return () => { e.dead = true; }; }
  async runUntil(T) { while (this.q.length && this.q[0].t <= T) { const e = this.q.shift(); if (e.dead) continue; this.t = Math.max(this.t, e.t); await e.fn(); await new Promise((r) => setImmediate(r)); } this.t = Math.max(this.t, T); } }

async function run({ N, M, label, policy, opensPerDay = 3, sessionMin = 10, seed = 5, hours = 72 }) {
  const rand = rng(seed); const clock = new SimClock(); const relays = [0, 1, 2].map((i) => new RelayCore({ name: "mem" + i, now: () => clock.now() })); const byUrl = Object.fromEntries(relays.map((r, i) => ["mem" + i, r]));
  const members = [...Array(N).keys()].map(P.makeMember); const group = P.makeGroup(members, M);
  const W = members.map((m) => new Wallet({ member: m, group, relays: Object.keys(byUrl), clock, policy: { dedupeResend: true, ...policy }, makeClient: (u) => new MemClient(byUrl[u]) }));
  for (const w of W) await w.bindSelf("2026-12-08T10:00:00Z"); for (const w of W) for (const o of W) if (o !== w) w.acceptBinding(o.bindings.get(o.member.idx), null);
  let pid = null; const sheet = crypto.randomBytes(1700);
  // schedule sessions
  const sessions = [];
  for (let i = 0; i < N; i++) { const k = Math.round(opensPerDay * hours / 24); for (let j = 0; j < k; j++) sessions.push({ i, t: Math.floor(rand() * hours * H) + (i === 0 ? 0 : 5 * MIN) }); }
  sessions.push({ i: 0, t: 0, propose: true });
  sessions.sort((a, b) => a.t - b.t);
  const tConv = new Array(N).fill(null);
  for (const s of sessions) clock.after(s.t, async () => {
    const w = W[s.i]; if (w.isOpen) return; await w.open();
    if (s.propose) { pid = (await w.propose(sheet)).pid; }
    else if (pid && w.isOffered(pid) && !w.sigsFor(pid).includes(s.i) && w.sigsFor(pid).length < M) { clock.after(Math.floor(rand() * 20 * MIN), async () => { if (w.isOpen && w.sigsFor(pid).length < M) await w.sign(pid); }); }
    clock.after(sessionMin * MIN, () => w.close());
  });
  // sample convergence every 5 min
  for (let t = 5 * MIN; t <= hours * H; t += 5 * MIN) clock.after(t, () => { if (!pid) return; W.forEach((w, i) => { if (tConv[i] === null && w.isComplete(pid)) tConv[i] = clock.now() - clock.t0; }); });
  await clock.runUntil(clock.t0 + hours * H + 1);
  const wraps = {}; let total = 0, resend = 0, recvDup = 0, supp = 0; let wrapBytes = 0;
  for (const w of W) { for (const [k, v] of Object.entries(w.stats.wraps)) { wraps[k] = (wraps[k] || 0) + v; total += v; } resend += w.stats.resendItems; supp += w.stats.receiptsSuppressed || 0; recvDup += w.stats.recvDupWraps; }
  const decrypted = W.reduce((a, w) => a + w.stats.recvWraps - w.stats.recvDupWraps, 0), live = relays.reduce((a, r) => a + r.liveCount(), 0); const writes = relays.reduce((a, r) => a + r.stats.stored, 0), attempts = relays.reduce((a, r) => a + r.stats.received, 0);
  const done = tConv.filter((x) => x !== null);
  return { label, group: `${M}-of-${N}`, opensPerMemberPerDay: opensPerDay, wrapsByType: wraps, wrapsTotal: total, relayWritesAttempted: attempts, relayEventsStored: writes, relayEventsStillLiveAtEnd: live, wrapsDecryptedByWallets: decrypted, resendItems: resend, receiptsSuppressedByPolicy: supp, usefulWraps: (wraps.proposal || 0) + (wraps.sig || 0), receiptShareOfWraps: +(((wraps.receipt || 0) / total) * 100).toFixed(1), approxBytesToRelays: Math.round(attempts * 2300), walletsConverged: `${done.length}/${N}`, convergenceHoursMedian: done.length ? +(done.sort((a, b) => a - b)[Math.floor(done.length / 2)] / H).toFixed(2) : null };
}
const rows = [];
const base = { receiptTtlMs: 0, receiptCooldownMs: 5 * MIN, receiptQuietMs: 5 * MIN, graceMs: 30e3, resendStepMs: 30e3, resendRepeatMs: 1 * H, activeMs: 2 * H, tickMs: 0, receiptHeartbeatMs: 0 };
for (const [N, M] of [[5, 3], [15, 9]]) for (const [label, pol] of [
  ["receipts ALWAYS (FR-26 as written: at every open and after every change), elected resender", { ...base, receipts: "always" }],
  ["receipts THROTTLED (only if inventory changed; quiet 5 min; cooldown 5 min), elected resender", { ...base, receipts: "throttled" }],
  ["receipts THROTTLED, no resender election (every holder re-sends)", { ...base, receipts: "throttled", dedupeResend: false }],
  ["receipts ALWAYS + receipts expire after 48 h (NIP-40 on receipts only)", { ...base, receipts: "always", receiptTtlMs: 48 * H }],
  ["receipts THROTTLED + receipts expire after 48 h", { ...base, receipts: "throttled", receiptTtlMs: 48 * H }],
  ["receipts THROTTLED + after the open-time receipt, only to members heard from in the last 2 h + 48 h expiry", { ...base, receipts: "throttled", receiptTtlMs: 48 * H, receiptActiveOnly: true }],
]) { const t0 = performance.now(); const r = await run({ N, M, label, policy: pol }); r.runMs = Math.round(performance.now() - t0); rows.push(r); console.log(JSON.stringify(r)); }
// sensitivity: how often members open
for (const [N, M] of [[15, 9]]) for (const o of [1, 3, 10]) for (const [label, pol] of [["ALWAYS", { ...base, receipts: "always" }], ["THROTTLED", { ...base, receipts: "throttled" }], ["THROTTLED+ACTIVE-ONLY+TTL", { ...base, receipts: "throttled", receiptTtlMs: 48 * H, receiptActiveOnly: true }]]) { const r = await run({ N, M, label: label + " opens/day=" + o, policy: pol, opensPerDay: o }); rows.push({ ...r, sensitivity: true }); console.log(JSON.stringify({ label: r.label, wrapsTotal: r.wrapsTotal, receipts: r.wrapsByType.receipt, sig: r.wrapsByType.sig, conv: r.walletsConverged })); }
saveRaw("b2-counts.json", { ts: stamp(), node: process.version, policyBase: base, rows });
