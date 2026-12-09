// B1: protocol spec checks: NIP-44 vectors, wrap structure, kind clash check, item sizes, chunking, binding (incl. ckb-cli signature)
import fs from "node:fs"; import path from "node:path"; import { execFileSync } from "node:child_process"; import crypto from "node:crypto";
import * as nip44 from "nostr-tools/nip44"; import { hexToBytes, bytesToHex } from "@noble/hashes/utils.js";
import { getPublicKey, generateSecretKey } from "nostr-tools/pure";
import * as P from "./lib/proto.js"; import { saveRaw, stamp } from "./lib/util.js";
import { ccc } from "@ckb-ccc/core";
const SCR = process.env.V2_SCRATCH, out = { ts: stamp(), checks: [] };
const rec = (name, pass, detail) => { out.checks.push({ name, pass, ...detail }); console.log(pass ? "PASS" : "FAIL", name, JSON.stringify(detail ?? {}).slice(0, 300)); };

// 1. NIP-44 v2 official vectors (paulmillr/nip44 nip44.vectors.json, sha256 recorded in results)
const vec = JSON.parse(fs.readFileSync(path.join(SCR, "dl-nip44/nip44.vectors.json"), "utf8")).v2;
let ck = 0, ckFail = 0, ed = 0, edFail = 0, inv = 0, invOk = 0;
for (const v of vec.valid.get_conversation_key) { ck++; const k = nip44.getConversationKey(hexToBytes(v.sec1), v.pub2); if (bytesToHex(k) !== v.conversation_key) ckFail++; }
for (const v of vec.valid.encrypt_decrypt) {
  ed++; const ckey = hexToBytes(v.conversation_key); const e = nip44.encrypt(v.plaintext, ckey, hexToBytes(v.nonce)); const d = nip44.decrypt(v.payload, ckey);
  if (e !== v.payload || d !== v.plaintext) edFail++;
}
for (const v of vec.invalid.decrypt) { inv++; try { nip44.decrypt(v.payload, hexToBytes(v.conversation_key)); } catch { invOk++; } }
rec("NIP-44 v2 get_conversation_key vectors", ckFail === 0, { n: ck, fail: ckFail });
rec("NIP-44 v2 encrypt/decrypt vectors (byte-exact)", edFail === 0, { n: ed, fail: edFail });
rec("NIP-44 v2 invalid-decrypt vectors rejected", invOk === inv, { n: inv, rejected: invOk });

// 2. kind clash check against the published lists
const readme = fs.readFileSync(path.join(SCR, "dl-nips/README-master.md"), "utf8"); const schema = fs.readFileSync(path.join(SCR, "dl-nips/schema-204f47c.yaml"), "utf8");
const kinds = new Set(); for (const m of readme.slice(readme.indexOf("## Event Kinds")).matchAll(/^\|\s*`?(\d+)`?(?:\s*(?:-|–)\s*`?(\d+)`?)?\s*\|/gm)) { for (let k = +m[1]; k <= +(m[2] ?? m[1]); k++) kinds.add(k); }
const regKinds = new Set([...schema.matchAll(/^  (\d+):\s*$/gm)].map((m) => +m[1]));
rec(`rumor kind ${P.KIND_RUMOR} absent from NIPs README kind table (${kinds.size} kinds) and registry-of-kinds schema.yaml (${regKinds.size} kinds)`, !kinds.has(P.KIND_RUMOR) && !regKinds.has(P.KIND_RUMOR), { inReadme: kinds.has(P.KIND_RUMOR), inRegistry: regKinds.has(P.KIND_RUMOR), neighbours_in_use: [...regKinds].filter((k) => Math.abs(k - P.KIND_RUMOR) < 130) });
rec("outer wrap 1059 and seal 13 are in the published list", kinds.has(1059) && kinds.has(13) && regKinds.has(1059), {});

// 3. group + wraps
const members = [...Array(15).keys()].map(P.makeMember); const g5 = P.makeGroup(members.slice(0, 5), 3), g15 = P.makeGroup(members, 9);
const sk = generateSecretKey(), rpk = getPublicKey(generateSecretKey());
const w = P.wrapItem({ type: "sig", pid: "00".repeat(32), m: 0, sig: "ab".repeat(65) }, sk, rpk, g5);
rec("outer event is kind 1059, tagged [p, recipient], signed by a random one-time key (not the sender)", w.kind === 1059 && w.tags[0][0] === "p" && w.tags[0][1] === rpk && w.pubkey !== getPublicKey(sk) && w.tags.length === 1, { kind: w.kind, tags: w.tags.length });
// roundtrip + NIP-17 check (rumor pubkey must equal seal pubkey)
{ const rsk = generateSecretKey(); const rp = getPublicKey(rsk); const it = { type: "receipt", inv: {}, bnd: {} }; const u = P.unwrap(P.wrapItem(it, sk, rp, g5), rsk);
  rec("unwrap returns the item and the sealing key", u.item.type === "receipt" && u.sender === getPublicKey(sk), {});
  // forge: seal signed by key B but rumor claims key A -> must be refused
  const { finalizeEvent, getEventHash } = await import("nostr-tools/pure"); const skB = generateSecretKey(), pkA = getPublicKey(sk);
  const rumor = { kind: P.KIND_RUMOR, created_at: 1, tags: [], content: JSON.stringify({ type: "receipt", inv: {}, bnd: {} }), pubkey: pkA }; rumor.id = getEventHash(rumor);
  const seal = finalizeEvent({ kind: 13, content: nip44.encrypt(JSON.stringify(rumor), nip44.getConversationKey(skB, rp)), created_at: 1, tags: [] }, skB);
  const wsk = generateSecretKey(); const wrap = finalizeEvent({ kind: 1059, content: nip44.encrypt(JSON.stringify(seal), nip44.getConversationKey(wsk, rp)), created_at: 1, tags: [["p", rp]] }, wsk);
  let err = ""; try { P.unwrap(wrap, rsk); } catch (e) { err = e.message; }
  rec("a seal whose key differs from the rumor's author is refused (NIP-17 MUST)", /differs/.test(err), { error: err }); }

// 4. item sizes (bytes of the EVENT message to a relay), 3-of-5 and 9-of-15
const sizeRows = [];
async function sizes(g, ms, label) {
  const m0 = ms[0]; const pid = P.sha256hex("x"); const sig = await P.makeSigRecord(m0, g, pid);
  const nostr = bytesToHex(getPublicKey(sk) ? hexToBytes(getPublicKey(sk)) : []); const b = await P.makeBinding(m0, g, getPublicKey(sk), "2026-12-08T10:00:00Z");
  const sheet = Buffer.alloc(2371, 0x61);
  const items = { signature: { type: "sig", ...sig }, binding: { type: "binding", b }, "sheet (2,371 B payout)": P.smallProposal(sheet),
    "receipt (1 proposal, all sigs)": { type: "receipt", inv: { [pid.slice(0, 16)]: { p: 1, s: [...Array(g.M).keys()].join(",") } }, bnd: Object.fromEntries(ms.map((_, i) => [i, "2026-12-08T10:00:00Z"])) },
    reminder: { type: "reminder", pid, slot: 3, t: 1796000000, ok: 1 }, cancel: { type: "cancel", pid, why: "superseded" } };
  for (const [name, it] of Object.entries(items)) { const content = JSON.stringify({ v: 1, ...it }); const w = P.wrapItem(it, sk, rpk, g); sizeRows.push({ group: label, item: name, contentBytes: content.length, wrapEventBytes: P.wrapBytes(w) }); }
  return b;
}
const binding = await sizes(g5, members.slice(0, 5), "3-of-5"); await sizes(g15, members, "9-of-15");
out.sizes = sizeRows; console.table(sizeRows);
rec("binding JSON size (review says about 300-400 bytes)", JSON.stringify(binding).length <= 400, { bytes: JSON.stringify(binding).length, json: binding });

// 5. binding checks, incl. the same text signed by ckb-cli util sign-data (the member's own wallet path)
const m0 = members[0], gA = P.makeGroup(members.slice(0, 5), 3), nk = getPublicKey(generateSecretKey()), date = "2026-12-08T10:00:00Z";
rec("binding signed by CCC signMessage verifies and names member 0", P.checkBinding(await P.makeBinding(m0, gA, nk, date), gA) === 0, {});
const cli = process.env.CKB_CLI; const home = process.env.CKB_CLI_HOME;
const text = P.bindingText({ group: gA.args, nostr: nk, date });
const bCcc = await P.makeBinding(m0, gA, nk, date);
const cliName = "ckb-cli v2.0.0 util sign-data --recoverable over the binding text: signature accepted and byte-identical to CCC's";
if (cli && fs.existsSync(cli)) {
  const keyf = path.join(home, "b1-member0.key");
  fs.writeFileSync(keyf, m0.ckbSk.replace(/^0x/, "") + "\n");
  const cliOut = JSON.parse(execFileSync(cli, ["util", "sign-data", "--local-only", "--recoverable", "--privkey-path", keyf, "--utf8-string", text, "--output-format", "json"], { env: { ...process.env, CKB_CLI_HOME: home } }).toString());
  fs.unlinkSync(keyf);
  const bCli = { v: 1, group: gA.args, nostr: nk, date, sig: cliOut.signature.replace(/^0x/, "") };
  rec(cliName, P.checkBinding(bCli, gA) === 0 && bCli.sig === bCcc.sig, { cliVersion: execFileSync(cli, ["--version"]).toString().trim(), sig: cliOut.signature });
} else {
  // Without ckb-cli (CKB_CLI unset or missing), this one comparison is skipped and says so; the other checks still run.
  out.checks.push({ name: cliName, pass: null, skipped: "ckb-cli not installed; set CKB_CLI to its path to run this check" });
  console.log("SKIP", cliName, "(ckb-cli not installed)");
}
let e1 = ""; try { P.checkBinding(await P.makeBinding(members[9], gA, nk, date), gA); } catch (e) { e1 = e.message; }
rec("binding signed by a non-member key is refused", /not a member/.test(e1), { error: e1 });
let e2 = ""; try { P.checkBinding({ ...bCcc, nostr: getPublicKey(generateSecretKey()) }, gA); } catch (e) { e2 = e.message; }
rec("binding with the nostr key swapped after signing is refused", /not a member/.test(e2), { error: e2 });
let e3 = ""; try { P.checkBinding(bCcc, P.makeGroup(members.slice(0, 5), 2)); } catch (e) { e3 = e.message; }
rec("binding replayed into another group (different M) is refused", /wrong group/.test(e3), { error: e3 });
// a binding signature is not a payment signature: it is signed over the "Nervos Message:"-prefixed hash; a lock verifying over a different 32-byte message recovers another key
{ const msgHash = ccc.messageHashCkbSecp256k1(text); const pkWrong = ccc.recoverMessageSecp256k1(ccc.messageHashCkbSecp256k1(text), "0x" + bCcc.sig); const ok = P.blake160(P.unhex(pkWrong)) === m0.hash160;
  const ccck = await import("@noble/curves/secp256k1.js"); const sigB = P.unhex(bCcc.sig);
  const asLockMsg = P.sha256hex("payment"); let recovered = null; try { const s = ccck.secp256k1.Signature.fromBytes(sigB.slice(0, 64), "compact").addRecoveryBit(sigB[64]); recovered = s.recoverPublicKey(P.unhex(asLockMsg)).toHex(true); } catch (e) { recovered = "error"; }
  rec("a binding signature offered over any other 32-byte message (a payment's lock message) recovers a different key, so the lock rejects it", ok && recovered !== m0.ckbPk.replace(/^0x/, ""), { recoveredOverOtherMessage: recovered, memberKey: m0.ckbPk }); }

// 6. chunking of a 733,078-byte synthetic sheet (random bytes as JSON hex), measured against relay limits
const sheet = Buffer.from(JSON.stringify({ synthetic: crypto.randomBytes(366_500).toString("hex") })); // ~733 KB
const rows = [];
for (const [label, lim, deflate] of [["131072", 131072, false], ["131072 +deflate", 131072, true], ["524288", 524288, false], ["1000000", 1000000, false], ["65536-safe", 65536, false]]) {
  const cap = Math.floor(P.chunkCapacity(lim, g15, sk, rpk) * 0.98); const t0 = performance.now(); const { pid, chunks, bodyBytes } = P.splitSheet(sheet, cap, { deflate });
  const wraps = chunks.map((c) => P.wrapItem(c, sk, rpk, g15)); const maxW = Math.max(...wraps.map(P.wrapBytes)); const back = P.joinChunks(chunks);
  rows.push({ relayMsgLimit: label, rawChunkBytes: cap, chunks: chunks.length, wrapsFor15Members: chunks.length * 15, bodyBytes, largestWrapMsg: maxW, fits: maxW <= lim, roundtripOk: Buffer.compare(back, sheet) === 0, ms: Math.round(performance.now() - t0) });
}
out.chunking = { sheetBytes: sheet.length, rows }; console.table(rows);
rec("733 KB synthetic sheet splits, every wrap within the relay's limit, and reassembles byte-identically", rows.every((r) => r.fits && r.roundtripOk), { sheetBytes: sheet.length });
// 7. library cap on NIP-44 plaintext: this nostr-tools build vs the 65,535 rule of older libraries
{ let big = "x".repeat(70000); let r = "ok"; try { const k = nip44.getConversationKey(sk, rpk); nip44.decrypt(nip44.encrypt(big, k), k); } catch (e) { r = e.message; }
  rec("nostr-tools 2.26.1 encrypts/decrypts a 70,000-byte NIP-44 plaintext (extended length prefix); older libraries cap at 65,535", r === "ok", { result: r }); }
saveRaw("b1-spec.json", out);
