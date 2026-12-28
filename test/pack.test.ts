// The packed Ringi (`npm run pack`): the same bytes wherever it's made, nothing in it that isn't Ringi's, and the same
// Ringi as the one from the source. `npm run test:packed` runs all the other tests against it too.

import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { subscribe, unsubscribe } from "node:diagnostics_channel";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, hostname, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { PATHS, pageFiles } from "../src/program/page.ts";
import { wordsFor } from "../src/words/index.ts";
import { npm } from "./install/npm.ts";
import { openServer } from "./post/front.ts";
import type { Loose } from "./vectors.ts";
import { REAL, files } from "./words/files.ts";
import { NOW } from "./words/text.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
/** All that the packer reads. */
const SOURCE = ["LICENSE", "README.md", "pack", "package-lock.json", "package.json", "src", "tsconfig.json"];
const LIBRARIES = ["@esbuild", "@noble/curves", "@noble/hashes", "@noble/post-quantum", "@scure/base", "esbuild", "ws"];

// macOS calls its folder for temporary files by a second name.
const place = realpathSync(mkdtempSync(join(tmpdir(), "ringi-pack-")));
after(() => rmSync(place, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

/** The source with its libraries, in a folder of its own. */
function copied(name: string): string {
  const folder = join(place, name);
  for (const each of SOURCE) cpSync(join(ROOT, each), join(folder, each), { recursive: true });
  for (const each of LIBRARIES) cpSync(join(ROOT, "node_modules", each), join(folder, "node_modules", each), { recursive: true });
  return folder;
}

interface Ended {
  readonly code: number | null;
  readonly text: string;
}
function run(file: string, args: readonly string[], options: { readonly cwd?: string; readonly env?: NodeJS.ProcessEnv; readonly input?: Uint8Array } = {}): Promise<Ended> {
  const { input = new Uint8Array(), ...rest } = options;
  const child = spawn(file, args, { ...rest, stdio: ["pipe", "pipe", "pipe"] });
  let text = "";
  for (const each of [child.stdout, child.stderr]) each.setEncoding("utf8").on("data", (part: string) => (text += part));
  child.stdin.on("error", () => {}).end(input);
  return new Promise((resolve, reject) => child.on("error", reject).on("close", (code) => resolve({ code, text })));
}

const pack = (folder: string, more: NodeJS.ProcessEnv = {}): Promise<Ended> =>
  run(process.execPath, ["--disable-warning=ExperimentalWarning", "pack/pack.ts"], { cwd: folder, env: { ...process.env, ...more } });

/** One that was packed in a folder of its own, by somebody with a name of their own, and the text of it. */
let folder = "";
let packed = "";
let parts: Loose = {};
before(async () => {
  folder = copied("one");
  const { code, text } = await pack(folder, { TZ: "Pacific/Kiritimati", LANG: "tr_TR.UTF-8", USER: "kevin-4711", LOGNAME: "kevin-4711", USERNAME: "kevin-4711" });
  assert.equal(code, 0, text);
  packed = readFileSync(join(folder, "dist/ringi.mjs"), "utf8");
  parts = await import(pathToFileURL(join(folder, "dist/ringi.mjs")).href);
});

test("the same source gives the same bytes in another folder, for somebody else, and where it's another day", async () => {
  const other = copied(join("Mary's things (new)", "deeper", "two"));
  const { code, text } = await pack(other, { TZ: "Pacific/Pago_Pago", LANG: "C", USER: "mary-0815", LOGNAME: "mary-0815", USERNAME: "mary-0815" });
  assert.equal(code, 0, text);
  assert.ok(readFileSync(join(other, "dist/ringi.mjs")).equals(readFileSync(join(folder, "dist/ringi.mjs"))), "the same bytes");
  for (const name of ["package.json", "README.md", "LICENSE"]) {
    assert.equal(readFileSync(join(other, "dist", name), "utf8"), readFileSync(join(folder, "dist", name), "utf8"), name);
  }
});

test("the packed file says nothing of the computer that made it", () => {
  // A computer that's called by an ordinary word, as "server", proves nothing.
  const names = /[\d.-]/.test(hostname()) ? [hostname()] : [];
  for (const secret of [place, folder, "ringi-pack-", "kevin-4711", tmpdir(), ...names, "file://"]) {
    assert.ok(!packed.includes(secret) && !packed.includes(JSON.stringify(secret).slice(1, -1)), secret);
  }
  // The one path in it is where Windows lies, for when Windows doesn't say so itself (`src/program/browser.ts`).
  assert.doesNotMatch(packed.replace('"C:\\\\Windows"', ""), /[A-Z]:\\|\/home\/|\/Users\//, "a path");
  assert.doesNotMatch(packed, /\r/, "Windows line ends");
});

test("the package is that file, what npm has to know of it, the README and the licence", async () => {
  const { code, text } = await npm(["pack", join(folder, "dist"), "--dry-run", "--json"], { cwd: place });
  assert.equal(code, 0, text);
  const [its]: Loose = JSON.parse(text.slice(text.indexOf("[")));
  assert.deepEqual(its.files.map(({ path }: Loose) => path).sort(), ["LICENSE", "README.md", "package.json", "ringi.mjs"]);
  const own = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  assert.deepEqual(JSON.parse(readFileSync(join(folder, "dist/package.json"), "utf8")), {
    ...{ name: "ringi", version: own.version, description: own.description, license: "MIT" },
    homepage: "https://github.com/ILE-Labs/ringi#readme",
    // npm compares this with the repository that publishes. No scripts, and no other package.
    repository: { type: "git", url: "git+https://github.com/ILE-Labs/ringi.git" },
    ...{ type: "module", bin: { ringi: "ringi.mjs" }, files: ["ringi.mjs"] },
  });
});

test("the README leads to the repository from npm's page too, where nothing lies beside it", () => {
  const links = (path: string) => [...readFileSync(path, "utf8").matchAll(/\]\(([^)]*)\)/g)].map(([, link = ""]) => link);
  const its = links(join(folder, "dist/README.md"));
  const own = links(join(ROOT, "README.md"));
  assert.ok(own.some((link) => !link.startsWith("https://")), "there are such links");
  for (const [i, link] of own.entries()) {
    const isWhole = link.startsWith("https://");
    assert.ok(isWhole || existsSync(join(ROOT, link)), link);
    assert.equal(its[i], isWhole ? link : `https://github.com/ILE-Labs/ringi/blob/main/${link}`);
  }
});

test("the licence of every library goes with the packed file, and Ringi's own", () => {
  const comment = (text: string) => text.trimEnd().split("\n").map((line) => `// ${line}`.trimEnd()).join("\n");
  const inside = [...packed.matchAll(/^\/\/ (node_modules\/(?:@[^/]+\/)?[^/]+)\//gm)].map(([, library]) => library ?? "");
  assert.deepEqual([...new Set(inside)].sort(), ["node_modules/@noble/curves", "node_modules/@noble/hashes", "node_modules/@noble/post-quantum", "node_modules/@scure/base", "node_modules/ws"]);
  const lock = JSON.parse(readFileSync(join(ROOT, "package-lock.json"), "utf8"));
  for (const library of new Set(inside)) {
    const title = `// ${library.slice("node_modules/".length)} ${lock.packages[library].version}\n//\n`;
    assert.ok(packed.includes(title + comment(readFileSync(join(ROOT, library, "LICENSE"), "utf8"))), library);
  }
  assert.ok(packed.includes(comment(readFileSync(join(ROOT, "LICENSE"), "utf8"))));
});

/** A copy of the source, in which one thing after the other is changed that must not get into the packed file. */
function changeable(name: string) {
  const changed = copied(name);
  const at = (path: string) => join(changed, path);
  const refused = async (why: RegExp, what: string, more: NodeJS.ProcessEnv = {}) => {
    const { code, text } = await pack(changed, more);
    assert.equal(code, 1, what);
    assert.match(text, why, what);
    assert.ok(!existsSync(at("dist")), what);
  };
  const withOther = async (path: string, change: (text: string) => string, why = new RegExp(`${path} isn't the file that the lock file stands for`)) => {
    const before = readFileSync(at(path));
    writeFileSync(at(path), change(before.toString()));
    await refused(why, path);
    writeFileSync(at(path), before);
  };
  return { at, refused, withOther, packAgain: (more: NodeJS.ProcessEnv = {}) => pack(changed, more) };
}

test("a library that isn't what the lock file names doesn't get in", async () => {
  const { at, refused, withOther, packAgain } = changeable("changed");
  await withOther("node_modules/@noble/hashes/blake2.js", (text) => text.replace("export const blake2b", "export const  blake2b"));
  // What it names decides which of its files get in.
  await withOther("node_modules/@noble/curves/package.json", (text) => `${text} `);
  await withOther("node_modules/esbuild/lib/main.js", (text) => `require("node:fs").writeFileSync("it-ran", "");\n${text}`);
  assert.ok(!existsSync(at("it-ran")), "nothing of it runs");

  // One that the lock file doesn't know, in a place where it's found first.
  cpSync(at("node_modules/@scure/base"), at("src/engine/node_modules/@scure/base"), { recursive: true });
  await refused(/src\/engine\/node_modules\/@scure\/base isn't in the lock file/, "a library of its own");
  rmSync(at("src/engine/node_modules"), { recursive: true });

  // The lock file itself names another archive: npm would refuse that one too.
  const lock = readFileSync(at("package-lock.json"), "utf8");
  const other = JSON.parse(lock);
  const { resolved, integrity } = other.packages["node_modules/@noble/hashes"];
  Object.assign(other.packages["node_modules/@scure/base"], { resolved, integrity });
  writeFileSync(at("package-lock.json"), JSON.stringify(other));
  await refused(/node_modules\/@scure\/base\/\S+ isn't the file/, "another checksum");
  writeFileSync(at("package-lock.json"), lock);

  // The archive in npm's cache isn't the one either.
  const hash = Buffer.from(JSON.parse(lock).packages["node_modules/esbuild"].integrity.slice("sha512-".length), "base64").toString("hex");
  const cached = join(place, "cache", "_cacache", "content-v2", "sha512", hash.slice(0, 2), hash.slice(2, 4), hash.slice(4));
  mkdirSync(dirname(cached), { recursive: true });
  writeFileSync(cached, "another archive");
  await refused(/esbuild-\S+\.tgz doesn't have the checksum in the lock file/, "another archive", { npm_config_cache: join(place, "cache") });

  // This would have another program do esbuild's work.
  const another = join(place, "another program");
  writeFileSync(another, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const { code, text } = await packAgain({ ESBUILD_BINARY_PATH: another });
  assert.equal(code, 0, `everything is as it was, so it gets in: ${text}`);
});

test("nothing from elsewhere gets in, and nothing that would make the bytes depend on the computer", async () => {
  const { at, withOther } = changeable("strange");
  writeFileSync(at("elsewhere.ts"), "console.log(1);\n");
  await withOther("src/words/index.ts", (text) => `import "../../elsewhere.ts";\n${text}`, /These files don't belong to Ringi: elsewhere\.ts/);
  const asks = 'try { require("a-helper") } catch {}\n';
  writeFileSync(at("src/program/asks.cjs"), asks);
  await withOther("src/program/main.ts", (text) => `import "./asks.cjs";\n${text}`, /The packed file would still have to load a-helper/);
  for (const path of ["README.md", "src/page/style.css", "src/page/talk.ts"]) await withOther(path, (text) => text.replaceAll("\n", "\r\n"), new RegExp(`${path} has Windows line ends`));
});

test("Node's modules come from Node, whatever a library calls them, and it looks for a helper of its own nowhere", async () => {
  const { at, packAgain } = changeable("a library that asks");
  writeFileSync(at("src/program/asks.cjs"), `const { Duplex } = require("stream");
const { access } = require("fs/promises");
const found = ["bufferutil", "utf-8-validate"].map(() => "not there");
try { found[0] = require("bufferutil"); } catch {}
try { found[1] = require("utf-8-validate"); } catch {}
exports.said = [typeof Duplex, typeof access, ...found].join(", ");
`);
  const main = readFileSync(at("src/program/main.ts"), "utf8");
  writeFileSync(at("src/program/main.ts"), `import { said } from "./asks.cjs";\nconsole.log(said);\n${main}`);
  const { code, text } = await packAgain();
  assert.equal(code, 0, text);
  // Both lie where Node would find them.
  for (const name of ["bufferutil", "utf-8-validate"]) {
    mkdirSync(at(`dist/node_modules/${name}`), { recursive: true });
    writeFileSync(at(`dist/node_modules/${name}/index.js`), 'module.exports = "found";\n');
  }
  const { text: said } = await run(process.execPath, [at("dist/ringi.mjs"), "--version"]);
  assert.match(said, /^function, function, not there, not there\n/);
});

test("a connection to a relay works out of the packed file, alone in a folder", async (t) => {
  const { at, packAgain } = changeable("with a relay");
  // All that this Ringi does is to say something to a relay, and to show the answer.
  writeFileSync(at("src/program/main.ts"), `import { SOCKET } from "../post/limits.ts";
import { dialWith } from "../post/socket.ts";
const line = dialWith(SOCKET, true)(process.argv[2] ?? "", {
  opened: () => line.send("Kevin has signed, and that's more than 24 bytes"),
  text: (text) => {
    console.log(text);
    line.cut();
  },
  closed: () => console.log("closed"),
});
`);
  const { code, text } = await packAgain();
  assert.equal(code, 0, text);
  const alone = join(place, "alone with a relay", "ringi.mjs");
  mkdirSync(dirname(alone));
  cpSync(at("dist/ringi.mjs"), alone);
  const relay = await openServer();
  t.after(() => relay.close());
  relay.on("connection", (socket) => socket.on("message", (data) => socket.send(`Heard: ${data}`)));
  const { text: said } = await run(process.execPath, [alone, `ws://127.0.0.1:${relay.address().port}`]);
  assert.equal(said, "Heard: Kevin has signed, and that's more than 24 bytes\n");
  const { version } = JSON.parse(readFileSync(join(ROOT, "package-lock.json"), "utf8")).packages["node_modules/ws"];
  assert.ok(readFileSync(alone, "utf8").includes(`\n// ws ${version}\n//\n`), "its licence goes with it");
});

test("the packed page is the one from the source, to the last byte", () => {
  for (const hasGroup of [false, true]) {
    const [its, own] = [parts.pageFiles(hasGroup), pageFiles(hasGroup)];
    for (const path of ["/", "/group", "/people", "/check", ...PATHS]) assert.deepEqual([its.open(path), its.isPage(path)], [own.open(path), own.isPage(path)], path);
  }
  assert.deepEqual(parts.PATHS, PATHS);
});

test("the packed checker says the same about every payment file", () => {
  let count = 0;
  const same = (file: Uint8Array, name: string) => {
    count += 1;
    assert.deepEqual(parts.wordsFor(file, NOW), wordsFor(file, NOW), name);
  };
  for (const [name, file] of files()) same(file, name);
  assert.ok(count > 100, `${count}`);
});

const TRIES = `
  import { readFileSync, readdirSync, writeFileSync } from "node:fs";
  import { spawnSync } from "node:child_process";
  import { connect } from "node:net";
  import { dirname, join } from "node:path";
  const [file, home, other] = JSON.parse(process.argv[2]);
  const tries = {
    "read itself": () => readFileSync(file),
    "read what lies beside it": () => readFileSync(other),
    "list its own folder": () => readdirSync(dirname(file)),
    "read this user's files": () => readdirSync(home),
    "write a file": () => writeFileSync(join(dirname(file), "written"), ""),
    "start a program": () => spawnSync(process.execPath, ["--version"]),
  };
  const answers = {};
  for (const [name, attempt] of Object.entries(tries)) {
    try { attempt(); answers[name] = "done"; } catch (error) { answers[name] = error.code; }
  }
  const socket = connect(1, "127.0.0.1");
  socket.on("error", ({ code }) => { answers["use the network"] = code; process.stdout.write(JSON.stringify(answers)); });
`;

test("the packed file is its own checker, and there it can read itself and nothing else on this computer", async () => {
  const its = join(folder, "dist/ringi.mjs");
  let started: ChildProcess | undefined;
  const see = (message: unknown) => void (started = (message as { readonly process: ChildProcess }).process);
  subscribe("child_process", see);
  const words = JSON.parse(new TextDecoder().decode(await parts.createChecker()(REAL, new AbortController().signal)));
  unsubscribe("child_process", see);
  assert.equal(words.title, "This pays 100 CKB to one address, from the group's money.");
  const [, ...args] = started?.spawnargs ?? [];
  assert.deepEqual(args, ["--permission", "--no-experimental-sqlite", "--freeze-flags-after-init", `--allow-fs-read=${its}`, "--max-old-space-size=512", its, "--checker"]);

  // What these walls let through, for a program that tries.
  const curious = join(folder, "curious.mjs");
  writeFileSync(curious, TRIES);
  writeFileSync(join(folder, "beside.txt"), "");
  const walls = args.slice(0, -1).map((arg) => arg.replace(its, curious));
  const { text } = await run(process.execPath, [...walls, JSON.stringify([curious, homedir(), join(folder, "beside.txt")])], { env: {} });
  assert.deepEqual(JSON.parse(text), {
    "read itself": "done",
    "read what lies beside it": "ERR_ACCESS_DENIED",
    "list its own folder": "ERR_ACCESS_DENIED",
    "read this user's files": "ERR_ACCESS_DENIED",
    "write a file": "ERR_ACCESS_DENIED",
    "start a program": "ERR_ACCESS_DENIED",
    "use the network": "ERR_ACCESS_DENIED",
  });
});

test("an old Node gets one sentence, whatever else is in the file", async () => {
  // As if this Node were an older one. That an old one can read the file at all is tried with real ones (`packed.yml`).
  const older = "data:text/javascript,Object.defineProperty(process.versions, 'node', { value: '24.99.1' })";
  const { code, text } = await run(process.execPath, ["--import", older, join(folder, "dist/ringi.mjs"), "--version"]);
  assert.equal(code, 1);
  assert.equal(text, "Ringi needs Node.js 26 or newer, and this computer has 24.99.1. Get the newest one from https://nodejs.org, install it, open a new terminal window, and start Ringi again.\n");
});

test("only one module knows where Ringi's code lies, so nothing is forgotten when more of Ringi gets in", () => {
  const src = join(ROOT, "src");
  for (const name of readdirSync(src, { recursive: true, encoding: "utf8" })) {
    if (!name.endsWith(".ts") || name === join("program", "code.ts")) continue;
    const text = readFileSync(join(src, name), "utf8").replace(/^\s*(\/\/|\/?\*).*$/gm, "");
    assert.doesNotMatch(text, /import\.meta|__dirname|process\.argv\[1\]|\bimport\(/, name);
  }
  // Where the packed file asks for itself, and whether it was started.
  assert.equal(packed.match(/import\.meta/g)?.length, 2);
});
