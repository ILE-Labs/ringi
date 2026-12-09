import { generateSecretKey } from "nostr-tools/pure";
import * as P from "./proto.js"; import { WsRelay, WsClient } from "./relay.js"; import { Wallet } from "./wallet.js"; import { waitFor, sleep } from "./util.js";

export async function startRelays(n = 3, optsList = []) { const rs = []; for (let i = 0; i < n; i++) rs.push(await new WsRelay({ name: "relay" + i, ...(optsList[i] || {}) }).start()); return rs; }
export const DATE = "2026-12-08T10:00:00Z";
// N members, threshold M; every wallet knows every binding (as after a card exchange)
export async function makeNet({ N, M, relays, policy = {}, makeClient = (u) => new WsClient(u) }) {
  const members = [...Array(N).keys()].map(P.makeMember); const group = P.makeGroup(members, M);
  const urls = relays.map((r) => r.url);
  const wallets = members.map((m) => new Wallet({ member: m, group, relays: urls, policy, makeClient }));
  for (const w of wallets) await w.bindSelf(DATE);
  for (const w of wallets) for (const o of wallets) if (o !== w) w.acceptBinding(o.bindings.get(o.member.idx), null);
  return { members, group, wallets, urls };
}
export const allHave = (wallets, pid, nSigs) => wallets.every((w) => w.isOffered(pid) && w.sigsFor(pid).length >= nSigs);
export const sumStat = (wallets, f) => wallets.reduce((a, w) => a + f(w), 0);
export function wrapTotals(wallets) { const t = {}; for (const w of wallets) for (const [k, v] of Object.entries(w.stats.wraps)) t[k] = (t[k] || 0) + v; t.total = Object.values(t).reduce((a, b) => a + b, 0); return t; }
export function relayTotals(relays) { return relays.map((r) => ({ name: r.core.name, ...r.core.stats, stored_now: r.core.events.size })); }
