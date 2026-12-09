// T9, part 2: send the file signed in part 1, unchanged, once 72 hours have passed. Refuses to send earlier.
// Records: the file's SHA-256 (must equal part 1's), the input's liveness before sending, the send, and the commit.
// Usage: node t9-broadcast.mjs [--check-only] [--early]
// --early (added 2026-12-09): send before 72 h because the proposal had to go out that day; the record keeps the real hold time.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { trpc, writeRaw, nowIso, SCRATCH, RAW, sendTx, waitCommit, EXPLORER } from "./lib.mjs";
import { loadState, saveState } from "./state.mjs";
import { fromRpc } from "./spend.mjs";

const state = loadState();
const file = path.join(RAW, "T9", "signed-tx.json");
const body = fs.readFileSync(file, "utf8");
const sha256 = crypto.createHash("sha256").update(body).digest("hex");
const scratchCopy = path.join(SCRATCH, "T9", "signed-tx.json");
const sameAsScratch = fs.existsSync(scratchCopy) ? fs.readFileSync(scratchCopy, "utf8") === body : null;
const signed = JSON.parse(body);
const heldHours = (Date.now() - Date.parse(signed.signedUtc)) / 3600000;
const live = await trpc("get_live_cell", [{ tx_hash: signed.input.txHash, index: "0x" + Number(signed.input.index).toString(16) }, false]);
const pre = { utc: nowIso(), signedUtc: signed.signedUtc, heldHours, sha256, sha256MatchesSigning: sha256 === state.t9?.sha256, sameAsScratchCopy: sameAsScratch, inputStatus: live.status };
console.log(JSON.stringify(pre));
if (process.argv.includes("--check-only")) {
  // done
} else if (heldHours < 72 && !process.argv.includes("--early")) {
  console.error(`refusing: held ${heldHours.toFixed(2)} h < 72 h; hold ends ${state.t9.holdEndsUtc}`);
  process.exitCode = 2;
} else {
  await broadcast();
}

async function broadcast() {
const tx = fromRpc(signed.tx);
if (tx.hash() !== signed.txHash) throw new Error("tx hash changed");
const res = await sendTx(tx);
const out = { ...pre, early: process.argv.includes("--early"), plannedHoldHours: 72, send: { ok: res.ok, hash: res.hash ?? null, error: res.error ?? null, sentUtc: res.sentUtc } };
if (res.ok) {
  out.explorer = EXPLORER(res.hash);
  out.commit = await waitCommit(res.hash, { sentMs: res.sentMs });
}
writeRaw("T9/broadcast-record.json", out);
state.t9 = { ...state.t9, broadcast: out };
saveState(state);
console.log(JSON.stringify(out, null, 2));
}
