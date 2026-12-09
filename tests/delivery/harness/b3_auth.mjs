// Does reading kind-1059 wraps from relay.damus.io / relay.nostr.net need NIP-42 AUTH? Fresh throwaway recipient key per relay; one small wrap published; reads tried without and with AUTH.
// Every raw relay message is logged. Public publish approved by ILE Labs 2026-12-08 (throwaway keys, synthetic content). 1 event per relay.
import WebSocket from "ws"; import { generateSecretKey, getPublicKey, finalizeEvent } from "nostr-tools/pure"; import * as P from "./lib/proto.js"; import { saveRaw, stamp, sleep } from "./lib/util.js";
const HOSTS = (process.env.HOSTS || "relay.damus.io,relay.nostr.net,nos.lol").split(","); const out = { startedUtc: stamp(), hosts: {} };
const members = [0, 1].map(P.makeMember); const g = P.makeGroup(members, 2); const senderSk = generateSecretKey();
const seenAuth = new WeakMap();
function open(host) { return new Promise((res, rej) => { const ws = new WebSocket("wss://" + host); const log = []; ws.on("message", (d) => { const m = JSON.parse(d.toString()); log.push({ t: Math.round(performance.now()), m: JSON.stringify(m).slice(0, 220) }); if (m[0] === 'AUTH') seenAuth.set(ws, m); ws._on?.(m); }); ws.on("open", () => res({ ws, log })); ws.on("error", (e) => rej(new Error(e.message))); setTimeout(() => rej(new Error("connect timeout")), 12000); }); }
const waitMsg = (c, pred, ms = 6000) => new Promise((res) => { const t = setTimeout(() => { c.ws._on = null; res(null); }, ms); c.ws._on = (m) => { if (pred(m)) { clearTimeout(t); c.ws._on = null; res(m); } }; });
async function readAs(c, host, rsk, rpk, ids, label, r) {
  const sid = "r" + Math.random().toString(36).slice(2, 7); const got = []; const orig = c.ws._on; const collect = (m) => { if (m[0] === "EVENT" && m[1] === sid) got.push(m[2].id); }; c.ws.on("message", (d) => collect(JSON.parse(d.toString())));
  const p = waitMsg(c, (m) => (m[0] === "EOSE" || m[0] === "CLOSED") && m[1] === sid); c.ws.send(JSON.stringify(["REQ", sid, { kinds: [1059], "#p": [rpk] }])); const end = await p; await sleep(300); r[label] = { end: end ? end[0] + (end[2] ? " " + end[2] : "") : "no EOSE/CLOSED within 6 s", eventsReturned: got.length, sawOurEvent: ids.every((i) => got.includes(i)) }; return end; }
for (const host of HOSTS) {
  const r = (out.hosts[host] = { notes: [] }); const rsk = generateSecretKey(), rpk = getPublicKey(rsk); let w, rd;
  try { w = await open(host); } catch (e) { r.notes.push("connect failed: " + e.message); console.log(host, "connect failed", e.message); continue; }
  const ev = P.wrapItem({ type: "sig", pid: "22".repeat(32), m: 0, sig: "ef".repeat(65) }, senderSk, rpk, g); const pend = waitMsg(w, (m) => m[0] === "OK" && m[1] === ev.id, 15000); w.ws.send(JSON.stringify(["EVENT", ev])); const ok = await pend;
  r.publish = { id: ev.id, created_at: ev.created_at, wireBytes: P.wrapBytes(ev), reply: ok ? JSON.stringify(ok.slice(2)) : "no OK within 15 s", publishedUtc: stamp() }; console.log(host, "publish", r.publish.reply); w.ws.close();
  await sleep(1500);
  try { rd = await open(host); } catch (e) { r.notes.push("reader connect failed: " + e.message); continue; }
  await sleep(1500); const chal = seenAuth.get(rd.ws) || null; r.authChallengeOnConnect = !!chal;
  await readAs(rd, host, rsk, rpk, [ev.id], "readBeforeAuth", r); console.log(host, "before auth", JSON.stringify(r.readBeforeAuth));
  // by id, no auth
  { const sid = "i1"; const got = []; rd.ws.on("message", (d) => { const m = JSON.parse(d.toString()); if (m[0] === "EVENT" && m[1] === sid) got.push(m[2].id); }); const p = waitMsg(rd, (m) => (m[0] === "EOSE" || m[0] === "CLOSED") && m[1] === sid); rd.ws.send(JSON.stringify(["REQ", sid, { ids: [ev.id] }])); const e2 = await p; await sleep(300); r.readByIdBeforeAuth = { end: e2 ? e2[0] + (e2[2] ? " " + e2[2] : "") : "none", returned: got.length }; }
  let ch = seenAuth.get(rd.ws) || null; r.challengeSeen = !!ch;
  if (ch) { const aev = finalizeEvent({ kind: 22242, created_at: Math.floor(Date.now() / 1000), tags: [["relay", "wss://" + host + "/"], ["challenge", ch[1]]], content: "" }, rsk); const pa = waitMsg(rd, (m) => m[0] === "OK" && m[1] === aev.id, 8000); rd.ws.send(JSON.stringify(["AUTH", aev])); const ar = await pa; r.authReply = ar ? JSON.stringify(ar.slice(2)) : "no OK within 8 s"; await readAs(rd, host, rsk, rpk, [ev.id], "readAfterAuth", r); console.log(host, "auth", r.authReply, "after", JSON.stringify(r.readAfterAuth)); }
  else { r.notes.push("relay sent no AUTH challenge, so NIP-42 cannot be tried"); console.log(host, "no AUTH challenge offered"); }
  r.rawLog = rd.log.slice(0, 40); rd.ws.close(); saveRaw("b3-auth-test.json", out);
}
out.finishedUtc = stamp(); saveRaw("b3-auth-test.json", out); console.log("FIN");
