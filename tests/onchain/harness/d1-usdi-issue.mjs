// D1, step 3 (read-only, mainnet): the earliest USDI transactions, to find the issuance and any token-info cell.
import { mrpc, writeRaw, nowIso } from "./lib.mjs";
const USDI = { code_hash: "0xbfa35a9c38a676682b65ade8f02be164d48632281477e36f8dc2f41f79e56bfc", hash_type: "type", args: "0xd591ebdc69626647e056e13345fd830c8b876bb06aa07ba610479eb77153ea9f" };
const r = await mrpc("get_transactions", [{ script: USDI, script_type: "type", group_by_transaction: true }, "asc", "0x5", null]);
const out = [];
for (const o of r.objects) {
  const t = await mrpc("get_transaction", [o.tx_hash]);
  const tx = t.transaction;
  const hdr = await mrpc("get_header", [t.tx_status.block_hash]);
  const outs = tx.outputs.map((x, j) => {
    const d = tx.outputs_data[j];
    let ascii = Buffer.from(d.slice(2), "hex").toString("latin1").replace(/[^\x20-\x7e]/g, ".");
    return { index: j, capacityCkb: Number(BigInt(x.capacity)) / 1e8, lock: x.lock, type: x.type, data: d.length > 300 ? d.slice(0, 300) + "..." : d, dataAscii: ascii.slice(0, 120) };
  });
  out.push({ txHash: o.tx_hash, block: Number(BigInt(t.tx_status.block_number)), timeUtc: new Date(Number(BigInt(hdr.timestamp))).toISOString(), cellDeps: tx.cell_deps, inputs: tx.inputs.length, outputs: outs });
  console.log("tx", o.tx_hash, "block", Number(BigInt(t.tx_status.block_number)), new Date(Number(BigInt(hdr.timestamp))).toISOString());
  for (const x of outs) console.log("  out", x.index, x.capacityCkb, "CKB lock", x.lock.code_hash.slice(0, 10), x.lock.args.slice(0, 20), "type", x.type ? x.type.code_hash.slice(0, 10) + " " + x.type.args.slice(0, 20) : "-", "data", x.data.slice(0, 80), JSON.stringify(x.dataAscii.slice(0, 60)));
}
writeRaw("D1-usdi-earliest.json", { utc: nowIso(), rpc: "https://mainnet.ckb.dev/rpc", earliest: out });
