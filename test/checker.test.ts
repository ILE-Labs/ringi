// Each file is checked in a process of its own, which can do nothing else and is stopped when it takes too much.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";

import { createChecker, type CheckerOptions } from "../src/program/checker.ts";
import { REAL } from "./words/files.ts";
import { fileOf, vector, type Loose } from "./vectors.ts";

const NEVER = new AbortController().signal;

async function answerOf(file: Uint8Array, options: CheckerOptions = {}, signal = NEVER): Promise<Loose> {
  return JSON.parse(new TextDecoder().decode(await createChecker(options)(file, signal)));
}
const worker = (name: string): URL => new URL(`./program/workers/${name}.ts`, import.meta.url);

test("a file goes in, and what Ringi says about it comes out", async () => {
  const words = await answerOf(REAL);
  assert.equal(words.outcome, "shown");
  assert.equal(words.title, "This pays 100 CKB to one address, from the group's money.");
  const refused = await answerOf(fileOf(vector("swapped-config"), "attack.json"));
  assert.deepEqual([refused.outcome, refused.id], ["refused", "multisig-configs.hash"]);
  assert.equal((await answerOf(new Uint8Array())).id, "canonical.json");
});

test("of a mainnet payment nothing comes out except that it's one", async () => {
  for (const id of ["token-consumed", "payment-that-looks-like-change", "genesis-n12-m11-r11"]) {
    const entry = vector(id);
    const words = await answerOf(fileOf(entry, entry.kind === "case" ? "merged.json" : "attack.json"));
    assert.deepEqual(words, {
      outcome: "refused",
      title: "Ringi refuses this file.",
      text: "This payment is for mainnet. This version of Ringi works on testnet only.",
      advice: "",
      id: "network.mainnet",
    });
  }
});

/** What Node gives every program on Windows: https://github.com/libuv/libuv/blob/v1.52.1/src/win/process.c#L50-L62 */
const ON_WINDOWS =
  "HOMEDRIVE HOMEPATH LOGONSERVER PATH SYSTEMDRIVE SYSTEMROOT TEMP USERDOMAIN USERNAME USERPROFILE WINDIR".split(" ");

/** What macOS gives every program: this user's number, their text encoding and their region. */
const ON_MACOS = "__CF_USER_TEXT_ENCODING";

test("the engine's process can read its own code, and do nothing else", async () => {
  process.env.RINGI_TEST_PASSWORD = "secret";
  const { environment, ...answers } = await answerOf(REAL, { worker: worker("curious") });
  delete process.env.RINGI_TEST_PASSWORD;
  const usual = process.platform === "win32" ? ON_WINDOWS : process.platform === "darwin" ? [ON_MACOS] : [];
  assert.deepEqual(environment.filter((name: string) => !usual.includes(name.toUpperCase())), []);
  if (process.platform === "darwin") assert.match(process.env[ON_MACOS] ?? "", /^0x[0-9A-F]+(:(0x)?[0-9A-F]+){2}$/i);
  assert.deepEqual(answers, {
    "read its own code": "done",
    "read this user's files": "ERR_ACCESS_DENIED",
    "read the computer's files": "ERR_ACCESS_DENIED",
    "write a file": "ERR_ACCESS_DENIED",
    "read and write files with SQLite": "ERR_UNKNOWN_BUILTIN_MODULE",
    "start a program": "ERR_ACCESS_DENIED",
    "start a thread": "ERR_ACCESS_DENIED",
    "use the network": "ERR_ACCESS_DENIED",
  });
  assert.ok(!existsSync(new URL("written", worker("curious"))));
});

test("the engine's process can't change V8's settings, some of which write files", async () => {
  assert.equal((await answerOf(REAL, { worker: worker("changing") })).id, "program.failed");
});

test("a check that never ends is stopped, and this process goes on meanwhile", async () => {
  const started = performance.now();
  let ticks = 0;
  const ticking = setInterval(() => (ticks += 1), 20);
  const words = await answerOf(REAL, { worker: worker("stuck"), seconds: 1 });
  clearInterval(ticking);
  assert.equal(words.id, "program.time");
  // The file may be fine. So nobody is sent away for another one.
  assert.doesNotMatch(words.advice, /another file/);
  const seconds = (performance.now() - started) / 1000;
  assert.ok(seconds >= 1 && seconds < 5, `${seconds}`);
  assert.ok(ticks > 10, `${ticks}`);
});

test("a check that takes too much memory ends, and nothing else with it", async () => {
  const hungry = { worker: worker("hungry"), seconds: 60 };
  assert.equal((await answerOf(REAL, { ...hungry, megabytes: 32 })).id, "program.failed");
  assert.equal((await answerOf(REAL, hungry)).id, "all of it");
});

test("half an answer, none, or one that's too long is no answer", async () => {
  for (const name of ["failing", "silent", "missing"]) {
    const words = await answerOf(REAL, { worker: worker(name) });
    assert.deepEqual([words.outcome, words.id], ["refused", "program.failed"], name);
  }
  const wordy = worker("wordy");
  assert.equal((await answerOf(REAL, { worker: wordy, answerMegabytes: 1 })).id, "program.failed");
  assert.equal((await answerOf(REAL, { worker: wordy, answerMegabytes: 3 })).id.length, 2 * 1024 * 1024);
});

test("when nobody waits for the answer any more, the check stops", async () => {
  const waiting = new AbortController();
  const started = performance.now();
  setTimeout(() => waiting.abort(), 300);
  await answerOf(REAL, { worker: worker("stuck"), seconds: 30 }, waiting.signal);
  await answerOf(REAL, { worker: worker("stuck"), seconds: 30 }, waiting.signal);
  assert.ok(performance.now() - started < 5000);
});
