// D1, step 1 (read-only, mainnet): find transactions that create USDI cells and spend from the 2024 multisig
// deployment, newest first, and record their USDI outputs. Usage: node d1-usdi-find.mjs
import { mrpc, writeRaw, nowIso } from "./lib.mjs";
const USDI = { code_hash: "0xbfa35a9c38a676682b65ade8f02be164d48632281477e36f8dc2f41f79e56bfc", hash_type: "type", args: "0xd591ebdc69626647e056e13345fd830c8b876bb06aa07ba610479eb77153ea9f" };
const MS2024 = "0xd1a9f877aed3f5e07cb9c52b61ab96d06f250ae6883cc7f0a2423db0976fc821";
const found = [];
let cursor = null, pages = 0, seen = 0;
const txs = new Set();
do {
  const r = await mrpc("get_transactions", [{ script: USDI, script_type: "type", group_by_transaction: true }, "desc", "0x64", cursor]);
  pages++;
  for (const o of r.objects) txs.add(o.tx_hash);
  cursor = r.last_cursor;
  if (!r.objects.length || pages >= 30) break;
} while (true);
console.log("USDI txs found", txs.size, "pages", pages);
for (const h of txs) {
  seen++;
  const t = await mrpc("get_transaction", [h]);
  const tx = t.transaction;
  let ms2024Inputs = 0;
  for (const inp of tx.inputs) {
    const prev = await mrpc("get_transaction", [inp.previous_output.tx_hash]);
    const out = prev.transaction.outputs[Number(inp.previous_output.index)];
    if (out.lock.code_hash === MS2024) ms2024Inputs++;
  }
  if (ms2024Inputs) {
    const usdiOuts = tx.outputs.map((o, j) => ({ j, o, d: tx.outputs_data[j] })).filter(({ o }) => o.type && o.type.code_hash === USDI.code_hash && o.type.args === USDI.args);
    found.push({ txHash: h, block: Number(BigInt(t.tx_status.block_number)), ms2024Inputs, usdiOutputs: usdiOuts.map(({ j, o, d }) => ({ index: j, capacity: o.capacity, lockCodeHash: o.lock.code_hash, lockArgs: o.lock.args, type: o.type, data: d })) });
  }
  if (found.length >= 3) break;
}
writeRaw("D1-usdi-candidates.json", { utc: nowIso(), rpc: "https://mainnet.ckb.dev/rpc", usdiType: USDI, usdiTxsScanned: seen, usdiTxsTotalFromIndexer: txs.size, candidates: found });
for (const f of found) console.log(f.txHash, f.block, "2024 multisig inputs", f.ms2024Inputs, "USDI outputs", f.usdiOutputs.length, f.usdiOutputs.map((u) => u.data).join(","));
