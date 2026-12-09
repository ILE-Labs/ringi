// T6: cancelling. Criteria (stated before the run):
//   1. proposal P spends cells a and b of the 2024 2-of-3 and holds M-1 = 1 signature (A); it is not broadcast;
//   2. cancel C spends cell a only, back to the same multisig, with M = 2 signatures (A, B), and commits;
//   3. P, then completed with B's signature (the M-th) and sent, is rejected by the node; the exact error is recorded.
// PASS when 2 commits and 3 is rejected.
import { client, keyInfo, writeRaw, nowIso, assemble, memberOrder, testAccept, sendTx, trpc } from "./lib.mjs";
import { loadState, saveState } from "./state.mjs";
import { buildProposal, signMembers, sendAndWait, toRpc } from "./spend.mjs";

const cl = client();
const state = loadState();
const a = state.cells["T6-d2024-20-a"], b = state.cells["T6-d2024-20-b"];
const config = state.groups[a.group];
const ZERO65 = "0x" + "00".repeat(65);
const rec = { utcStart: nowIso() };

// 1. The proposal: both cells, 300 CKB to F, change back. A signs (the proposer signs first); held, not sent.
const P = await buildProposal({ cl, dep: "d2024", config, inputs: [a.outPoint, b.outPoint], outputs: [{ capacity: 300n * 100000000n, lock: keyInfo("F").lock }], changeLock: a.lock });
const pSigA = signMembers(["A"], P.message, "T6/ckb-cli.jsonl")[0];
const partial = assemble(P.tx, P.position, config, [pSigA.signature, ZERO65]);
rec.proposal = { utc: nowIso(), txHash: partial.hash(), message: P.message, inputs: [a.outPoint, b.outPoint], signatures: [pSigA], partialTx: toRpc(partial), heldNotSent: true };
console.log("1. proposal", partial.hash(), "message", P.message, "signed by A only; not sent");

// 2. The cancel: cell a only, back to the same multisig. A and B sign. Sent; must commit.
const C = await buildProposal({ cl, dep: "d2024", config, inputs: [a.outPoint], outputs: [], changeLock: a.lock });
const cSigs = signMembers(["A", "B"], C.message, "T6/ckb-cli.jsonl");
const cFinal = assemble(C.tx, C.position, config, memberOrder(config, C.message, cSigs.map((s) => s.signature)));
rec.cancel = { message: C.message, signatures: cSigs, ...(await sendAndWait(cl, cFinal, { position: C.position })) };
console.log("2. cancel", rec.cancel.send.hash, rec.cancel.commit?.status, "block", rec.cancel.commit?.blockNumber);

// 3. The late M-th signature: B signs P's message now, P is completed and sent. Must be rejected.
const pSigB = signMembers(["B"], P.message, "T6/ckb-cli.jsonl")[0];
const pFinal = assemble(P.tx, P.position, config, memberOrder(config, P.message, [pSigA.signature, pSigB.signature]));
const cnt = await P.signer.getSignaturesCount(pFinal);
const pre = await testAccept(pFinal);
const sent = await sendTx(pFinal);
const live = {
  a: (await trpc("get_live_cell", [{ tx_hash: a.outPoint.txHash, index: "0x" + a.outPoint.index.toString(16) }, false])).status,
  b: (await trpc("get_live_cell", [{ tx_hash: b.outPoint.txHash, index: "0x" + b.outPoint.index.toString(16) }, false])).status,
};
rec.lateCompletion = { utc: sent.sentUtc, txHash: pFinal.hash(), signatures: [pSigA, pSigB], cccSignaturesCount: cnt, testTxPoolAccept: pre, sendOk: sent.ok, sendHash: sent.hash ?? null, sendError: sent.error ?? null, liveCellStatusAfter: live, finalTx: toRpc(pFinal) };
console.log("3. completed proposal sent:", sent.ok ? `ACCEPTED ${sent.hash} (FAIL)` : `rejected: ${JSON.stringify(sent.error)}`);
console.log("   live status: a", live.a, "b", live.b, "; CCC counts", cnt, "signatures on the completed proposal");
rec.pass = rec.cancel.commit?.status === "committed" && sent.ok === false;
writeRaw("T6/result.json", rec);
state.t6 = { pass: rec.pass, cancel: rec.cancel.send, explorer: rec.cancel.explorer, commit: rec.cancel.commit, lateError: sent.error ?? null, proposalHash: partial.hash() };
if (rec.cancel.send.ok) state.cells["T6-cancel-change"] = { ...a, label: "T6-cancel-change", outPoint: { txHash: rec.cancel.send.hash, index: 0 }, fundedBy: rec.cancel.send.hash };
saveState(state);
console.log("PASS", rec.pass);
