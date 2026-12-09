// A self-test of t11-finish.mjs's import path, NOT a Neuron test: it ports Neuron v0.204.1's
// TransactionSender.signSingleMultiSignScript (message over the tx hash, the first witness with the multisig script
// and M x 65 zero bytes, then the group's other witnesses; lock = script + signatures so far) and signs as N with the
// throwaway key, writing the file Neuron would export. Output goes to scratch only.
import fs from "node:fs";
import path from "node:path";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { ccc, ckbHash, hex, unhex, privOf, SCRATCH, multisigScriptBytes } from "./lib.mjs";
import { loadState } from "./state.mjs";
const label = process.argv[2] ?? "T11-v2-unsigned";
const src = JSON.parse(fs.readFileSync(new URL(`../raw/T11/${label}.json`, import.meta.url), "utf8"));
const prepared = JSON.parse(fs.readFileSync(new URL("../raw/T11/prepared.json", import.meta.url), "utf8"));
const G = loadState().groups.G11;
const p = prepared.proposals[label];
const script = multisigScriptBytes(G);
const empty = ccc.WitnessArgs.from({ lock: hex(Buffer.concat([Buffer.from(script), Buffer.alloc(65 * G.threshold)])) }).toBytes();
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const msg = ckbHash(Buffer.concat([Buffer.from(unhex(p.txHash)), u64(empty.length), Buffer.from(empty)]));
const sig = secp256k1.sign(msg, unhex(privOf("N")), { prehash: false, format: "recovered" });
// noble's "recovered" format puts the recovery byte first; CKB wants r || s || v.
const rsv = Buffer.concat([Buffer.from(sig.slice(1)), Buffer.from(sig.slice(0, 1))]);
const out = structuredClone(src);
out.transaction.witnesses[0] = { lock: hex(script) + rsv.toString("hex") };
out.transaction.signatures = { [p.lockHash]: [G.members[0]] };
out.status = "PartiallySigned";
const f = path.join(SCRATCH, "T11-sim", `${label}-neuron-simulated.json`);
fs.mkdirSync(path.dirname(f), { recursive: true });
fs.writeFileSync(f, JSON.stringify(out));
console.log("simulated message", hex(msg), "expected", p.message, hex(msg) === p.message ? "SAME" : "DIFFERENT");
console.log(f);
