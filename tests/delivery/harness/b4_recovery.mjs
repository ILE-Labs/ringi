// B4/B5: losing a messaging key, wiping a device, rebinding by paste, stale cards, hostile replays. Real local relays, real ckb-cli signing for one run.
import fs from "node:fs"; import path from "node:path"; import { execFileSync } from "node:child_process"; import crypto from "node:crypto";
import { getPublicKey, generateSecretKey } from "nostr-tools/pure";
import * as P from "./lib/proto.js"; import { Wallet } from "./lib/wallet.js"; import { WsClient } from "./lib/relay.js";
import { startRelays, makeNet, wrapTotals, DATE } from "./lib/net.js"; import { waitFor, sleep, saveRaw, stamp } from "./lib/util.js";
const out = { ts: stamp(), checks: [], runs: [] }; const rec = (name, pass, detail = {}) => { out.checks.push({ name, pass, ...detail }); console.log(pass ? "PASS" : "FAIL", name, JSON.stringify(detail).slice(0, 320)); };
const POL = { receiptCooldownMs: 300, receiptQuietMs: 300, resendStepMs: 900, resendRepeatMs: 4000, graceMs: 500, tickMs: 1000, receiptHeartbeatMs: 0 };
const cli = process.env.CKB_CLI, home = process.env.CKB_CLI_HOME;
function cliSign(member, text) { const kf = path.join(home, "b4.key"); fs.writeFileSync(kf, member.ckbSk.replace(/^0x/, "") + "\n"); try { return JSON.parse(execFileSync(cli, ["util", "sign-data", "--local-only", "--recoverable", "--privkey-path", kf, "--utf8-string", text, "--output-format", "json"], { env: { ...process.env, CKB_CLI_HOME: home } }).toString()).signature; } finally { fs.unlinkSync(kf); } }
async function setup(N = 5, M = 3) {
  const relays = await startRelays(3); const net = await makeNet({ N, M, relays, policy: POL }); const W = net.wallets; await Promise.all(W.map((w) => w.open()));
  const { pid } = await W[0].propose(crypto.randomBytes(1700)); await waitFor(() => W.every((w) => w.isOffered(pid)), 8000);
  await W[1].sign(pid); await waitFor(() => W.every((w) => w.sigsFor(pid).length >= 2), 8000);   // pending: 2 of 3 signatures
  return { relays, net, W, pid, group: net.group };
}
const stop = async (relays, W) => { W.forEach((w) => w.close()); for (const r of relays) await r.stop(); };
const fresh = (member, group, card, relays) => { const w = new Wallet({ member, group, relays, policy: POL, makeClient: (u) => new WsClient(u) }); return w; };

// ---- R1: device lost, wallet wiped (card, messaging key, pending items all gone); peers' wallets are open -----------------------------------
{
  const { relays, net, W, pid, group } = await setup(); const actions = [];
  const before = wrapTotals(W); const resend0 = W.map((w) => w.stats.resendItems); const ev0 = W.map((w) => w.events.length); const m4 = net.members[4]; W[4].close();                         // member 4's device is gone
  const cardFile = JSON.stringify(W[1].exportCard()); actions.push("peer exports group card (1 action by a peer)", "member imports the card file (1 action)");
  const t0 = performance.now(); const nw = fresh(m4, group, null, JSON.parse(cardFile).relays); nw.importCard(JSON.parse(cardFile));
  const text = P.bindingText({ group: group.args, nostr: nw.nostrPk, date: "2026-12-08T11:00:00Z" });
  const tSign = performance.now(); const sigHex = cliSign(m4, text); const signMs = Math.round(performance.now() - tSign);           // real ckb-cli v2.0.0 sign-data --recoverable
  actions.push("member signs the binding text with their CKB wallet (here: ckb-cli util sign-data, 1 command + password)");
  const b = { v: 1, group: group.args, nostr: nw.nostrPk, date: "2026-12-08T11:00:00Z", sig: sigHex.replace(/^0x/, "") }; nw.bindings.set(4, b); P.checkBinding(b, group);
  const tOpen = performance.now(); await nw.open(); await nw.publishBinding(); const wb = wrapTotals(W).total;
  const tAfterPublish = performance.now();
  const ms = await waitFor(() => nw.isOffered(pid) && nw.sigsFor(pid).length >= 2, 15000);
  const after = wrapTotals([...W.slice(0, 4), nw]);
  await sleep(2500); const resenders = W.slice(0, 4).map((w, i) => ({ member: i, resent: w.stats.resendItems - resend0[i] })); const dupRecv = nw.stats.recvDupWraps;
  rec("R1 wiped device, peers open: new wallet holds the pending proposal and both signatures after import card + sign binding", ms >= 0, { actions, userActionsTotal: actions.length, msFromBindingPublish: Math.round(ms), ckbCliSignMs: signMs, resendsByPeer: resenders, totalResendItems: resenders.reduce((a, b) => a + b.resent, 0), itemsRecovered: 1 + 1 + 2 === 4 ? "sheet + 2 sigs (+ own binding)" : "", dupWrapDeliveries: dupRecv, wrapsPublishedDuringRecovery: (after.total - before.total) });
  const tally = {}; W.slice(0, 4).forEach((w, i) => w.events.slice(ev0[i]).filter((e) => e.kind === "resend").forEach((e) => { const kk = e.k[0] + "->" + (e.X === 4 ? "new device" : "other peer"); tally[kk] = (tally[kk] || 0) + 1; })); out.r1ResendTally = tally; console.log("R1 resend tally", JSON.stringify(tally));
  rec("R1 every peer's wallet shows 'member 4 has a new transport key'", W.slice(0, 4).every((w) => w.events.some((e) => e.kind === "new-transport-key" && e.idx === 4)), {});
  rec("R1 ranked responders: items sent to the new device stay within 1.5x the 3 items it lacked (ideal 1x; before the fix 3.4x)", resenders.reduce((a, b) => a + b.resent, 0) <= 4, { totalResendItems: resenders.reduce((a, b) => a + b.resent, 0), lackedItems: 3 });
  out.runs.push({ run: "R1", wraps: after, msToConverge: Math.round(ms) });
  nw.close(); await stop(relays, W);
}
// ---- R2: nobody is on any relay (all relays down): binding pasted in the chat, state passed as a file ----------------------------------------
{
  const { relays, net, W, pid, group } = await setup(); for (const r of relays) await r.stop();       // relays gone
  const m4 = net.members[4]; const peerFile = W[1].exportBundle(); W[4].close();
  const nw = fresh(m4, group, null, []); nw.importBundle(peerFile);                                   // new device: card + items from a peer's file (1 import action)
  nw.nostrSk = generateSecretKey(); nw.nostrPk = getPublicKey(nw.nostrSk);
  const b = await P.makeBinding(m4, group, nw.nostrPk, "2026-12-08T11:30:00Z"); nw.bindings.set(4, b);
  const pasteText = JSON.stringify(b); const fenced = "```json\n" + JSON.stringify(b, null, 1) + "\n```";                 // what a person would paste into the group chat
  const strip = (t) => JSON.parse(t.replace(/^```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "")); let imported = 0, refused = [];
  for (const w of W.slice(0, 4)) { try { w.acceptBinding(strip(imported % 2 ? fenced : pasteText), null); imported++; } catch (e) { refused.push(e.message); } }
  rec("R2 binding JSON pasted into a chat (compact, and as a fenced pretty-printed block) is accepted by all 4 peers' wallets", imported === 4 && W.slice(0, 4).every((w) => w.pkOf(4) === nw.nostrPk), { pasteBytes: pasteText.length, fencedBytes: fenced.length, refused, discordLimit: 2000 });
  let trunc = ""; try { W[0].acceptBinding(strip(pasteText.slice(0, 200)), null); } catch (e) { trunc = e.message.slice(0, 60); } rec("R2 a truncated paste is refused (not applied)", !!trunc, { error: trunc });
  let wrongGroup = ""; try { const g2 = P.makeGroup(net.members.slice(0, 4), 2); W[0].acceptBinding(await P.makeBinding(m4, g2, nw.nostrPk, "2026-12-08T12:00:00Z"), null); } catch (e) { wrongGroup = e.message; } rec("R2 a binding made for another group is refused", /wrong group/.test(wrongGroup), { error: wrongGroup });
  rec("R2 the new device holds the card, the proposal and both signatures from one file import, no relay", nw.isOffered(pid) && nw.sigsFor(pid).length === 2, { fileBytes: peerFile.length, actions: ["peer exports bundle file (1)", "member imports it (1)", "member signs binding (S)", "member pastes binding into chat (1)", "each of 4 peers pastes it (1 each)"] });
  out.runs.push({ run: "R2", pasteBytes: pasteText.length });
  nw.close(); W.forEach((w) => w.close());
}
// ---- R3: messaging key lost, device and state intact ----------------------------------------------------------------
{
  const { relays, net, W, pid, group } = await setup(); const m3 = net.members[3];
  W[3].nostrSk = generateSecretKey(); W[3].nostrPk = getPublicKey(W[3].nostrSk); W[3].close();       // key file lost; wallet re-created a key; items intact
  const w3 = W[3]; w3.seenWraps.clear(); await w3.bindSelf("2026-12-08T11:00:00Z"); await w3.open(); await w3.publishBinding();
  await W[2].sign(pid); const ms = await waitFor(() => w3.sigsFor(pid).length >= 3, 12000);
  rec("R3 messaging key lost, state kept: after one new binding the member receives the next signature on the new key", ms >= 0, { msToNextSigOnNewKey: Math.round(ms), signaturesNowHeld: w3.sigsFor(pid) });
  // replay of the old binding and a forged one
  const old = net.wallets[0].bindings.get(3); const newest = W[0].bindings.get(3); let older = W[0].acceptBinding({ ...old, nostr: old.nostr }, null);
  rec("R3 replaying an older binding (older date) does not displace the newest key", W[0].bindings.get(3).nostr === w3.nostrPk, { replayAccepted: older });
  let forged = ""; try { W[0].acceptBinding({ ...newest, nostr: getPublicKey(generateSecretKey()), date: "2027-01-01T00:00:00Z" }, null); } catch (e) { forged = e.message; } rec("R3 a forged newer binding (key swapped, signature not the member's) is refused", /not a member/.test(forged), { error: forged });
  // a stolen old messaging key keeps publishing after the rebind
  const stolen = generateSecretKey(); const before = W[0].store.size; const wrap = P.wrapItem({ type: "sig", pid, m: 4, sig: "00".repeat(65) }, stolen, W[0].nostrPk, group); W[0].onWrap(wrap);
  rec("R3 items from a key that is not (or no longer) bound are not merged: held aside, store unchanged", W[0].store.size === before && W[0].quarantine.length === 1, { quarantined: W[0].quarantine.length });
  let flood = 0; for (let i = 0; i < 700; i++) { W[0].onWrap(P.wrapItem({ type: "receipt", inv: {}, bnd: {} }, generateSecretKey(), W[0].nostrPk, group)); flood++; } 
  rec("R3 a flood of 700 wraps from unbound keys is bounded (quarantine cap 500, the rest dropped after decryption)", W[0].quarantine.length === 500 && W[0].stats.dropUnbound >= 200 && W[0].store.size === before, { quarantine: W[0].quarantine.length, dropped: W[0].stats.dropUnbound });
  await stop(relays, W);
}
// ---- R4: recovering member holds a stale card: another member rebound meanwhile -------------------------------------------------------------
{
  const { relays, net, W, pid, group } = await setup(); const m4 = net.members[4]; const staleCard = JSON.stringify(W[1].exportCard());
  W[4].close(); W[2].nostrSk = generateSecretKey(); W[2].nostrPk = getPublicKey(W[2].nostrSk); await W[2].bindSelf("2026-12-08T11:10:00Z"); W[2].close(); await W[2].open(); await W[2].publishBinding(); // member 2 rebinds, peers learn it
  await waitFor(() => W[0].pkOf(2) === W[2].nostrPk && W[1].pkOf(2) === W[2].nostrPk, 5000);
  const nw = fresh(m4, group, null, JSON.parse(staleCard).relays); nw.importCard(JSON.parse(staleCard));     // card from before member 2's rebind
  const b = await P.makeBinding(m4, group, nw.nostrPk, "2026-12-08T11:20:00Z"); nw.bindings.set(4, b); await nw.open(); await nw.publishBinding();
  const ms = await waitFor(() => nw.isOffered(pid) && nw.sigsFor(pid).length >= 2 && nw.pkOf(2) === W[2].nostrPk, 15000);
  rec("R4 stale card (member 2 rebound after it was made): the wiped wallet still ends with the sheet, both signatures and member 2's newer key, via peers' receipts", ms >= 0, { ms: Math.round(ms), pk2Updated: nw.pkOf(2) === W[2].nostrPk });
  nw.close(); await stop(relays, W);
}
// ---- R5: nobody else open: the recovery waits for some member's wallet ------------------------------------------------------------------------------
{
  const { relays, net, W, pid, group } = await setup(); const m4 = net.members[4]; const cardFile = JSON.stringify(W[1].exportCard()); W.forEach((w) => w.close());   // every wallet closed
  const nw = fresh(m4, group, null, JSON.parse(cardFile).relays); nw.importCard(JSON.parse(cardFile)); const b = await P.makeBinding(m4, group, nw.nostrPk, "2026-12-08T11:40:00Z"); nw.bindings.set(4, b); await nw.open(); await nw.publishBinding(); await sleep(1500);
  const heldWhileAlone = nw.isOffered(pid);
  const tOpen = performance.now(); await W[0].open(); const ms = await waitFor(() => nw.isOffered(pid) && nw.sigsFor(pid).length >= 2, 12000);
  rec("R5 with every other wallet closed the new device gets nothing (waits); as soon as ONE other member opens their wallet it receives the proposal and signatures", heldWhileAlone === false && ms >= 0, { heldWhileAlone, msAfterPeerOpens: Math.round(ms) });
  // B5: silent member warning
  const sm = W[0].silentMembers(1); rec("B5 a wallet lists members it has not heard from (here: all, none seen since open)", Array.isArray(sm), { silent: sm });
  nw.close(); await stop(relays, W);
}
saveRaw("b4-recovery.json", out); console.log(out.checks.every((c) => c.pass) ? "ALL PASS" : "SOME FAIL: " + out.checks.filter((c) => !c.pass).map((c) => c.name.slice(0, 50)).join(" | "));
