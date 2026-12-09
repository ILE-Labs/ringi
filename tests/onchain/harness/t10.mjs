// T10: a lost member key, then a sweep. Old group: 2024 2-of-3 of A, B, L. L's key file is deleted ("lost").
// A and B sweep every live cell of the old group to a new 2024 2-of-3 of A, B, D. Criterion (stated before the run):
// PASS when L's key file is gone before signing, the sweep commits, the old lock holds 0 CKB after it, and the new
// lock holds the swept capacity minus the fee.
import fs from "node:fs";
import { client, keyFile, keyExists, writeRaw, nowIso, assemble, memberOrder, multisigLock, cellsOf, balanceOf, addressOf, ckbStr } from "./lib.mjs";
import { loadState, saveState } from "./state.mjs";
import { buildProposal, signMembers, sendAndWait, toRpc } from "./spend.mjs";

const cl = client();
const state = loadState();
const oldCfg = state.groups.G10old, newCfg = state.groups.G10new;
const oldLock = multisigLock("d2024", oldCfg), newLock = multisigLock("d2024", newCfg);
const rec = { utcStart: nowIso(), oldGroup: { members: oldCfg.names, address: addressOf(oldLock), lockArgs: oldLock.args }, newGroup: { members: newCfg.names, address: addressOf(newLock), lockArgs: newLock.args } };

// The loss: L's key file is deleted.
if (keyExists("L")) {
  fs.rmSync(keyFile("L"));
  rec.keyLDeletedUtc = nowIso();
}
rec.keyLExistsAfterDeletion = keyExists("L");
console.log("L's key file exists:", rec.keyLExistsAfterDeletion);

const cells = await cellsOf(oldLock);
const total = cells.reduce((s, c) => s + BigInt(c.output.capacity), 0n);
rec.oldCellsBefore = cells.map((c) => ({ outPoint: c.out_point, capacity: c.output.capacity }));
rec.oldBalanceBefore = total.toString();
console.log("old group", rec.oldGroup.address, cells.length, "cells,", ckbStr(total), "CKB");
const P = await buildProposal({
  cl, dep: "d2024", config: oldCfg, inputs: cells.map((c) => ({ txHash: c.out_point.tx_hash, index: Number(c.out_point.index) })),
  outputs: [{ capacity: total, lock: newLock }], changeLock: null,
});
const sigs = signMembers(["A", "B"], P.message, "T10/ckb-cli.jsonl");
const final = assemble(P.tx, P.position, oldCfg, memberOrder(oldCfg, P.message, sigs.map((s) => s.signature)));
rec.message = P.message;
rec.signatures = sigs;
rec.sweep = await sendAndWait(cl, final, { position: P.position });
rec.finalTx = toRpc(final);
rec.oldBalanceAfter = (await balanceOf(oldLock)).toString();
rec.newBalanceAfter = (await balanceOf(newLock)).toString();
rec.pass = !rec.keyLExistsAfterDeletion && rec.sweep.commit?.status === "committed" && rec.oldBalanceAfter === "0" && BigInt(rec.newBalanceAfter) === total - BigInt(rec.sweep.feeShannons);
writeRaw("T10/result.json", rec);
state.t10 = { pass: rec.pass, sweep: rec.sweep.send, explorer: rec.sweep.explorer, commit: rec.sweep.commit, oldBalanceAfter: rec.oldBalanceAfter, newBalanceAfter: rec.newBalanceAfter };
saveState(state);
console.log("sweep", rec.sweep.send.hash, rec.sweep.commit?.status, "block", rec.sweep.commit?.blockNumber, "fee", rec.sweep.feeShannons, "| old", rec.oldBalanceAfter, "new", ckbStr(rec.newBalanceAfter), "| PASS", rec.pass);
