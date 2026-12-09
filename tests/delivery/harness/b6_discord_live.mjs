// B6 live: real Discord webhooks (labelled webhook-1, webhook-2). URLs are read from files at run time and NEVER printed or saved; every output string is scrubbed.
// No mentions anywhere (allowed_mentions.parse = [], text has no @).
import fs from "node:fs"; import https from "node:https";
import { postNotice, deleteWebhookWithToken, validateWebhookUrl } from "./lib/webhook.js"; import { startRelays, makeNet } from "./lib/net.js"; import { saveRaw, stamp, sleep, waitFor } from "./lib/util.js";
const IN = process.env.HOOKDIR; const read = (f) => fs.readFileSync(IN + "/" + f, "utf8").trim();
const W1 = read("discord-webhook.txt"), W2 = read("discord-webhook-2.txt");
const secrets = [W1, W2, ...[W1, W2].flatMap((u) => { const p = new URL(u).pathname.split("/"); return [p.at(-1), p.at(-2)]; })];
const scrub = (x) => { let t = typeof x === "string" ? x : JSON.stringify(x); for (const s of secrets) t = t.split(s).join("<redacted>"); return t; };
const out = { startedUtc: stamp(), labels: "webhook-1 = discord-webhook.txt, webhook-2 = discord-webhook-2.txt (URLs not recorded)", urlValidation: { w1: validateWebhookUrl(W1), w2: validateWebhookUrl(W2) } };
const raw = (method, url, body) => new Promise((res, rej) => { const u = new URL(url); const d = body === undefined ? null : JSON.stringify(body); const t0 = performance.now(); const r = https.request({ host: u.hostname, path: u.pathname + u.search, method, headers: { "user-agent": "research-check/1.0", ...(d ? { "content-type": "application/json", "content-length": Buffer.byteLength(d) } : {}) } }, (rs) => { let b = ""; rs.on("data", (x) => (b += x)); rs.on("end", () => { let j = null; try { j = b ? JSON.parse(b) : null; } catch {} res({ status: rs.statusCode, j, h: rs.headers, ms: Math.round(performance.now() - t0) }); }); }); r.on("error", (e) => rej(new Error(scrub(e.message)))); if (d) r.write(d); r.end(); });
const rl = (h) => ({ limit: h["x-ratelimit-limit"], remaining: h["x-ratelimit-remaining"], resetAfter: h["x-ratelimit-reset-after"], bucket: h["x-ratelimit-bucket"] ? "present" : undefined, scope: h["x-ratelimit-scope"], retryAfter: h["retry-after"] });
const post = (url, text) => raw("POST", url + "?wait=true", { content: text, allowed_mentions: { parse: [] } });

// 1. burst
if (process.env.SKIPBURST) { const prev = JSON.parse(fs.readFileSync(process.env.V2_RAWDIR + '/b6-discord-live.json', 'utf8')); out.burstA = prev.burstA; out.burstB = prev.burstB; }
else {
const b1 = []; let t0 = Date.now();
for (let i = 0; i < 12; i++) { const r = await post(W1, `Ringi test burst-A ${i + 1}/12`); b1.push({ n: i + 1, status: r.status, ms: r.ms, tMs: Date.now() - t0, rl: rl(r.h), retry_after: r.j?.retry_after, id: r.j?.id }); }
out.burstA = { desc: "12 sequential posts as fast as the replies return (no waiting between)", rows: b1, ok: b1.filter((x) => x.status === 200).length, r429: b1.filter((x) => x.status === 429).length };
await sleep(8000);
const b2 = []; t0 = Date.now(); let n = 0;
while (n < 45 && Date.now() - t0 < 58000) { n++; const r = await post(W1, `Ringi test burst-B ${n}`); b2.push({ n, status: r.status, ms: r.ms, tMs: Date.now() - t0, rl: rl(r.h), retry_after: r.j?.retry_after, global: r.j?.global, id: r.j?.id }); if (r.status === 429) { await sleep(Math.ceil((r.j?.retry_after ?? 1) * 1000) + 100); } }
out.burstB = { desc: "up to 45 posts inside one minute, waiting retry_after after any 429", rows: b2, ok: b2.filter((x) => x.status === 200).length, r429: b2.filter((x) => x.status === 429).length, elapsedMs: Date.now() - t0, firstOkAt429Count: b2.findIndex((x) => x.status === 429) };
console.log("burstA", out.burstA.ok, "ok", out.burstA.r429, "429; burstB", out.burstB.ok, "ok", out.burstB.r429, "429 in", out.burstB.elapsedMs, "ms");
}
saveRaw("b6-discord-live.json", JSON.parse(scrub(out)));

// 2. three wallets, dedup on, real webhook-1, wait=true ids, local relays
const relays = await startRelays(3); const net = await makeNet({ N: 3, M: 2, relays, policy: { receiptCooldownMs: 50, receiptQuietMs: 50, webhookWait: true } }); const Wl = net.wallets; Wl.forEach((w) => (w.webhook = W1)); await Promise.all(Wl.map((w) => w.open()));
const events = ["reminder", "ready", "dead"]; const dedupRows = [];
for (const [mode, label] of [["settle", "dedup on"], ["none", "dedup off (control)"]]) for (const ev of events) {
  if (mode === "none" && ev !== "ready") continue; const pid = (ev + mode).padEnd(64, "0").slice(0, 64).replace(/[^0-9a-f]/g, "a"); const text = `Ringi test ${ev} (${label})`;
  const res = await Promise.all(Wl.map(async (w) => { await sleep(Math.random() * 600); return w.remind(pid, ev === "reminder" ? 1 : ev === "ready" ? 2 : 3, text, { mode, jitterMs: [100, 600], settleMs: 400, claimTimeoutMs: 5000 }); }));
  dedupRows.push({ event: ev, policy: label, wallets: 3, outcomes: res }); await sleep(1500);
}
const ids = Wl.flatMap((w) => w.postedIds || []); const seen = [];
for (const id of ids) { const g = await raw("GET", W1 + "/messages/" + id); seen.push({ id, status: g.status, content: g.j?.content, ms: g.ms }); await sleep(250); }
for (const r of dedupRows) { r.messagesInChannel = seen.filter((m) => m.status === 200 && m.content === `Ringi test ${r.event} (${r.policy})`).length; }
out.dedup = { rows: dedupRows, postedIds: ids.length, readBack: seen.map((m) => ({ id: m.id, status: m.status, content: m.content })) };
console.log("dedup", JSON.stringify(dedupRows.map((r) => [r.event, r.policy, r.messagesInChannel])));
saveRaw("b6-discord-live.json", JSON.parse(scrub(out)));

// 3. rotation webhook-1 -> webhook-2, then webhook-1 deleted with its token
const rot = await Wl[1].rotateWebhook(W2, { deleteOld: true }); await waitFor(() => Wl.every((w) => w === Wl[1] || w.pendingCard), 10000); for (const w of Wl) if (w !== Wl[1]) w.acceptCard();
const reqs0 = Date.now(); const p1 = await postNotice(W1, "Ringi test after rotation (webhook-1)", {}); const p2 = await postNotice(W2, "Ringi test after rotation (webhook-2)", { wait: true }); const w0 = await Wl[0].notify("Ringi test from wallet 0 after card update");
out.rotation = { rotate: { ok: rot.ok, rev: rot.rev, oldDeleteStatus: rot.oldDeleted, why: rot.why }, walletsOnWebhook2: Wl.filter((w) => w.webhook === W2).length, cardRevs: Wl.map((w) => w.cardRev), postToWebhook1: { state: p1.state, status: p1.status, code: p1.code, requests: p1.log.length, retried: p1.log.length > 1 }, postToWebhook2: { state: p2.state, ids: p2.ids?.length }, walletNotifyAfterUpdate: w0.state };
console.log("rotation", JSON.stringify(out.rotation));
Wl.forEach((w) => w.close()); for (const r of relays) await r.stop();
out.finishedUtc = stamp(); const txt = scrub(out); for (const s of secrets) if (txt.includes(s)) throw new Error("secret leak"); saveRaw("b6-discord-live.json", JSON.parse(txt)); console.log("FIN");
