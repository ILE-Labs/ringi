// G-04: members approve with 0 CKB. A T3-style 2024 2-of-3 spend whose members Z1, Z2, Z3 were never funded: their
// own single-key addresses hold 0 CKB before and after. Z1 and Z2 sign with ckb-cli P2; the multisig pays the fee.
// Criterion (stated before the run): the spend commits, and the indexer reports 0 CKB and no cells for each member's
// address before signing and after the commit.
import { client, keyInfo, writeRaw, nowIso, assemble, memberOrder, balanceOf, cellsOf } from "./lib.mjs";
import { loadState, saveState } from "./state.mjs";
import { buildProposal, signMembers, sendAndWait, toRpc } from "./spend.mjs";

const cl = client();
const state = loadState();
const cell = state.cells["G04-d2024"];
const config = state.groups.GZ;
const members = async () => Promise.all(["Z1", "Z2", "Z3"].map(async (n) => { const k = keyInfo(n); return { member: n, address: k.address, capacityShannons: (await balanceOf(k.lock)).toString(), liveCells: (await cellsOf(k.lock)).length }; }));
const rec = { utcStart: nowIso(), group: { names: config.names, address: cell.address }, membersBefore: await members() };
const P = await buildProposal({ cl, dep: "d2024", config, inputs: [cell.outPoint], outputs: [{ capacity: 100n * 100000000n, lock: keyInfo("F").lock }], changeLock: cell.lock });
const sigs = signMembers(["Z1", "Z2"], P.message, "G04/ckb-cli.jsonl");
const final = assemble(P.tx, P.position, config, memberOrder(config, P.message, sigs.map((s) => s.signature)));
rec.message = P.message;
rec.signatures = sigs;
rec.cccSignaturesCount = await P.signer.getSignaturesCount(final);
rec.send = await sendAndWait(cl, final, { position: P.position });
rec.membersAfter = await members();
rec.finalTx = toRpc(final);
rec.pass = rec.send.commit?.status === "committed" && [...rec.membersBefore, ...rec.membersAfter].every((m) => m.capacityShannons === "0" && m.liveCells === 0);
writeRaw("G04/result.json", rec);
state.g04 = { pass: rec.pass, send: rec.send.send, explorer: rec.send.explorer, commit: rec.send.commit };
saveState(state);
console.log("before", JSON.stringify(rec.membersBefore.map((m) => [m.member, m.capacityShannons, m.liveCells])));
console.log("spend", rec.send.send.hash, rec.send.commit?.status, "block", rec.send.commit?.blockNumber, "fee", rec.send.feeShannons, "size", rec.send.sizeBytes);
console.log("after", JSON.stringify(rec.membersAfter.map((m) => [m.member, m.capacityShannons, m.liveCells])));
console.log("PASS", rec.pass);
