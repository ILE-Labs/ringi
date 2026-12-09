// T9, part 1: sign a 2024 2-of-3 proposal fully now (ckb-cli P2), keep the signed file, and do NOT send it.
// test_tx_pool_accept only checks the transaction against the node; it neither adds it to the pool nor relays it.
// Criterion: part 2 (t9-broadcast.mjs) sends the same bytes 72 hours or more after the signing time and it commits.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { client, keyInfo, writeRaw, nowIso, assemble, memberOrder, testAccept, SCRATCH, txSizeBytes } from "./lib.mjs";
import { loadState, saveState } from "./state.mjs";
import { buildProposal, signMembers, toRpc, witnessInfo } from "./spend.mjs";

const cl = client();
const state = loadState();
const cell = state.cells["T9-d2024-20"];
if (state.t9?.signedUtc) throw new Error(`T9 already signed at ${state.t9.signedUtc}`);
const config = state.groups[cell.group];
const p = await buildProposal({
  cl, dep: cell.deployment, config, inputs: [cell.outPoint],
  outputs: [{ capacity: 100n * 100000000n, lock: keyInfo("F").lock }], changeLock: cell.lock,
});
const sigs = signMembers(["A", "B"], p.message, "T9/ckb-cli.jsonl");
const final = assemble(p.tx, p.position, config, memberOrder(config, p.message, sigs.map((s) => s.signature)));
const signedUtc = nowIso();
const count = await p.signer.getSignaturesCount(final);
const check = await testAccept(final);
const signedFile = { kind: "ringi-harness-signed-tx", note: "T9 long hold: fully signed, not sent until 72 h after signedUtc", signedUtc, label: cell.label, deployment: cell.deployment, input: cell.outPoint, message: p.message, txHash: final.hash(), tx: toRpc(final) };
const body = JSON.stringify(signedFile, null, 2) + "\n";
const sha256 = crypto.createHash("sha256").update(body).digest("hex");
const holdEnds = new Date(Date.parse(signedUtc) + 72 * 3600 * 1000).toISOString();
fs.mkdirSync(path.join(SCRATCH, "T9"), { recursive: true });
fs.writeFileSync(path.join(SCRATCH, "T9", "signed-tx.json"), body);
writeRaw("T9/signed-tx.json", body);
writeRaw("T9/sign-record.json", { signedUtc, holdEndsUtc: holdEnds, sha256OfSignedFile: sha256, cccSignaturesCount: count, testTxPoolAcceptAtSigning: check, sizeBytes: txSizeBytes(final), ...witnessInfo(final, p.position), signatures: sigs, message: p.message, txHash: final.hash() });
state.t9 = { signedUtc, holdEndsUtc: holdEnds, txHash: final.hash(), sha256 };
saveState(state);
console.log("T9 signed", signedUtc, "tx hash", final.hash(), "sha256", sha256, "count", count, "test_tx_pool_accept", JSON.stringify(check));
console.log("hold ends (72 h)", holdEnds);
