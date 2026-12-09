// Funds multisig cells from the funder key F (a throwaway single-key address funded by the faucet).
// The funder signs with CCC's single-key signer: this is test funding, not a member signature.
// Usage: node fund.mjs <plan>    plans: t3t9 | more
import {
  ccc, client, keyInfo, privOf, multisigLock, addressOf, sendTx, waitCommit, writeRaw, nowIso, trpc, EXPLORER, ckbStr,
} from "./lib.mjs";
import { loadState, saveState, config2of3, configMofN } from "./state.mjs";

const plan = process.argv[2];
const cl = client();
const state = loadState();

// Absolute epoch since at the start of the current epoch (flags 0x20, fraction 0/1): already reached, so the cell can
// be spent at once, but the lock and the node both check it. This is the form of a real time lock.
async function epochSinceNow() {
  const tip = await trpc("get_tip_header", []);
  const number = BigInt(tip.epoch) & 0xffffffn;
  return (0x20n << 56n) | (1n << 40n) | number;
}

const G3 = config2of3(["A", "B", "C"]);
state.groups.G3 = G3;

const outputs = [];
const CK = (n) => BigInt(n) * 100000000n;
if (plan === "t3t9") {
  const since = await epochSinceNow();
  state.sinceEpochT3 = "0x" + since.toString(16);
  for (const dep of ["genesis", "d2024", "v2"]) {
    outputs.push({ label: `T3-${dep}-20`, dep, group: "G3", since: null, capacity: CK(500) });
    outputs.push({ label: `T3-${dep}-28`, dep, group: "G3", since: "0x" + since.toString(16), capacity: CK(500) });
  }
  outputs.push({ label: "T9-d2024-20", dep: "d2024", group: "G3", since: null, capacity: CK(300) });
} else if (plan === "more") {
  state.groups.G10old = config2of3(["A", "B", "L"]);
  state.groups.G10new = config2of3(["A", "B", "D"]);
  // T6 cancel: a proposal spending two cells; the cancel spends one of them.
  outputs.push({ label: "T6-d2024-20-a", dep: "d2024", group: "G3", since: null, capacity: CK(200) });
  outputs.push({ label: "T6-d2024-20-b", dep: "d2024", group: "G3", since: null, capacity: CK(200) });
  // T7 race, three rounds (one cell each), on the 2024 deployment.
  for (const r of [1, 2, 3]) outputs.push({ label: `T7-d2024-20-r${r}`, dep: "d2024", group: "G3", since: null, capacity: CK(200) });
  // T8 stale detection: one cell, two proposals.
  outputs.push({ label: "T8-v2-20", dep: "v2", group: "G3", since: null, capacity: CK(200) });
  // T10 sweep: three cells of the old group (A, B, L) on 2024.
  for (const i of [1, 2, 3]) outputs.push({ label: `T10-d2024-20-${i}`, dep: "d2024", group: "G10old", since: null, capacity: CK(150) });
} else if (plan === "humans") {
  state.groups.G11 = config2of3(["N", "A", "B"]);
  state.groups.G12 = config2of3(["U", "A", "B"]);
  // T11 (Neuron): v2 with A's signature already in (Neuron completes and broadcasts), v2 unsigned (Neuron signs first
  // and exports; the harness adds A and sends), and genesis with A's signature already in (optional).
  outputs.push({ label: "T11-v2-presigned", dep: "v2", group: "G11", since: null, capacity: CK(300) });
  outputs.push({ label: "T11-v2-unsigned", dep: "v2", group: "G11", since: null, capacity: CK(300) });
  outputs.push({ label: "T11-genesis-presigned", dep: "genesis", group: "G11", since: null, capacity: CK(300) });
  // T12 (UTXO Global extension): one proposal per deployment; 2024 is the main one.
  for (const dep of ["d2024", "genesis", "v2"]) outputs.push({ label: `T12-${dep}`, dep, group: "G12", since: null, capacity: CK(300) });
  // T7: two more race rounds on 2024.
  for (const r of ["r4", "r5"]) outputs.push({ label: `T7-d2024-20-${r}`, dep: "d2024", group: "G3", since: null, capacity: CK(200) });
} else if (plan === "gaps") {
  const K = (n) => [...Array(n).keys()].map((i) => `G3K${i}`);
  state.groups.GZ = config2of3(["Z1", "Z2", "Z3"]); // G-04: members whose own addresses hold 0 CKB
  state.groups.G11 = configMofN(K(11), 2); // G-03: 2-of-11
  state.groups.G15 = configMofN(K(15), 9); // G-03: 9-of-15
  state.groups.G13 = config2of3(["K13", "A", "B"]); // G-13: K13 signs from a ckb-cli keystore account
  outputs.push({ label: "G04-d2024", dep: "d2024", group: "GZ", since: null, capacity: CK(300) });
  outputs.push({ label: "G03-genesis-2of11", dep: "genesis", group: "G11", since: null, capacity: CK(300) });
  outputs.push({ label: "G03-genesis-9of15", dep: "genesis", group: "G15", since: null, capacity: CK(400) });
  outputs.push({ label: "G03-d2024-2of11", dep: "d2024", group: "G11", since: null, capacity: CK(300) });
  outputs.push({ label: "G03-v2-9of15", dep: "v2", group: "G15", since: null, capacity: CK(400) });
  outputs.push({ label: "G13-d2024", dep: "d2024", group: "G13", since: null, capacity: CK(300) });
  outputs.push({ label: "G06-d2024-ckb", dep: "d2024", group: "G3", since: null, capacity: CK(1000) });
} else {
  throw new Error("unknown plan");
}

const F = keyInfo("F");
const signer = new ccc.SignerCkbPrivateKey(cl, privOf("F"));
const tx = ccc.Transaction.from({ outputs: [], outputsData: [] });
for (const o of outputs) {
  const cfg = state.groups[o.group];
  o.lock = multisigLock(o.dep, cfg, o.since == null ? undefined : BigInt(o.since));
  tx.addOutput({ capacity: o.capacity, lock: o.lock }, "0x");
}
await tx.completeInputsByCapacity(signer);
await tx.completeFeeBy(signer, 1000n);
const signed = await signer.signTransaction(tx);
const res = await sendTx(signed);
const record = { utc: nowIso(), plan, funder: F.address, send: { ok: res.ok, hash: res.hash, error: res.error, sentUtc: res.sentUtc }, tx: res.rpcTx };
if (!res.ok) {
  writeRaw(`fund-${plan}.json`, record);
  console.error("send failed", JSON.stringify(res.error));
  process.exit(1);
}
console.log("sent", res.hash, EXPLORER(res.hash));
record.commit = await waitCommit(res.hash, { sentMs: res.sentMs });
console.log("commit", JSON.stringify(record.commit));
outputs.forEach((o, i) => {
  state.cells[o.label] = {
    label: o.label, deployment: o.dep, group: o.group, since: o.since,
    lock: { codeHash: o.lock.codeHash, hashType: o.lock.hashType, args: o.lock.args },
    argsBytes: (o.lock.args.length - 2) / 2,
    address: addressOf(o.lock), outPoint: { txHash: res.hash, index: i }, capacity: o.capacity.toString(), fundedBy: res.hash,
  };
  console.log(o.label, addressOf(o.lock), ckbStr(o.capacity), "CKB", `${res.hash}:${i}`);
});
state.txs[`fund-${plan}`] = { hash: res.hash, explorer: EXPLORER(res.hash), commit: record.commit };
saveState(state);
writeRaw(`fund-${plan}.json`, record);
