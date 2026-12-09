// T1: confirm the testnet (and, read-only, mainnet) code hashes and cell deps of the three multisig deployments.
// For each deployment, read the dep group cell, decode its out points, read each member cell, and find the cell whose
// type script hash (hash_type "type") or data hash (hash_type "data1") equals the code hash. Records block numbers.
// Usage: node t1-deployments.mjs
import { ccc, rpc, RPC_TESTNET, RPC_MAINNET, ckbHash, hex, unhex, writeRaw, nowIso } from "./lib.mjs";

const NETS = {
  testnet: {
    url: RPC_TESTNET,
    deps: {
      genesis: ["0x5c5069eb0857efc65e1bca0c07df34c31663b3622fd3876c876320fc9634e2a8", "type", "0xf8de3bb47d055cdf460d93a2a6e1b05f7432f9777c8c474abf4eec1d4aee5d37", 1],
      "2024": ["0x765b3ed6ae264b335d07e73ac332bf2c0f38f8d3340ed521cb447b4c42dd5f09", "type", "0xf2013f123b2cb745e3fdf5c935a3925647496f88090503eef58332a9245b4172", 0],
      v2: ["0x36c971b8d41fbd94aabca77dc75e826729ac98447b46f91e00796155dddb0d29", "data1", "0x2eefdeb21f3a3edf697c28a52601b4419806ed60bb427420455cc29a090b26d5", 0],
    },
  },
  mainnet: {
    url: RPC_MAINNET,
    deps: {
      genesis: ["0x5c5069eb0857efc65e1bca0c07df34c31663b3622fd3876c876320fc9634e2a8", "type", "0x71a7ba8fc96349fea0ed3a5c47992e3b4084b031a42264a018e0072e8172e46c", 1],
      "2024": ["0xd1a9f877aed3f5e07cb9c52b61ab96d06f250ae6883cc7f0a2423db0976fc821", "type", "0x44be4f4feda80c0e41783ab10e191df3b2bb5c3731b0970c916dbec385dcdc60", 0],
      v2: ["0x36c971b8d41fbd94aabca77dc75e826729ac98447b46f91e00796155dddb0d29", "data1", "0x6888aa39ab30c570c2c30d9d5684d3769bf77265a7973211a3c087fe8efbf738", 0],
    },
  },
};

function outPointVec(dataHex) {
  const b = unhex(dataHex);
  const n = new DataView(b.buffer, b.byteOffset).getUint32(0, true);
  const ops = [];
  for (let i = 0; i < n; i++) {
    const o = 4 + 36 * i;
    ops.push({ tx_hash: hex(b.slice(o, o + 32)), index: "0x" + new DataView(b.buffer, b.byteOffset + o + 32).getUint32(0, true).toString(16) });
  }
  return ops;
}

async function blockOf(url, txHash) {
  const t = await rpc(url, "get_transaction", [txHash]);
  const bn = t?.tx_status?.block_number;
  let ts = null;
  if (t?.tx_status?.block_hash) {
    const h = await rpc(url, "get_header", [t.tx_status.block_hash]);
    ts = new Date(Number(BigInt(h.timestamp))).toISOString();
  }
  return { status: t?.tx_status?.status, blockNumber: bn != null ? Number(BigInt(bn)) : null, blockTimestampUtc: ts };
}

const out = { utc: nowIso(), cccVersion: "1.24.0", nets: {} };
for (const [net, { url, deps }] of Object.entries(NETS)) {
  out.nets[net] = { rpc: url, tip: null, deployments: {} };
  const tip = await rpc(url, "get_tip_header", []);
  out.nets[net].tip = { number: Number(BigInt(tip.number)), timestampUtc: new Date(Number(BigInt(tip.timestamp))).toISOString() };
  for (const [name, [codeHash, hashType, depTx, depIndex]] of Object.entries(deps)) {
    const depOp = { tx_hash: depTx, index: "0x" + depIndex.toString(16) };
    const dep = await rpc(url, "get_live_cell", [depOp, true]);
    const r = { codeHash, hashType, cellDep: { out_point: depOp, dep_type: "dep_group" }, depGroupStatus: dep.status, depGroupTx: await blockOf(url, depTx), members: [], codeCell: null };
    if (dep.status === "live") {
      for (const op of outPointVec(dep.cell.data.content)) {
        const c = await rpc(url, "get_live_cell", [op, true]);
        const data = c.cell?.data?.content ?? "0x";
        const dataHash = hex(ckbHash(unhex(data)));
        const type = c.cell?.output?.type;
        const typeHash = type ? ccc.Script.from({ codeHash: type.code_hash, hashType: type.hash_type, args: type.args }).hash() : null;
        const m = { out_point: op, status: c.status, dataBytes: unhex(data).length, dataHash, type, typeHash, tx: await blockOf(url, op.tx_hash) };
        r.members.push(m);
        if ((hashType === "type" && typeHash === codeHash) || (hashType !== "type" && dataHash === codeHash)) r.codeCell = m;
      }
    }
    r.confirmed = r.depGroupStatus === "live" && r.codeCell != null && r.codeCell.status === "live";
    out.nets[net].deployments[name] = r;
    console.log(net, name, "dep group", dep.status, "code cell found:", !!r.codeCell, r.codeCell ? `${r.codeCell.dataBytes} bytes, data hash ${r.codeCell.dataHash}, block ${r.codeCell.tx.blockNumber}` : "");
  }
}
// Same binary on both networks?
for (const name of ["genesis", "2024", "v2"]) {
  const t = out.nets.testnet.deployments[name].codeCell?.dataHash;
  const m = out.nets.mainnet.deployments[name].codeCell?.dataHash;
  out[`sameBinary_${name}`] = t != null && t === m;
  console.log(`same binary on testnet and mainnet, ${name}:`, t === m, t, m);
}
console.log("written", writeRaw("T1-deployments.json", out));
