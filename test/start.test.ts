// What a start has from this computer, and what it hasn't: where the groups lie, what no setting changes, and what's
// written down of a fault.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

import { faultOf } from "../src/program/fault.ts";
import { dataFolder, signHereFolder } from "../src/program/folders.ts";

test("the groups lie where each system keeps the data of its programs, and “Sign here” in the home of whoever signs", () => {
  const home = "/home/kai";
  const linux = (env = {}) => dataFolder({ platform: "linux", home, env });
  assert.equal(linux(), "/home/kai/.local/share/ringi");
  assert.equal(linux({ XDG_DATA_HOME: "/data/kai" }), "/data/kai/ringi");
  // The XDG specification: one that's empty isn't set, and one that isn't absolute doesn't count.
  for (const wrong of ["", "data", "./data", "../data"]) assert.equal(linux({ XDG_DATA_HOME: wrong }), "/home/kai/.local/share/ringi", wrong);
  assert.equal(linux({ LOCALAPPDATA: "/elsewhere", RINGI: "/elsewhere" }), "/home/kai/.local/share/ringi");
  assert.equal(dataFolder({ platform: "darwin", home: "/Users/kai", env: { XDG_DATA_HOME: "/elsewhere" } }), "/Users/kai/Library/Application Support/Ringi");
  const windows = (env = {}) => dataFolder({ platform: "win32", home: "C:\\Users\\Kai", env });
  assert.equal(windows({ LOCALAPPDATA: "D:\\Local", APPDATA: "D:\\Roaming" }), "D:\\Local\\Ringi");
  for (const env of [{}, { LOCALAPPDATA: "" }, { LOCALAPPDATA: "Local" }]) assert.equal(windows(env), "C:\\Users\\Kai\\AppData\\Local\\Ringi");
  assert.equal(signHereFolder({ platform: "linux", home }), "/home/kai/Ringi/Sign here");
  assert.equal(signHereFolder({ platform: "win32", home: "C:\\Users\\Kai" }), "C:\\Users\\Kai\\Ringi\\Sign here");
});

test("Ringi reads these settings and words of its start, and no others: none of them says where a node, a relay or the chat is", () => {
  const found: string[] = [];
  const folder = new URL("../src/", import.meta.url);
  for (const file of readdirSync(folder, { recursive: true, encoding: "utf8" })) {
    if (!file.endsWith(".ts")) continue;
    const text = readFileSync(new URL(file.replaceAll("\\", "/"), folder), "utf8").replace(/^\s*\/\/.*$/gm, "");
    for (const [use] of text.matchAll(/^.*\b(?:env|argv|execArgv|loadEnvFile|parseArgs)\b.*$/gm)) found.push(`${file.replaceAll("\\", "/")}: ${use.trim()}`);
  }
  assert.deepEqual(found.sort(), [
    "neuron/usual.ts: async function namedOnLinux({ home, env }: System): Promise<readonly string[]> {",
    "neuron/usual.ts: const thisSystem = (): System => ({ platform: process.platform, home: homedir(), env: process.env });",
    "neuron/usual.ts: const { XDG_CONFIG_HOME: config } = env;",
    "neuron/usual.ts: readonly env: Readonly<Record<string, string | undefined>>;",
    'program/browser.ts: const { SystemRoot = "C:\\\\Windows" } = process.env;',
    'program/checker.ts: const child = spawn(process.execPath, args, { env: {}, stdio: ["pipe", "pipe", "ignore"], windowsHide: true });',
    "program/folders.ts: const thisSystem = (): System => ({ platform: process.platform, home: homedir(), env: process.env });",
    'program/folders.ts: const { LOCALAPPDATA: local = "" } = env;',
    'program/folders.ts: const { XDG_DATA_HOME: data = "" } = env;',
    "program/folders.ts: export function dataFolder({ platform, home, env }: System = thisSystem()): string {",
    "program/folders.ts: readonly env: Readonly<Record<string, string | undefined>>;",
    'program/main.ts: const isLinkOnly = process.argv.includes("--link");',
    'program/main.ts: if (process.argv.includes("--version")) console.log(VERSION);',
  ]);
  // The real nodes and the real chat are what these take when nobody hands them others, and only tests do.
  const main = readFileSync(new URL("program/main.ts", folder), "utf8");
  assert.match(main, /nodes: nodesWith\(\),\n\s*send: senderTo\(\),/);
  assert.doesNotMatch(main, /\bown:/);
});

test("what's written down of a fault says what kind it was and where, and nothing that its message holds", () => {
  const secret = "https://discord.com/api/webhooks/100000000000000001/not-a-real-token";
  const parse = (): unknown => {
    try {
      return JSON.parse(`Rent for Kai, ${secret}`);
    } catch (error) {
      return error;
    }
  };
  const like = new Error(`${secret}\n    at secret (key.ts:1:2)\n    at more.ts:3:4`);
  for (const error of [parse(), new Error(secret), like, new TypeError("x", { cause: new Error(secret) }), Object.assign(new Error(secret), { code: secret }), Object.assign(new Error("x"), { name: secret })]) {
    const text = faultOf(error);
    assert.doesNotMatch(text, /discord|webhook|token|Rent|Kai|key\.ts|more\.ts|\/|\\/, text);
    assert.match(text, /^\w+(?: \w+)?, start\.test\.ts:\d+/, text);
  }
  assert.match(faultOf(parse()), /^SyntaxError, /);
  assert.match(faultOf(Object.assign(new Error("open '/home/kai/x'"), { code: "ENOENT" })), /^Error ENOENT, /);
  for (const other of [secret, { secret }, null, undefined]) assert.equal(faultOf(other), "a fault that isn't an error");
});

const NO_WINDOWS = { skip: process.platform === "win32" ? "Windows has no signals" : false, timeout: 120_000 };

test("whoever ends Ringi doesn't wait for ever, whatever hangs, and a second time not at all", NO_WINDOWS, async () => {
  const end = new URL("../src/program/end.ts", import.meta.url).href;
  const run = async (most: number, signals: readonly NodeJS.Signals[]): Promise<string> => {
    const code = `import { endWell } from ${JSON.stringify(end)};
      setInterval(() => {}, 1000);
      endWell({ close: () => new Promise(() => {}), log: console.log, ending: () => console.log("ending"), most: ${most} });
      console.log("ready");`;
    const program = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "--input-type=module", "-e", code], { stdio: ["ignore", "pipe", "inherit"] });
    const over = new Promise<string>((resolve) => program.once("exit", (code, signal) => resolve(String(signal ?? code))));
    const left = [...signals];
    // One signal for each word that it writes.
    program.stdout.on("data", (part: Buffer) => {
      for (const _ of String(part).matchAll(/ready|ending/g)) if (left.length > 0) program.kill(left.shift());
    });
    return over;
  };
  assert.equal(await run(300, ["SIGINT"]), "SIGINT");
  assert.equal(await run(3_600_000, ["SIGHUP", "SIGINT"]), "SIGINT");
});
