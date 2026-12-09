// Stage 4, track V1: shared harness code. Testnet only for transactions; mainnet only for read-only RPC.
// CCC (@ckb-ccc/core 1.24.0, pinned in package-lock.json) builds and checks; ckb-cli v2.0.0 signs (P2); RPC sends.
// Private keys live only in a work folder outside the repository (SCRATCH/keys; set RINGI_V1_WORK). ckb-cli always
// runs with CKB_CLI_HOME in that folder.

import { ccc } from "@ckb-ccc/core";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { blake2b } from "@noble/hashes/blake2.js";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export { ccc };

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const STAGE4 = path.resolve(HERE, "..");
export const RAW = path.join(STAGE4, "raw");
export const SCRATCH = process.env.RINGI_V1_WORK || path.join(os.tmpdir(), "ringi-v1");
export const KEYS = path.join(SCRATCH, "keys");
export const CKB_CLI = path.join(SCRATCH, "bin", "ckb-cli.exe");
export const CKB_CLI_HOME = path.join(SCRATCH, "ckb-cli-home");
export const WORK = path.join(SCRATCH, "work");

export const RPC_TESTNET = "https://testnet.ckb.dev/rpc";
export const RPC_MAINNET = "https://mainnet.ckb.dev/rpc";
export const UA = "research-check/1.0";
export const EXPLORER = (h) => `https://testnet.explorer.nervos.org/transaction/${h}`;

// The three multisig deployments on testnet, as CCC 1.24.0 lists them (clientPublicTestnet.advanced.ts) and as
// T1 confirmed them against a testnet node (raw/T1-deployments.json).
export const DEPLOYMENTS = {
  genesis: {
    name: "genesis",
    codeHash: "0x5c5069eb0857efc65e1bca0c07df34c31663b3622fd3876c876320fc9634e2a8",
    hashType: "type",
    cellDep: {
      outPoint: { txHash: "0xf8de3bb47d055cdf460d93a2a6e1b05f7432f9777c8c474abf4eec1d4aee5d37", index: 1 },
      depType: "depGroup",
    },
  },
  d2024: {
    name: "2024",
    codeHash: "0x765b3ed6ae264b335d07e73ac332bf2c0f38f8d3340ed521cb447b4c42dd5f09",
    hashType: "type",
    cellDep: {
      outPoint: { txHash: "0xf2013f123b2cb745e3fdf5c935a3925647496f88090503eef58332a9245b4172", index: 0 },
      depType: "depGroup",
    },
  },
  v2: {
    name: "v2",
    codeHash: "0x36c971b8d41fbd94aabca77dc75e826729ac98447b46f91e00796155dddb0d29",
    hashType: "data1",
    cellDep: {
      outPoint: { txHash: "0x2eefdeb21f3a3edf697c28a52601b4419806ed60bb427420455cc29a090b26d5", index: 0 },
      depType: "depGroup",
    },
  },
};

export const SIGHASH = {
  codeHash: "0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8",
  hashType: "type",
};

// ---------- small helpers ----------

export const nowIso = () => new Date().toISOString();
export const hex = (b) => "0x" + Buffer.from(b).toString("hex");
export const unhex = (h) => Uint8Array.from(Buffer.from(h.replace(/^0x/, ""), "hex"));
export const ckbHash = (data) =>
  blake2b(data, { dkLen: 32, personalization: new TextEncoder().encode("ckb-default-hash") });
export const blake160 = (data) => ckbHash(data).slice(0, 20);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const ckbStr = (shannons) => {
  const s = BigInt(shannons);
  const neg = s < 0n;
  const a = neg ? -s : s;
  const whole = a / 100000000n;
  const frac = (a % 100000000n).toString().padStart(8, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${whole}${frac ? "." + frac : ""}`;
};

export function writeRaw(name, data) {
  fs.mkdirSync(RAW, { recursive: true });
  const file = path.join(RAW, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    typeof data === "string" ? data : JSON.stringify(data, (k, v) => (typeof v === "bigint" ? v.toString() : v), 2) + "\n",
  );
  return file;
}

export function appendRaw(name, line) {
  fs.mkdirSync(RAW, { recursive: true });
  const file = path.join(RAW, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, line.endsWith("\n") ? line : line + "\n");
}

// ---------- JSON-RPC ----------

let rpcCalls = 0;
export const rpcCount = () => rpcCalls;

export class RpcError extends Error {
  constructor(method, error) {
    super(`${method}: ${JSON.stringify(error)}`);
    this.rpcError = error;
  }
}

export async function rpc(url, method, params = [], { retries = 3 } = {}) {
  for (let attempt = 0; ; attempt++) {
    rpcCalls += 1;
    let res;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", "user-agent": UA },
        body: JSON.stringify({ id: rpcCalls, jsonrpc: "2.0", method, params }),
      });
    } catch (e) {
      if (attempt < retries) {
        await sleep(1000 * (attempt + 1));
        continue;
      }
      throw e;
    }
    const text = await res.text();
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      if (attempt < retries) {
        await sleep(1000 * (attempt + 1));
        continue;
      }
      throw new Error(`${method}: HTTP ${res.status} ${text.slice(0, 300)}`);
    }
    if (body.error) throw new RpcError(method, body.error);
    return body.result;
  }
}

export const trpc = (method, params, opts) => rpc(RPC_TESTNET, method, params, opts);
export const mrpc = (method, params, opts) => rpc(RPC_MAINNET, method, params, opts);

export function client() {
  return new ccc.ClientPublicTestnet({ url: "https://testnet.ckb.dev/", fallbacks: ["https://testnet.ckbapp.dev/"] });
}

// ---------- keys (throwaway, scratch only) ----------

export function newKey(name) {
  fs.mkdirSync(KEYS, { recursive: true });
  const file = path.join(KEYS, `${name}.key`);
  if (fs.existsSync(file)) throw new Error(`key ${name} exists`);
  let priv;
  do {
    priv = crypto.randomBytes(32);
  } while (!secp256k1.utils.isValidSecretKey(priv));
  fs.writeFileSync(file, Buffer.from(priv).toString("hex") + "\n", { mode: 0o600 });
  return keyInfo(name);
}

export const keyFile = (name) => path.join(KEYS, `${name}.key`);
export const keyExists = (name) => fs.existsSync(keyFile(name));

export function keyInfo(name) {
  const priv = unhex(fs.readFileSync(keyFile(name), "utf8").trim());
  const pub = secp256k1.getPublicKey(priv, true);
  const h160 = hex(blake160(pub));
  const lock = ccc.Script.from({ ...SIGHASH, args: h160 });
  const address = ccc.Address.fromScript(lock, client()).toString();
  return { name, pubkey: hex(pub), blake160: h160, lock, address };
}

export function privOf(name) {
  return hex(unhex(fs.readFileSync(keyFile(name), "utf8").trim()));
}

// ---------- the multisig config and scripts ----------

// config: { members: [blake160 hex...], threshold, requireFirstN }
export function multisigWitness(config, signatures = []) {
  return ccc.MultisigCkbWitness.from({
    publicKeyHashes: config.members,
    threshold: config.threshold,
    mustMatch: config.requireFirstN ?? 0,
    signatures,
  });
}

// The 4 + 20N byte multisig script (S || R || M || N || key hashes).
export function multisigScriptBytes(config) {
  return multisigWitness(config).toBytes();
}

export function configHash(config) {
  return hex(blake160(multisigScriptBytes(config)));
}

// since: undefined for 20-byte args, or a bigint/number since value for 28-byte args.
export function multisigLock(deployment, config, since) {
  const d = DEPLOYMENTS[deployment];
  const args = multisigWitness(config).scriptArgs(since == null ? undefined : since);
  return ccc.Script.from({ codeHash: d.codeHash, hashType: d.hashType, args: hex(args) });
}

export function readonlySigner(cl, deployment, config, since) {
  const d = DEPLOYMENTS[deployment];
  return new ccc.SignerMultisigCkbReadonly(
    cl,
    { publicKeyHashes: config.members, threshold: config.threshold, mustMatch: config.requireFirstN ?? 0 },
    {
      since: since == null ? undefined : since,
      scriptInfos: [{ codeHash: d.codeHash, hashType: d.hashType, cellDeps: [{ cellDep: d.cellDep }] }],
    },
  );
}

export const addressOf = (script) => ccc.Address.fromScript(script, client()).toString();

// ---------- signing through ckb-cli (P2, the blind path) ----------

// Runs: ckb-cli util sign-message --privkey-path <key> --message <msg> --recoverable --output-format json --local-only
// Returns { signature, command, stdout, utc }. The command line recorded uses a placeholder for the scratch folder.
export function signP2(keyName, message, { logName } = {}) {
  if (!/^0x[0-9a-f]{64}$/.test(message)) throw new Error(`bad message ${message}`);
  const args = [
    "util",
    "sign-message",
    "--privkey-path",
    keyFile(keyName),
    "--message",
    message,
    "--recoverable",
    "--output-format",
    "json",
    "--local-only",
  ];
  const utc = nowIso();
  const stdout = execFileSync(CKB_CLI, args, {
    cwd: WORK,
    env: { ...process.env, CKB_CLI_HOME },
    encoding: "utf8",
  });
  const out = JSON.parse(stdout);
  const command = `CKB_CLI_HOME=<scratch>/ckb-cli-home ckb-cli ${args
    .map((a) => (a === keyFile(keyName) ? `<scratch>/keys/${keyName}.key` : a))
    .join(" ")}`;
  if (logName) appendRaw(logName, JSON.stringify({ utc, key: keyName, message, command, stdout: out }));
  return { signature: out.signature, recoverable: out.recoverable, command, stdout: out, utc };
}

// Independent recovery check (@noble/curves): which blake160 does a 65-byte signature recover to over message?
export function recoverBlake160(message, signature) {
  const s = unhex(signature);
  if (s.length !== 65) throw new Error(`signature length ${s.length}`);
  const sig = secp256k1.Signature.fromBytes(s.slice(0, 64), "compact").addRecoveryBit(s[64]);
  const pub = sig.recoverPublicKey(unhex(message)).toBytes(true);
  return hex(blake160(pub));
}

export function isLowS(signature) {
  const s = unhex(signature);
  const sig = secp256k1.Signature.fromBytes(s.slice(0, 64), "compact");
  return sig.s <= secp256k1.Point.Fn.ORDER / 2n;
}

// The high-s twin of a signature: s' = n - s, recovery id parity flipped. The lock accepts both (Sigsheet X4).
export function highSTwin(signature) {
  const s = unhex(signature);
  const n = secp256k1.Point.Fn.ORDER;
  const sv = BigInt(hex(s.slice(32, 64)));
  const twin = n - sv;
  const out = new Uint8Array(65);
  out.set(s.slice(0, 32), 0);
  out.set(unhex(twin.toString(16).padStart(64, "0")), 32);
  out[64] = s[64] ^ 1;
  return hex(out);
}

// ---------- building, assembling, sending ----------

// Puts the signatures into the group's first witness lock, in the order given (callers pass member order).
export function assemble(txLike, position, config, signatures) {
  // clone(): ccc.Transaction.from() returns the same object for a Transaction, so without it callers would alias.
  const tx = ccc.Transaction.from(txLike).clone();
  const wa = tx.getWitnessArgs(position) ?? ccc.WitnessArgs.from({});
  wa.lock = multisigWitness(config, signatures).toHex();
  tx.setWitnessArgs(position, wa);
  return tx;
}

// Orders signatures by member position after recovering each over the message (the Sigsheet finalize rule).
export function memberOrder(config, message, signatures) {
  const seen = new Map();
  for (const sig of signatures) {
    let who;
    try {
      who = recoverBlake160(message, sig);
    } catch {
      continue;
    }
    const idx = config.members.indexOf(who);
    if (idx < 0 || seen.has(idx)) continue;
    seen.set(idx, sig);
  }
  return [...seen.entries()].sort((a, b) => a[0] - b[0]).map(([, s]) => s);
}

export function txToRpc(tx) {
  return ccc.JsonRpcTransformers ? ccc.JsonRpcTransformers.transactionFrom(tx) : null;
}

export function txSizeBytes(tx) {
  // Serialized molecule size of the transaction (what the fee rate counts, plus 4 bytes for the block's offset).
  return ccc.Transaction.from(tx).toBytes().length;
}

export async function feeOf(cl, tx) {
  const t = ccc.Transaction.from(tx);
  const inCap = await t.getInputsCapacity(cl);
  const outCap = t.getOutputsCapacity();
  return inCap - outCap;
}

export async function sendTx(tx, { validator = "passthrough" } = {}) {
  const t = ccc.Transaction.from(tx);
  const rpcTx = (await import("@ckb-ccc/core/advanced")).JsonRpcTransformers.transactionFrom(t);
  const sentUtc = nowIso();
  const t0 = Date.now();
  try {
    const hash = await trpc("send_transaction", [rpcTx, validator], { retries: 0 });
    return { ok: true, hash, sentUtc, sentMs: t0, rpcTx };
  } catch (e) {
    if (e instanceof RpcError) return { ok: false, error: e.rpcError, sentUtc, sentMs: t0, rpcTx };
    throw e;
  }
}

export async function testAccept(tx) {
  const t = ccc.Transaction.from(tx);
  const rpcTx = (await import("@ckb-ccc/core/advanced")).JsonRpcTransformers.transactionFrom(t);
  try {
    return { ok: true, result: await trpc("test_tx_pool_accept", [rpcTx, "passthrough"], { retries: 0 }) };
  } catch (e) {
    if (e instanceof RpcError) return { ok: false, error: e.rpcError };
    throw e;
  }
}

// Polls get_transaction until committed (or rejected/unknown after a timeout). Records each status change.
export async function waitCommit(hash, { timeoutMs = 600000, pollMs = 1000, sentMs } = {}) {
  const t0 = sentMs ?? Date.now();
  const changes = [];
  let last;
  for (;;) {
    let r;
    try {
      r = await trpc("get_transaction", [hash]);
    } catch (e) {
      r = null;
    }
    const status = r?.tx_status?.status ?? "error";
    if (status !== last) {
      changes.push({ status, utc: nowIso(), msSinceSend: Date.now() - t0, reason: r?.tx_status?.reason ?? null });
      last = status;
    }
    if (status === "committed") {
      const blockHash = r.tx_status.block_hash;
      const header = await trpc("get_header", [blockHash]);
      return {
        status,
        blockNumber: Number(BigInt(r.tx_status.block_number ?? header.number)),
        blockHash,
        blockTimestampUtc: new Date(Number(BigInt(header.timestamp))).toISOString(),
        msSinceSendAtDetection: Date.now() - t0,
        msSendToBlockTimestamp: Number(BigInt(header.timestamp)) - t0,
        changes,
      };
    }
    if (status === "rejected") return { status, reason: r.tx_status.reason, changes };
    if (Date.now() - t0 > timeoutMs) return { status: `timeout(${status})`, changes };
    await sleep(pollMs);
  }
}

export async function getTip() {
  const h = await trpc("get_tip_header", []);
  return { number: Number(BigInt(h.number)), timestampUtc: new Date(Number(BigInt(h.timestamp))).toISOString() };
}

// Live cells of a lock, through the node's indexer.
export async function cellsOf(lock, limit = 100) {
  const script = { code_hash: lock.codeHash, hash_type: lock.hashType, args: lock.args };
  const r = await trpc("get_cells", [{ script, script_type: "lock" }, "asc", `0x${limit.toString(16)}`]);
  return r.objects;
}

export async function balanceOf(lock) {
  const script = { code_hash: lock.codeHash, hash_type: lock.hashType, args: lock.args };
  const r = await trpc("get_cells_capacity", [{ script, script_type: "lock" }]);
  return BigInt(r?.capacity ?? 0);
}
