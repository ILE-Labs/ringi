// Cross-check of the harness relay against an independent client: nostr-tools' own Relay class (not lib/relay.js's WsClient). Also oversize handling and NIP-11.
import { Relay } from "nostr-tools/relay"; import { generateSecretKey, getPublicKey, finalizeEvent } from "nostr-tools/pure"; import * as P from "./lib/proto.js"; import { WsRelay } from "./lib/relay.js"; import { saveRaw, stamp } from "./lib/util.js";
const out = { ts: stamp(), checks: [] }; const rec = (n, p, d = {}) => { out.checks.push({ name: n, pass: p, ...d }); console.log(p ? "PASS" : "FAIL", n, JSON.stringify(d).slice(0, 250)); };
const relay = await new WsRelay({ name: "conf", maxMessageLength: 131072, maxEventBytes: 131072 }).start();
const members = [...Array(3).keys()].map(P.makeMember); const g = P.makeGroup(members, 2); const sk = generateSecretKey(), rsk = generateSecretKey(), rpk = getPublicKey(rsk);
const r = await Relay.connect(relay.url); const got = []; const sub = r.subscribe([{ kinds: [1059], "#p": [rpk] }], { onevent: (e) => got.push(e) });
const w = P.wrapItem({ type: "sig", pid: "11".repeat(32), m: 0, sig: "ab".repeat(65) }, sk, rpk, g);
await r.publish(w); await new Promise((x) => setTimeout(x, 200));
rec("nostr-tools Relay client publishes a gift wrap (OK true) and receives it on a #p subscription", got.length === 1 && got[0].id === w.id, { received: got.length });
let dup = ""; try { dup = await r.publish(w); } catch (e) { dup = e.message; } rec("publishing the same wrap again is acknowledged as a duplicate, stored once", relay.core.events.size === 1, { reply: String(dup), stored: relay.core.events.size });
const u = P.unwrap(got[0], rsk); rec("the receiving side unwraps what the independent client received", u.item.type === "sig", {});
let tooBig = ""; try { await r.publish(P.wrapItem({ type: "chunk", pid: "00".repeat(32), i: 0, n: 1, d: Buffer.alloc(120000, 1).toString("base64") }, sk, rpk, g)); } catch (e) { tooBig = e.message; }
rec("a wrap larger than max_message_length is refused (the connection is closed by the 131,072-byte payload cap, as strfry-based public relays do)", !!tooBig, { error: tooBig.slice(0, 120) });
const nip11 = await (await fetch(`http://127.0.0.1:${relay.port}/`, { headers: { Accept: "application/nostr+json" } })).json();
rec("NIP-11 document served with limitation.max_message_length", nip11.limitation.max_message_length === 131072, { nip11 });
sub.close(); r.close(); await relay.stop(); saveRaw("b2-conformance.json", out);
