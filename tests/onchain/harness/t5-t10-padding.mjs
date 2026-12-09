// T5 follow-up: why ckb-cli's build_signature differs on T10's sweep (one group, three inputs, one witness).
// Hypothesis: ckb-cli pads the witnesses to the number of inputs (TxHelper::init_witnesses), so it signs a layout with
// two extra empty witnesses; the committed transaction has one witness, and the lock stops at the first group input
// without a witness. Check: CCC's message for the same transaction with two empty witnesses added.
import fs from "node:fs";
import { ccc, client, writeRaw, nowIso, readonlySigner, multisigLock } from "./lib.mjs";
import { loadState } from "./state.mjs";
import { fromRpc } from "./spend.mjs";
const cl = client();
const state = loadState();
const rust = JSON.parse(fs.readFileSync(new URL("../raw/T5/rust-results.json", import.meta.url), "utf8")).find((x) => x.label === "T10-sweep");
const r = JSON.parse(fs.readFileSync(new URL("../raw/T10/result.json", import.meta.url), "utf8"));
const tx = ccc.Transaction.from(fromRpc(r.finalTx));
const cfg = state.groups.G10old;
const signer = readonlySigner(cl, "d2024", cfg);
const lock = multisigLock("d2024", cfg);
const asSent = (await signer.getSignInfo(tx, lock)).message;
const padded = tx.clone();
while (padded.witnesses.length < padded.inputs.length) padded.witnesses.push("0x");
const paddedMsg = (await signer.getSignInfo(padded, lock)).message;
const out = { utc: nowIso(), inputs: tx.inputs.length, witnesses: tx.witnesses.length, cccMessageAsSent: asSent, cccMessageWithPaddedWitnesses: paddedMsg, ckbCliBuildSignature: rust.ckb_cli_build_signature, ckbSdk: rust.ckb_sdk_sign_tx, explained: paddedMsg === rust.ckb_cli_build_signature };
writeRaw("T5/T10-padding-check.json", out);
console.log(JSON.stringify(out, null, 2));
