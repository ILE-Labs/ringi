// Webhook poster (client side) and a local mock of Discord's incoming-webhook behaviour (from discord-api-docs @ bb64849, webhook.mdx and rate-limits.mdx).
import http from "node:http"; import https from "node:https";
export const ALLOWED_HOSTS = [/^discord\.com$/, /^(ptb\.|canary\.)?discord\.com$/, /^discordapp\.com$/, /^qyapi\.weixin\.qq\.com$/];
export function validateWebhookUrl(u, { allowLocalMock = false } = {}) {
  let url; try { url = new URL(u); } catch { return "not a URL"; }
  if (allowLocalMock && url.hostname === "127.0.0.1") return null;
  if (url.protocol !== "https:") return "must be https";
  if (!ALLOWED_HOSTS.some((r) => r.test(url.hostname))) return "host not on the allowlist (a webhook URL carries a secret token; it is sent only to known chat hosts)";
  if (url.hostname.includes("discord") && !/^\/api(\/v\d+)?\/webhooks\/\d+\/[\w-]+$/.test(url.pathname)) return "not a Discord webhook path";
  return null;
}
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
function req(method, urlStr, body) {
  return new Promise((res, rej) => {
    const u = new URL(urlStr); const data = body ? JSON.stringify(body) : null;
    const r = (u.protocol === 'https:' ? https : http).request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method, headers: data ? { "content-type": "application/json", "content-length": Buffer.byteLength(data), "user-agent": "ringi-harness" } : {} }, (rs) => { let b = ""; rs.on("data", (d) => (b += d)); rs.on("end", () => { let j = null; try { j = b ? JSON.parse(b) : null; } catch {} res({ status: rs.statusCode, headers: rs.headers, json: j }); }); });
    r.on("error", rej); r.setTimeout(5000, () => r.destroy(new Error("timeout"))); if (data) r.write(data); r.end();
  });
}
// Posts a notice. Never retries a 404/401 (docs: "If a webhook returns a 404 status you should not attempt to use it again").
export async function postNotice(url, text, { mentionUserIds = [], maxRetries = 3, wait = false } = {}) {
  const target = wait ? url + (url.includes('?') ? '&' : '?') + 'wait=true' : url; const ids = [];
  const parts = []; for (let i = 0; i < text.length; i += 2000) parts.push(text.slice(i, i + 2000));   // content is "up to 2000 characters"
  const log = []; let state = "ok";
  for (const part of parts) {
    for (let attempt = 0; ; attempt++) {
      let r; try { r = await req("POST", target, { content: part, allowed_mentions: { parse: [], users: mentionUserIds } }); } catch (e) { log.push({ err: e.message }); if (attempt >= maxRetries) return { state: "unreachable", log }; await sleepMs(100 * 2 ** attempt); continue; }
      log.push({ status: r.status, ms: Date.now() }); if (r.status >= 200 && r.status < 300) { if (r.json?.id) ids.push(r.json.id); break; }
      if (r.status === 404 || r.status === 401) return { state: "dead", status: r.status, code: r.json?.code, log };   // do not retry
      if (r.status === 429) { if (attempt >= maxRetries) return { state: "rate-limited", log }; const w = Math.min(10, Number(r.json?.retry_after ?? r.headers["retry-after"] ?? 1)); log.push({ waitS: w }); await sleepMs(w * 1000); continue; }
      if (r.status >= 500 && attempt < maxRetries) { await sleepMs(100 * 2 ** attempt); continue; }
      return { state: "rejected", status: r.status, body: r.json, log };
    }
  }
  return { state, log, ids };
}
export async function deleteWebhookWithToken(url) { const r = await req("DELETE", url); return r.status; }

// The webhook path, built from parts so that no Discord webhook URL appears literally in the repository.
export const HOOKS_PATH = ["", "api", "webhooks", ""].join("/");

export class MockDiscord {
  constructor({ perWindow = 5, windowMs = 2000, failRate = 0 } = {}) { this.hooks = new Map(); this.posts = []; this.perWindow = perWindow; this.windowMs = windowMs; this.failRate = failRate; this.hits = new Map(); this.requests = 0; }
  create(id, token) { this.hooks.set(id, token); return `http://127.0.0.1:${this.port}${HOOKS_PATH}${id}/${token}`; }
  async start() {
    this.srv = http.createServer((q, s) => {
      this.requests++; const m = q.url.match(/^\/api\/webhooks\/(\d+)\/([\w-]+)(\?.*)?$/); let body = "";
      q.on("data", (d) => (body += d)); q.on("end", () => {
        const send = (code, obj, h = {}) => { s.writeHead(code, { "content-type": "application/json", ...h }); s.end(obj ? JSON.stringify(obj) : ""); };
        if (!m || !this.hooks.has(m[1])) return send(404, { message: "Unknown Webhook", code: 10015 });
        if (this.hooks.get(m[1]) !== m[2]) return send(401, { message: "Invalid Webhook Token", code: 50027 });
        if (q.method === "DELETE") { this.hooks.delete(m[1]); return send(204); }
        if (q.method !== "POST") return send(405, { message: "405: Method Not Allowed", code: 0 });
        const now = Date.now(); const h = this.hits.get(m[1]) || []; const recent = h.filter((t) => now - t < this.windowMs);
        if (recent.length >= this.perWindow) { const ra = (this.windowMs - (now - recent[0])) / 1000; return send(429, { message: "You are being rate limited.", retry_after: ra, global: false }, { "retry-after": String(Math.ceil(ra)), "x-ratelimit-scope": "shared", "x-ratelimit-remaining": "0" }); }
        recent.push(now); this.hits.set(m[1], recent);
        if (Math.random() < this.failRate) return send(503, { message: "upstream error" });
        let j; try { j = JSON.parse(body); } catch { return send(400, { message: "Cannot parse body", code: 50109 }); }
        if (typeof j.content !== "string" || !j.content.length) return send(400, { message: "Cannot send an empty message", code: 50006 });
        if (j.content.length > 2000) return send(400, { message: "Invalid Form Body", code: 50035, errors: { content: { _errors: [{ code: "BASE_TYPE_MAX_LENGTH", message: "Must be 2000 or fewer in length." }] } } });
        this.posts.push({ t: now, id: m[1], content: j.content, allowed_mentions: j.allowed_mentions });
        send(/wait=true/.test(m[3] || "") ? 200 : 204, /wait=true/.test(m[3] || "") ? { id: String(this.posts.length), content: j.content } : null);
      });
    });
    await new Promise((r) => this.srv.listen(0, "127.0.0.1", r)); this.port = this.srv.address().port; return this;
  }
  async stop() { await new Promise((r) => this.srv.close(r)); }
}
