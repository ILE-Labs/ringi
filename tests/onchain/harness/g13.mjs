// G-13: a 2024 2-of-3 spend where member K13 signs from a ckb-cli keystore account (`--from-account`), not a key file.
// Windows: ckb-cli v2.0.0 reads the password through rpassword 3.0.2, which needs a console; a piped password fails
// ("The handle is invalid. (os error 6)", seen at 20:28Z). So the keystore step runs on a Linux host over ssh
// (RINGI_V1_SSH_HOST), in a throwaway folder in its home (RINGI_V1_SSH_DIR, default ringi-v1), with ckb-cli v2.0.0
// for Linux (SHA-256 checked) at <folder>/bin/ckb-cli, CKB_CLI_HOME inside that folder, and the password typed at ckb-cli's prompt through a pseudo-terminal (g13_pty.py).
// A signs with a key file here. The harness assembles, sends and waits.
// Criterion (stated before the run): the keystore signature recovers to K13 over CCC's message, and the spend commits.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { client, keyInfo, keyFile, writeRaw, nowIso, assemble, memberOrder, recoverBlake160, HERE } from "./lib.mjs";
import { loadState, saveState } from "./state.mjs";
import { buildProposal, signMembers, sendAndWait, toRpc } from "./spend.mjs";

const cl = client();
const state = loadState();
const cell = state.cells["G13-d2024"];
const config = state.groups.G13;
const P = await buildProposal({ cl, dep: "d2024", config, inputs: [cell.outPoint], outputs: [{ capacity: 100n * 100000000n, lock: keyInfo("F").lock }], changeLock: cell.lock });
const rec = { utcStart: nowIso(), group: { names: config.names, address: cell.address }, message: P.message, txHash: P.tx.hash() };
const HOST = process.env.RINGI_V1_SSH_HOST;
if (!HOST) throw new Error("set RINGI_V1_SSH_HOST to a Linux host you can reach with ssh");
const REMOTE = process.env.RINGI_V1_SSH_DIR || "ringi-v1";
const ssh = (cmd) => execFileSync("ssh", ["-o", "BatchMode=yes", HOST, cmd], { encoding: "utf8", timeout: 180000 });
execFileSync("scp", ["-o", "BatchMode=yes", keyFile("K13"), path.join(HERE, "g13_pty.py"), `${HOST}:${REMOTE}/`], { timeout: 60000 });
const raw = ssh(`cd ${REMOTE} && chmod 600 K13.key && python3 -I g13_pty.py "$HOME/${REMOTE}/work" "$HOME/${REMOTE}/bin/ckb-cli" "$HOME/${REMOTE}/K13.key" ${P.message}; rm -f K13.key`);
const r = JSON.parse(raw.trim().split("\n").pop());
rec.server = { host: "a Linux x86_64 server", ckbCli: r.ckb_cli_version, utc: r.utc, lockArg: r.lock_arg, importOutput: r.import.output, importTyped: r.import.typed, accountList: r.account_list, signCommand: r.sign_command };
const jsonIn = (s) => { const i = s.indexOf("{"); const j = s.lastIndexOf("}"); return i >= 0 && j > i ? JSON.parse(s.slice(i, j + 1)) : null; };
const ptyOut = jsonIn(r.sign_pty.output);
rec.signPty = { exit: r.sign_pty.exit, typed: r.sign_pty.typed, transcript: r.sign_pty.output, signature: ptyOut?.signature ?? null };
rec.signPiped = r.sign_piped;
rec.signWrongPassword = { exit: r.sign_wrong_password.exit, transcript: r.sign_wrong_password.output };
const sigK = rec.signPty.signature;
rec.keystoreSignatureRecoversTo = sigK ? recoverBlake160(P.message, sigK) : null;
rec.keystoreSignatureValid = rec.keystoreSignatureRecoversTo === keyInfo("K13").blake160;
if (rec.keystoreSignatureValid) {
  const sigA = signMembers(["A"], P.message, "G13/ckb-cli.jsonl")[0];
  const final = assemble(P.tx, P.position, config, memberOrder(config, P.message, [sigK, sigA.signature]));
  rec.sigA = sigA;
  rec.cccSignaturesCount = await P.signer.getSignaturesCount(final);
  rec.send = await sendAndWait(cl, final, { position: P.position });
  rec.finalTx = toRpc(final);
}
rec.pass = rec.keystoreSignatureValid && rec.send?.commit?.status === "committed";
writeRaw("G13/result.json", rec);
state.g13 = { pass: rec.pass, send: rec.send?.send ?? null, explorer: rec.send?.explorer ?? null, commit: rec.send?.commit ?? null };
saveState(state);
console.log("import:", rec.server.importOutput.replace(/\r/g, "").split("\n").filter(Boolean).slice(0, 6).join(" | "));
console.log("sign (pty): exit", rec.signPty.exit, "typed", JSON.stringify(rec.signPty.typed), "signature", sigK?.slice(0, 20), "-> K13:", rec.keystoreSignatureValid);
console.log("sign (pipe): exit", rec.signPiped.exit, (rec.signPiped.stderr || rec.signPiped.stdout).trim().slice(0, 200));
console.log("sign (wrong password): exit", rec.signWrongPassword.exit, rec.signWrongPassword.transcript.replace(/\r/g, "").trim().slice(-200));
console.log("spend", rec.send?.send?.hash, rec.send?.commit?.status, "block", rec.send?.commit?.blockNumber, "PASS", rec.pass);
