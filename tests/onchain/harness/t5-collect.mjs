// T5, step 1: collect, from the testnet node (not from the harness's own files), each committed multisig transaction
// and the transactions its inputs spend. Also records the message the harness had ckb-cli sign (from CCC), for the
// comparison. Writes raw/T5/chain-data.json and raw/T5/cases-rust.json.
import fs from "node:fs";
import path from "node:path";
import { trpc, writeRaw, nowIso, RAW } from "./lib.mjs";
import { loadState } from "./state.mjs";

const state = loadState();
const KIND = {
  "0x5c5069eb0857efc65e1bca0c07df34c31663b3622fd3876c876320fc9634e2a8": "multisig-genesis",
  "0x765b3ed6ae264b335d07e73ac332bf2c0f38f8d3340ed521cb447b4c42dd5f09": "multisig-2024",
  "0x36c971b8d41fbd94aabca77dc75e826729ac98447b46f91e00796155dddb0d29": "multisig-v2",
};
const read = (p) => JSON.parse(fs.readFileSync(path.join(RAW, p), "utf8"));
const list = [];
for (const l of ["T3-genesis-20", "T3-genesis-28", "T3-d2024-20", "T3-d2024-28", "T3-v2-20", "T3-v2-28"]) {
  list.push({ label: l, hash: state.results[l].send.hash, signedMessage: read(`T3/${l}/result.json`).message, test: "T3" });
}
for (const d of ["d2024", "genesis", "v2"]) list.push({ label: `T4-${d}-canonical`, hash: state.t4[d].canonical.hash, signedMessage: read(`T4/${d}/result-run2.json`).facts.message, test: "T4" });
list.push({ label: "T6-cancel", hash: state.t6.cancel.hash, signedMessage: read("T6/result.json").cancel.message, test: "T6" });
for (const r of ["r1", "r2", "r3"]) {
  const t = read(`T7/${r}/result.json`);
  if (t.winner) list.push({ label: `T7-${r}-winner-${t.winner}`, hash: t.commit.hash, signedMessage: null, test: "T7" });
}
list.push({ label: "T8-P2", hash: state.t8.P2.hash, signedMessage: null, test: "T8" });
list.push({ label: "T10-sweep", hash: state.t10.sweep.hash, signedMessage: read("T10/result.json").message, test: "T10" });

const data = [];
for (const it of list) {
  const t = await trpc("get_transaction", [it.hash]);
  if (t.tx_status.status !== "committed") throw new Error(`${it.label} not committed`);
  const tx = t.transaction;
  const context = {};
  for (const inp of tx.inputs) {
    const h = inp.previous_output.tx_hash;
    if (!context[h]) {
      const p = (await trpc("get_transaction", [h])).transaction;
      context[h] = { version: p.version, cell_deps: p.cell_deps, header_deps: p.header_deps, inputs: p.inputs, outputs: p.outputs, outputs_data: p.outputs_data };
    }
  }
  data.push({ ...it, blockNumber: Number(BigInt(t.tx_status.block_number)), tx, context });
  console.log(it.label, it.hash, "block", Number(BigInt(t.tx_status.block_number)));
}
writeRaw("T5/chain-data.json", { utc: nowIso(), rpc: "https://testnet.ckb.dev/rpc", items: data });

// The Rust cases: each multisig group's inputs, lock, kind and config (read from the committed witness lock), and the
// transaction with the group's first witness turned back into its template (an empty witness here: no input_type or
// output_type was used).
const cases = data.map((it) => {
  const { hash: _h, ...tx } = structuredClone(it.tx); // the RPC type has no "hash" field
  const locks = tx.inputs.map((inp) => it.context[inp.previous_output.tx_hash].outputs[Number(inp.previous_output.index)].lock);
  const groups = [];
  const seen = new Map();
  locks.forEach((l, i) => {
    const k = JSON.stringify(l);
    if (!seen.has(k)) { seen.set(k, groups.length); groups.push({ lock: l, inputs: [] }); }
    groups[seen.get(k)].inputs.push(i);
  });
  for (const g of groups) {
    g.kind = KIND[g.lock.code_hash];
    const w = Buffer.from(tx.witnesses[g.inputs[0]].slice(2), "hex");
    const lockLen = w.readUInt32LE(16);
    const lock = w.subarray(20, 20 + lockLen);
    const n = lock[3];
    g.config = { public_key_hashes: [...Array(n).keys()].map((k) => "0x" + lock.subarray(4 + 20 * k, 24 + 20 * k).toString("hex")), require_first_n: lock[1], threshold: lock[2] };
    tx.witnesses[g.inputs[0]] = "0x";
  }
  return { label: it.label, tx, groups };
});
writeRaw("T5/cases-rust.json", cases);
console.log("cases", cases.length);
