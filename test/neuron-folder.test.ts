// The file for Neuron in the folder "Sign here", and the search for the one that Neuron saved. Everything happens in
// folders that are made for the test.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  symlink,
  truncate,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout } from "node:timers/promises";

import { finish, join as joinFiles, type Payment } from "../src/engine/index.ts";
import {
  copyWith,
  looksFor,
  placeFile,
  removeFile,
  usualFolders,
  type Cannot,
  type Look,
  type Placed,
} from "../src/neuron/index.ts";
import { MOST_FILES, PAUSE, bytesIn as firstBytesIn } from "../src/neuron/find.ts";
import { MOST_BYTES } from "../src/neuron/limits.ts";
import { NEURON, bytesIn, paymentIn } from "./neuron/real.ts";

const isWindows = process.platform === "win32";
/** The system's rules about files don't stop its administrator. */
const isStopped = !isWindows && process.getuid?.() !== 0;
const NEEDS_LINKS = { skip: isWindows ? "Windows doesn't let everybody make links" : false };
const NEEDS_RIGHTS = { skip: isStopped ? false : "nothing is closed to this user" };

const OURS = bytesIn("v2-1-first/for-neuron.json");
const THEIRS = bytesIn("v2-1-first/from-neuron.json");
const PAYMENT = paymentIn("v2-1-first");
const NEURONS_NAME = "transaction_1782212345678.json";

async function newFolder(t: TestContext): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "ringi-neuron-"));
  t.after(() => rm(folder, { recursive: true }));
  return folder;
}

function placed(answer: Placed | Cannot): Placed {
  assert.ok(answer.outcome === "placed");
  return answer;
}

/** A home with "Sign here" and the usual folders, and our file in it. */
async function newHome(t: TestContext, payment: Payment = PAYMENT, file: Uint8Array = OURS) {
  const home = await newFolder(t);
  const signHere = join(home, "Ringi", "Sign here");
  const downloads = join(home, "Downloads");
  await mkdir(downloads);
  const ours = placed(await placeFile(signHere, payment, file));
  return { home, signHere, downloads, ours, usual: await usualFolders({ platform: "darwin", home, env: {} }) };
}

/** One look. */
async function lookOnce(ours: Placed, usual: readonly string[], payment: Payment = PAYMENT): Promise<Look> {
  for await (const look of looksFor(ours, payment, usual, new AbortController().signal)) return look;
  throw new Error("no look");
}

const pathsOf = (files: Look["found"] | Look["notes"]) => files.map(({ path }) => path);

/** Dates a file so many seconds after ours, or before it. */
async function date(path: string, ours: Placed, seconds: number): Promise<void> {
  const time = new Date(ours.time + 1000 * seconds);
  await utimes(path, time, time);
}

test("the file is written into the folder, which is made for it, and nobody else can read it", async (t) => {
  const { signHere, ours } = await newHome(t);
  assert.equal(ours.path, join(signHere, `payment-${PAYMENT.transactionHash.slice(2, 10)}.json`));
  assert.deepEqual(new Uint8Array(await readFile(ours.path)), OURS);
  const stats = await stat(ours.path);
  assert.deepEqual([ours.size, ours.time], [stats.size, stats.mtimeMs]);
  assert.ok(Object.isFrozen(ours));
  if (isWindows) return;
  assert.equal(stats.mode & 0o777, 0o600);
  assert.equal((await stat(signHere)).mode & 0o777, 0o700);
});

test("nothing that lies in the folder is written over, and the same file isn't written twice", async (t) => {
  const { signHere, ours } = await newHome(t);
  await date(ours.path, ours, -60);
  const again = placed(await placeFile(signHere, PAYMENT, OURS));
  assert.deepEqual({ ...again, time: 0 }, { ...ours, time: 0 });
  assert.equal(again.time, (await stat(ours.path)).mtimeMs);
  // As long as our file, but another one.
  const other = OURS.slice().fill(0x20);
  await writeFile(ours.path, other);
  const second = placed(await placeFile(signHere, PAYMENT, OURS));
  assert.equal(second.path, ours.path.replace(".json", "-2.json"));
  await mkdir(ours.path.replace(".json", "-3.json"));
  await writeFile(second.path, "a note");
  const fourth = placed(await placeFile(signHere, PAYMENT, OURS));
  assert.equal(fourth.path, ours.path.replace(".json", "-4.json"));
  assert.deepEqual(new Uint8Array(await readFile(ours.path)), other);
  assert.equal(await readFile(second.path, "utf8"), "a note");
  if (!isStopped) return;
  // A file of another size isn't even opened, so it doesn't matter that this one is closed.
  await rm(second.path);
  await writeFile(ours.path, "a note");
  await chmod(ours.path, 0);
  assert.equal(placed(await placeFile(signHere, PAYMENT, OURS)).path, second.path);
});

test("a link in place of our file is neither followed nor written over", NEEDS_LINKS, async (t) => {
  const { home, signHere, ours } = await newHome(t);
  await rm(ours.path);
  const elsewhere = join(home, "elsewhere.json");
  await writeFile(elsewhere, OURS);
  await symlink(elsewhere, ours.path);
  assert.equal(await removeFile(ours), "kept");
  assert.notEqual(placed(await placeFile(signHere, PAYMENT, OURS)).path, ours.path);
  // This one leads nowhere, yet.
  await symlink(join(home, "nowhere.json"), ours.path.replace(".json", "-3.json"));
  await writeFile(ours.path.replace(".json", "-2.json"), "a note");
  assert.equal(placed(await placeFile(signHere, PAYMENT, OURS)).path, ours.path.replace(".json", "-4.json"));
  assert.deepEqual((await readdir(home)).toSorted(), ["Downloads", "Ringi", "elsewhere.json"]);
});

test("where a file can't be written, there's a reason", async (t) => {
  const home = await newFolder(t);
  const unusable = async (folder: string) => {
    const answer = await placeFile(folder, PAYMENT, OURS);
    assert.equal(answer.outcome === "can't" && answer.reason, "folder.unusable", folder);
  };
  await writeFile(join(home, "file"), "");
  await unusable(join(home, "file"));
  await unusable(join(home, "file", "folder"));
  await unusable(`${home}\0`);
  const full = join(home, "full");
  const { path } = placed(await placeFile(full, PAYMENT, OURS));
  await writeFile(path, "a note");
  for (let count = 2; count <= 99; count++) await writeFile(path.replace(".json", `-${count}.json`), "a note");
  await unusable(full);
  if (isWindows) return;
  await mkdir(join(home, "empty"));
  await symlink(join(home, "empty"), join(home, "link"));
  await unusable(join(home, "link"));
  assert.deepEqual(await readdir(join(home, "empty")), []);
  if (!isStopped) return;
  await mkdir(join(home, "closed"), { mode: 0o500 });
  await unusable(join(home, "closed"));
});

test("half a file doesn't stay when the disk is full", { skip: isWindows }, async (t) => {
  const home = await newFolder(t);
  // So many blocks of 512 or 1,024 bytes may a file of this process have, and then writing fails.
  const script = 'ulimit -f 8; exec "$0" "$@"';
  const program = new URL("./neuron/full.ts", import.meta.url).pathname;
  const { stdout } = spawnSync("sh", ["-c", script, process.execPath, program, home], { encoding: "utf8" });
  assert.equal(stdout, "can't\n");
  assert.deepEqual(await readdir(home), []);
});

test("our own file is removed, and nothing else, whatever has its name", async (t) => {
  const { signHere, ours } = await newHome(t);
  await writeFile(join(signHere, NEURONS_NAME), THEIRS);
  // It can be known again after the program was closed.
  const kept: Placed = JSON.parse(JSON.stringify(ours));
  for (const other of [THEIRS, OURS.slice().fill(0x20), new Uint8Array()]) {
    await writeFile(ours.path, other);
    assert.equal(await removeFile(kept), "kept");
    assert.deepEqual(new Uint8Array(await readFile(ours.path)), other);
  }
  await writeFile(ours.path, OURS);
  assert.equal(await removeFile(kept), "removed");
  assert.equal(await removeFile(kept), "gone");
  await mkdir(ours.path);
  assert.equal(await removeFile(kept), "kept");
  assert.deepEqual((await readdir(signHere)).toSorted(), [ours.path.slice(signHere.length + 1), NEURONS_NAME]);
});

test('in "Sign here" Neuron\'s file is found under any name and of any age, whatever else lies there', async (t) => {
  const { signHere, ours, usual } = await newHome(t);
  assert.deepEqual(await lookOnce(ours, usual), { found: [], notes: [], closed: [] });
  const [renamed, old] = [join(signHere, "signed by me (1).JSON"), join(signHere, "older")];
  await writeFile(renamed, THEIRS);
  await writeFile(old, THEIRS);
  await date(old, ours, -3600);
  const others: Record<string, [Uint8Array | string, string]> = {
    "note.txt": ["a note", "file.foreign"],
    "picture.png": [Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a), "file.foreign"],
    "empty.json": ["", "file.incomplete"],
    "half.json": [THEIRS.subarray(0, 3000), "file.incomplete"],
    "settings.json": [bytesIn("settings.json"), "file.foreign"],
    "other payment.json": [bytesIn("v2-2-first/from-neuron.json"), "file.other-payment"],
    "other group.json": [bytesIn("genesis-2-first/from-neuron.json"), "file.other-group"],
  };
  for (const [name, [content]] of Object.entries(others)) await writeFile(join(signHere, name), content);
  // A copy of our own file is no answer, and nothing to complain about.
  await writeFile(join(signHere, "copy.json"), OURS);
  await mkdir(join(signHere, "folder"));
  await writeFile(join(signHere, "folder", NEURONS_NAME), THEIRS);
  const { found, notes, closed } = await lookOnce(ours, usual);
  assert.deepEqual(pathsOf(found).toSorted(), [old, renamed].toSorted());
  for (const { signatures } of found) assert.deepEqual(signatures.map(({ signer }) => signer), [NEURON]);
  assert.deepEqual(
    Object.fromEntries(notes.map(({ path, reason }) => [path.slice(signHere.length + 1), reason])),
    Object.fromEntries(Object.entries(others).map(([name, [, reason]]) => [name, reason])),
  );
  assert.ok(notes.every(({ sentence }) => sentence.length > 20));
  assert.deepEqual(closed, []);
  // An old file that gives nothing isn't worth a word.
  for (const name of Object.keys(others)) await date(join(signHere, name), ours, -3600);
  assert.deepEqual((await lookOnce(ours, usual)).notes, []);
});

test("in the usual folders only files count that Neuron has named, and that are newer than ours", async (t) => {
  const { home, downloads, ours, usual } = await newHome(t);
  const names = [
    "transaction_178221234567.json",
    "transaction_17822123456789.json",
    "transaction_1782212345678.json.part",
    "transaction_1782212345678 (1).json",
    // Another number, because some systems take it for the same name as Neuron's file below.
    "Transaction_1782212345679.json",
    "my transaction_1782212345678.json",
    "transaction_1782212345678",
    "payment.json",
    // Windows has no such names.
    ...(isWindows ? [] : ["transaction_1782212345678.json\n"]),
  ];
  for (const name of names) await writeFile(join(downloads, name), THEIRS);
  await mkdir(join(downloads, "folder"));
  await writeFile(join(downloads, "folder", NEURONS_NAME), THEIRS);
  const old = join(home, NEURONS_NAME);
  await writeFile(old, THEIRS);
  await date(old, ours, -1);
  assert.deepEqual(await lookOnce(ours, usual), { found: [], notes: [], closed: [] });
  await date(old, ours, 0);
  await mkdir(join(home, "Documents"));
  await mkdir(join(home, "Desktop"));
  const all = [old, ...[downloads, join(home, "Documents"), join(home, "Desktop")].map((f) => join(f, NEURONS_NAME))];
  for (const path of all) await writeFile(path, THEIRS);
  assert.deepEqual(pathsOf((await lookOnce(ours, usual)).found).toSorted(), all.toSorted());
});

test("links aren't followed", NEEDS_LINKS, async (t) => {
  const { home, signHere, downloads, ours, usual } = await newHome(t);
  const elsewhere = join(home, "elsewhere");
  await mkdir(elsewhere);
  await writeFile(join(elsewhere, NEURONS_NAME), THEIRS);
  await symlink(join(elsewhere, NEURONS_NAME), join(signHere, NEURONS_NAME));
  await symlink(join(elsewhere, NEURONS_NAME), join(downloads, NEURONS_NAME));
  await symlink(elsewhere, join(home, "Documents"));
  assert.deepEqual(await lookOnce(ours, usual), { found: [], notes: [], closed: [join(home, "Documents")] });
});

test("folders and files that are closed to this program are named", NEEDS_RIGHTS, async (t) => {
  const { home, signHere, downloads, ours, usual } = await newHome(t);
  const file = join(signHere, NEURONS_NAME);
  await writeFile(file, THEIRS);
  await chmod(file, 0);
  await chmod(downloads, 0);
  const controller = new AbortController();
  const looks = looksFor(ours, PAYMENT, usual, controller.signal, 1);
  const first = (await looks.next()).value;
  assert.ok(first);
  assert.deepEqual([first.found, first.closed], [[], [downloads]]);
  assert.deepEqual(first.notes.map(({ reason }) => reason), ["file.unreadable"]);
  // Once they're open, everything goes on.
  await chmod(file, 0o600);
  const second = (await looks.next()).value;
  assert.deepEqual(second && pathsOf(second.found), [file]);
  await chmod(downloads, 0o700);
  controller.abort();
  assert.deepEqual(await readdir(home), ["Downloads", "Ringi"]);
});

test("one look counts the 50 newest files", async (t) => {
  const { signHere, ours, usual } = await newHome(t);
  await date(ours.path, ours, -100);
  const theirs = join(signHere, NEURONS_NAME);
  await writeFile(theirs, THEIRS);
  await date(theirs, ours, 1);
  for (let i = 0; i < MOST_FILES; i++) {
    const path = join(signHere, `note ${i}`);
    await writeFile(path, "a note");
    await date(path, ours, 2 + i);
  }
  assert.equal(MOST_FILES, 50);
  const crowded = await lookOnce(ours, usual);
  assert.deepEqual([crowded.found.length, crowded.notes.length], [0, 50]);
  await date(theirs, ours, 1000);
  const now = await lookOnce(ours, usual);
  assert.deepEqual([pathsOf(now.found), now.notes.length], [[theirs], 49]);
});

test("a file of 5 MB or more isn't opened, and no file is read beyond the size it had", NEEDS_RIGHTS, async (t) => {
  const { signHere, ours, usual } = await newHome(t);
  const path = join(signHere, NEURONS_NAME);
  await writeFile(path, THEIRS);
  await truncate(path, MOST_BYTES);
  // If it were opened, this would be the reason.
  await chmod(path, 0);
  assert.deepEqual((await lookOnce(ours, usual)).notes.map(({ reason }) => reason), ["file.large"]);
  const two = { path: join(signHere, "two"), time: 0 };
  await writeFile(two.path, "0123456789");
  assert.deepEqual(await firstBytesIn({ ...two, size: 4 }), new TextEncoder().encode("0123"));
  assert.deepEqual(await firstBytesIn({ ...two, size: 99 }), new TextEncoder().encode("0123456789"));
  assert.deepEqual(await firstBytesIn({ ...two, size: 0 }), new Uint8Array());
});

test("a file is read again when it changes, and only then", async (t) => {
  const { downloads, ours, usual } = await newHome(t);
  const path = join(downloads, NEURONS_NAME);
  const controller = new AbortController();
  const looks = looksFor(ours, PAYMENT, usual, controller.signal, 1);
  const next = async (): Promise<Look> => {
    const { value } = await looks.next();
    assert.ok(value);
    return value;
  };
  assert.deepEqual(await next(), { found: [], notes: [], closed: [] });
  // Neuron makes the file first, and then writes into it.
  await writeFile(path, "");
  assert.deepEqual((await next()).notes.map(({ reason }) => reason), ["file.incomplete"]);
  await writeFile(path, THEIRS.subarray(0, 4000));
  assert.deepEqual((await next()).notes.map(({ reason }) => reason), ["file.incomplete"]);
  await writeFile(path, THEIRS);
  const { time } = { time: new Date(ours.time + 5000) };
  await utimes(path, time, time);
  const found = await next();
  assert.deepEqual(pathsOf(found.found), [path]);
  // Other bytes, but the system says that the file is as it was: nobody has read it again.
  await writeFile(path, THEIRS.slice().fill(0x20));
  await utimes(path, time, time);
  assert.deepEqual(await next(), found);
  await utimes(path, time, new Date(ours.time + 6000));
  assert.deepEqual((await next()).notes.map(({ reason }) => reason), ["file.foreign"]);
  await rm(path);
  assert.deepEqual(await next(), { found: [], notes: [], closed: [] });
  controller.abort();
});

test("there's a look every two seconds while somebody asks for it, and none afterwards", async (t) => {
  const { downloads, ours, usual } = await newHome(t);
  const controller = new AbortController();
  const looks = looksFor(ours, PAYMENT, usual, controller.signal);
  const start = performance.now();
  await looks.next();
  await looks.next();
  // The system's own clock may be a little ahead of this one.
  assert.ok(performance.now() - start > PAUSE - 20 && PAUSE === 2000);
  // The signal ends the pause as well: this one would last an hour.
  const slow = looksFor(ours, PAYMENT, usual, controller.signal, 3_600_000);
  assert.equal((await slow.next()).done, false);
  const last = slow.next();
  const stop = performance.now();
  controller.abort();
  assert.deepEqual(await last, { done: true, value: undefined });
  assert.ok(performance.now() - stop < 5000);
  assert.deepEqual(await looks.next(), { done: true, value: undefined });
  // A signal that comes while the folders are looked at counts as well.
  await writeFile(join(downloads, NEURONS_NAME), THEIRS);
  const late = new AbortController();
  const answer = looksFor(ours, PAYMENT, usual, late.signal).next();
  late.abort();
  assert.deepEqual(await answer, { done: true, value: undefined });
  // From then on, nobody even asks where to look.
  const untouched = Object.defineProperty({ ...ours }, "path", { get: () => assert.fail("a look") });
  assert.deepEqual(await looksFor(untouched, PAYMENT, usual, late.signal).next(), { done: true, value: undefined });
});

test("the whole way: our file waits, Neuron's comes, the signature is in, and ours is gone", async (t) => {
  const payment = paymentIn("v2-1-last");
  const { signHere, downloads, ours, usual } = await newHome(t, payment, bytesIn("v2-1-last/for-neuron.json"));
  const path = join(downloads, NEURONS_NAME);
  const saved = setTimeout(30).then(() => writeFile(path, bytesIn("v2-1-last/from-neuron.json")));
  let signed: Payment | null = null;
  for await (const { found } of looksFor(ours, payment, usual, new AbortController().signal, 5)) {
    const [first] = found;
    if (first === undefined) continue;
    const together = joinFiles([copyWith(payment, first.signatures)]);
    assert.ok(together.outcome === "joined");
    signed = together.payment;
    break;
  }
  await saved;
  assert.ok(signed !== null);
  assert.equal(finish(signed).outcome, "finished");
  assert.equal(await removeFile(ours), "removed");
  assert.deepEqual(await readdir(signHere), []);
  assert.deepEqual(await readdir(downloads), [NEURONS_NAME]);
});

test("a file that Neuron saved in place of ours is found, and stays", async (t) => {
  const { signHere, ours, usual } = await newHome(t);
  await writeFile(ours.path, THEIRS);
  assert.deepEqual(pathsOf((await lookOnce(ours, usual)).found), [ours.path]);
  assert.equal(await removeFile(ours), "kept");
  assert.equal((await readdir(signHere)).length, 1);
});

test("the usual folders are those of the system", async (t) => {
  const home = await newFolder(t);
  const inHome = (...names: string[]) => names.map((name) => join(home, name));
  const english = inHome(".", "Desktop", "Documents", "Downloads");
  assert.deepEqual(await usualFolders({ platform: "darwin", home, env: {} }), english);
  assert.deepEqual(await usualFolders({ platform: "linux", home, env: {} }), english);
  await mkdir(join(home, ".config"));
  const text = [
    '# XDG_DESKTOP_DIR="$HOME/Not this one"',
    'XDG_DESKTOP_DIR="$HOME/Bureau"',
    'XDG_DOWNLOAD_DIR="/data/Téléchargements"',
    'XDG_DOCUMENTS_DIR="$HOME/"',
    'XDG_MUSIC_DIR="$HOME/Musique"',
    "XDG_DOCUMENTS_DIR=$(rm nothing)",
    'XDG_DOCUMENTS_DIR="relative"',
  ].join("\n");
  await writeFile(join(home, ".config", "user-dirs.dirs"), text);
  const french = [...english, join(home, "Bureau"), "/data/Téléchargements"];
  if (!isWindows) assert.deepEqual(await usualFolders({ platform: "linux", home, env: {} }), french);
  assert.deepEqual(await usualFolders({ platform: "darwin", home, env: {} }), english);
  const elsewhere = { XDG_CONFIG_HOME: join(home, "elsewhere") };
  assert.deepEqual(await usualFolders({ platform: "linux", home, env: elsewhere }), english);
  const relative = { XDG_CONFIG_HOME: "elsewhere" };
  if (!isWindows) assert.deepEqual(await usualFolders({ platform: "linux", home, env: relative }), french);
  for (const name of ["OneDrive", "OneDrive - Some Company", "OneDriveTemp"]) await mkdir(join(home, name));
  assert.deepEqual(await usualFolders({ platform: "win32", home, env: {} }), [
    ...english,
    ...inHome("OneDrive/Desktop", "OneDrive/Documents"),
    ...inHome("OneDrive - Some Company/Desktop", "OneDrive - Some Company/Documents"),
  ]);
  for (const platform of ["linux", "win32"] as const) {
    const nobody = join(home, "nobody");
    const folders = [".", "Desktop", "Documents", "Downloads"].map((name) => join(nobody, name));
    assert.deepEqual(await usualFolders({ platform, home: nobody, env: {} }), folders);
  }
  assert.ok((await usualFolders()).length >= 4);
});

test("three files of this part use the disk, one of them writes, and nothing uses the network", () => {
  const folder = new URL("../src/neuron/", import.meta.url);
  const found: string[] = [];
  for (const file of readdirSync(folder)) {
    if (!file.endsWith(".ts")) continue;
    const text = readFileSync(new URL(file, folder), "utf8").replace(/^\s*\/\/.*$/gm, "");
    for (const [, names, from] of text.matchAll(/^import ([^;]*?) from "([^."][^"]*)";$/gm)) {
      found.push(`${file}: ${names} from ${from}`);
    }
    // Ways to the outside that need no import, or a hidden one.
    for (const [use] of text.matchAll(/\b(?:fetch|WebSocket|EventSource|import|require|eval|Function)\s*\(/g)) {
      found.push(`${file}: ${use}`);
    }
    for (const [use] of text.matchAll(/\b(?:process|globalThis)\b[.\w]*/g)) found.push(`${file}: ${use}`);
  }
  assert.deepEqual(found.sort(), [
    "find.ts: { dirname, join } from node:path",
    "find.ts: { lstat, open, readdir } from node:fs/promises",
    "find.ts: { setTimeout } from node:timers/promises",
    "folder.ts: { createHash } from node:crypto",
    "folder.ts: { lstat, mkdir, open, readFile, unlink } from node:fs/promises",
    "folder.ts: { resolve } from node:path",
    "usual.ts: process.env",
    "usual.ts: process.platform",
    "usual.ts: { homedir } from node:os",
    "usual.ts: { isAbsolute, join, resolve } from node:path",
    "usual.ts: { readFile, readdir } from node:fs/promises",
  ]);
  // The search opens files for reading only.
  const search = readFileSync(new URL("find.ts", folder), "utf8");
  assert.deepEqual(search.match(/\bopen\([^)]*\)/g), ['open(path, "r")']);
});
