// T5 for the T9 file: the signed, unsent transaction checked the same way (Sigsheet), its spent transaction from chain.
import fs from "node:fs";
import path from "node:path";
import { trpc, writeRaw, nowIso, RAW } from "./lib.mjs";
const f = JSON.parse(fs.readFileSync(path.join(RAW, "T9", "signed-tx.json"), "utf8"));
// CCC JSON omits "type" when it is null; the Sigsheet schema wants the field present (null).
const tx = { ...f.tx, outputs: f.tx.outputs.map((o) => ({ capacity: o.capacity, lock: o.lock, type: o.type ?? null })) };
const context = {};
for (const inp of tx.inputs) {
  const h = inp.previous_output.tx_hash;
  const p = (await trpc("get_transaction", [h])).transaction;
  context[h] = { version: p.version, cell_deps: p.cell_deps, header_deps: p.header_deps, inputs: p.inputs, outputs: p.outputs, outputs_data: p.outputs_data };
}
writeRaw("T5/chain-data-T9.json", { utc: nowIso(), note: "T9's signed file (not sent yet); context from the testnet node", items: [{ label: "T9-signed-file", hash: f.txHash, signedMessage: f.message, tx: { ...tx, hash: f.txHash }, context }] });
console.log("ok", f.txHash);
