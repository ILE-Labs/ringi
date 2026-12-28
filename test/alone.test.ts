// One Ringi for all groups of a person: which start gets their folder, how a second one finds the first, and what a
// stranger on one of its ports can do in between. `server.test.ts` does the same with whole programs in a terminal.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, createHmac } from "node:crypto";
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { takeAlone, type Alone, type Running } from "../src/program/alone.ts";
import { VERSION } from "../src/program/code.ts";
import { DISK, readRun } from "../src/store/index.ts";
import { ask, closeAll, launch, squatOn, type Launched } from "./program/browser.ts";

const home = mkdtempSync(join(tmpdir(), "ringi-alone-"));
after(() => rmSync(home, { recursive: true, force: true }));
let count = 0;
/** The folder with all groups of somebody else each time. */
const folder = (): string => join(home, `person ${(count += 1)}`, "ringi");

const held = new Set<Alone>();
afterEach(async () => {
  await closeAll();
  await Promise.all([...held].map((each) => each.release()));
  held.clear();
});
/** A start that has to get the folder. */
async function first(data: string): Promise<Alone> {
  const alone = await takeAlone(data, { patience: 60_000 });
  assert.ok(alone.isNew);
  held.add(alone);
  return alone;
}
/** Ringi's own server for such a start. */
const serverFor = ({ secret }: Alone): Promise<Launched> => launch({ runSecret: secret });
/** What a start comes to, without its secret. */
const outcomeOf = (its: Alone | Running): boolean | string | null => (its.isNew ? its.isNew : its.version);
/** One that finds nobody, and doesn't wait long for it. */
const second = async (data: string, patience = 60_000) => {
  const its = await takeAlone(data, { patience });
  if (its.isNew) held.add(its);
  return outcomeOf(its);
};

// The file, the question and the answer, written out here by hand: they have to stay as they are, or an old Ringi and a new
// one wouldn't understand each other.
const fileFor = (port: unknown, secret: unknown, more = {}): string => {
  const text = JSON.stringify({ name: "running", value: { port, secret, ...more } });
  return `${text.slice(0, -1)},"sum":"${createHash("sha256").update(text).digest("hex").slice(0, 16)}"}`;
};
const [ASKS, SAYS] = ["Ringi: open the page again", "Ringi: the page is open"];
const proofOf = (secret: string, words: string, number: string, version: string): string =>
  createHmac("sha256", secret).update(`${words}\n${number}\n${version}`).digest("hex");
const questionOf = (secret: string, version = VERSION, words = ASKS): Record<string, string> =>
  ({ "X-Ringi-Number": "7", "X-Ringi-Version": version, "X-Ringi-Proof": proofOf(secret, words, "7", version) });
const answerOf = (secret: string, { headers }: IncomingMessage, version: string): string =>
  JSON.stringify({ version, proof: proofOf(secret, SAYS, String(headers["x-ringi-number"]), version) });
const AGAIN = { method: "POST", path: "/.well-known/ringi/again" };
const OLD = "ab".repeat(32);

/** Leaves a file as a run before has left it, or as somebody has put it there. */
function leave(data: string, text: string, name = "running"): string {
  mkdirSync(data, { recursive: true });
  writeFileSync(join(data, name), text, { mode: 0o600 });
  return join(data, name);
}
/** Whoever has a port now. Gives the port. */
const stranger = async (answer: (request: IncomingMessage, response: ServerResponse) => void): Promise<number> => (await squatOn(0, answer)).port;

test("one start gets the folder, however many there are at the same moment and whichever way leads there; another person's is another one", async () => {
  const data = folder();
  mkdirSync(data, { recursive: true });
  const link = `${data} too`;
  symlinkSync(data, link, "junction");
  const all = await Promise.all([data, link, data, link, data].map((each) => second(each, 100)));
  assert.deepEqual(all.filter((each) => each === true).length, 1, "one of them runs");
  assert.deepEqual(all.filter((each) => each === null).length, 4, "the others run beside nobody");
  assert.equal(await second(folder(), 100), true);
  for (const each of held) await each.release();
  assert.equal(await second(link, 100), true, "it's free again");
});

test("whoever starts Ringi a second time gets in again", async (t) => {
  // The clock stands still: all of this is in the same moment, however long the computer needs for it.
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const data = folder();
  const alone = await first(data);
  const { ringi, opened } = await serverFor(alone);
  await alone.tell(ringi.port);
  assert.equal(await second(data), VERSION);
  assert.equal(opened.length, 1);
  assert.ok(opened[0]?.startsWith(`${ringi.origin}/`));
  // A second click in the same moment doesn't open a second page, and doesn't start a second Ringi either.
  assert.equal(await second(data), VERSION);
  assert.equal(opened.length, 1);
  t.mock.timers.tick(1000);
  assert.equal(await second(data), VERSION);
  assert.equal(opened.length, 2, "a second later it does");
});

test("a stranger who has the port of the run before isn't taken for Ringi, whatever they answer", async () => {
  const data = folder();
  await first(data);
  const heard: string[] = [];
  const say = (text: string) => (_: IncomingMessage, response: ServerResponse) => void response.end(text);
  const answers: readonly ((request: IncomingMessage, response: ServerResponse) => void)[] = [
    ...["<html>not ringi</html>", "", "null", "{}", `{"version":"${VERSION}"}`, `{"version":"${VERSION}","proof":null}`].map(say),
    say(JSON.stringify({ version: VERSION, proof: proofOf("cd".repeat(32), SAYS, "7", VERSION) })),
    // What it has just heard, sent back.
    ({ headers }, response) => void response.end(JSON.stringify({ version: headers["x-ringi-version"], proof: headers["x-ringi-proof"] })),
    say("x".repeat(100_000)),
    (_, response) => void response.destroy(),
    () => {},
  ];
  for (const [i, answer] of answers.entries()) {
    const port = await stranger((request, response) => {
      heard.push(`${request.url} ${request.rawHeaders.join(" ")}`);
      answer(request, response);
    });
    leave(data, fileFor(port, OLD));
    assert.equal(await second(data, 300), null, `answer ${i}`);
  }
  assert.ok(heard.length >= answers.length);
  assert.equal(new Set(heard.map((each) => /x-ringi-number (\w+)/.exec(each)?.[1])).size, heard.length, "each question has a number of its own");
  for (const each of heard) assert.ok(!each.includes(OLD), "and says nothing of the secret");
});

test("the first one is just starting, and a stranger on the old port passes everything on to it: the second start waits for its own file", async () => {
  const data = folder();
  const alone = await first(data);
  const { ringi, opened, logged } = await serverFor(alone);
  let passed = 0;
  const port = await stranger(({ method = "", url = "", headers }, response) => {
    void ask(ringi.port, { method, path: url, headers: { ...(headers as Record<string, string>), host: `127.0.0.1:${ringi.port}` } }).then(({ status, body }) => {
      passed += 1;
      response.writeHead(status).end(body);
    });
  });
  leave(data, fileFor(port, OLD));
  const waiting = second(data);
  for (let i = 0; i < 3000 && passed < 2; i += 1) await sleep(20);
  assert.deepEqual([opened, logged.at(-1)], [[], "refused: 403 no proof"]);
  await alone.tell(ringi.port);
  assert.equal(await waiting, VERSION);
  assert.equal(opened.length, 1);
});

test("the first one is just ending: the second start has the folder as soon as it's free", async () => {
  const data = folder();
  const alone = await first(data);
  const waiting = second(data);
  await sleep(300);
  await alone.release();
  assert.equal(await waiting, true);
});

test("an answer counts for its own question and its own version only", async () => {
  const data = folder();
  await first(data);
  let answer = (request: IncomingMessage): string => answerOf(OLD, request, "12.3.45");
  let before = "";
  const port = await stranger((request, response) => {
    before = answer(request);
    response.end(before);
  });
  leave(data, fileFor(port, OLD));
  assert.equal(await second(data), "12.3.45", "a Ringi of another version is named");
  answer = () => before;
  assert.equal(await second(data, 300), null, "the same answer once more");
  answer = (request) => answerOf(OLD, request, "12.3.45").replace("12.3.45", "12.3.46");
  assert.equal(await second(data, 300), null, "another version than the one that was proved");
});

test("no web page and no stranger can have Ringi open its page, and nobody gets the link that way", async () => {
  const secret = "12".repeat(32);
  const { ringi, opened, headers } = await launch({ runSecret: secret });
  const { port, origin } = ringi;
  const Host = `127.0.0.1:${port}`;
  const right = questionOf(secret);
  const { "X-Ringi-Proof": proof = "", ...without } = right;
  const wrong = [
    ...[{ Host }, { Host, ...without }, headers({ Origin: origin }), { Host, ...right, "X-Ringi-Number": "8" }, { Host, ...right, "X-Ringi-Version": "0.0.1" }],
    ...[{ Host, ...right, "X-Ringi-Proof": proof.slice(1) }, { Host, ...questionOf(OLD) }, { Host, ...questionOf(secret, VERSION, SAYS) }],
    // A browser says from where a page asks, whatever that page may know.
    ...["https://evil.example", "null", origin].map((Origin) => ({ Host, ...right, Origin })),
    ...[{ Host, ...right, "Sec-Fetch-Site": "cross-site" }, { ...right, Host: `localhost:${port}` }],
  ];
  for (const [i, each] of wrong.entries()) assert.notEqual((await ask(port, { ...AGAIN, headers: each })).status, 200, `question ${i}`);
  assert.notEqual((await ask(port, { ...AGAIN, method: "GET", headers: { Host, ...right } })).status, 200);
  const other = await ask(port, { ...AGAIN, headers: { Host, ...questionOf(secret, "12.3.45") } });
  assert.equal(JSON.parse(other.body).version, VERSION, "another version hears which one runs");
  assert.deepEqual(opened, [], "and has to wait until it's closed");
  const answer = await ask(port, { ...AGAIN, headers: { Host, ...right } });
  assert.deepEqual([answer.status, JSON.parse(answer.body)], [200, { version: VERSION, proof: proofOf(secret, SAYS, "7", VERSION) }]);
  assert.equal(opened.length, 1);
  const alone = await launch();
  for (const secret of ["", "undefined"]) {
    const { status } = await ask(alone.ringi.port, { ...AGAIN, headers: { Host: `127.0.0.1:${alone.ringi.port}`, ...questionOf(secret) } });
    assert.equal(status, 403, "without a file nobody can ask");
  }
});

const NO_WINDOWS = process.platform !== "win32";

test("whatever lies in place of the file: the folder is free, so Ringi starts, and puts its own there", async () => {
  const precious = join(home, "precious.txt");
  writeFileSync(precious, fileFor(1, OLD), { mode: 0o600 });
  const things: Readonly<Record<string, (path: string) => void>> = {
    "an old one": (path) => writeFileSync(path, fileFor(1, OLD), { mode: 0o600 }),
    "an empty one": (path) => writeFileSync(path, "", { mode: 0o600 }),
    "a damaged one": (path) => writeFileSync(path, fileFor(1, OLD).replace("ab", "ac"), { mode: 0o600 }),
    "a huge one": (path) => writeFileSync(path, fileFor(1, OLD, { more: "x".repeat(5_000_000) }), { mode: 0o600 }),
    "another port than there is": (path) => writeFileSync(path, fileFor(70_000, OLD), { mode: 0o600 }),
    "another secret than a Ringi makes": (path) => writeFileSync(path, fileFor(1, ""), { mode: 0o600 }),
    ...(NO_WINDOWS && {
      "a link": (path: string) => symlinkSync(precious, path),
      "one that everybody can read": (path: string) => writeFileSync(path, fileFor(1, OLD), { mode: 0o644 }),
      "a pipe that nobody writes to": (path: string) => void execFileSync("mkfifo", ["-m", "600", path]),
    }),
  };
  for (const [what, put] of Object.entries(things)) {
    const data = folder();
    mkdirSync(data, { recursive: true });
    put(join(data, "running"));
    // An old one is as whole as a new one: only the question shows that it's old.
    assert.equal((await readRun(DISK, data)) === null, what !== "an old one", what);
    // What an earlier start has begun to write, or somebody's link to a file that isn't Ringi's.
    if (NO_WINDOWS) symlinkSync(precious, join(data, "running.new"));
    const alone = await first(data);
    await alone.tell(12_345);
    assert.equal(readFileSync(join(data, "running"), "utf8"), fileFor(12_345, alone.secret), what);
    if (NO_WINDOWS) assert.equal(statSync(join(data, "running")).mode & 0o777, 0o600, "for this user alone");
    assert.deepEqual(await readRun(DISK, data), { port: 12_345, secret: alone.secret });
    assert.ok(!existsSync(join(data, "running.new")), "nothing is left beside it");
  }
  assert.equal(readFileSync(precious, "utf8"), fileFor(1, OLD), "nothing is written where a link leads");
});

test("Windows may let nobody replace a file while somebody reads it: Ringi tries again, and goes on without it if that never ends", async () => {
  const data = folder();
  let left = 2;
  const rename = async (from: string, to: string) => {
    if ((left -= 1) >= 0) throw Object.assign(new Error("in use"), { code: "EPERM" });
    return DISK.rename(from, to);
  };
  const alone = await takeAlone(data, { disk: { ...DISK, rename } });
  assert.ok(alone.isNew);
  held.add(alone);
  await alone.tell(1);
  assert.deepEqual(await readRun(DISK, data), { port: 1, secret: alone.secret });
  left = 100;
  await assert.rejects(alone.tell(2), /in use/);
});

test("at its end Ringi takes its file away, before it lets the next one in", async () => {
  const data = folder();
  const did: string[] = [];
  const disk = {
    ...DISK,
    unlink: async (path: string) => (did.push(`unlink ${path.slice(data.length + 1)}`), DISK.unlink(path)),
    lock: async (...its: Parameters<typeof DISK.lock>) => {
      const unlock = await DISK.lock(...its);
      return unlock && (async () => (did.push("unlock"), unlock()));
    },
  };
  const alone = await takeAlone(data, { disk });
  assert.ok(alone.isNew);
  await alone.tell(1);
  did.length = 0;
  await alone.release();
  assert.deepEqual(did, ["unlink running", "unlock"]);
  assert.ok(!existsSync(join(data, "running")));
  // The next one has the folder now, and whoever lets go a second time takes nothing away from it.
  const next = await first(data);
  await next.tell(2);
  await alone.release();
  assert.equal(did.length, 2);
  assert.deepEqual(await readRun(DISK, data), { port: 2, secret: next.secret });
  assert.equal(await DISK.lock(data, statSync(data, { bigint: true })), null, "it's still theirs");
});

test("whoever lets go of a folder twice closes nothing that was opened in between", async () => {
  const data = folder();
  mkdirSync(data, { recursive: true });
  const unlock = (await DISK.lock(data, statSync(data, { bigint: true }))) ?? assert.fail();
  await unlock();
  // On macOS the lock is a file. Once that's closed, its number goes to the next one that's opened.
  const file = openSync(process.execPath, "r");
  await unlock();
  assert.equal(readSync(file, Buffer.alloc(1)), 1);
  closeSync(file);
});
