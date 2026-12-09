// T7: the cancel race on the 2024 2-of-3. A = a fully signed payment; B = a conflicting cancel (same input, back to the
// multisig) paying at least sum(A's fee) + min_rbf_rate x size(B) (ckb v0.210 tx-pool/src/pool.rs L101-L115, L662-L675).
// Rounds (stated before the run):
//   r1: send A to node 1, then B to node 1 at once;
//   r2: send A to node 1, wait until node 1 reports A "proposed", then send B to node 1;
//   r3: send A to node 1, then B to node 2 at once.
// Recorded: each send's answer, each status change of A and B on both nodes, which commits, and the timing.
// Usage: node t7.mjs r1|r2|r3
import { ccc, client, keyInfo, writeRaw, nowIso, assemble, memberOrder, rpc, RpcError, sleep, EXPLORER } from "./lib.mjs";
import { loadState, saveState } from "./state.mjs";
import { buildProposal, signMembers, toRpc } from "./spend.mjs";

const NODE1 = "https://testnet.ckb.dev/rpc";
const NODE2 = "https://testnet.ckbapp.dev/rpc";
const round = process.argv[2];
const cl = client();
const state = loadState();
const cell = state.cells[`T7-d2024-20-${round}`];
const config = state.groups[cell.group];

const pool = await rpc(NODE1, "tx_pool_info", []);
const minRbf = BigInt(pool.min_rbf_rate), minFee = BigInt(pool.min_fee_rate);
const A = await buildProposal({ cl, dep: "d2024", config, inputs: [cell.outPoint], outputs: [{ capacity: 100n * 100000000n, lock: keyInfo("F").lock }], changeLock: cell.lock, feeRate: 1000n });
const B = await buildProposal({ cl, dep: "d2024", config, inputs: [cell.outPoint], outputs: [], changeLock: cell.lock, feeRate: 3000n });
const sign = (P, tag) => {
  const s = signMembers(["A", "B"], P.message, `T7/${round}/ckb-cli.jsonl`);
  return { tx: assemble(P.tx, P.position, config, memberOrder(config, P.message, s.map((x) => x.signature))), sigs: s, tag };
};
const sa = sign(A, "A"), sb = sign(B, "B");
const fee = async (t) => (await t.getInputsCapacity(cl)) - t.getOutputsCapacity();
const feeA = await fee(sa.tx), feeB = await fee(sb.tx);
const sizeB = BigInt(sb.tx.toBytes().length + 4), sizeA = BigInt(sa.tx.toBytes().length + 4);
const minReplace = feeA + (minRbf * sizeB) / 1000n;
const plan = { round, utc: nowIso(), node1: NODE1, node2: NODE2, minFeeRate: minFee.toString(), minRbfRate: minRbf.toString(),
  A: { hash: sa.tx.hash(), feeShannons: feeA.toString(), sizeBytes: sizeA.toString(), feeRate: ((feeA * 1000n) / sizeA).toString() },
  B: { hash: sb.tx.hash(), feeShannons: feeB.toString(), sizeBytes: sizeB.toString(), feeRate: ((feeB * 1000n) / sizeB).toString(), minReplaceFee: minReplace.toString(), meetsRbf: feeB >= minReplace } };
console.log(round, "A", plan.A.hash, "fee", plan.A.feeShannons, "| B", plan.B.hash, "fee", plan.B.feeShannons, ">= min replace", plan.B.minReplaceFee, plan.B.meetsRbf);
if (!plan.B.meetsRbf) throw new Error("B does not meet the RBF fee");

async function send(url, t) {
  const j = (await import("@ckb-ccc/core/advanced")).JsonRpcTransformers.transactionFrom(t);
  const t0 = Date.now();
  try {
    const h = await rpc(url, "send_transaction", [j, "passthrough"], { retries: 0 });
    return { ok: true, hash: h, utc: new Date(t0).toISOString(), ms: t0, rttMs: Date.now() - t0 };
  } catch (e) {
    if (e instanceof RpcError) return { ok: false, error: e.rpcError, utc: new Date(t0).toISOString(), ms: t0, rttMs: Date.now() - t0 };
    throw e;
  }
}
async function status(url, h) {
  try {
    const r = await rpc(url, "get_transaction", [h], { retries: 1 });
    return { s: r?.tx_status?.status ?? "null", reason: r?.tx_status?.reason ?? null, block: r?.tx_status?.block_number ? Number(BigInt(r.tx_status.block_number)) : null };
  } catch (e) {
    return { s: "error", reason: String(e.message).slice(0, 200), block: null };
  }
}

const t0 = Date.now();
const timeline = [];
const last = {};
async function poll() {
  for (const [node, url] of [["node1", NODE1], ["node2", NODE2]]) {
    for (const [tag, h] of [["A", plan.A.hash], ["B", plan.B.hash]]) {
      const st = await status(url, h);
      const key = `${node}.${tag}`;
      const sig = `${st.s}|${st.reason}|${st.block}`;
      if (last[key] !== sig) {
        timeline.push({ msSinceA: Date.now() - t0, utc: nowIso(), node, tx: tag, status: st.s, reason: st.reason, block: st.block });
        last[key] = sig;
      }
    }
  }
}

const sends = {};
sends.A = await send(NODE1, sa.tx);
if (round === "r1") {
  sends.B = await send(NODE1, sb.tx);
} else if (round === "r3") {
  sends.B = await send(NODE2, sb.tx);
} else if (round === "r2") {
  for (;;) {
    const st = await status(NODE1, plan.A.hash);
    if (st.s === "proposed" || st.s === "committed") {
      timeline.push({ msSinceA: Date.now() - t0, utc: nowIso(), node: "node1", tx: "A", status: st.s, reason: st.reason, block: st.block, note: "B sent now" });
      break;
    }
    if (Date.now() - t0 > 300000) break;
    await sleep(200);
  }
  sends.B = await send(NODE1, sb.tx);
} else if (round === "r4" || round === "r5") {
  // Watch node 1's blocks until A's proposal short id (first 10 bytes of its hash) is in a block's proposals; then
  // r4 sends B at once, r5 waits for one more block (A can be committed from the second block after its proposal).
  const shortId = plan.A.hash.slice(0, 22);
  let tipSeen = Number(BigInt(await rpc(NODE1, "get_tip_block_number", [])));
  let proposedAt = null;
  const extra = round === "r5" ? 1 : 0;
  for (;;) {
    const tip = Number(BigInt(await rpc(NODE1, "get_tip_block_number", [])));
    for (let n = tipSeen + 1; n <= tip; n++) {
      const b = await rpc(NODE1, "get_block_by_number", ["0x" + n.toString(16)]);
      const inProposals = b.proposals.includes(shortId) || b.uncles.some((u) => u.proposals.includes(shortId));
      const committedHere = b.transactions.some((t) => t.hash === plan.A.hash);
      timeline.push({ msSinceA: Date.now() - t0, utc: nowIso(), node: "node1", block: n, blockTimestampUtc: new Date(Number(BigInt(b.header.timestamp))).toISOString(), aProposedInBlock: inProposals, aCommittedInBlock: committedHere });
      if (inProposals && proposedAt == null) proposedAt = n;
      if (committedHere) proposedAt = proposedAt ?? -1;
    }
    tipSeen = tip;
    if (proposedAt != null && tip >= proposedAt + extra) break;
    if (Date.now() - t0 > 300000) break;
    await sleep(250);
  }
  timeline.push({ msSinceA: Date.now() - t0, utc: nowIso(), node: "node1", note: `B sent now (A proposed in block ${proposedAt}, tip ${tipSeen})` });
  sends.B = await send(NODE1, sb.tx);
}
console.log("send A", JSON.stringify(sends.A), "\nsend B", JSON.stringify(sends.B));
let winner = null;
for (;;) {
  await poll();
  const a = last["node1.A"] ?? "", b = last["node1.B"] ?? "";
  if (a.startsWith("committed")) winner = "A";
  if (b.startsWith("committed")) winner = "B";
  if (winner) {
    await sleep(2000);
    await poll();
    break;
  }
  if (Date.now() - t0 > 600000) break;
  await sleep(500);
}
const win = winner ? plan[winner] : null;
let commit = null;
if (winner) {
  const r = await rpc(NODE1, "get_transaction", [win.hash]);
  const hdr = await rpc(NODE1, "get_header", [r.tx_status.block_hash]);
  commit = { tx: winner, hash: win.hash, explorer: EXPLORER(win.hash), block: Number(BigInt(r.tx_status.block_number)), blockTimestampUtc: new Date(Number(BigInt(hdr.timestamp))).toISOString(), msFromSendAToBlockTimestamp: Number(BigInt(hdr.timestamp)) - sends.A.ms };
}
const out = { ...plan, sends, timeline, winner, commit, txA: toRpc(sa.tx), txB: toRpc(sb.tx), sigsA: sa.sigs, sigsB: sb.sigs };
writeRaw(`T7/${round}/result.json`, out);
state.t7 = state.t7 ?? {};
state.t7[round] = { winner, commit, sendA: sends.A, sendB: sends.B };
if (winner) state.cells[`T7-${round}-after`] = { ...cell, label: `T7-${round}-after`, outPoint: { txHash: win.hash, index: winner === "A" ? 1 : 0 }, fundedBy: win.hash };
saveState(state);
console.log("winner", winner, JSON.stringify(commit));
for (const e of timeline) console.log(" ", e.msSinceA, "ms", e.node, e.tx, e.status, e.block ?? "", e.reason ? e.reason.slice(0, 140) : "", e.note ?? "");
