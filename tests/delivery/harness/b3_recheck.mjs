// Re-reads, by event id, every event that b3_public.mjs (and run0) published and that the relay accepted. Run again later to check retention. Read-only.
import fs from "node:fs"; import path from "node:path"; import { WsClient } from "./lib/relay.js"; import { RAW, saveRaw, stamp, sleep } from "./lib/util.js";
const files = ["b3-public-publish-run0-noslol-only.json", "b3-public-publish.json"].filter((f) => fs.existsSync(path.join(RAW, f)));
const byHost = {}; for (const f of files) { const j = JSON.parse(fs.readFileSync(path.join(RAW, f), "utf8")); for (const [h, o] of Object.entries(j.relays)) (byHost[h] ??= []).push(...o.events.filter((e) => e.ok).map((e) => ({ id: e.id, label: e.label, wireBytes: e.wireBytes, created_at: e.created_at }))); }
const out = { atUtc: stamp(), relays: {} };
for (const [h, evs] of Object.entries(byHost)) { const got = new Set(); let err = null, authReq = false;
  try { const c = await new WsClient("wss://" + h).connect(10000); for (let i = 0; i < evs.length; i += 10) { const ids = evs.slice(i, i + 10).map((e) => e.id); const s = c.sub([{ ids }], (e) => got.add(e.id)); await Promise.race([s.eose, sleep(8000)]); s.close(); } c.close(); } catch (e) { err = e.message; }
  const byLabel = {}; for (const e of evs) { const k = e.label.replace(/ ~?\d+$/, ""); byLabel[k] ??= { n: 0, returned: 0 }; byLabel[k].n++; if (got.has(e.id)) byLabel[k].returned++; }
  out.relays[h] = { accepted: evs.length, returned: got.size, byLabel, err }; console.log(h.padEnd(20), `${got.size}/${evs.length}`, JSON.stringify(byLabel), err || ""); }
saveRaw(`b3-recheck-${new Date().toISOString().replace(/[:.]/g, "-")}.json`, out);
