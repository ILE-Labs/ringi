// G-03: the genesis rule for N > 10 (Sigsheet spec §8.2: on the genesis binary "a set fails exactly when the member at
// position 10 (the 11th) signs and M <= 10"; the 2024 and v2 binaries accept every set).
// Criteria (stated before the run):
//   genesis 2-of-11, signers {0, 10}: rejected (exact error recorded); then signers {0, 1}: commits;
//   2024 2-of-11, signers {0, 10}: commits (control);
//   genesis 9-of-15, signers {0..7, 10}: rejected; then signers {0..8}: commits;
//   v2 9-of-15, signers {0..7, 10}: commits (control).
// Members sign with ckb-cli `util sign-message --recoverable` (P2).
import { client, keyInfo, writeRaw, nowIso, assemble, memberOrder, testAccept, sendTx } from "./lib.mjs";
import { loadState, saveState } from "./state.mjs";
import { buildProposal, signMembers, sendAndWait, toRpc } from "./spend.mjs";

const cl = client();
const state = loadState();
const K = (idx) => idx.map((i) => `G3K${i}`);
const runs = [
  { label: "G03-genesis-2of11", dep: "genesis", group: "G11", attempts: [{ signers: [0, 10], expect: "reject" }, { signers: [0, 1], expect: "commit" }] },
  { label: "G03-d2024-2of11", dep: "d2024", group: "G11", attempts: [{ signers: [0, 10], expect: "commit" }] },
  { label: "G03-genesis-9of15", dep: "genesis", group: "G15", attempts: [{ signers: [0, 1, 2, 3, 4, 5, 6, 7, 10], expect: "reject" }, { signers: [0, 1, 2, 3, 4, 5, 6, 7, 8], expect: "commit" }] },
  { label: "G03-v2-9of15", dep: "v2", group: "G15", attempts: [{ signers: [0, 1, 2, 3, 4, 5, 6, 7, 10], expect: "commit" }] },
];
const out = { utc: nowIso(), runs: [] };
for (const run of runs) {
  const cell = state.cells[run.label];
  const config = state.groups[run.group];
  const P = await buildProposal({ cl, dep: run.dep, config, inputs: [cell.outPoint], outputs: [{ capacity: 100n * 100000000n, lock: keyInfo("F").lock }], changeLock: cell.lock });
  const rec = { label: run.label, deployment: run.dep, n: config.members.length, m: config.threshold, txHash: P.tx.hash(), message: P.message, attempts: [] };
  for (const at of run.attempts) {
    const sigs = signMembers(K(at.signers), P.message, `G03/${run.label}-ckb-cli.jsonl`);
    const final = assemble(P.tx, P.position, config, memberOrder(config, P.message, sigs.map((s) => s.signature)));
    const cnt = await P.signer.getSignaturesCount(final);
    const a = { signers: at.signers, expect: at.expect, allRecoverToMembers: sigs.every((s) => s.recoversToMember), cccSignaturesCount: cnt };
    if (at.expect === "reject") {
      a.testTxPoolAccept = await testAccept(final);
      const r = await sendTx(final);
      a.send = { ok: r.ok, hash: r.hash ?? null, error: r.error ?? null, sentUtc: r.sentUtc };
      a.pass = !r.ok;
      console.log(run.label, JSON.stringify(at.signers), r.ok ? `ACCEPTED ${r.hash} (unexpected)` : `rejected: ${r.error.message}`);
    } else {
      const s = await sendAndWait(cl, final, { position: P.position });
      a.send = s.send;
      a.result = { explorer: s.explorer, commit: s.commit, sizeBytes: s.sizeBytes, witnessBytes: s.witnessBytes, lockBytes: s.lockBytes, feeShannons: s.feeShannons, cycles: s.testTxPoolAccept?.result?.cycles };
      a.pass = s.commit?.status === "committed";
      console.log(run.label, JSON.stringify(at.signers), s.send.ok ? `${s.send.hash} ${s.commit?.status} block ${s.commit?.blockNumber} lock ${s.lockBytes} B, size ${s.sizeBytes} B, fee ${s.feeShannons}` : `send error ${JSON.stringify(s.send.error)}`);
    }
    rec.attempts.push(a);
  }
  out.runs.push(rec);
  writeRaw(`G03/${run.label}.json`, rec);
}
out.pass = out.runs.every((r) => r.attempts.every((a) => a.pass));
writeRaw("G03/result.json", out);
state.g03 = { pass: out.pass, runs: out.runs.map((r) => ({ label: r.label, attempts: r.attempts.map((a) => ({ signers: a.signers, expect: a.expect, pass: a.pass, hash: a.send?.hash ?? null, error: a.send?.error?.message ?? null })) })) };
saveState(state);
console.log("PASS", out.pass);
