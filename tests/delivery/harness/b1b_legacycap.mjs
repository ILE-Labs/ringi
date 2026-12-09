// What chunk size keeps every NIP-44 plaintext at or under 65,535 bytes (libraries that predate the extended length prefix)?
// Layers: rumor JSON -> encrypt -> seal JSON -> encrypt -> wrap. The seal's JSON is the wrap layer's plaintext and is the larger one.
import crypto from "node:crypto"; import { generateSecretKey, getPublicKey, finalizeEvent } from "nostr-tools/pure"; import * as nip44 from "nostr-tools/nip44"; import * as P from "./lib/proto.js"; import { saveRaw } from "./lib/util.js";
const sk = generateSecretKey(), rpk = getPublicKey(generateSecretKey()); const g = P.makeGroup([P.makeMember(0), P.makeMember(1)], 2);
function layers(raw) { const it = { type: "chunk", pid: "00".repeat(32), i: 99, n: 99, z: 0, d: crypto.randomBytes(raw).toString("base64") }; const rumorJson = JSON.stringify({ kind: P.KIND_RUMOR, created_at: 1, tags: [["g", "0".repeat(16)], ["t", "chunk"]], content: JSON.stringify({ v: 1, ...it }), pubkey: getPublicKey(sk), id: "0".repeat(64) });
  const sealContent = nip44.encrypt(rumorJson, nip44.getConversationKey(sk, rpk)); const seal = finalizeEvent({ kind: 13, content: sealContent, created_at: 1, tags: [] }, sk); const sealJson = JSON.stringify(seal); return { rumorPlain: rumorJson.length, sealPlain: sealJson.length, wrapBytes: P.wrapBytes(P.wrapItem(it, sk, rpk, g)) }; }
let lo = 1000, hi = 80000, best = lo; while (lo <= hi) { const m = (lo + hi) >> 1; const l = layers(m); if (l.sealPlain <= 65535 && l.rumorPlain <= 65535) { best = m; lo = m + 1; } else hi = m - 1; }
const l = layers(best); const sheet = 733016; const res = { rawChunkBytesMax: best, ...l, chunksFor733016ByteSheet: Math.ceil(sheet / best), wrapsFor15Members: Math.ceil(sheet / best) * 15 };
console.log(res); saveRaw("b1b-legacy-nip44-cap.json", res);
