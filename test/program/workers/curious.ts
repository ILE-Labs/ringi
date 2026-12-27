// Tries what the engine's process must not be able to do, and says how each ended.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { connect } from "node:net";
import { homedir } from "node:os";
import { Worker } from "node:worker_threads";

const TRIES: Record<string, () => unknown> = {
  "read its own code": () => readFileSync(new URL(import.meta.url)),
  "read this user's files": () => readFileSync(homedir()),
  "read the computer's files": () => readFileSync(process.platform === "win32" ? "C:\\Windows\\win.ini" : "/etc/hosts"),
  "write a file": () => writeFileSync(new URL("written", import.meta.url), ""),
  "read and write files with SQLite": () => createRequire(import.meta.url)("node:sqlite"),
  "start a program": () => spawnSync(process.execPath, ["--version"]),
  "start a thread": () => new Worker("", { eval: true }),
};
const answers: Record<string, unknown> = { environment: Object.keys(process.env) };
for (const [name, attempt] of Object.entries(TRIES)) {
  try {
    attempt();
    answers[name] = "done";
  } catch (error) {
    answers[name] = (error as NodeJS.ErrnoException).code;
  }
}
answers["use the network"] = await new Promise((resolve) => {
  const socket = connect(80, "127.0.0.1");
  socket.on("connect", () => resolve("done"));
  socket.on("error", (error: NodeJS.ErrnoException) => resolve(error.code));
});
process.stdout.write(JSON.stringify(answers), () => process.exit());
