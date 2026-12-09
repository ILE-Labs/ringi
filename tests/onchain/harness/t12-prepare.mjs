// T12, preparation: one proposal per deployment for the 2-of-3 of U (the key imported into UTXO Global's extension),
// A and B. A (the proposer) signs first with ckb-cli (P2). The page asks the extension to sign as U.
// Writes harness/t12-page/proposals.json and raw/T12/prepared.json.
import fs from "node:fs";
import path from "node:path";
import { client, keyInfo, writeRaw, nowIso, HERE, multisigScriptBytes, hex } from "./lib.mjs";
import { loadState, saveState } from "./state.mjs";
import { buildProposal, signMembers, toRpc } from "./spend.mjs";

const cl = client();
const state = loadState();
const G = state.groups.G12;
const out = { utc: nowIso(), network: "testnet", rpc: "https://testnet.ckb.dev/", group: { names: G.names, members: G.members, threshold: G.threshold, requireFirstN: 0, script: hex(multisigScriptBytes(G)) }, expectedMemberU: { blake160: keyInfo("U").blake160, address: keyInfo("U").address }, proposals: {} };
for (const dep of ["d2024", "genesis", "v2"]) {
  const cell = state.cells[`T12-${dep}`];
  const P = await buildProposal({ cl, dep, config: G, inputs: [cell.outPoint], outputs: [{ capacity: 100n * 100000000n, lock: keyInfo("F").lock }], changeLock: cell.lock });
  const sigA = signMembers(["A"], P.message, "T12/ckb-cli.jsonl")[0];
  out.proposals[dep] = {
    deployment: dep, label: `T12-${dep}`, address: cell.address, input: { outPoint: cell.outPoint, capacity: cell.capacity, lock: cell.lock },
    txHash: P.tx.hash(), message: P.message, position: P.position, tx: toRpc(P.tx), sigA: { signature: sigA.signature, command: sigA.command, recoversTo: sigA.recoversTo },
  };
  console.log(dep, P.tx.hash(), P.message);
}
fs.writeFileSync(path.join(HERE, "t12-page", "proposals.json"), JSON.stringify(out, null, 2) + "\n");
writeRaw("T12/prepared.json", out);
state.t12 = { prepared: out.utc, proposals: Object.fromEntries(Object.entries(out.proposals).map(([k, v]) => [k, { txHash: v.txHash, message: v.message }])) };
saveState(state);
