// T8: stale detection on the v2 2-of-3. Two fully signed proposals P1 and P2 spend one input; P2 is sent and commits.
// Then each way a wallet could learn that P1 is dead is timed and its RPC calls counted (stated before the run):
//   m1. get_live_cell(input)                          -> expect not "live";
//   m2. test_tx_pool_accept(P1)                        -> expect a resolve error naming the input;
//   m3. find the spending transaction through the node's indexer (get_transactions on the multisig lock, then the
//       candidate transactions' inputs)                -> expect P2's hash;
//   m4. get_transaction(prev tx) + get_live_cell        -> "the cell existed and is no longer live" (tells spent from never-existed).
// PASS when every method reports P1 dead and m3 names P2.
import { client, keyInfo, writeRaw, nowIso, assemble, memberOrder, trpc, rpcCount, RPC_TESTNET } from "./lib.mjs";
import { loadState, saveState } from "./state.mjs";
import { buildProposal, signMembers, sendAndWait, toRpc } from "./spend.mjs";

const cl = client();
const state = loadState();
const cell = state.cells["T8-v2-20"];
const config = state.groups[cell.group];
const signAll = (P) => {
  const s = signMembers(["A", "B"], P.message, "T8/ckb-cli.jsonl");
  return assemble(P.tx, P.position, config, memberOrder(config, P.message, s.map((x) => x.signature)));
};
const P1 = await buildProposal({ cl, dep: "v2", config, inputs: [cell.outPoint], outputs: [{ capacity: 100n * 100000000n, lock: keyInfo("F").lock }], changeLock: cell.lock });
const P2 = await buildProposal({ cl, dep: "v2", config, inputs: [cell.outPoint], outputs: [{ capacity: 61n * 100000000n, lock: keyInfo("D").lock }], changeLock: cell.lock });
const p1 = signAll(P1), p2 = signAll(P2);
const rec = { utcStart: nowIso(), input: cell.outPoint, P1: { hash: p1.hash(), tx: toRpc(p1) }, P2: { hash: p2.hash() } };
rec.P2.sent = await sendAndWait(cl, p2, { position: P2.position });
console.log("P2", rec.P2.sent.send.hash, rec.P2.sent.commit?.status, "block", rec.P2.sent.commit?.blockNumber);

const op = { tx_hash: cell.outPoint.txHash, index: "0x" + cell.outPoint.index.toString(16) };
async function measure(name, fn) {
  const c0 = rpcCount(), t0 = performance.now();
  const result = await fn();
  return { method: name, rpcCalls: rpcCount() - c0, ms: Math.round(performance.now() - t0), result };
}
const methods = [];
methods.push(await measure("m1. get_live_cell(input)", async () => (await trpc("get_live_cell", [op, false])).status));
methods.push(await measure("m2. test_tx_pool_accept(P1)", async () => {
  try {
    return { accepted: await trpc("test_tx_pool_accept", [toRpc(p1), "passthrough"], { retries: 0 }) };
  } catch (e) {
    return { error: e.rpcError ?? String(e) };
  }
}));
methods.push(await measure("m3. indexer: get_transactions(lock) then inputs of each candidate", async () => {
  const script = { code_hash: cell.lock.codeHash, hash_type: cell.lock.hashType, args: cell.lock.args };
  const r = await trpc("get_transactions", [{ script, script_type: "lock" }, "desc", "0x64", null]);
  const inputsSeen = r.objects.filter((o) => o.io_type === "input");
  for (const o of inputsSeen) {
    const t = await trpc("get_transaction", [o.tx_hash]);
    const inp = t.transaction.inputs[Number(o.io_index)];
    if (inp.previous_output.tx_hash === op.tx_hash && inp.previous_output.index === op.index) return { spentBy: o.tx_hash, blockNumber: Number(BigInt(o.block_number)), candidatesChecked: inputsSeen.indexOf(o) + 1, indexerEntries: r.objects.length };
  }
  return { spentBy: null, indexerEntries: r.objects.length };
}));
methods.push(await measure("m4. get_transaction(prev tx) + get_live_cell", async () => {
  const prev = await trpc("get_transaction", [op.tx_hash]);
  const live = await trpc("get_live_cell", [op, false]);
  const existed = prev?.tx_status?.status === "committed" && prev.transaction.outputs.length > Number(op.index);
  return { prevStatus: prev?.tx_status?.status, existed, liveStatus: live.status, verdict: existed && live.status !== "live" ? "spent" : "not proven spent" };
}));
// The node that answered and its version, for the record.
const ver = (await trpc("local_node_info", [])).version;
rec.methods = methods;
rec.node = { url: RPC_TESTNET, version: ver };
rec.pass = methods[0].result !== "live" && !!methods[1].result.error && methods[2].result.spentBy === p2.hash() && methods[3].result.verdict === "spent";
writeRaw("T8/result.json", rec);
state.t8 = { pass: rec.pass, P2: rec.P2.sent.send, explorer: rec.P2.sent.explorer, methods: methods.map((m) => ({ method: m.method, rpcCalls: m.rpcCalls, ms: m.ms })) };
saveState(state);
for (const m of methods) console.log(m.method, "| calls", m.rpcCalls, "| ms", m.ms, "|", JSON.stringify(m.result).slice(0, 300));
console.log("PASS", rec.pass);
