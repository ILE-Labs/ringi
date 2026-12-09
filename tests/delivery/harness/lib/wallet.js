// Ringi V2 harness: a simulated member wallet (transport + local state only; no UI, no CKB transaction building).
import { generateSecretKey, getPublicKey } from "nostr-tools/pure";
import { validateWebhookUrl, postNotice, deleteWebhookWithToken } from "./webhook.js";
import {
  KIND_GIFTWRAP, wrapItem, unwrap, itemKey, makeBinding, checkBinding, makeSigRecord, checkSigRecord, chunkCapacity, splitSheet, joinChunks, smallProposal,
  sha256hex, wrapBytes, hex, groupTag,
} from "./proto.js";

export const realClock = { now: () => Date.now(), after: (ms, fn) => { const t = setTimeout(fn, ms); return () => clearTimeout(t); } };

export const DEFAULT_POLICY = {
  receipts: "throttled",     // "always" (on every open and after every change) | "throttled" (only when the inventory digest changed; at open at once, after a change once things are quiet)
  receiptCooldownMs: 300,    // minimum spacing between two receipts (scaled)
  receiptQuietMs: 400,       // after a change, wait this long without further changes before sending (scaled)
  receiptActiveOnly: false,  // after the open-time receipt, send receipts only to members heard from within activeMs
  receiptTtlMs: 0,           // NIP-40 expiration for receipts and reminder markers only (0 = none)
  receiptHeartbeatMs: 0,     // 0 = none; else re-send an unchanged receipt after this long while open (silent-drop insurance)
  tickMs: 0,                 // 0 = no timer; else every tickMs a wallet re-plans re-sends from the last receipts it holds
  graceMs: 500,              // an item is re-sent only if we held it at least this long before the receipt that lacks it arrived (in-flight race)
  activeMs: 600000,          // members heard from within this long count as "open" when electing a resender
  resendStepMs: 150,         // election step between candidate resenders (scaled)
  resendRepeatMs: 1500,      // do not resend the same item to the same member sooner than this
  dedupeResend: true,        // elected single resender instead of every holder
  maxQuarantine: 500,
};

export class Wallet {
  constructor({ name, member, group, nostrSk, relays, clock = realClock, policy = {}, makeClient }) {
    this.name = name || "w" + member.idx; this.member = member; this.group = group; this.clock = clock; this.policy = { ...DEFAULT_POLICY, ...policy };
    this.nostrSk = nostrSk || generateSecretKey(); this.nostrPk = getPublicKey(this.nostrSk);
    this.relayUrls = relays; this.makeClient = makeClient; this.conns = new Map(); this.subs = [];
    this.bindings = new Map();               // member idx -> binding (newest)
    this.store = new Map();                  // itemKey -> item
    this.sigOk = new Map();                  // itemKey -> verified?
    this.peerReceipts = new Map();           // member idx -> {inv, bnd, at}
    this.seenWraps = new Set(); this.quarantine = []; this.outbox = []; this.sentAt = new Map(); this.lastReceipt = { digest: null, at: -Infinity }; this.pendingReceipt = null;
    this.events = []; this.isOpen = false; this.sent = new Map(); this.firstSeen = new Map(); this.resendN = new Map(); // sent: `${k}->${idx}` -> time we published it
    this.stats = { wraps: {}, publishOk: 0, publishFail: 0, resendItems: 0, resendSuppressed: 0, dropUnbound: 0, dropStale: 0, dropBad: 0, quarantined: 0, recvWraps: 0, recvDupWraps: 0, receiptsSent: 0, receiptBytes: [] };
    this.onNotice = () => {};
    this.sheetsOffered = new Set(); this.webhook = null; this.cardRev = 0; this.pendingCard = null; this.lastSeen = new Map();
  }
  log(kind, data) { this.events.push({ t: this.clock.now(), kind, ...data }); }
  // ---- card / binding ------------------------------------------------------
  async bindSelf(date, signFn) { const b = await makeBinding(this.member, this.group, this.nostrPk, date, signFn); this.bindings.set(this.member.idx, b); return b; }
  acceptCard() { const c = this.pendingCard; if (!c) return false; this.webhook = c.webhook; this.cardRev = c.rev; this.pendingCard = null; return true; }
  exportCard(extra = {}) { return { v: 1, rev: this.cardRev, webhook: this.webhook, group: { M: this.group.M, N: this.group.N, hashes: this.group.hashes, args: this.group.args }, relays: this.relayUrls, bindings: [...this.bindings.values()], ...extra }; }
  importCard(card) { for (const b of card.bindings) { try { this.acceptBinding(b, null); } catch (e) { this.log("card-binding-rejected", { why: e.message }); } } }
  pkOf(idx) { return this.bindings.get(idx)?.nostr; }
  // ---- network -------------------------------------------------------------
  async open() {
    const t0 = performance.now(); this.isOpen = true; this._rcptN = 0;
    const results = await Promise.allSettled(this.relayUrls.map(async (url) => { const c = await this.makeClient(url).connect(30000); this.conns.set(url, c); return url; }));
    const waits = [];
    for (const url of this.conns.keys()) {
      const c = this.conns.get(url);
      try { const s = c.sub([{ kinds: [KIND_GIFTWRAP], "#p": [this.nostrPk] }], (ev) => this.onWrap(ev)); this.subs.push(s); waits.push(s.eose.catch(() => {})); } catch {}
    }
    await Promise.all(waits); await this.settle();
    this.relaysUp = [...this.conns.keys()]; this.relaysDown = this.relayUrls.filter((u) => !this.conns.has(u));
    await this.flushOutbox();
    this.scheduleReceipt("open"); if (this.policy.tickMs) this.tickTimer = setInterval(() => this.tick(), this.policy.tickMs);
    return { ms: performance.now() - t0, up: this.relaysUp.length, down: this.relaysDown.length };
  }
  async settle() { await new Promise((r) => setImmediate(r)); await Promise.all([...this._pending ?? []]); }
  close() { this.isOpen = false; clearInterval(this.tickTimer); for (const s of this.subs) s.close?.(); this.subs = []; for (const c of this.conns.values()) c.close(); this.conns.clear(); this.pendingReceipt?.(); this.pendingReceipt = null; }
  async publishWrap(w, tag) {
    this.stats.wraps[tag] = (this.stats.wraps[tag] || 0) + 1;
    const rs = await Promise.allSettled([...this.conns.values()].map((c) => c.publish(w)));
    let ok = 0; rs.forEach((r) => { if (r.status === "fulfilled" && r.value.ok) { ok++; this.stats.publishOk++; } else this.stats.publishFail++; });
    return ok;
  }
  // publish an item to some/all other members (+ our own other devices: self copy when selfCopy)
  async publishItem(item, to = null, { selfCopy = true } = {}) {
    const targets = (to ?? [...Array(this.group.N).keys()]).filter((i) => i !== this.member.idx || selfCopy);
    const k = itemKey(item); const out = [];
    for (const idx of targets) {
      const pk = idx === this.member.idx ? this.nostrPk : this.pkOf(idx);
      if (!pk) { this.log("no-key-for", { idx }); continue; }
      const exp = this.policy.receiptTtlMs && (item.type === "receipt" || item.type === "reminder") ? Math.floor((this.clock.now() + this.policy.receiptTtlMs) / 1000) : null;   // only status items may expire; sheets, signatures, bindings never
      const w = wrapItem(item, this.nostrSk, pk, this.group, Math.floor(this.clock.now() / 1000), exp);
      if (!this.conns.size) { this.outbox.push({ w, tag: item.type }); continue; }
      out.push(this.publishWrap(w, item.type).then((ok) => { if (k) this.sent.set(`${k}->${idx}`, this.clock.now()); return ok; }));
    }
    this._pending ??= new Set(); const p = Promise.all(out); this._pending.add(p); p.finally(() => this._pending.delete(p)); return p;
  }
  async flushOutbox() { const ob = this.outbox; this.outbox = []; for (const { w, tag } of ob) await this.publishWrap(w, tag); }
  // ---- receive -------------------------------------------------------------
  onWrap(ev) {
    this.stats.recvWraps++;
    if (this.seenWraps.has(ev.id)) { this.stats.recvDupWraps++; return; }
    this.seenWraps.add(ev.id);
    let u; try { u = unwrap(ev, this.nostrSk); } catch (e) { this.stats.dropBad++; this.log("drop-bad", { why: e.message }); return; }
    this.routeItem(u.item, u.sender);
  }
  senderIdx(pk) { for (const [i, b] of this.bindings) if (b.nostr === pk) return i; return -1; }
  routeItem(item, senderPk, { fromFile = false } = {}) {
    if (item.type === "binding") { try { this.acceptBinding(item.b ?? item, fromFile ? null : senderPk); } catch (e) { this.stats.dropBad++; this.log("binding-rejected", { why: e.message }); } return; }
    const idx = fromFile ? -2 : this.senderIdx(senderPk);
    if (idx === -1) {
      // key is not (yet) bound: keep it aside in case its binding arrives next (relays do not keep order)
            if (this.quarantine.length < this.policy.maxQuarantine) { this.quarantine.push({ item, senderPk }); this.stats.quarantined++; } else this.stats.dropUnbound++;
      return;
    }
    this.ingest(item, idx);
  }
  acceptBinding(b, senderPk) {
    const idx = checkBinding(b, this.group);
    if (senderPk && senderPk !== b.nostr && this.senderIdx(senderPk) === -1) throw new Error("binding: sent by a key that is neither the bound key nor a bound member's key");   // a binding may be forwarded by any bound member: it proves itself by its CKB signature
    const cur = this.bindings.get(idx);
    if (cur && cur.nostr === b.nostr) return false;
    if (cur && cur.date >= b.date) { this.log("binding-older", { idx }); return false; }   // newest date wins
    this.bindings.set(idx, b); this.firstSeen.set("b:" + b.nostr, this.clock.now());
    if (idx !== this.member.idx) {
      this.log("new-transport-key", { idx }); this.onNotice(`member ${idx} has a new transport key`);
      if (cur) { this.peerReceipts.set(idx, { r: { inv: {}, bnd: Object.fromEntries([...this.bindings].map(([i, bb]) => [i, bb.date])), ts: -1 }, at: this.clock.now(), assumed: true }); for (const k of [...this.sent.keys()]) if (k.endsWith("->" + idx)) this.sent.delete(k); this.clock.after(0, () => this.planResends(idx)); }
    }
    const q = this.quarantine; this.quarantine = []; for (const e of q) this.routeItem(e.item, e.senderPk);
    return true;
  }
  ingest(item, senderIdx) {
    if (senderIdx >= 0) this.lastSeen.set(senderIdx, this.clock.now());
    if (item.type === "receipt") { this.onReceipt(senderIdx, item); return; }
    if (item.type === "reminder") { const k = itemKey(item); if (!this.store.has(k)) this.store.set(k, item); return; }
    if (item.type === "card") { if (item.rev > this.cardRev && !(this.pendingCard && this.pendingCard.rev >= item.rev)) { this.pendingCard = { ...item, from: senderIdx }; this.log("card-update-pending", { rev: item.rev, from: senderIdx }); } return; }
    const k = itemKey(item); if (!k) return;
    if (this.store.has(k)) return false;
    if (item.type === "sig") { if (!checkSigRecord(item, this.group)) { this.stats.dropBad++; return; } }
    this.store.set(k, item); this.firstSeen.set(k, this.clock.now()); this.log("stored", { k });
    if (item.type === "chunk" || item.type === "proposal") this.tryAssemble(item.pid);
    if (item.type === "sig") this.sigOk.set(k, true);
    this.scheduleReceipt("change");
    return true;
  }
  // arrival rule stand-in (FR-21): offered only when the sheet is whole and a member's signature on it verifies
  tryAssemble(pid) {
    const sheet = this.sheetBytes(pid); if (!sheet) return;
    if (!this.sheetsOffered.has(pid) && [...this.store.keys()].some((k) => k.startsWith(`s:${pid}:`))) { this.sheetsOffered.add(pid); this.log("offered", { pid }); }
  }
  sheetBytes(pid) {
    const single = this.store.get(`p:${pid}`); if (single) return Buffer.from(single.d, "base64");
    const chunks = [...this.store.values()].filter((i) => i.type === "chunk" && i.pid === pid); if (!chunks.length) return null;
    return joinChunks(chunks);
  }
  sigsFor(pid) { return [...this.store.values()].filter((i) => i.type === "sig" && i.pid === pid).map((i) => i.m).sort((a, b) => a - b); }
  isOffered(pid) { try { return !!this.sheetBytes(pid) && this.sigsFor(pid).length > 0; } catch { return false; } }
  isComplete(pid) { return this.isOffered(pid) && this.sigsFor(pid).length >= this.group.M; }
  // ---- actions -------------------------------------------------------------
  async propose(sheetBytes, { maxMsgBytes = 131072, deflate = false } = {}) {
    const pid = sha256hex(sheetBytes);
    const peer = this.pkOf((this.member.idx + 1) % this.group.N) ?? this.nostrPk;
    const single = smallProposal(sheetBytes);
    const items = wrapBytes(wrapItem(single, this.nostrSk, peer, this.group)) <= maxMsgBytes ? [single]
      : splitSheet(sheetBytes, Math.floor(chunkCapacity(maxMsgBytes, this.group, this.nostrSk, peer) * 0.98), { deflate }).chunks;
    for (const it of items) this.store.set(itemKey(it), it);
    const sig = await makeSigRecord(this.member, this.group, pid);
    this.store.set(itemKey({ type: "sig", ...sig }), { type: "sig", ...sig });
    this.sheetsOffered.add(pid);
    for (const it of items) await this.publishItem(it);
    await this.publishItem({ type: "sig", ...sig });
    this.scheduleReceipt("change");
    return { pid, items: items.length };
  }
  async sign(pid) {
    const sig = await makeSigRecord(this.member, this.group, pid);
    const it = { type: "sig", ...sig }; this.store.set(itemKey(it), it); this.sigOk.set(itemKey(it), true);
    await this.publishItem(it); this.scheduleReceipt("change"); return it;
  }
  async publishBinding() { const b = this.bindings.get(this.member.idx); await this.publishItem({ type: "binding", b }, null, { selfCopy: false }); }
  // ---- receipts ------------------------------------------------------------
  buildReceipt() {
    const inv = {};
    const pids = new Set([...this.store.values()].map((i) => i.pid).filter(Boolean));
    for (const pid of pids) {
      const chunks = [...this.store.values()].filter((i) => i.type === "chunk" && i.pid === pid);
      const sigs = this.sigsFor(pid); const e = {};
      if (this.store.has(`p:${pid}`)) e.p = 1; else if (chunks.length) { e.n = chunks[0].n; e.c = chunks.map((c) => c.i).sort((a, b) => a - b).join(","); }
      if (sigs.length) e.s = sigs.join(",");
      inv[pid.slice(0, 16)] = e;
    }
    const bnd = {}; for (const [i, b] of this.bindings) bnd[i] = b.date;
    return { type: "receipt", inv, bnd, ts: this.clock.now() };
  }
  digest(r) { const { ts, ...rest } = r; return sha256hex(JSON.stringify(rest)); }
  scheduleReceipt(reason) {
    if (!this.isOpen) return;
    if (this.policy.receipts === "always") { if (reason === "change" || reason === "open") this.sendReceipt(reason); return; }
    // throttled: only when the digest differs from the last one sent; at open at once; after a change when things are quiet; never closer than the cooldown
    const d = this.digest(this.buildReceipt());
    if (d === this.lastReceipt.digest) { this.stats.receiptsSuppressed = (this.stats.receiptsSuppressed || 0) + 1; return; }
    this.pendingReceipt?.(); this.pendingReceipt = null;
    if (reason === "open") this._rcptAll = true;
    const base = reason === "open" ? 0 : this.policy.receiptQuietMs;
    const wait = Math.max(base, this.lastReceipt.at + this.policy.receiptCooldownMs - this.clock.now());
    this.pendingReceipt = this.clock.after(wait + 1, () => { this.pendingReceipt = null; this.sendReceipt("throttled"); });
  }
  tick() {
    if (!this.isOpen) return;
    const hb = this.policy.receiptHeartbeatMs && this.clock.now() - this.lastReceipt.at >= this.policy.receiptHeartbeatMs;
    if (hb) this.sendReceipt("heartbeat");
    for (const X of this.peerReceipts.keys()) this.planResends(X);
  }
  async sendReceipt(reason) {
    if (!this.isOpen) return;
    const r = this.buildReceipt(); this.lastReceipt = { digest: this.digest(r), at: this.clock.now() }; this.stats.receiptsSent++;
    this.stats.receiptBytes.push(JSON.stringify(r).length);
    let to = this.policy.receiptActiveOnly && !this._rcptAll ? [...Array(this.group.N).keys()].filter((i) => i !== this.member.idx && this.active(i)) : null;
    this._rcptN = (this._rcptN || 0) + 1; if (to && (to.length < this.group.M || this._rcptN <= 2)) to = null;   // the first two receipts after open, or any receipt while fewer than M members are known active, go to everyone   // a wallet that has heard from fewer than M members (a new or just-wiped device) tells everyone, so peers can suppress their re-sends   // after the first receipt, only members heard from recently
    this._rcptAll = false; this.stats.receiptRecipients = (this.stats.receiptRecipients || 0) + (to ? to.length : this.group.N - 1);
    if (to && !to.length) return;
    await this.publishItem(r, to, { selfCopy: false });
  }
  onReceipt(from, r) {
    const cur = this.peerReceipts.get(from); if (cur && !cur.assumed && cur.r.ts >= r.ts) return;      // keep only the newest receipt per member (relays return old ones too)
    this.peerReceipts.set(from, { r, at: this.clock.now() });
    this.planResends(from);
  }
  // what does `r` (member X's receipt) lack of what we hold?
  lacks(X) {
    const rec = this.peerReceipts.get(X)?.r; if (!rec) return [];
    const out = [];
    for (const [k, it] of this.store) {
      if (it.type === "binding") continue;
      const e = rec.inv[it.pid?.slice(0, 16)];
      if (it.type === "proposal" && !(e && e.p)) out.push(k);
      else if (it.type === "chunk" && !(e && e.c !== undefined && e.c.split(",").includes(String(it.i)))) out.push(k);
      else if (it.type === "sig" && !(e && e.s && e.s.split(",").includes(String(it.m)))) out.push(k);
    }
    // bindings the other side holds older than ours
    for (const [i, b] of this.bindings) if (i !== X && (!rec.bnd[i] || rec.bnd[i] < b.date)) out.push("b:" + b.nostr);
    return out;
  }
  repeatGap(k, X) { return this.policy.resendRepeatMs * 2 ** Math.min(4, this.resendN.get(`${k}->${X}`) || 0); }   // exponential backoff per (item, member)
  active(i) { if (i === this.member.idx) return true; const t = this.lastSeen.get(i); return t !== undefined && this.clock.now() - t <= this.policy.activeMs; }
  // Responder order for item k requested by X: every member heard from recently (except X) ranked by a hash of (item, requester, member).
  // Deliberately independent of what receipts say, so every peer computes the same order from the same inputs. A peer that does not hold k simply skips its turn.
  holdersOf(k, X) { const cands = []; for (let i = 0; i < this.group.N; i++) if (i !== X && this.active(i)) cands.push(i); if (!cands.includes(this.member.idx)) cands.push(this.member.idx); return cands; }
  planResends(X) {
    if (!this.isOpen || X === this.member.idx) return;
    const at = this.peerReceipts.get(X)?.at ?? this.clock.now();
    const lacking = this.lacks(X).filter((k) => { const fs = this.firstSeen.get(k); return fs === undefined || at - fs >= this.policy.graceMs || this.peerReceipts.get(X)?.assumed; }); if (!lacking.length) return;
    const byRank = new Map();
    for (const k of lacking) {
      const last = this.sent.get(`${k}->${X}`); if (last !== undefined && this.clock.now() - last < this.repeatGap(k, X)) { this.stats.resendSuppressed++; continue; }
      let rank = 0;
      if (this.policy.dedupeResend) { const hs = this.holdersOf(k, X).sort((a, b) => sha256hex(`${k}|${X}|${a}`).localeCompare(sha256hex(`${k}|${X}|${b}`))); rank = hs.indexOf(this.member.idx); }
      if (!byRank.has(rank)) byRank.set(rank, []); byRank.get(rank).push(k);
    }
    for (const [rank, keys] of byRank) {
      this.clock.after(rank * this.policy.resendStepMs + 1, async () => {
        if (!this.isOpen) return;
        const still = this.lacks(X).filter((k) => keys.includes(k)).filter((k) => { const l = this.sent.get(`${k}->${X}`); return l === undefined || this.clock.now() - l >= this.repeatGap(k, X); });
        for (const k of still) {
          { const l = this.sent.get(`${k}->${X}`); if (l !== undefined && this.clock.now() - l < this.repeatGap(k, X)) continue; }   // another timer of ours just sent it
          const it = k.startsWith("b:") ? { type: "binding", b: [...this.bindings.values()].find((b) => "b:" + b.nostr === k) } : this.store.get(k);
          this.stats.resendItems++; this.log("resend", { k: k.replace(/([0-9a-f]{6})[0-9a-f]{58}/, "$1"), X }); this.sent.set(`${k}->${X}`, this.clock.now()); this.resendN.set(`${k}->${X}`, (this.resendN.get(`${k}->${X}`) || 0) + 1);
          await this.publishItem(it, [X], { selfCopy: false });
        }
      });
    }
  }
  // members whose receipts do not (yet) cover what we hold: silent-drop detector
  unconfirmed(olderThanMs) {
    const out = [];
    for (let X = 0; X < this.group.N; X++) { if (X === this.member.idx) continue; const hasRecent = this.peerReceipts.has(X); const lack = this.lacks(X).length;
      const sinceSent = Math.min(...[...this.sent.entries()].filter(([s]) => s.endsWith("->" + X)).map(([, t]) => this.clock.now() - t), Infinity);
      if ((!hasRecent || lack) && sinceSent >= olderThanMs && sinceSent !== Infinity) out.push(X); }
    return out;
  }
  // B5: members from whom nothing has been received for longer than thresholdMs (or ever)
  silentMembers(thresholdMs) { const out = []; for (let i = 0; i < this.group.N; i++) { if (i === this.member.idx) continue; const t = this.lastSeen.get(i); if (t === undefined || this.clock.now() - t > thresholdMs) out.push(i); } return out; }
  // ---- reminders (FR-30): marker items on Nostr + random jitter + a settle window in which the lowest claim wins ----------------------------------
  reminderMarkers(pid, slot) { return [...this.store.values()].filter((i) => i.type === "reminder" && i.pid === pid && i.slot === slot); }
  reminderState(pid, slot, claimTimeoutMs) {
    const ms = this.reminderMarkers(pid, slot); const now = this.clock.now();
    const done = ms.some((m) => m.kind === "done"); const voided = new Set(ms.filter((m) => m.kind === "void").map((m) => m.by));
    const claims = ms.filter((m) => m.kind === "claim" && !voided.has(m.by) && (now - m.t < claimTimeoutMs || ms.some((d) => d.kind === "done" && d.by === m.by)));
    return { done, claims };
  }
  async remind(pid, slot, text, { jitterMs = [10000, 60000], settleMs = 6000, claimTimeoutMs = 120000, mode = "settle", rand = Math.random } = {}) {
    const me = this.member.idx, sleep = (ms) => new Promise((r) => this.clock.after(ms, r));
    const mk = (kind) => ({ type: "reminder", pid, slot, kind, by: me, t: this.clock.now() });
    const put = async (kind) => { const m = mk(kind); this.store.set(itemKey(m), m); await this.publishItem(m, null, { selfCopy: false }); return m; };
    if (mode === "none") { const r = await this.notify(text); return r.state === "ok" ? "posted" : "failed"; }
    if (mode !== "marker-only") await sleep(jitterMs[0] + rand() * (jitterMs[1] - jitterMs[0]));
    let st = this.reminderState(pid, slot, claimTimeoutMs); if (st.done || st.claims.length) return st.done ? "skipped: done marker seen" : "skipped: claim seen";
    const mine = await put("claim");
    if (mode === "settle") { await sleep(settleMs); st = this.reminderState(pid, slot, claimTimeoutMs); if (st.done || st.claims.some((c) => c.by !== me && (c.t < mine.t || (c.t === mine.t && c.by < me)))) { await put("void"); return "skipped: lost the claim"; } }
    const r = await this.notify(text); if (r.state === "ok") { await put("done"); return "posted"; }
    await put("void"); return "failed: " + r.state;
  }
  // ---- webhook (notices) ---------------------------------------------------
  async notify(text) { if (!this.webhook) return { state: "no-webhook" }; const r = await postNotice(this.webhook, text, { wait: !!this.policy.webhookWait }); (this.postedIds ??= []).push(...(r.ids || [])); if (r.state === "dead") this.onNotice("the group's webhook is gone: ask a member for the updated group card"); return r; }
  // "Update webhook URL": validate, prove it works with a test post, bump the card revision, tell every member, optionally delete the old webhook with its own token
  async rotateWebhook(newUrl, { deleteOld = true, allowLocalMock = false } = {}) {
    const bad = validateWebhookUrl(newUrl, { allowLocalMock }); if (bad) return { ok: false, why: bad };
    const t = await postNotice(newUrl, `Ringi: notice channel updated by member ${this.member.idx}`); if (t.state !== "ok") return { ok: false, why: "test post failed: " + t.state };
    const old = this.webhook; this.webhook = newUrl; this.cardRev++;
    await this.publishItem({ type: "card", rev: this.cardRev, webhook: newUrl }, null, { selfCopy: false });
    let delStatus = null; if (deleteOld && old) { try { delStatus = await deleteWebhookWithToken(old); } catch { delStatus = "error"; } }
    return { ok: true, rev: this.cardRev, oldDeleted: delStatus };
  }
  // ---- files (the fallback channel) ---------------------------------------
  exportBundle() { return JSON.stringify({ v: 1, card: this.exportCard(), items: [...this.store.values()] }); }
  importBundle(text) {
    const b = JSON.parse(text); let n = 0;
    for (const bd of b.card.bindings) { try { this.acceptBinding(bd, null); } catch {} }
    for (const it of b.items) if (this.ingest(it, -2)) n++;
    return n;
  }
  // persisted local state (the three parts of B4)
  snapshotState() { return { nostrSk: Buffer.from(this.nostrSk).toString("hex"), card: this.exportCard(), items: [...this.store.values()] }; }
}
