// Shared steps of a multisig spend on the harness: build with CCC, compute the message with CCC, sign each member's
// message with ckb-cli `util sign-message --recoverable` (P2, the blind path), assemble, check, send, wait for commit.
import {
  ccc, client, keyInfo, multisigLock, readonlySigner, signP2, recoverBlake160, isLowS, assemble, memberOrder,
  sendTx, testAccept, waitCommit, feeOf, writeRaw, nowIso, EXPLORER, ckbStr, hex, unhex,
} from "./lib.mjs";
import { JsonRpcTransformers } from "@ckb-ccc/core/advanced";

export const toRpc = (tx) => JsonRpcTransformers.transactionFrom(ccc.Transaction.from(tx));
export const fromRpc = (j) => JsonRpcTransformers.transactionTo(j);

// Builds an unsigned proposal: the given inputs (out points), the given outputs, change back to `changeLock`,
// fee at `feeRate` shannons per 1,000 bytes, computed on the full-size witness (CCC's readonly multisig signer).
export async function buildProposal({ cl, dep, config, since, inputs, outputs, changeLock, feeRate = 1000n }) {
  const signer = readonlySigner(cl, dep, config, since);
  const lock = multisigLock(dep, config, since);
  const derived = (await signer.scriptInfos)[0].script;
  if (!derived.eq(lock)) throw new Error(`CCC derives ${derived.args}, harness ${lock.args}`);
  const tx = ccc.Transaction.from({
    inputs: inputs.map((op) => ({ previousOutput: op })),
    outputs: outputs.map((o) => ({ capacity: o.capacity, lock: o.lock })),
    outputsData: outputs.map(() => "0x"),
  });
  if (changeLock) {
    await tx.completeFeeChangeToLock(signer, changeLock, feeRate, undefined, { shouldAddInputs: false });
  } else {
    // No change: the fee comes out of output 0 (used to sweep everything).
    await tx.completeFeeChangeToOutput(signer, 0, feeRate, undefined, { shouldAddInputs: false });
  }
  const prepared = await signer.prepareTransaction(tx);
  const info = await signer.getSignInfo(prepared, lock);
  return { signer, lock, tx: prepared, message: info.message, position: info.position };
}

// Each named member signs the message through ckb-cli (P2). Returns records with the exact command and output.
export function signMembers(names, message, logName) {
  return names.map((n) => {
    const r = signP2(n, message, { logName });
    const k = keyInfo(n);
    const rec = recoverBlake160(message, r.signature);
    return {
      member: n, blake160: k.blake160, signature: r.signature, command: r.command, stdout: r.stdout, utc: r.utc,
      recoversTo: rec, recoversToMember: rec === k.blake160, lowS: isLowS(r.signature), v: unhex(r.signature)[64],
    };
  });
}

export function witnessInfo(tx, position) {
  const t = ccc.Transaction.from(tx);
  const w = t.witnesses[position];
  const wa = t.getWitnessArgs(position);
  return { witnessBytes: unhex(w).length, lockBytes: wa?.lock ? unhex(wa.lock).length : 0 };
}

// Sends and waits; returns a full record (hash, explorer, sizes, fee, timings, block).
export async function sendAndWait(cl, tx, { position = 0, wait = true } = {}) {
  const t = ccc.Transaction.from(tx);
  const size = t.toBytes().length;
  const fee = await feeOf(cl, t);
  const pre = await testAccept(t);
  const res = await sendTx(t);
  const out = {
    txHash: t.hash(), sizeBytes: size, sizeForFeeBytes: size + 4, feeShannons: fee.toString(), feeCkb: ckbStr(fee),
    feeRateShannonsPerKB: Number((fee * 1000n) / BigInt(size + 4)), ...witnessInfo(t, position),
    testTxPoolAccept: pre, send: { ok: res.ok, hash: res.hash ?? null, error: res.error ?? null, sentUtc: res.sentUtc },
  };
  if (res.ok) {
    out.explorer = EXPLORER(res.hash);
    if (wait) {
      out.commit = await waitCommit(res.hash, { sentMs: res.sentMs });
      out.commitUtc = out.commit.blockTimestampUtc;
    }
  }
  return out;
}

export { toRpc as rpcTx };
