// G-06: the committed token spend and its spent transactions, from the node, for Sigsheet's own decoder.
import { trpc, writeRaw, nowIso } from "./lib.mjs";
import { loadState } from "./state.mjs";
const h = loadState().g06.send.hash;
const t = await trpc("get_transaction", [h]);
const context = {};
for (const inp of t.transaction.inputs) {
  const p = (await trpc("get_transaction", [inp.previous_output.tx_hash])).transaction;
  context[inp.previous_output.tx_hash] = { version: p.version, cell_deps: p.cell_deps, header_deps: p.header_deps, inputs: p.inputs, outputs: p.outputs, outputs_data: p.outputs_data };
}
writeRaw("G06/chain-data.json", { utc: nowIso(), items: [{ label: "G06-token-spend", hash: h, tx: t.transaction, context }] });
console.log("ok", h);
