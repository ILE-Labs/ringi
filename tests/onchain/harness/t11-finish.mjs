// T11, after the Neuron session.
//   node t11-finish.mjs check  <label>              for a presigned file Neuron completed with "Sign & Broadcast":
//                                                   finds the transaction on testnet and checks both signatures.
//   node t11-finish.mjs import <label> <file.json>  for the file Neuron signed first and exported ("Sign & Export"):
//                                                   checks Neuron's signature over the lock's message (CCC), adds A's
//                                                   with ckb-cli (P2), sends, waits for commit.
// Criterion (stated before the session): PASS when the transaction commits and one of its two signatures recovers to
// N, the key Neuron holds, over the message CCC computes for the group.
import fs from "node:fs";
import { ccc, client, keyInfo, writeRaw, nowIso, recoverBlake160, assemble, memberOrder, trpc, multisigScriptBytes, EXPLORER } from "./lib.mjs";
import { loadState, saveState, config2of3 } from "./state.mjs";
import { signMembers, sendAndWait, fromRpc } from "./spend.mjs";

const [mode, label, file] = process.argv.slice(2).filter((a) => a !== "--dry");
const DRY = process.argv.includes("--dry"); // checks everything, then test_tx_pool_accept instead of sending
const cl = client();
const state = loadState();
const prepared = JSON.parse(fs.readFileSync(new URL("../raw/T11/prepared.json", import.meta.url), "utf8"));
const p = prepared.proposals[label];
const G = config2of3(["N", "A", "B"]); // T11's own 2-of-3. state.groups.G11 was later reused by G-03 for its 2-of-11 (fixed 2026-12-09).
const N = keyInfo("N").blake160, A = keyInfo("A").blake160;
const scriptLen = multisigScriptBytes(G).length;
const sigsIn = (lockHex) => {
  const b = Buffer.from(lockHex.replace(/^0x/, ""), "hex");
  const out = [];
  for (let o = scriptLen; o + 65 <= b.length; o += 65) out.push("0x" + b.subarray(o, o + 65).toString("hex"));
  return out;
};
const rec = { utc: nowIso(), mode, label, expectedTxHash: p.txHash, message: p.message };

if (mode === "check") {
  const t = await trpc("get_transaction", [p.txHash]);
  rec.status = t?.tx_status?.status ?? "unknown";
  if (rec.status === "committed") {
    const tx = ccc.Transaction.from(fromRpc(t.transaction));
    const lock = tx.getWitnessArgs(0).lock;
    rec.signers = sigsIn(lock).map((s) => recoverBlake160(p.message, s));
    rec.block = Number(BigInt(t.tx_status.block_number));
    rec.explorer = EXPLORER(p.txHash);
    rec.pass = rec.signers.includes(N) && rec.signers.includes(A);
  } else {
    rec.inputLive = (await trpc("get_live_cell", [{ tx_hash: p.input.txHash, index: "0x" + Number(p.input.index).toString(16) }, false])).status;
    rec.pass = false;
  }
} else if (mode === "import") {
  const j = JSON.parse(fs.readFileSync(file, "utf8"));
  const t = j.transaction;
  const w0 = t.witnesses[0];
  let lockHex;
  if (typeof w0 === "string") lockHex = ccc.WitnessArgs.fromBytes(w0).lock;
  else lockHex = w0.lock;
  rec.neuronFile = { status: j.status, type: j.type, neuronHash: t.hash, witness0Kind: typeof w0, signatures: t.signatures };
  const theirs = sigsIn(lockHex);
  rec.neuronSignatures = theirs.map((s) => ({ signature: s, recoversTo: recoverBlake160(p.message, s) }));
  const sigN = theirs.find((s) => recoverBlake160(p.message, s) === N);
  rec.neuronSignatureValid = !!sigN;
  if (sigN) {
    const tx = ccc.Transaction.from(fromRpc(p.cccTx));
    const sigA = signMembers(["A"], p.message, "T11/ckb-cli.jsonl")[0];
    const final = assemble(tx, 0, G, memberOrder(G, p.message, [sigN, sigA.signature]));
    rec.sigA = sigA;
    if (DRY) {
      const { testAccept } = await import("./lib.mjs");
      rec.dryRunTestTxPoolAccept = await testAccept(final);
      rec.pass = null;
    } else {
      rec.send = await sendAndWait(cl, final, { position: 0 });
      rec.pass = rec.send.commit?.status === "committed";
    }
  } else {
    rec.pass = false;
  }
}
writeRaw(`T11/result-${label}-${mode}${DRY ? "-dry" : ""}.json`, rec);
if (DRY) { console.log(JSON.stringify(rec, null, 2).slice(0, 3000)); process.exitCode = 0; }
else {
state.t11 = { ...(state.t11 ?? {}), results: { ...(state.t11?.results ?? {}), [label]: { pass: rec.pass, utc: rec.utc } } };
saveState(state);
console.log(JSON.stringify(rec, null, 2).slice(0, 3000));
}
