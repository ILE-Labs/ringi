// The T12 page's logic without the DOM, so that it can be tested in Node (t12-selftest.mjs) and used by main.js.
import { ccc } from "@ckb-ccc/core";
import { JsonRpcTransformers } from "@ckb-ccc/core/advanced";

export function recoverTo(message, sig) {
  try {
    return ccc.hashCkbShort(ccc.recoverMessageSecp256k1(message, sig));
  } catch (e) {
    return `error: ${e.message ?? e}`;
  }
}

// The 65-byte signatures in a returned witness lock: either the lock is one signature (what UTXO Global's site
// expects, `witnesses.slice(42, 172)`), or it is the multisig script followed by signature slots.
export function sigsFromLock(lockHex, scriptLen) {
  const b = ccc.bytesFrom(lockHex);
  if (b.length === 65) return [ccc.hexFrom(b)];
  const out = [];
  for (let o = scriptLen; o + 65 <= b.length; o += 65) {
    const s = b.slice(o, o + 65);
    if (s.some((x) => x !== 0)) out.push(ccc.hexFrom(s));
  }
  return out;
}

// The transaction handed to the extension: the proposal with the multisig placeholder witness, each input with its cell.
export async function txForExtension(client, p) {
  const tx = ccc.Transaction.from(JsonRpcTransformers.transactionTo(p.tx));
  for (const input of tx.inputs) {
    const cell = await client.getCell(input.previousOutput);
    input.cellOutput = cell.cellOutput;
    input.outputData = cell.outputData;
  }
  return tx;
}

export function readonlyFor(client, data, p) {
  return new ccc.SignerMultisigCkbReadonly(
    client,
    { publicKeyHashes: data.group.members, threshold: data.group.threshold, mustMatch: 0 },
    { scriptInfos: [{ codeHash: p.input.lock.codeHash, hashType: p.input.lock.hashType, cellDeps: [] }] },
  );
}

// Checks what the extension returned. r gets: returnedTxHash, returnedLockBytes, candidates, signatureForUValid,
// and, when no candidate fits, diagnostics (the single-key style message and what each candidate recovers to over it).
export async function analyze(client, data, p, tx, signed, r) {
  r.returnedTxHash = signed.hash();
  r.returnedTxHashMatches = r.returnedTxHash === p.txHash;
  r.returnedWitnesses = signed.witnesses;
  const wa = signed.getWitnessArgs(p.position);
  r.returnedLockBytes = wa?.lock ? ccc.bytesFrom(wa.lock).length : 0;
  const scriptLen = ccc.bytesFrom(data.group.script).length;
  const candidates = wa?.lock ? sigsFromLock(wa.lock, scriptLen) : [];
  r.candidates = candidates.map((s) => ({ signature: s, recoversTo: recoverTo(p.message, s) }));
  const sigU = r.candidates.find((c) => c.recoversTo === data.expectedMemberU.blake160)?.signature ?? null;
  r.signatureForUValid = !!sigU;
  if (!sigU) {
    const alt = tx.clone();
    alt.setWitnessArgs(p.position, ccc.WitnessArgs.from({ lock: "0x" + "00".repeat(65) }));
    const altInfo = await alt.getSignHashInfo(ccc.Script.from(p.input.lock), client).catch(() => null);
    r.diagnostics = { singleKeyStyleMessage: altInfo?.message ?? null, candidatesOverIt: candidates.map((s) => recoverTo(altInfo?.message, s)) };
  }
  return sigU;
}

// The final transaction: the multisig script, then the signatures in member order.
export function assembleFinal(data, p, tx, sigs) {
  const order = sigs
    .map((s) => ({ s, i: data.group.members.indexOf(recoverTo(p.message, s)) }))
    .filter((x) => x.i >= 0)
    .sort((a, b) => a.i - b.i)
    .map((x) => x.s.slice(2))
    .join("");
  const final = tx.clone();
  for (const input of final.inputs) {
    input.cellOutput = undefined;
    input.outputData = undefined;
  }
  final.setWitnessArgs(p.position, ccc.WitnessArgs.from({ lock: data.group.script + order }));
  return final;
}
