// T12 test page: asks UTXO Global's wallet extension, through CCC (@ckb-ccc/utxo-global 1.2.8, the signer UTXO Global's
// own multisig site uses), to sign a testnet multisig transaction as one member (U), then checks the signature against
// the message CCC computes for the multisig lock, adds the proposer A's signature (made with ckb-cli beforehand),
// sends it to testnet and waits for commit. Every result is posted to the local server, which saves it.
import { ccc } from "@ckb-ccc/core";
import { UtxoGlobal } from "@ckb-ccc/utxo-global";
import { txForExtension, readonlyFor, analyze, assembleFinal } from "./core.js";

const { SignerCkb } = UtxoGlobal;
const $ = (id) => document.getElementById(id);
const log = (msg, cls = "") => {
  const line = document.createElement("div");
  line.className = cls;
  line.textContent = `${new Date().toISOString()}  ${msg}`;
  $("log").appendChild(line);
};
const client = new ccc.ClientPublicTestnet({ url: "https://testnet.ckb.dev/", fallbacks: ["https://testnet.ckbapp.dev/"] });
let data, signer;

async function post(kind, body) {
  try {
    await fetch("/result", { method: "POST", headers: { "content-type": "application/json", "x-ringi-token": window.RINGI_TOKEN }, body: JSON.stringify({ kind, ...body }) });
  } catch (e) {
    log(`could not save the result locally: ${e}`, "bad");
  }
}

async function connect() {
  if (!window.utxoGlobal?.ckbSigner) {
    log("UTXO Global's provider (window.utxoGlobal.ckbSigner) is not on this page: is the extension installed and enabled?", "bad");
    await post("connect", { ok: false, error: "no window.utxoGlobal.ckbSigner" });
    return;
  }
  signer = new SignerCkb(client, window.utxoGlobal.ckbSigner);
  try {
    await signer.connect();
    const addr = await signer.getAddressObj();
    const pub = await signer.getPublicKey();
    const connected = { address: addr.toString(), args: addr.script.args, publicKey: pub, blake160: ccc.hashCkbShort(pub) };
    const ok = connected.args === data.expectedMemberU.blake160;
    $("who").textContent = `${connected.address} (lock args ${connected.args})`;
    log(`connected: ${connected.address}; expected member U ${data.expectedMemberU.blake160}: ${ok ? "MATCH" : "DIFFERENT KEY"}`, ok ? "good" : "bad");
    await post("connect", { ok, connected, expected: data.expectedMemberU });
  } catch (e) {
    log(`connect failed: ${e.message ?? e}`, "bad");
    await post("connect", { ok: false, error: String(e.message ?? e) });
  }
}

async function signAs(dep) {
  const p = data.proposals[dep];
  const r = { deployment: dep, utcStart: new Date().toISOString(), proposalTxHash: p.txHash, expectedMessage: p.message };
  try {
    if (!signer) throw new Error("connect first");
    const tx = await txForExtension(client, p);
    const ro = readonlyFor(client, data, p);
    const info = await ro.getSignInfo(tx, ccc.Script.from(p.input.lock));
    r.messageHere = info.message;
    r.messageMatchesFile = info.message === p.message;
    log(`${dep}: message ${info.message} (${r.messageMatchesFile ? "matches the file" : "DIFFERS from the file"}); asking the extension to sign...`);
    const t0 = performance.now();
    const signed = await signer.signOnlyTransaction(tx);
    r.extensionMs = Math.round(performance.now() - t0);
    const sigU = await analyze(client, data, p, tx, signed, r);
    if (!sigU) {
      log(`${dep}: FAIL: no returned signature recovers to U over the multisig message (returned lock ${r.returnedLockBytes} bytes). Saved.`, "bad");
      await post("sign", r);
      return;
    }
    log(`${dep}: the extension's signature recovers to U over the multisig message: PASS (${r.extensionMs} ms incl. approval)`, "good");
    const final = assembleFinal(data, p, tx, [sigU, p.sigA.signature]);
    r.cccSignaturesCount = await ro.getSignaturesCount(final);
    r.finalTxHash = final.hash();
    r.sentUtc = new Date().toISOString();
    const hash = await client.sendTransaction(final, "passthrough");
    r.sentHash = hash;
    log(`${dep}: sent ${hash}; waiting for commit...`, "good");
    await post("sign", r);
    for (let i = 0; i < 180; i++) {
      const st = await client.getTransaction(hash);
      if (st?.status === "committed") {
        r.committedUtc = new Date().toISOString();
        r.blockNumber = st.blockNumber?.toString();
        log(`${dep}: COMMITTED in block ${r.blockNumber}: https://testnet.explorer.nervos.org/transaction/${hash}`, "good");
        break;
      }
      if (st?.status === "rejected") {
        r.rejected = st.reason;
        log(`${dep}: rejected: ${st.reason}`, "bad");
        break;
      }
      await new Promise((res) => setTimeout(res, 2000));
    }
    await post("commit", r);
  } catch (e) {
    r.error = String(e?.message ?? e);
    log(`${dep}: error: ${r.error}`, "bad");
    await post("sign", r);
  }
}

async function main() {
  data = await (await fetch("/proposals.json")).json();
  $("expected").textContent = `${data.expectedMemberU.address} (lock args ${data.expectedMemberU.blake160})`;
  for (const [dep, p] of Object.entries(data.proposals)) {
    const row = document.createElement("div");
    row.className = "row";
    const title = document.createElement("b");
    title.textContent = dep === "d2024" ? "2024 deployment (the main test)" : `${dep} deployment`;
    const info = document.createElement("div");
    info.textContent = `multisig ${p.address}; pays 100 testnet CKB to a test address; proposal ${p.txHash}; message ${p.message}`;
    const b = document.createElement("button");
    b.textContent = `2. Sign as U with the extension, check, send (${dep})`;
    b.onclick = () => signAs(dep);
    row.append(title, info, b);
    $("proposals").appendChild(row);
  }
  $("connect").onclick = connect;
  log("page loaded; proposals read from the local server");
}
main();
