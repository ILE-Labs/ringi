// T4: negative tests on each deployment (20-byte args), on the change cell T3 left.
// Criteria (stated before the run):
//   a. a signature over a wrong message is rejected by the node (send_transaction error), exact error recorded;
//   a2. a ckb-cli `sign-data` signature (prefixed, hashed) over the right message is rejected the same way;
//   b. M-1 signatures are rejected: (i) the lock holds one signature, (ii) one signature plus 65 zero bytes;
//   c. duplicates are rejected on chain ([A, A] and [A, A's high-s twin]) and ignored by the merge (CCC counts 1);
//   d. merging partial copies in either order gives the same final transaction with the harness's member-order merge;
//      CCC's aggregateTransactions is recorded as it behaves; the canonical result is sent and must commit.
// Usage: node t4.mjs [genesis|d2024|v2 ...]
import { execFileSync } from "node:child_process";
import {
  ccc, client, keyInfo, signP2, assemble, memberOrder, highSTwin, recoverBlake160, sendTx, testAccept, writeRaw,
  nowIso, multisigWitness, CKB_CLI, CKB_CLI_HOME, WORK, keyFile, appendRaw, hex, unhex,
} from "./lib.mjs";
import { loadState, saveState } from "./state.mjs";
import { buildProposal, sendAndWait, toRpc } from "./spend.mjs";

const cl = client();
const state = loadState();
state.t4 = state.t4 ?? {};
const deps = process.argv.slice(2).length ? process.argv.slice(2) : ["d2024", "genesis", "v2"];
const payee = keyInfo("F").lock;
const ZERO65 = "0x" + "00".repeat(65);
const RUN = process.env.T4_RUN ?? "2";

function signData(keyName, message, logName) {
  const args = ["util", "sign-data", "--privkey-path", keyFile(keyName), "--binary-hex", message, "--recoverable", "--output-format", "json", "--local-only"];
  const out = JSON.parse(execFileSync(CKB_CLI, args, { cwd: WORK, env: { ...process.env, CKB_CLI_HOME }, encoding: "utf8" }));
  const command = `CKB_CLI_HOME=<scratch>/ckb-cli-home ckb-cli ${args.map((a) => (a === keyFile(keyName) ? `<scratch>/keys/${keyName}.key` : a)).join(" ")}`;
  appendRaw(logName, JSON.stringify({ utc: nowIso(), key: keyName, message, command, stdout: out }));
  return { signature: out.signature, command, stdout: out };
}

function rawLock(config, sigs) {
  // config || sigs, without CCC's length checks (to build malformed locks on purpose).
  const script = multisigWitness(config).toBytes();
  return hex(Buffer.concat([Buffer.from(script), ...sigs.map((s) => Buffer.from(unhex(s)))]));
}
function withLock(tx, position, lockHex) {
  const t = ccc.Transaction.from(tx).clone();
  const wa = t.getWitnessArgs(position) ?? ccc.WitnessArgs.from({});
  wa.lock = lockHex;
  t.setWitnessArgs(position, wa);
  return t;
}
async function trySend(name, tx, log) {
  const pre = await testAccept(tx);
  const r = await sendTx(tx);
  const rec = { case: name, utc: r.sentUtc, txHash: ccc.Transaction.from(tx).hash(), testTxPoolAccept: pre, sendOk: r.ok, sendHash: r.hash ?? null, sendError: r.error ?? null };
  log.push(rec);
  console.log(" ", name, r.ok ? `ACCEPTED ${r.hash}` : `rejected: ${r.error.message}`);
  return rec;
}

for (const dep of deps) {
  // Run 2 onwards: spend the change of the previous T4 run if there is one (run 1 on 2024 had an aliasing bug in the
  // merge comparison, see the log), else T3's change.
  const label = state.cells[`T4-${dep}-20-change`] ? `T4-${dep}-20-change` : `T3-${dep}-20-change`;
  const cell = state.cells[label];
  const config = state.groups[cell.group];
  const log = [];
  console.log(dep, cell.outPoint.txHash + ":" + cell.outPoint.index);
  const p = await buildProposal({ cl, dep, config, inputs: [cell.outPoint], outputs: [{ capacity: 100n * 100000000n, lock: payee }], changeLock: cell.lock });
  const pWrong = await buildProposal({ cl, dep, config, inputs: [cell.outPoint], outputs: [{ capacity: 101n * 100000000n, lock: payee }], changeLock: cell.lock });
  const logName = `T4/${dep}/ckb-cli-run${RUN}.jsonl`;
  const sigA = signP2("A", p.message, { logName }).signature;
  const sigB = signP2("B", p.message, { logName }).signature;
  const sigBwrong = signP2("B", pWrong.message, { logName }).signature;
  const sigBdata = signData("B", p.message, logName).signature;
  const facts = {
    message: p.message, wrongMessage: pWrong.message,
    sigBwrongRecoversOverRightMessageTo: recoverBlake160(p.message, sigBwrong),
    sigBdataRecoversOverRightMessageTo: recoverBlake160(p.message, sigBdata),
    memberB: keyInfo("B").blake160,
  };
  // a. wrong message
  await trySend("a. B signed a different proposal's message (output 101 CKB instead of 100)", assemble(p.tx, p.position, config, [sigA, sigBwrong]), log);
  // a2. sign-data instead of sign-message
  await trySend("a2. B used `ckb-cli util sign-data --binary-hex <message>` (prefixed and hashed)", assemble(p.tx, p.position, config, [sigA, sigBdata]), log);
  // b. M-1
  await trySend("b(i). one signature only (lock = script + 65 bytes)", withLock(p.tx, p.position, rawLock(config, [sigA])), log);
  await trySend("b(ii). one signature plus 65 zero bytes (an unfinished proposal)", withLock(p.tx, p.position, rawLock(config, [sigA, ZERO65])), log);
  // c. duplicates
  const dupTx = withLock(p.tx, p.position, rawLock(config, [sigA, sigA]));
  await trySend("c(i). A's signature twice", dupTx, log);
  const twin = highSTwin(sigA);
  facts.highSTwinRecoversTo = recoverBlake160(p.message, twin);
  const dupTwinTx = withLock(p.tx, p.position, rawLock(config, [sigA, twin]));
  await trySend("c(ii). A's signature and its high-s twin", dupTwinTx, log);
  facts.cccCountWithDuplicate = await p.signer.getSignaturesCount(dupTx);
  facts.cccCountWithTwin = await p.signer.getSignaturesCount(dupTwinTx);
  facts.harnessMergeOfDuplicates = memberOrder(config, p.message, [sigA, sigA, twin]).length;
  // d. merge orders
  const partA = assemble(p.tx, p.position, config, [sigA, ZERO65]);
  const partB = assemble(p.tx, p.position, config, [sigB, ZERO65]);
  // clones: aggregateTransactions mutates its first argument (Transaction.from returns the same object).
  const cccAB = await p.signer.aggregateTransactions([partA.clone(), partB.clone()]);
  const cccBA = await p.signer.aggregateTransactions([partB.clone(), partA.clone()]);
  const hAB = assemble(p.tx, p.position, config, memberOrder(config, p.message, [sigA, sigB]));
  const hBA = assemble(p.tx, p.position, config, memberOrder(config, p.message, [sigB, sigA]));
  const bytes = (t) => hex(ccc.Transaction.from(t).toBytes());
  const wh = (t) => ccc.Transaction.from(t).hashFull();
  facts.merge = {
    cccAggregate_AB_vs_BA_sameBytes: bytes(cccAB) === bytes(cccBA),
    cccAggregate_AB_witness0: ccc.Transaction.from(cccAB).witnesses[p.position],
    cccAggregate_BA_witness0: ccc.Transaction.from(cccBA).witnesses[p.position],
    cccAggregate_txHash_AB: ccc.Transaction.from(cccAB).hash(), cccAggregate_txHash_BA: ccc.Transaction.from(cccBA).hash(),
    cccAggregate_witnessHash_AB: wh(cccAB), cccAggregate_witnessHash_BA: wh(cccBA),
    cccAggregate_testAccept_AB: await testAccept(cccAB), cccAggregate_testAccept_BA: await testAccept(cccBA),
    harness_AB_vs_BA_sameBytes: bytes(hAB) === bytes(hBA), harness_witnessHash: wh(hAB),
  };
  console.log("  merge: CCC aggregate same bytes in both orders:", facts.merge.cccAggregate_AB_vs_BA_sameBytes, "; harness member-order merge same bytes:", facts.merge.harness_AB_vs_BA_sameBytes);
  const sent = await sendAndWait(cl, hAB, { position: p.position });
  console.log("  canonical merged tx:", sent.send.ok ? `${sent.send.hash} block ${sent.commit?.blockNumber}` : JSON.stringify(sent.send.error));
  // The other CCC ordering has the same tx hash; send it after commit to see the node's answer.
  const otherOrder = facts.merge.cccAggregate_AB_vs_BA_sameBytes ? null : (bytes(cccAB) === bytes(hAB) ? cccBA : cccAB);
  if (otherOrder) await trySend("d. the other merge order (same tx hash, other witness bytes), sent after the canonical one committed", otherOrder, log);
  const pass = {
    a: log[0].sendOk === false, a2: log[1].sendOk === false, b: log[2].sendOk === false && log[3].sendOk === false,
    c: log[4].sendOk === false && log[5].sendOk === false && facts.cccCountWithDuplicate === 1 && facts.cccCountWithTwin === 1 && facts.harnessMergeOfDuplicates === 1,
    d: facts.merge.harness_AB_vs_BA_sameBytes && sent.commit?.status === "committed",
  };
  writeRaw(`T4/${dep}/result-run${RUN}.json`, { utc: nowIso(), dep, input: cell.outPoint, facts, cases: log, canonicalSend: sent, pass, proposal: toRpc(p.tx) });
  state.t4[dep] = { pass, canonical: sent.send, explorer: sent.explorer, commit: sent.commit };
  if (sent.send.ok) state.cells[`T4-${dep}-20-change`] = { ...cell, label: `T4-${dep}-20-change`, outPoint: { txHash: sent.send.hash, index: 1 }, fundedBy: sent.send.hash };
  saveState(state);
  console.log("  pass", JSON.stringify(pass));
}
