// G-06: a 2024 multisig transaction with a testnet token output, decoded by the harness.
// 1. F issues a throwaway testnet xUDT ("RTEST", decimals 6 by this harness's own token table) and mints 1,000,000
//    RTEST to the 2024 2-of-3 of A, B, C (owner mode: F's lock hash is the xUDT args).
// 2. The multisig pays 250,000 RTEST to D, sends 750,000 RTEST back to itself, and returns the CKB change; A and B sign
//    with ckb-cli P2. Before signing, the harness decodes every output: address, CKB, token and amount, and whether it
//    returns to the multisig (change). Sigsheet's own `show` decodes the same transaction independently (t5-style).
// Criterion (stated before the run): the spend commits; the decoded view shows 250,000 RTEST to D and 750,000 RTEST
// as change; tokens in = tokens out.
import { ccc, client, keyInfo, privOf, writeRaw, nowIso, assemble, memberOrder, multisigLock, readonlySigner, addressOf, ckbStr, sendTx, waitCommit, EXPLORER } from "./lib.mjs";
import { loadState, saveState } from "./state.mjs";
import { signMembers, sendAndWait, toRpc } from "./spend.mjs";

const cl = client();
const state = loadState();
const config = state.groups.G3;
const msLock = multisigLock("d2024", config);
const F = keyInfo("F"), D = keyInfo("D");
const xudt = await cl.getKnownScript(ccc.KnownScript.XUdt);
const token = ccc.Script.from({ codeHash: xudt.codeHash, hashType: xudt.hashType, args: F.lock.hash() });
const TOKENS = { [token.hash()]: { symbol: "RTEST", decimals: 6, note: "throwaway testnet xUDT issued by this harness" } };
const u128 = (n) => { const b = Buffer.alloc(16); b.writeBigUInt64LE(n & 0xffffffffffffffffn, 0); b.writeBigUInt64LE(n >> 64n, 8); return "0x" + b.toString("hex"); };
const amountOf = (data) => { const b = Buffer.from(data.slice(2), "hex"); return b.length >= 16 ? b.readBigUInt64LE(0) + (b.readBigUInt64LE(8) << 64n) : null; };
const fmt = (n, d) => { const s = n.toString().padStart(d + 1, "0"); const w = s.slice(0, -d), f = s.slice(-d).replace(/0+$/, ""); return f ? `${w}.${f}` : w; };
const UNIT = 1000000n;
const rec = { utcStart: nowIso(), token: { script: { codeHash: token.codeHash, hashType: token.hashType, args: token.args }, typeHash: token.hash(), table: TOKENS[token.hash()] } };

// 1. Mint (F signs as owner; test funding, not a member signature).
let mintCell = state.cells["G06-token"];
if (!mintCell) {
  const signerF = new ccc.SignerCkbPrivateKey(cl, privOf("F"));
  const mint = ccc.Transaction.from({ outputs: [{ capacity: 200n * 100000000n, lock: msLock, type: token }], outputsData: [u128(1000000n * UNIT)] });
  await mint.addCellDepsOfKnownScripts(cl, ccc.KnownScript.XUdt);
  await mint.completeInputsByCapacity(signerF);
  await mint.completeFeeBy(signerF, 1000n);
  const signed = await signerF.signTransaction(mint);
  const r = await sendTx(signed);
  if (!r.ok) throw new Error(`mint: ${JSON.stringify(r.error)}`);
  const c = await waitCommit(r.hash, { sentMs: r.sentMs });
  rec.mint = { hash: r.hash, explorer: EXPLORER(r.hash), commit: c, tx: r.rpcTx };
  mintCell = { label: "G06-token", deployment: "d2024", group: "G3", outPoint: { txHash: r.hash, index: 0 }, capacity: (200n * 100000000n).toString() };
  state.cells["G06-token"] = mintCell;
  saveState(state);
  console.log("mint", r.hash, c.status, "block", c.blockNumber);
}

// 2. The multisig spend.
const signer = readonlySigner(cl, "d2024", config);
const ckbCell = state.cells["G06-d2024-ckb"];
const tx = ccc.Transaction.from({
  inputs: [{ previousOutput: mintCell.outPoint }, { previousOutput: ckbCell.outPoint }],
  outputs: [
    { capacity: 150n * 100000000n, lock: D.lock, type: token },
    { capacity: 150n * 100000000n, lock: msLock, type: token },
  ],
  outputsData: [u128(250000n * UNIT), u128(750000n * UNIT)],
});
await tx.addCellDepsOfKnownScripts(cl, ccc.KnownScript.XUdt);
await tx.completeFeeChangeToLock(signer, msLock, 1000n, undefined, { shouldAddInputs: false });
const prepared = await signer.prepareTransaction(tx);
const info = await signer.getSignInfo(prepared, msLock);

// The harness's decoded view: what Ringi's signing screen would show (U-07), from the transaction and its inputs.
const inputs = [];
for (const inp of prepared.inputs) {
  const c = await inp.getCell(cl);
  inputs.push({ outPoint: `${inp.previousOutput.txHash}:${inp.previousOutput.index}`, capacity: c.cellOutput.capacity, lock: c.cellOutput.lock, type: c.cellOutput.type, data: c.outputData });
}
const decode = (o, data) => {
  const t = o.type ? TOKENS[o.type.hash()] : null;
  const amt = o.type ? amountOf(data) : null;
  return {
    address: addressOf(o.lock), ckb: ckbStr(o.capacity), token: o.type ? (t ? t.symbol : `unknown type ${o.type.hash()}`) : null,
    amount: amt != null ? (t ? fmt(amt, t.decimals) : amt.toString()) : null, baseUnits: amt != null ? amt.toString() : null,
    label: o.lock.eq(msLock) ? "change (back to this multisig)" : "payment",
  };
};
const view = {
  inputs: inputs.map((c) => decode(ccc.CellOutput.from({ capacity: c.capacity, lock: c.lock, type: c.type }), c.data)),
  outputs: prepared.outputs.map((o, i) => decode(o, prepared.outputsData[i])),
};
const tokIn = inputs.reduce((s, c) => s + (c.type && c.type.hash() === token.hash() ? amountOf(c.data) : 0n), 0n);
const tokOut = prepared.outputs.reduce((s, o, i) => s + (o.type && o.type.hash() === token.hash() ? amountOf(prepared.outputsData[i]) : 0n), 0n);
view.tokenTotals = { symbol: "RTEST", in: fmt(tokIn, 6), out: fmt(tokOut, 6), balanced: tokIn === tokOut };
view.feeCkb = ckbStr(inputs.reduce((s, c) => s + c.capacity, 0n) - prepared.getOutputsCapacity());
rec.decodedView = view;
console.log(JSON.stringify(view, null, 2));

const sigs = signMembers(["A", "B"], info.message, "G06/ckb-cli.jsonl");
const final = assemble(prepared, info.position, config, memberOrder(config, info.message, sigs.map((s) => s.signature)));
rec.message = info.message;
rec.signatures = sigs;
rec.cccSignaturesCount = await signer.getSignaturesCount(final);
rec.send = await sendAndWait(cl, final, { position: info.position });
rec.finalTx = toRpc(final);
rec.inputsContext = inputs.map((c) => ({ ...c, capacity: c.capacity.toString() }));
rec.pass = rec.send.commit?.status === "committed" && view.outputs[0].amount === "250000" && view.outputs[0].label === "payment" && view.outputs[1].amount === "750000" && view.outputs[1].label.startsWith("change") && view.tokenTotals.balanced;
writeRaw("G06/result.json", rec);
state.g06 = { pass: rec.pass, mint: rec.mint?.hash ?? null, send: rec.send.send, explorer: rec.send.explorer, commit: rec.send.commit };
saveState(state);
console.log("spend", rec.send.send.hash ?? JSON.stringify(rec.send.send.error), rec.send.commit?.status, "block", rec.send.commit?.blockNumber, "PASS", rec.pass);
