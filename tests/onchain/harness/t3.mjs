// T3: a real 2-of-3 on each deployment, 20-byte and 28-byte args. Build with CCC, compute each member's message with
// CCC, sign with ckb-cli `util sign-message --recoverable` (P2), assemble, send, wait for commit.
// Criterion (stated before the run): PASS when the transaction commits on testnet, both ckb-cli signatures recover to
// their members over CCC's message, and CCC counts 2 valid signatures before sending. Anything else is FAIL.
// Usage: node t3.mjs [label...]   (default: all six T3 cells)
import { client, keyInfo, writeRaw, nowIso, ckbStr, assemble, memberOrder, getTip } from "./lib.mjs";
import { loadState, saveState } from "./state.mjs";
import { buildProposal, signMembers, sendAndWait, toRpc } from "./spend.mjs";

const cl = client();
const state = loadState();
const labels = process.argv.slice(2).length
  ? process.argv.slice(2)
  : ["T3-genesis-20", "T3-genesis-28", "T3-d2024-20", "T3-d2024-28", "T3-v2-20", "T3-v2-28"];
const payee = keyInfo("F").lock;
state.results = state.results ?? {};

for (const label of labels) {
  const cell = state.cells[label];
  if (!cell) throw new Error(`no cell ${label}`);
  if (state.results[label]?.pass) {
    console.log(label, "already passed", state.results[label].send.hash);
    continue;
  }
  const config = state.groups[cell.group];
  const since = cell.since == null ? undefined : BigInt(cell.since);
  const t0 = nowIso();
  const p = await buildProposal({
    cl, dep: cell.deployment, config, since, inputs: [cell.outPoint],
    outputs: [{ capacity: 100n * 100000000n, lock: payee }], changeLock: cell.lock,
  });
  writeRaw(`T3/${label}/proposal.json`, { utc: t0, label, deployment: cell.deployment, argsBytes: cell.argsBytes, since: cell.since, config, message: p.message, position: p.position, tx: toRpc(p.tx) });
  const sigs = signMembers(["A", "B"], p.message, `T3/${label}/ckb-cli.jsonl`);
  const ordered = memberOrder(config, p.message, sigs.map((s) => s.signature));
  const final = assemble(p.tx, p.position, config, ordered);
  const cccCount = await p.signer.getSignaturesCount(final);
  const cccNeedMore = await p.signer.needMoreSignatures(final);
  const tipBefore = await getTip();
  const sent = await sendAndWait(cl, final, { position: p.position });
  const pass = sent.send.ok && sent.commit?.status === "committed" && sigs.every((s) => s.recoversToMember) && cccCount === 2;
  const result = {
    label, pass, utcStart: t0, deployment: cell.deployment, argsBytes: cell.argsBytes, since: cell.since,
    lockArgs: cell.lock.args, address: cell.address, input: cell.outPoint, message: p.message, signatures: sigs,
    cccSignaturesCount: cccCount, cccNeedMoreSignatures: cccNeedMore, tipBefore, ...sent, finalTx: toRpc(final),
  };
  writeRaw(`T3/${label}/result.json`, result);
  state.results[label] = { pass, send: sent.send, explorer: sent.explorer, commit: sent.commit, sizeBytes: sent.sizeBytes, witnessBytes: sent.witnessBytes, lockBytes: sent.lockBytes, feeShannons: sent.feeShannons, message: p.message };
  if (sent.send.ok) {
    state.cells[`${label}-change`] = { ...cell, label: `${label}-change`, outPoint: { txHash: sent.send.hash, index: 1 }, capacity: (BigInt(cell.capacity) - 100n * 100000000n - BigInt(sent.feeShannons)).toString(), fundedBy: sent.send.hash };
  }
  saveState(state);
  console.log(
    label, pass ? "PASS" : "FAIL", sent.send.hash ?? JSON.stringify(sent.send.error),
    `size ${sent.sizeBytes}B witness ${sent.witnessBytes}B lock ${sent.lockBytes}B fee ${ckbStr(sent.feeShannons)} CKB`,
    sent.commit ? `block ${sent.commit.blockNumber} commit seen ${sent.commit.msSinceSendAtDetection} ms, block ts - send ${sent.commit.msSendToBlockTimestamp} ms` : "",
  );
}
