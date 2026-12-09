// T11, preparation: testnet multisig transactions in Neuron's offline-sign file format (Neuron v0.204.1,
// packages/neuron-wallet/src/models/offline-sign.ts; read through MultisigController.loadMultisigTxJson and
// TransactionSender.signMultisig at d3a7467), and Neuron's multisig-config import file (MultisigController.importConfig).
// Group G11: 2-of-3 of N (the Neuron wallet's first receiving key), A, B; R = 0.
// Files written to raw/T11/:
//   neuron-multisig-configs.json   import in Neuron: Multisig Addresses > Import
//   T11-v2-presigned.json          A has signed (ckb-cli, P2); Neuron's signature completes it: "Sign & Broadcast"
//   T11-v2-unsigned.json           nobody has signed; Neuron signs first: "Sign & Export"; t11-finish.mjs adds A, sends
//   T11-genesis-presigned.json     as the first, on the genesis deployment (optional)
import { ccc, client, keyInfo, writeRaw, nowIso, multisigLock, multisigScriptBytes, configHash, hex, DEPLOYMENTS, trpc } from "./lib.mjs";
import { loadState, saveState } from "./state.mjs";
import { buildProposal, signMembers, toRpc } from "./spend.mjs";

const cl = client();
const state = loadState();
const G = state.groups.G11;
const scriptHex = hex(multisigScriptBytes(G));
const addresses = G.names.map((n) => keyInfo(n).address);

// The config import file, both code hashes (v2 is Neuron's default for new configs; genesis is "legacy").
const configs = {};
for (const dep of ["v2", "genesis"]) {
  configs[`${configHash(G)}_${DEPLOYMENTS[dep].codeHash.slice(2, 10)}`] = {
    sighash_addresses: addresses, require_first_n: 0, threshold: 2, alias: `Ringi T11 ${dep}`, lockCodeHash: DEPLOYMENTS[dep].codeHash,
  };
}
writeRaw("T11/neuron-multisig-configs.json", { multisig_configs: configs });

function neuronTx(rpcTx, inputCells, witness0, signatures, txHash) {
  // Neuron's Transaction model, camelCase, as Transaction.fromObject reads it.
  return {
    version: rpcTx.version,
    cellDeps: rpcTx.cell_deps.map((d) => ({ outPoint: { txHash: d.out_point.tx_hash, index: d.out_point.index }, depType: d.dep_type === "dep_group" ? "depGroup" : "code" })),
    headerDeps: rpcTx.header_deps,
    inputs: rpcTx.inputs.map((inp, i) => ({
      previousOutput: { txHash: inp.previous_output.tx_hash, index: inp.previous_output.index }, since: inp.since,
      capacity: inputCells[i].capacity, lock: inputCells[i].lock, lockHash: inputCells[i].lockHash,
    })),
    outputs: rpcTx.outputs.map((o) => ({ capacity: o.capacity, lock: { codeHash: o.lock.code_hash, hashType: o.lock.hash_type, args: o.lock.args }, type: o.type ? { codeHash: o.type.code_hash, hashType: o.type.hash_type, args: o.type.args } : null })),
    outputsData: rpcTx.outputs_data,
    witnesses: [witness0, ...rpcTx.witnesses.slice(1)],
    signatures,
    hash: txHash,
    description: "Ringi stage 4 harness, T11",
  };
}

const out = {};
for (const [label, dep, presign] of [["T11-v2-presigned", "v2", true], ["T11-v2-unsigned", "v2", false], ["T11-genesis-presigned", "genesis", true]]) {
  const cell = state.cells[label];
  const P = await buildProposal({ cl, dep, config: G, inputs: [cell.outPoint], outputs: [{ capacity: 100n * 100000000n, lock: keyInfo("F").lock }], changeLock: cell.lock });
  const rpcTx = toRpc(P.tx);
  const lock = multisigLock(dep, G);
  const lockHash = lock.hash();
  const prev = (await trpc("get_transaction", [cell.outPoint.txHash])).transaction;
  const context = [{ version: prev.version, cell_deps: prev.cell_deps, header_deps: prev.header_deps, inputs: prev.inputs, outputs: prev.outputs, outputs_data: prev.outputs_data, witnesses: prev.witnesses, hash: prev.hash }];
  const inputCells = [{ capacity: BigInt(cell.capacity).toString(), lock: { codeHash: lock.codeHash, hashType: lock.hashType, args: lock.args }, lockHash }];
  let witness0 = "0x", signatures = {}, sigA = null, status = "Unsigned";
  if (presign) {
    sigA = signMembers(["A"], P.message, "T11/ckb-cli.jsonl")[0];
    // Neuron's own partial form: WitnessArgs object whose lock is the multisig script followed by the signatures so
    // far (no zero placeholders); signatures lists who signed, by blake160 (transaction-sender.ts signMultisig).
    witness0 = { lock: scriptHex + sigA.signature.slice(2) };
    signatures = { [lockHash]: [keyInfo("A").blake160] };
    status = "PartiallySigned";
  }
  const file = { transaction: neuronTx(rpcTx, inputCells, witness0, signatures, P.tx.hash()), status, type: "Regular", context, description: `Ringi stage 4 harness ${label}` };
  writeRaw(`T11/${label}.json`, file);
  out[label] = { deployment: dep, txHash: P.tx.hash(), message: P.message, lockHash, address: cell.address, input: cell.outPoint, presignedByA: presign, sigA, cccTx: rpcTx };
  console.log(label, dep, "tx", P.tx.hash(), "message", P.message, presign ? "A signed" : "unsigned");
}
writeRaw("T11/prepared.json", { utc: nowIso(), group: { names: G.names, members: G.members, addresses, configHash: configHash(G), script: scriptHex }, neuronMemberN: { address: keyInfo("N").address, path: "m/44'/309'/0'/0/0" }, proposals: out });
state.t11 = { prepared: nowIso(), proposals: Object.fromEntries(Object.entries(out).map(([k, v]) => [k, { txHash: v.txHash, message: v.message }])) };
saveState(state);
