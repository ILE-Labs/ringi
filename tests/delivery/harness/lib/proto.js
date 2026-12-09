// Ringi V2 harness: protocol layer (rumor items, NIP-59 wrapping, bindings, chunking).
// Prototype code for stage 4 testing only. Throwaway keys only.
import { generateSecretKey, getPublicKey, finalizeEvent, verifyEvent, getEventHash } from "nostr-tools/pure";
import * as nip44 from "nostr-tools/nip44";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { blake2b } from "@noble/hashes/blake2.js";
import { ccc } from "@ckb-ccc/core";
import zlib from "node:zlib";

export const KIND_GIFTWRAP = 1059;   // outer NIP-59 wrap (unchanged, so relays treat it normally)
export const KIND_SEAL = 13;         // NIP-59 seal
export const KIND_RUMOR = 4437;      // B1 decision: inner rumor kind for every Ringi item (unsigned, never published as such)
export const TYPES = ["proposal", "chunk", "sig", "receipt", "binding", "reminder", "cancel", "card"];

const enc = new TextEncoder();
export const hex = bytesToHex;
export const unhex = (h) => hexToBytes(h.replace(/^0x/, ""));
export const sha256hex = (b) => bytesToHex(sha256(typeof b === "string" ? enc.encode(b) : b));

// ---- CKB side -------------------------------------------------------------
export const ckbHash = (bytes) => blake2b(bytes, { dkLen: 32, personalization: enc.encode("ckb-default-hash") });
export const blake160 = (bytes) => bytesToHex(ckbHash(bytes).slice(0, 20));

export function makeMember(i) {
  const ckbSk = "0x" + bytesToHex(generateSecretKey());
  const signer = new ccc.SignerCkbPrivateKey(new ccc.ClientPublicTestnet(), ckbSk);
  const pk = ccc.hexFrom(signer.publicKey);                 // 33-byte compressed
  return { idx: i, ckbSk, signer, ckbPk: pk, hash160: blake160(unhex(pk)) };
}

// Real secp256k1_blake160_multisig script structure: [S=0, R=0, M, N, hashes...]; args = blake160(script)
export function makeGroup(members, M) {
  const N = members.length;
  const script = new Uint8Array([0, 0, M, N, ...members.flatMap((m) => [...unhex(m.hash160)])]);
  return { M, N, hashes: members.map((m) => m.hash160), args: blake160(script) };
}

// B4/B1 binding: a readable text, signed as a standard CKB message (same bytes ckb-cli sign-data / CCC signMessage / Neuron Sign Message produce)
export function bindingText({ group, nostr, date }) {
  return `Ringi key binding v1\ngroup: 0x${group}\nnostr: ${nostr}\ndate: ${date}`;
}
export async function makeBinding(member, group, nostrPk, date, signFn) {
  const text = bindingText({ group: group.args, nostr: nostrPk, date });
  const sig = signFn ? await signFn(text) : (await member.signer.signMessage(text)).signature;
  return { v: 1, group: group.args, nostr: nostrPk, date, sig: sig.replace(/^0x/, "") };
}
// returns member index, or throws with the exact reason
export function checkBinding(b, group) {
  if (!b || b.v !== 1) throw new Error("binding: bad version");
  if (b.group !== group.args) throw new Error("binding: wrong group");
  if (!/^[0-9a-f]{64}$/.test(b.nostr)) throw new Error("binding: bad nostr key");
  if (!/^[0-9a-f]{130}$/.test(b.sig)) throw new Error("binding: bad signature length");
  const text = bindingText(b);
  const pk = ccc.recoverMessageSecp256k1(ccc.messageHashCkbSecp256k1(text), "0x" + b.sig);
  const h = blake160(unhex(pk));
  const idx = group.hashes.indexOf(h);
  if (idx < 0) throw new Error("binding: signer is not a member of the group");
  return idx;
}

// stand-in signature record: a real recoverable CKB signature over the proposal id, as the lock would need for its own message
export async function makeSigRecord(member, group, pid) {
  const msg = unhex(pid);
  const sig = await member.signer.signMessageRaw(msg); // hashed with the CKB message magic (stand-in for the lock's signing message)
  return { pid, m: member.idx, sig: sig.replace(/^0x/, "") };
}
export function checkSigRecord(r, group) {
  const pk = ccc.recoverMessageSecp256k1(ccc.messageHashCkbSecp256k1(unhex(r.pid)), "0x" + r.sig);
  return group.hashes.indexOf(blake160(unhex(pk))) === r.m;
}

// ---- items ----------------------------------------------------------------
// Every item is JSON in the rumor content: {v:1, type, ...}; the rumor has tags [["g", group8], ["t", type]].
export const groupTag = (group) => group.args.slice(0, 16);
export function itemKey(it) {
  switch (it.type) {
    case "proposal": return `p:${it.pid}`;
    case "chunk": return `c:${it.pid}:${it.i}`;
    case "sig": return `s:${it.pid}:${it.m}`;
    case "binding": return `b:${it.nostr}`;
    case "cancel": return `x:${it.pid}`;
    case "reminder": return `r:${it.pid}:${it.slot}:${it.kind}:${it.by}`;
    case "card": return `k:${it.rev}`;
    case "receipt": return null; // not stored as inventory
  }
}

// ---- NIP-59 wrap / unwrap (own implementation of NIP-17's checks, on nostr-tools' NIP-44) ----------------
const now = () => Math.floor(Date.now() / 1000);
const randPast = () => Math.floor(Math.random() * 2 * 24 * 3600); // NIP-59: up to 2 days in the past

export function wrapItem(item, senderSk, recipientPk, group, createdAt = now(), expireAt = null) {
  const content = JSON.stringify({ v: 1, ...item });
  const senderPk = getPublicKey(senderSk);
  const rumor = { kind: KIND_RUMOR, created_at: createdAt, tags: [["g", groupTag(group)], ["t", item.type]], content, pubkey: senderPk };
  rumor.id = getEventHash(rumor);
  const sealKey = nip44.getConversationKey(senderSk, recipientPk);
  const seal = finalizeEvent({ kind: KIND_SEAL, content: nip44.encrypt(JSON.stringify(rumor), sealKey), created_at: createdAt - randPast(), tags: [] }, senderSk);
  const wrapSk = generateSecretKey();
  const wrapKey = nip44.getConversationKey(wrapSk, recipientPk);
  return finalizeEvent({ kind: KIND_GIFTWRAP, content: nip44.encrypt(JSON.stringify(seal), wrapKey), created_at: createdAt - randPast(), tags: expireAt ? [["p", recipientPk], ["expiration", String(expireAt)]] : [["p", recipientPk]] }, wrapSk);
}
export function unwrap(wrap, recipientSk) {
  if (wrap.kind !== KIND_GIFTWRAP) throw new Error("not a gift wrap");
  const seal = JSON.parse(nip44.decrypt(wrap.content, nip44.getConversationKey(recipientSk, wrap.pubkey)));
  if (seal.kind !== KIND_SEAL) throw new Error("seal: wrong kind");
  if (!verifyEvent(seal)) throw new Error("seal: bad signature");
  const rumor = JSON.parse(nip44.decrypt(seal.content, nip44.getConversationKey(recipientSk, seal.pubkey)));
  if (rumor.pubkey !== seal.pubkey) throw new Error("rumor pubkey differs from seal pubkey (NIP-17 MUST)");
  if (rumor.kind !== KIND_RUMOR) throw new Error("rumor: unexpected kind " + rumor.kind);
  const item = JSON.parse(rumor.content);
  return { item, sender: seal.pubkey, rumor, tags: rumor.tags };
}
export const wrapBytes = (ev) => enc.encode(JSON.stringify(["EVENT", ev])).length;

// ---- chunking -------------------------------------------------------------
// Largest raw chunk (bytes) whose wrap, as an EVENT message, stays within maxMsgBytes. Calibrated by trial.
export function chunkCapacity(maxMsgBytes, group, senderSk, recipientPk) {
  let lo = 256, hi = Math.max(1024, Math.floor(maxMsgBytes)), best = lo;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const it = { type: "chunk", pid: "00".repeat(32), i: 999, n: 999, d: Buffer.alloc(mid, 0xa5).toString("base64"), z: 1 };
    // worst case for padding: incompressible-looking base64
    const w = wrapItem(it, senderSk, recipientPk, group);
    if (wrapBytes(w) <= maxMsgBytes) { best = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return best;
}
export function splitSheet(sheetBytes, capacity, { deflate = false } = {}) {
  const body = deflate ? zlib.deflateRawSync(sheetBytes, { level: 9 }) : sheetBytes;
  const pid = sha256hex(sheetBytes);
  const n = Math.max(1, Math.ceil(body.length / capacity));
  const out = [];
  for (let i = 0; i < n; i++) out.push({ type: "chunk", pid, i, n, z: deflate ? 1 : 0, d: Buffer.from(body.subarray(i * capacity, (i + 1) * capacity)).toString("base64") });
  return { pid, chunks: out, bodyBytes: body.length };
}
export function joinChunks(chunks) {
  const n = chunks[0].n, pid = chunks[0].pid, z = chunks[0].z;
  const by = new Map(chunks.map((c) => [c.i, c]));
  if (by.size !== n) return null;
  const body = Buffer.concat([...Array(n).keys()].map((i) => Buffer.from(by.get(i).d, "base64")));
  const sheet = z ? zlib.inflateRawSync(body) : body;
  if (sha256hex(sheet) !== pid) throw new Error("sheet hash mismatch after reassembly");
  return sheet;
}
// small sheet (fits one wrap): sent as a single "proposal" item
export const smallProposal = (sheetBytes) => ({ type: "proposal", pid: sha256hex(sheetBytes), d: Buffer.from(sheetBytes).toString("base64") });
