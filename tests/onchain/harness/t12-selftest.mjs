// A self-test of the T12 page's logic (t12-page/src/core.js) in Node, NOT a test of the extension: the extension is
// replaced by two simulated behaviours that sign with U's throwaway key: (a) what UTXO Global's site expects (the
// returned witness lock is the 65-byte signature over the multisig message); (b) a wallet that signs the single-key
// style message instead. The final transaction of (a) goes to test_tx_pool_accept only; nothing is sent.
import fs from "node:fs";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { ccc, client, privOf, unhex, hex, testAccept, writeRaw, nowIso } from "./lib.mjs";
import { txForExtension, readonlyFor, analyze, assembleFinal } from "./t12-page/src/core.js";

const cl = client();
const data = JSON.parse(fs.readFileSync(new URL("./t12-page/proposals.json", import.meta.url), "utf8"));
const signU = (msg) => {
  const s = secp256k1.sign(unhex(msg), unhex(privOf("U")), { prehash: false, format: "recovered" });
  return hex(Buffer.concat([Buffer.from(s.slice(1)), Buffer.from(s.slice(0, 1))]));
};
const out = { utc: nowIso(), note: "simulation of the extension, not the extension", cases: {} };
for (const dep of ["d2024", "genesis", "v2"]) {
  const p = data.proposals[dep];
  const tx = await txForExtension(cl, p);
  const info = await readonlyFor(cl, data, p).getSignInfo(tx, ccc.Script.from(p.input.lock));
  // (a)
  const a = tx.clone();
  a.setWitnessArgs(p.position, ccc.WitnessArgs.from({ lock: signU(info.message) }));
  const ra = {};
  const sigU = await analyze(cl, data, p, tx, a, ra);
  const final = assembleFinal(data, p, tx, [sigU, p.sigA.signature]);
  ra.cccCount = await readonlyFor(cl, data, p).getSignaturesCount(final);
  ra.testTxPoolAccept = await testAccept(final);
  // (b)
  const alt = tx.clone();
  alt.setWitnessArgs(p.position, ccc.WitnessArgs.from({ lock: "0x" + "00".repeat(65) }));
  const altMsg = (await alt.getSignHashInfo(ccc.Script.from(p.input.lock), cl)).message;
  const b = tx.clone();
  b.setWitnessArgs(p.position, ccc.WitnessArgs.from({ lock: signU(altMsg) }));
  const rb = {};
  await analyze(cl, data, p, tx, b, rb);
  out.cases[dep] = { a: { valid: ra.signatureForUValid, cccCount: ra.cccCount, accept: ra.testTxPoolAccept }, b: { valid: rb.signatureForUValid, diagnostics: rb.diagnostics } };
  console.log(dep, "| (a) valid", ra.signatureForUValid, "count", ra.cccCount, "test_tx_pool_accept", ra.testTxPoolAccept.ok, "| (b) valid", rb.signatureForUValid, "diagnosed as single-key style:", rb.diagnostics?.candidatesOverIt?.[0] === data.expectedMemberU.blake160);
}
writeRaw("T12/selftest-simulated.json", out);
