// B3 live: encrypted test events from throwaway keys on a few public relays. Small volume. Records every event id and created_at for later retention checks.
// Content is synthetic; recipients are throwaway keys whose secrets are never stored. Stops on the first rate-limit/blocked reply per relay.
import crypto from "node:crypto"; import { generateSecretKey, getPublicKey } from "nostr-tools/pure";
import * as P from "./lib/proto.js"; import { WsClient } from "./lib/relay.js"; import { saveRaw, stamp, sleep } from "./lib/util.js";
const RELAYS = (process.env.RELAYS || "relay.damus.io,nos.lol,nostr.mom,relay.nostr.net,relay.snort.social").split(",");
const members = [...Array(15).keys()].map(P.makeMember); const g = P.makeGroup(members, 9); const sk = generateSecretKey();
const rec = { startedUtc: stamp(), tool: "b3_public.mjs", node: process.version, relays: {} };
const note = (r, m) => console.log(r.padEnd(20), m);
async function pub(c, ev, label, out) { const t0 = performance.now(); let res; try { res = await c.publish(ev, 20000); } catch (e) { res = { ok: false, msg: "ERR " + e.message }; }
  const row = { label, id: ev.id, created_at: ev.created_at, wireBytes: P.wrapBytes(ev), ok: res.ok, reply: res.msg, rttMs: Math.round(performance.now() - t0), publishedUtc: stamp() }; out.events.push(row); return row; }
async function readBack(host, ids) { const c = await new WsClient("wss://" + host).connect(10000); const got = new Set(); const s = c.sub([{ ids }], (e) => got.add(e.id)); await Promise.race([s.eose, sleep(15000)]); c.close(); return got; }
for (const host of RELAYS) {
  const out = (rec.relays[host] = { events: [], notes: [] }); const url = "wss://" + host; let c;
  try { c = await new WsClient(url).connect(12000); } catch (e) { out.notes.push("connect failed: " + e.message); note(host, "connect failed"); continue; }
  let stop = false; const stopOn = (r) => { if (!r.ok) { stop = true; out.notes.push(`stopped at '${r.label}': ${r.reply}`); } };
  const rpk = getPublicKey(generateSecretKey());
  // 1. payout-sized wrap
  const sheet = P.smallProposal(crypto.randomBytes(1700)); let r = await pub(c, P.wrapItem(sheet, sk, rpk, g), "payout-sheet 1.7KB (about 8.7KB wrap)", out); stopOn(r); note(host, `payout ${r.ok} ${r.reply} ${r.rttMs}ms`);
  // 2. signature-sized wrap, 15-member burst (15 distinct recipients), back to back
  if (!stop) { const sig = { type: "sig", pid: "00".repeat(32), m: 0, sig: "ab".repeat(65) }; let okc = 0; const t0 = performance.now(); const burst = [];
    for (let i = 0; i < 15 && !stop; i++) { const b = await pub(c, P.wrapItem(sig, sk, getPublicKey(generateSecretKey()), g), "burst-sig", out); burst.push(b); if (b.ok) okc++; else stopOn(b); }
    out.burst = { sent: burst.length, accepted: okc, totalMs: Math.round(performance.now() - t0) }; note(host, `burst ${okc}/15 in ${out.burst.totalMs}ms ${stop ? "STOP " + burst.at(-1).reply : ""}`); }
  // 3. size ladder (wire bytes of the EVENT message)
  if (!stop) { const adv = {}; for (const target of [32768, 65536, 100000, 125000, 400000, 900000]) { if (stop) break; const cap = P.chunkCapacity(target, g, sk, rpk); const it = { type: "chunk", pid: crypto.randomBytes(32).toString("hex"), i: 0, n: 1, z: 0, d: crypto.randomBytes(cap).toString("base64") };
      const ev = P.wrapItem(it, sk, rpk, g); if (out.events.some((e) => e.label.startsWith("ladder") && !e.ok)) break; r = await pub(c, ev, `ladder ~${target}`, out); note(host, `ladder ${target} (${r.wireBytes}B) ${r.ok} ${r.reply.slice(0, 80)}`); if (!r.ok) { out.notes.push(`first refused size ${r.wireBytes}: ${r.reply}`); if (c.ws.readyState !== 1) { try { c = await new WsClient(url).connect(12000); } catch { stop = true; } } if (target <= 125000 && /rate|block|restrict|pow|auth/i.test(r.reply)) stop = true; } } }
  // 4. chunks of a 733,078-byte sheet, sized to the largest wrap this relay actually accepted in the ladder (not the advertised limit)
  const okLadder = out.events.filter((e) => e.label.startsWith("ladder") && e.ok).map((e) => e.wireBytes); const best = okLadder.length ? Math.max(...okLadder) : 0; out.largestAcceptedWireBytes = Math.max(best, out.events.filter((e) => e.ok).reduce((m, e) => Math.max(m, e.wireBytes), 0));
  if (!stop && best >= 20000) { const sheetB = crypto.randomBytes(733078); const cap = Math.floor(P.chunkCapacity(best, g, sk, rpk) * 0.99); const { chunks } = P.splitSheet(sheetB, cap); let okc = 0; const t0 = performance.now(); const MAXC = best > 200000 ? chunks.length : chunks.length;
    for (const ch of chunks) { if (stop) break; r = await pub(c, P.wrapItem(ch, sk, rpk, g), "chunk 733078B sheet", out); if (r.ok) okc++; else stopOn(r); }
    out.chunks = { chunkWireTargetBytes: best, chunks: chunks.length, accepted: okc, totalMs: Math.round(performance.now() - t0) }; note(host, `chunks ${okc}/${chunks.length} in ${out.chunks.totalMs}ms`); }
  c.close(); saveRaw('b3-public-publish.json', rec);
  // 5. read back by id from a new connection; latency
  const accepted = out.events.filter((e) => e.ok); await sleep(2000);
  try { const t0 = performance.now(); const got = await readBack(host, accepted.map((e) => e.id)); out.readBack1 = { atUtc: stamp(), requested: accepted.length, returned: got.size, ms: Math.round(performance.now() - t0) }; for (const e of accepted) e.returnedAt2s = got.has(e.id); note(host, `read-back ${got.size}/${accepted.length}`); saveRaw('b3-public-publish.json', rec); } catch (e) { out.notes.push("read-back failed: " + e.message); }
  await sleep(3000);
}
// delivery latency: publish one wrap from connection A, subscribe on connection B by #p, time to arrival
for (const host of RELAYS) { const out = rec.relays[host]; if (!out || out.notes.some((n) => n.startsWith("connect failed"))) continue;
  try { const rsk = generateSecretKey(), rpk = getPublicKey(rsk); const A = await new WsClient("wss://" + host).connect(10000), B = await new WsClient("wss://" + host).connect(10000); let tArr = null; const sig = { type: "sig", pid: "11".repeat(32), m: 1, sig: "cd".repeat(65) };
    const s = B.sub([{ kinds: [1059], "#p": [rpk] }], () => { tArr ??= performance.now(); }); const eo = await Promise.race([s.eose.then(() => true), sleep(8000).then(() => false)]); if (!eo) out.notes.push('latency probe: no EOSE within 8 s on a #p subscription for kind 1059 (relay may require AUTH to read gift wraps)'); const ev = P.wrapItem(sig, sk, rpk, g); const t0 = performance.now(); const res = await A.publish(ev, 15000); const row = { label: "latency-probe", id: ev.id, created_at: ev.created_at, wireBytes: P.wrapBytes(ev), ok: res.ok, reply: res.msg, rttMs: Math.round(performance.now() - t0), publishedUtc: stamp() };
    for (let i = 0; i < 100 && tArr === null; i++) await sleep(100); row.arrivalMsFromPublish = tArr === null ? null : Math.round(tArr - t0); out.events.push(row); out.latency = { okRttMs: row.rttMs, subscriberSawItAfterMs: row.arrivalMsFromPublish }; console.log(host.padEnd(20), "latency", JSON.stringify(out.latency)); A.close(); B.close(); } catch (e) { out.notes.push("latency probe failed: " + e.message); } }
rec.finishedUtc = stamp(); rec.totalEvents = Object.values(rec.relays).reduce((a, r) => a + r.events.length, 0); rec.totalAccepted = Object.values(rec.relays).reduce((a, r) => a + r.events.filter((e) => e.ok).length, 0);
saveRaw("b3-public-publish.json", rec); console.log("FIN events published/attempted", rec.totalEvents, "accepted", rec.totalAccepted);
