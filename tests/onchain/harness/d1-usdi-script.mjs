// D1, step 2 (read-only, mainnet): read the payout transaction, its cell deps, and the USDI type script's code cell.
import { mrpc, ccc, ckbHash, hex, unhex, writeRaw, nowIso } from "./lib.mjs";
const TX = process.argv[2];
const USDI_CODE = "0xbfa35a9c38a676682b65ade8f02be164d48632281477e36f8dc2f41f79e56bfc";
const t = await mrpc("get_transaction", [TX]);
const tx = t.transaction;
const hdr = await mrpc("get_header", [t.tx_status.block_hash]);
const deps = [];
async function cellAt(op) {
  const p = await mrpc("get_transaction", [op.tx_hash]);
  const o = p.transaction.outputs[Number(op.index)];
  const d = p.transaction.outputs_data[Number(op.index)];
  return { out: o, data: d };
}
for (const cd of tx.cell_deps) {
  const c = await cellAt(cd.out_point);
  const entry = { cellDep: cd, dataBytes: (c.data.length - 2) / 2, dataHash: hex(ckbHash(unhex(c.data))), type: c.out.type, typeHash: c.out.type ? ccc.Script.from({ codeHash: c.out.type.code_hash, hashType: c.out.type.hash_type, args: c.out.type.args }).hash() : null };
  if (cd.dep_type === "dep_group") {
    const b = unhex(c.data); const n = new DataView(b.buffer).getUint32(0, true); entry.members = [];
    for (let i = 0; i < n; i++) { const o = 4 + 36 * i; const op = { tx_hash: hex(b.slice(o, o + 32)), index: "0x" + new DataView(b.buffer, o + 32).getUint32(0, true).toString(16) };
      const m = await cellAt(op); entry.members.push({ outPoint: op, dataBytes: (m.data.length - 2) / 2, dataHash: hex(ckbHash(unhex(m.data))), typeHash: m.out.type ? ccc.Script.from({ codeHash: m.out.type.code_hash, hashType: m.out.type.hash_type, args: m.out.type.args }).hash() : null, isUsdiCode: (m.out.type && ccc.Script.from({ codeHash: m.out.type.code_hash, hashType: m.out.type.hash_type, args: m.out.type.args }).hash() === USDI_CODE) }); if (entry.members.at(-1).isUsdiCode) entry.usdiCodeData = m.data; }
  }
  entry.isUsdiCode = entry.typeHash === USDI_CODE;
  if (entry.isUsdiCode) entry.usdiCodeData = c.data;
  deps.push(entry);
}
const outs = tx.outputs.map((o, j) => ({ index: j, capacity: o.capacity, capacityCkb: Number(BigInt(o.capacity)) / 1e8, lock: o.lock, type: o.type, data: tx.outputs_data[j], udtAmountU128LE: o.type ? BigInt("0x" + Buffer.from(tx.outputs_data[j].slice(2, 34), "hex").reverse().toString("hex")).toString() : null }));
let code = null;
for (const d of deps) { if (d.usdiCodeData) code = d.usdiCodeData; for (const m of d.members ?? []) if (m.isUsdiCode) code = d.usdiCodeData; }
let strings = [];
if (code) { const b = Buffer.from(code.slice(2), "hex"); let cur = ""; for (const x of b) { if (x >= 32 && x < 127) cur += String.fromCharCode(x); else { if (cur.length >= 5) strings.push(cur); cur = ""; } } }
const interesting = strings.filter((s) => /decimal|symbol|name|ssri|udt|usd|pause|owner|info/i.test(s));
for (const d of deps) { delete d.usdiCodeData; }
writeRaw(`D1-usdi-tx-${TX.slice(0, 10)}.json`, { utc: nowIso(), txHash: TX, block: Number(BigInt(t.tx_status.block_number)), blockTimeUtc: new Date(Number(BigInt(hdr.timestamp))).toISOString(), cellDeps: deps, outputs: outs, usdiCodeBytes: code ? (code.length - 2) / 2 : null, usdiCodeStrings: interesting.slice(0, 200) });
console.log("block", Number(BigInt(t.tx_status.block_number)), new Date(Number(BigInt(hdr.timestamp))).toISOString());
for (const d of deps) console.log("dep", d.cellDep.out_point.tx_hash + ":" + d.cellDep.out_point.index, d.cellDep.dep_type, d.dataBytes, "B typeHash", d.typeHash, d.isUsdiCode ? "<= USDI CODE" : "", (d.members ?? []).map((m) => m.isUsdiCode ? "member USDI CODE " + m.outPoint.tx_hash + ":" + m.outPoint.index : "").join(""));
for (const o of outs) console.log("out", o.index, o.capacityCkb, "CKB", o.lock.code_hash.slice(0, 10), o.lock.args.slice(0, 12), o.type ? "TYPE " + o.type.code_hash.slice(0, 10) + " amount " + o.udtAmountU128LE : "");
console.log("code bytes", code ? (code.length - 2) / 2 : null);
console.log(interesting.slice(0, 80).join("\n"));
