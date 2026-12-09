// A small NIP-01 relay for the V2 harness: RelayCore (logic) + WsRelay server (real WebSocket on 127.0.0.1) + client.
import http from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { verifyEvent } from "nostr-tools/pure";

export class RelayCore {
  constructor(opts = {}) {
    this.name = opts.name || "relay";
    this.maxEventBytes = opts.maxEventBytes ?? Infinity;   // OK:false "invalid: event too large"
    this.mode = opts.mode || "normal";                     // normal | silent (OK true, nothing stored)
    this.dropRate = opts.dropRate ?? 1;                    // in silent mode, fraction dropped
    this.rateLimit = opts.rateLimit || null;               // {perWindow, windowMs}: OK:false "rate-limited:"
    this.requirePow = false;
    this.events = new Map(); this.subs = new Map(); this.stats = { received: 0, stored: 0, dupes: 0, droppedSilently: 0, rejectedSize: 0, rejectedRate: 0, rejectedSig: 0, servedEvents: 0 };
    this.buckets = new Map(); this.nowFn = opts.now || Date.now; this.rng = opts.rng || Math.random; this.down = false;
  }
  wipe() { this.events.clear(); }
  expired(ev) { const t = ev.tags.find((x) => x[0] === "expiration"); return !!t && Number(t[1]) * 1000 <= this.nowFn(); }
  liveCount() { let n = 0; for (const e of this.events.values()) if (!this.expired(e)) n++; return n; }
  matches(ev, f) {
    if (this.expired(ev)) return false;
    if (f.ids && !f.ids.includes(ev.id)) return false;
    if (f.kinds && !f.kinds.includes(ev.kind)) return false;
    if (f.authors && !f.authors.includes(ev.pubkey)) return false;
    if (f.since && ev.created_at < f.since) return false;
    if (f.until && ev.created_at > f.until) return false;
    for (const k of Object.keys(f)) if (k[0] === "#") { const vals = ev.tags.filter((t) => t[0] === k.slice(1)).map((t) => t[1]); if (!f[k].some((v) => vals.includes(v))) return false; }
    return true;
  }
  handle(connId, msg, send) {
    const [type] = msg;
    if (type === "EVENT") {
      const ev = msg[1]; this.stats.received++;
      const reply = (ok, m) => send(["OK", ev?.id, ok, m || ""]);
      if (this.rateLimit) {
        const b = this.buckets.get(connId) || { t: Date.now(), n: 0 };
        if (Date.now() - b.t > this.rateLimit.windowMs) { b.t = Date.now(); b.n = 0; }
        b.n++; this.buckets.set(connId, b);
        if (b.n > this.rateLimit.perWindow) { this.stats.rejectedRate++; return reply(false, "rate-limited: slow down"); }
      }
      if (JSON.stringify(ev).length > this.maxEventBytes) { this.stats.rejectedSize++; return reply(false, "invalid: event too large"); }
      if (!verifyEvent(ev)) { this.stats.rejectedSig++; return reply(false, "invalid: bad signature"); }
      if (this.mode === "silent" && this.rng() < this.dropRate) { this.stats.droppedSilently++; return reply(true, ""); }
      if (this.events.has(ev.id)) { this.stats.dupes++; return reply(true, "duplicate: already have this event"); }
      this.events.set(ev.id, ev); this.stats.stored++;
      for (const [key, s] of this.subs) if (s.filters.some((f) => this.matches(ev, f))) s.send(["EVENT", s.subId, ev]);
      return reply(true, "");
    }
    if (type === "REQ") {
      const subId = msg[1], filters = msg.slice(2);
      const key = connId + "/" + subId; this.subs.set(key, { subId, filters, send });
      for (const f of filters) {
        let res = [...this.events.values()].filter((e) => this.matches(e, f)).sort((a, b) => b.created_at - a.created_at);
        if (f.limit) res = res.slice(0, f.limit);
        for (const e of res) { this.stats.servedEvents++; send(["EVENT", subId, e]); }
      }
      return send(["EOSE", subId]);
    }
    if (type === "CLOSE") { this.subs.delete(connId + "/" + msg[1]); return; }
    send(["NOTICE", "unsupported message type"]);
  }
  dropConn(connId) { for (const k of [...this.subs.keys()]) if (k.startsWith(connId + "/")) this.subs.delete(k); }
}

let connCounter = 0;
export class WsRelay {
  constructor(opts = {}) { this.core = new RelayCore(opts); this.port = opts.port || 0; this.maxMessageLength = opts.maxMessageLength ?? 1_000_000; this.rateNote = opts.nip11Extra || {}; this.running = false; }
  nip11() { return { name: this.core.name, description: "Ringi V2 harness relay", supported_nips: [1, 11, 20], software: "ringi-v2-harness", version: "0", limitation: { max_message_length: this.maxMessageLength, ...this.rateNote } }; }
  async start() {
    this.http = http.createServer((req, res) => {
      if ((req.headers.accept || "").includes("application/nostr+json")) { res.writeHead(200, { "content-type": "application/nostr+json" }); res.end(JSON.stringify(this.nip11())); }
      else { res.writeHead(200); res.end("Use a Nostr client"); }
    });
    this.wss = new WebSocketServer({ server: this.http, maxPayload: this.maxMessageLength });
    this.wss.on("connection", (ws) => {
      const id = "c" + ++connCounter;
      ws.on("message", (d) => { let m; try { m = JSON.parse(d.toString()); } catch { return ws.send(JSON.stringify(["NOTICE", "bad json"])); } this.core.handle(id, m, (r) => { if (ws.readyState === 1) ws.send(JSON.stringify(r)); }); });
      ws.on("close", () => this.core.dropConn(id));
      ws.on("error", () => {});
    });
    await new Promise((r) => this.http.listen(this.port, "127.0.0.1", r));
    this.port = this.http.address().port; this.url = `ws://127.0.0.1:${this.port}`; this.running = true; return this;
  }
  async stop() { // relay "down": connections reset, port refuses
    if (!this.running) return; this.running = false;
    for (const c of this.wss.clients) c.terminate();
    await new Promise((r) => this.wss.close(r)); await new Promise((r) => this.http.close(r)); this.core.subs.clear();
  }
  async restart({ keep = true } = {}) { if (!keep) this.core.wipe(); await this.start(); }
}

// ---- clients: same interface over a real WebSocket, or in-memory ------------
export class WsClient {
  constructor(url) { this.url = url; this.subs = new Map(); this.acks = new Map(); this.n = 0; }
  connect(timeout = 2000) {
    return new Promise((res, rej) => {
      const ws = (this.ws = new WebSocket(this.url)); const t = setTimeout(() => { ws.terminate(); rej(new Error("connect timeout")); }, timeout);
      ws.on("open", () => { clearTimeout(t); res(this); });
      ws.on("error", (e) => { clearTimeout(t); rej(new Error("connect failed: " + (e.code || e.message))); });
      ws.on("close", (code) => { this.closed = code; for (const [, a] of this.acks) a.rej(new Error("connection closed " + code)); this.acks.clear(); for (const [, s] of this.subs) s.eose?.rej?.(new Error("connection closed " + code)); });
      ws.on("message", (d) => {
        const m = JSON.parse(d.toString());
        if (m[0] === "OK") { const a = this.acks.get(m[1]); if (a) { this.acks.delete(m[1]); a.res({ ok: m[2], msg: m[3] }); } }
        else if (m[0] === "EVENT") this.subs.get(m[1])?.onevent(m[2]);
        else if (m[0] === "EOSE") this.subs.get(m[1])?.eose?.res();
      });
    });
  }
  publish(ev, timeout = 30000) {
    return new Promise((res, rej) => {
      const t = setTimeout(() => { this.acks.delete(ev.id); rej(new Error("publish timeout")); }, timeout);
      this.acks.set(ev.id, { res: (v) => { clearTimeout(t); res(v); }, rej: (e) => { clearTimeout(t); rej(e); } });
      try { this.ws.send(JSON.stringify(["EVENT", ev])); } catch (e) { clearTimeout(t); rej(e); }
    });
  }
  sub(filters, onevent) {
    const id = "s" + ++this.n; let eose; const p = new Promise((res, rej) => (eose = { res, rej }));
    this.subs.set(id, { onevent, eose }); this.ws.send(JSON.stringify(["REQ", id, ...filters]));
    return { eose: p, close: () => { this.subs.delete(id); try { this.ws.send(JSON.stringify(["CLOSE", id])); } catch {} } };
  }
  close() { try { this.ws.close(); } catch {} }
}
export class MemClient { // in-process: same RelayCore logic, no sockets (used for virtual-clock simulations)
  constructor(relay) { this.core = relay.core ?? relay; this.id = "m" + ++connCounter; this.n = 0; this.url = "mem:" + this.core.name; }
  async connect() { if (this.core.down) throw new Error("connect failed: ECONNREFUSED"); return this; }
  publish(ev) { return new Promise((res, rej) => { if (this.core.down) return rej(new Error("relay down")); this.core.handle(this.id, ["EVENT", ev], (r) => res({ ok: r[2], msg: r[3] })); }); }
  sub(filters, onevent) {
    const id = "s" + ++this.n; let done; const p = new Promise((r) => (done = r));
    this.core.handle(this.id, ["REQ", id, ...filters], (r) => { if (r[0] === "EVENT") onevent(r[2]); else if (r[0] === "EOSE") done(); });
    return { eose: p, close: () => this.core.handle(this.id, ["CLOSE", id], () => {}) };
  }
  close() { this.core.dropConn(this.id); }
}
