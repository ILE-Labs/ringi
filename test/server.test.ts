// Attacks on Ringi's own server: from a web page, from the network, and from other programs on this computer. Those
// with a number are the twelve that its prototype had to pass.

import assert from "node:assert/strict";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { createHmac } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, test } from "node:test";

import { takeAlone } from "../src/program/alone.ts";
import type { Calls } from "../src/program/calls.ts";
import type { Check } from "../src/program/checker.ts";
import { dataFolder } from "../src/program/folders.ts";
import { PATHS } from "../src/program/page.ts";
import { TOO_SLOW } from "../src/words/refusals.ts";
import { FILE, GROUP, ask, closeAll, desksWith, enter, handIn, launch, squatOn, start, type Headers, type Launched } from "./program/browser.ts";
import { MAIN, ROOT, START, isPacked } from "./program/started.ts";
import type { Loose } from "./vectors.ts";
import { REAL } from "./words/files.ts";

afterEach(closeAll);

const VERSION: string = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version;
const CHECK = "/api/check";
const post = (headers: Record<string, string>, body = "{}") => ({ method: "POST", path: CHECK, headers, body });

/** How a connection to an address ends. */
const reach = (host: string, port: number): Promise<string> =>
  new Promise((resolve) => {
    const socket = connect({ host, port, timeout: 1500 });
    const end = (how: string) => {
      socket.destroy();
      resolve(how);
    };
    socket.on("connect", () => end("connected"));
    socket.on("timeout", () => end("timeout"));
    socket.on("error", (error: NodeJS.ErrnoException) => end(error.code ?? "error"));
  });

test("0. the page that Ringi opened can check a file", async () => {
  const { ringi, headers, checked } = await launch();
  const answer = await ask(ringi.port, post(headers({ ...FILE, Origin: ringi.origin }), "a file"));
  assert.deepEqual([answer.status, answer.body], [200, '{"ok":true}']);
  assert.deepEqual(checked.map((file) => Buffer.from(file).toString()), ["a file"]);
});

test("1. it listens on 127.0.0.1 only", async () => {
  const { ringi } = await launch();
  const address = ringi.server.address();
  assert.ok(typeof address === "object" && address !== null);
  assert.deepEqual([address.address, address.family], ["127.0.0.1", "IPv4"]);
});

test("2. no other address of this computer reaches it", async (t) => {
  const { ringi } = await launch();
  const others = Object.values(networkInterfaces())
    .flatMap((each) => each ?? [])
    .filter(({ internal, family }) => !internal && family === "IPv4")
    .map(({ address }) => address);
  for (const address of [...others, "::1"]) assert.notEqual(await reach(address, ringi.port), "connected", address);
  t.diagnostic(`${others.length} other addresses`);
});

test("3. the operating system sees one listener, on 127.0.0.1", async (t) => {
  const { ringi } = await launch();
  const isWindows = process.platform === "win32";
  let list: string;
  try {
    list = isWindows
      ? execFileSync("netstat", ["-ano", "-p", "tcp"], { encoding: "utf8" })
      : execFileSync("ss", ["-ltn"], { encoding: "utf8" });
  } catch {
    return t.skip("no netstat or ss here");
  }
  const listeners = list
    .split(/\r?\n/)
    .filter((line) => line.includes(`:${ringi.port} `) && /LISTEN/i.test(line))
    .map((line) => line.trim().split(/\s+/)[isWindows ? 1 : 3]);
  assert.deepEqual([...new Set(listeners)], [`127.0.0.1:${ringi.port}`]);
});

test("4. a page whose name was turned to this computer (DNS rebinding) is refused, even with the token", async () => {
  const { ringi, headers, checked } = await launch();
  const { port, origin } = ringi;
  const names = [
    ...[`attacker.example:${port}`, "attacker.example", `127.0.0.1.attacker.example:${port}`, `localhost:${port}`],
    ...[`LOCALHOST:${port}`, `127.0.0.1:${port + 1}`, "127.0.0.1", `127.0.0.1.:${port}`, `[::1]:${port}`],
    ...[`0.0.0.0:${port}`, `127.0.0.1:${port}@attacker.example`, `attacker.example#127.0.0.1:${port}`],
    ...[`127.0.0.1:${port}, attacker.example`, ""],
  ];
  for (const Host of names) {
    for (const asked of [{ headers: headers({ Host }) }, post(headers({ ...FILE, Origin: origin, Host }))]) {
      assert.equal((await ask(port, asked)).status, 421, `Host: ${Host}`);
    }
  }
  assert.equal(checked.length, 0);
});

test("4b. two Host headers, or none, are refused", async () => {
  const { ringi } = await launch();
  const { port } = ringi;
  const raw = (text: string): Promise<string> =>
    new Promise((resolve) => {
      const socket = connect(port, "127.0.0.1");
      let answer = "";
      socket.on("data", (part) => (answer += part));
      socket.on("close", () => resolve(answer.split("\r\n")[0] ?? ""));
      socket.on("error", () => {});
      socket.write(text);
      setTimeout(() => socket.destroy(), 500);
    });
  const host = `Host: 127.0.0.1:${port}\r\n`;
  const rest = "Connection: close\r\n\r\n";
  assert.match(await raw(`GET / HTTP/1.1\r\n${host}${rest}`), / 200 /);
  assert.doesNotMatch(await raw(`GET / HTTP/1.1\r\n${host}Host: attacker.example\r\n${rest}`), / [23]\d\d /);
  assert.doesNotMatch(await raw(`GET / HTTP/1.1\r\nHost: attacker.example\r\n${host}${rest}`), / [23]\d\d /);
  assert.doesNotMatch(await raw(`GET / HTTP/1.0\r\n${rest}`), / [23]\d\d /);
});

test("5. a page from anywhere else can't ask for anything", async () => {
  const { ringi, headers, checked } = await launch();
  const { port, origin } = ringi;
  const evil = "https://evil.example";
  const others = [
    ...[evil, "null", `http://127.0.0.1:${port}.evil.example`, `http://localhost:${port}`, `https://127.0.0.1:${port}`],
    ...[`http://127.0.0.1:${port + 1}`, `${origin}/`],
  ];
  for (const Origin of others) {
    const answer = await ask(port, post(headers({ ...FILE, Origin })));
    assert.equal(answer.status, 403, Origin);
  }
  assert.equal((await ask(port, post(headers(FILE)))).status, 403, "no Origin at all");
  for (const site of ["cross-site", "same-site"]) {
    const asked = [
      { headers: headers({ "Sec-Fetch-Site": site }) },
      post(headers({ ...FILE, Origin: origin, "Sec-Fetch-Site": site })),
    ];
    for (const each of asked) assert.equal((await ask(port, each)).status, 403, site);
  }
  const preflight = await ask(port, {
    method: "OPTIONS",
    path: CHECK,
    headers: { Host: `127.0.0.1:${port}`, Origin: evil, "Access-Control-Request-Method": "POST" },
  });
  assert.equal(preflight.status, 403);
  // A browser asks like this for another origin only. So the answer is no, whoever it claims to be.
  const own = await ask(port, { method: "OPTIONS", path: CHECK, headers: headers({ Origin: origin, "Access-Control-Request-Method": "POST" }) });
  assert.equal(own.status, 403);
  const plain = await ask(port, { path: CHECK, headers: { Host: `127.0.0.1:${port}`, Origin: evil } });
  assert.equal(plain.status, 401, "a request without the token");
  const right = await ask(port, post(headers({ ...FILE, Origin: origin })));
  assert.equal(right.status, 200);
  for (const answer of [preflight, own, plain, right]) {
    assert.deepEqual(Object.keys(answer.headers).filter((name) => name.startsWith("access-control-")), []);
  }
  assert.equal(checked.length, 1);
});

test("6. a form on another page can't send a file", async () => {
  const { ringi, headers, checked } = await launch();
  const { port, origin } = ringi;
  const types = ["application/x-www-form-urlencoded", "multipart/form-data; boundary=x", "text/plain", "application/json"];
  for (const type of types) {
    const form = { Host: `127.0.0.1:${port}`, "Content-Type": type };
    assert.equal((await ask(port, post({ ...form, Origin: "https://evil.example" }))).status, 403, type);
    assert.equal((await ask(port, post({ ...form, Origin: origin }))).status, 401, `${type}, without the token`);
    assert.equal((await ask(port, post(headers({ "Content-Type": type, Origin: origin })))).status, 415, type);
  }
  assert.equal((await ask(port, post(headers({ Origin: origin })))).status, 415, "no type");
  assert.equal(checked.length, 0);
});

test("7. the link works once, for a minute; each browser gets a token of its own; and nothing of this is ever written down", async (t) => {
  const [a, b] = [await launch(), await launch()];
  const { port, origin } = a.ringi;
  const check = async (token: string) => (await ask(port, post(a.headers({ ...FILE, Origin: origin, "X-Ringi-Token": token })))).status;
  const nearly = a.token.slice(0, -1) + (a.token.endsWith("0") ? "1" : "0");
  for (const token of ["", "x", "undefined", nearly, b.token]) assert.equal(await check(token), 401, `token ${token.slice(0, 6)}`);

  const link = a.ringi.launchLink();
  assert.match(link, new RegExp(`^${origin}/#[0-9a-f]{48}$`), "the code is where no server and no log gets it");
  const [first, second] = [await handIn(link), await handIn(link)];
  assert.deepEqual([first.status, second.status, JSON.parse(second.body)], [200, 401, { error: "used" }]);
  const { token } = JSON.parse(first.body);
  assert.equal(new Set([a.token, b.token, token]).size, 3);
  assert.deepEqual([await check(token), await check(a.token)], [200, 200], "a second one doesn't end the first");
  const theirs = `${origin}/${new URL(b.ringi.launchLink()).hash}`;
  assert.equal((await handIn(`${origin}/#${"0".repeat(200)}`)).status, 413, "nobody has to be in for this, so nothing long is read");
  for (const wrong of [`${origin}/`, `${origin}/#00`, theirs]) {
    const answer = await handIn(wrong);
    assert.deepEqual([answer.status, JSON.parse(answer.body)], [401, { error: "closed" }], wrong);
  }
  for (const wrong of [`${origin}/`, `${origin}/#00`, link]) {
    const answer = await handIn(wrong, { "X-Ringi-Token": token });
    assert.deepEqual([answer.status, JSON.parse(answer.body)], [200, { token }], "a token that works stays, whatever the code is");
  }
  const [early, late] = [a.ringi.launchLink(), a.ringi.launchLink()];
  const now = Date.now();
  t.mock.method(Date, "now", () => now + 59_000);
  assert.equal((await handIn(early)).status, 200);
  t.mock.method(Date, "now", () => now + 61_000);
  assert.equal((await handIn(late)).status, 401);
  t.mock.restoreAll();

  for (const line of [...a.logged, ...b.logged]) {
    for (const secret of [a.token, b.token, token, a.seal, b.seal, new URL(link).hash.slice(1)]) assert.ok(!line.includes(secret));
  }
  assert.ok(a.logged.length > 5);
});

test("7b. the code is handed in by Ringi's own page only", async () => {
  const entered: string[] = [];
  const { ringi } = await launch({ entered: () => void entered.push("a browser") });
  const link = ringi.launchLink();
  const wrong: readonly (readonly [number, Record<string, string>])[] = [
    ...["https://evil.example", "null", `http://127.0.0.1:${ringi.port + 1}`].map((Origin) => [403, { Origin }] as const),
    ...["cross-site", "same-site"].map((site) => [403, { "Sec-Fetch-Site": site, "Sec-Fetch-Dest": "document" }] as const),
    ...["text/plain", "application/x-www-form-urlencoded", "application/json"].map((type) => [415, { "Content-Type": type }] as const),
    [421, { Host: `localhost:${ringi.port}` }],
  ];
  for (const [status, more] of wrong) assert.equal((await handIn(link, more)).status, status, JSON.stringify(more));
  assert.equal(entered.length, 1);
  assert.equal((await handIn(link)).status, 200, "none of these has used it up");
  assert.equal(entered.length, 2, "whoever started Ringi hears of it");
});

const THERE = desksWith(new Proxy({}, { get: () => async () => null }) as Calls);
/** What Ringi's pages are made of. */
const FILES = ["/", "/group", "/people", "/check", ...PATHS.filter((path) => !path.endsWith(".html"))];

/** The proofs as a page works them out, written down once more by hand. */
const proofWith = (key: string, text: string, body = ""): string => createHmac("sha256", key).update(text).update(body).digest("hex");

test("7d. every answer to a page that's in, a refusal too, is proved with the seal that only this page has; and the code of a link is never said", async () => {
  const check: Check = async (file) => (file.length === 1 ? file : assert.fail("broken"));
  const { ringi, token, seal, headers } = await launch({ check, ...desksWith({} as Calls) });
  const { port, origin } = ringi;
  const number = "5e".repeat(16);
  const form = { ...FILE, Origin: origin, "X-Ringi-Number": number };
  const about = (path: string, status: number) => `Ringi: this is the answer\n${number}\n${path}\n${status}\n`;
  for (const [status, method, path, more, body] of [
    ...[[200, "POST", "/api/enter", {}, ""], [200, "POST", CHECK, {}, "x"], [200, "POST", `/api/view?group=${GROUP}`, {}, '{"open":null}'], [400, "POST", "/api/groups", {}, "?"]],
    ...[[403, "POST", CHECK, { Origin: "http://website.example" }, "x"], [404, "POST", "/api/none?a=1", {}, "x"], [404, "GET", CHECK, {}, ""], [413, "POST", "/api/enter", {}, "x".repeat(200)]],
    ...[[415, "POST", CHECK, { "Content-Type": "text/plain" }, "x"], [500, "POST", CHECK, {}, "xx"]],
  ] as [number, string, string, Record<string, string>, string][]) {
    const { "X-Ringi-Token": its, ...without } = headers({ ...form, ...more });
    const answer = await ask(port, { method, path, headers: { ...without, "X-Ringi-Token": its ?? "" }, body });
    assert.deepEqual([answer.status, answer.headers["x-ringi-proof"]], [status, proofWith(seal, about(path, status), answer.body)], `${method} ${path}`);
    assert.equal((await ask(port, { method, path, headers: without, body })).headers["x-ringi-proof"], undefined, "whoever isn't in gets none");
  }

  const code = new URL(ringi.launchLink()).hash.slice(1);
  const comeIn = async (proof: string, more = {}) => {
    const { status, body, headers: its } = await ask(port, { method: "POST", path: "/api/enter", headers: { Host: `127.0.0.1:${port}`, ...form, "X-Ringi-Proof": proof, ...more } });
    return { status, isProved: its["x-ringi-proof"] === proofWith(code, about("/api/enter", status), body), body: JSON.parse(body) };
  };
  const good = proofWith(code, `Ringi: let this page in\n${number}`);
  assert.deepEqual(await comeIn(proofWith(code, number)), { status: 401, isProved: false, body: { error: "closed" } });
  const { status, isProved, body } = await comeIn(good);
  assert.deepEqual([status, isProved, new Set([body.token, body.seal, token, seal]).size], [200, true, 4]);
  assert.deepEqual(await comeIn(good), { status: 401, isProved: true, body: { error: "used" } });
  // A page may have said its token to whoever has the port of a Ringi that has ended. They don't get the seal for it.
  assert.deepEqual((await comeIn("", { "X-Ringi-Token": body.token })).body, { token: body.token });
});

test("7c. the pages, their scripts and styles are the same for everybody, and hold nothing secret; nothing else opens without a token", async () => {
  const [a, b] = [await launch(THERE), await launch(THERE)];
  const get = async ({ ringi: { port } }: Launched, path: string, more = {}) => ask(port, { path, headers: { Host: `127.0.0.1:${port}`, ...more } });
  assert.ok(FILES.length > 20);
  for (const path of FILES) {
    const [one, other, inside] = [await get(a, path), await get(b, path), await get(a, path, { "X-Ringi-Token": a.token })];
    assert.deepEqual([one.status, one.headers["set-cookie"]], [200, undefined], path);
    assert.ok(one.body === other.body && one.body === inside.body, path);
    // Not the port either: a page that's passed on by another server looks for its token there, and finds none.
    for (const secret of [a.token, b.token, `${a.ringi.port}`]) assert.ok(!one.body.includes(secret), path);
  }
  for (const path of [CHECK, "/api/groups", "/api/view", "/api/enter"]) {
    const answer = await ask(a.ringi.port, { method: "POST", path, headers: { Host: `127.0.0.1:${a.ringi.port}`, Origin: a.ringi.origin, ...FILE }, body: "{}" });
    assert.equal(answer.status, 401, path);
  }
  for (const path of ["/launch", "/page/closed.html", "/page/index.html", "/program/server.ts", "/.well-known/ringi"]) assert.equal((await get(a, path)).status, 404, path);
  assert.deepEqual([a.checked, b.checked], [[], []]);
});

test("8. every answer forbids code, looks and frames from elsewhere", async () => {
  const { ringi, headers } = await launch();
  const { port, origin } = ringi;
  const host = { Host: `127.0.0.1:${port}` };
  const answers = await Promise.all([
    ask(port, { headers: host }),
    ask(port, { path: "/page/page.ts", headers: headers() }),
    ask(port, post(headers({ ...FILE, Origin: origin }))),
    ask(port, post({ ...host, ...FILE, Origin: origin })),
    ask(port, { path: "/nothing", headers: headers() }),
    ask(port, { headers: { Host: "localhost" } }),
    handIn(ringi.launchLink()),
  ]);
  assert.deepEqual(answers.map(({ status }) => status), [200, 200, 200, 401, 404, 421, 200]);
  for (const { headers: all } of answers) {
    assert.equal(
      all["content-security-policy"],
      "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; " +
        "base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'",
    );
    assert.equal(all["x-frame-options"], "DENY");
    assert.equal(all["cache-control"], "no-store");
    assert.equal(all["x-content-type-options"], "nosniff");
    assert.equal(all["referrer-policy"], "no-referrer");
    assert.equal(all["cross-origin-resource-policy"], "same-origin");
    assert.equal(all["cross-origin-opener-policy"], "same-origin");
  }
});

test("8b. another site can open a page in a tab of its own, and nothing else: no frame, no script, no picture, no question", async () => {
  const { ringi, headers, checked } = await launch(THERE);
  const from = async (path: string, dest: string, site: string, method = "GET") =>
    (await ask(ringi.port, { method, path, headers: headers({ "Sec-Fetch-Site": site, "Sec-Fetch-Dest": dest, ...(method === "POST" && { ...FILE, Origin: ringi.origin }) }) })).status;
  for (const site of ["cross-site", "same-site"]) {
    for (const path of ["/", "/group?group=a", "/people", "/check"]) {
      assert.equal(await from(path, "document", site), 200, path);
      for (const dest of ["iframe", "frame", "embed", "object", "empty", "script", ""]) assert.equal(await from(path, dest, site), 403, `${path} ${dest}`);
      for (const method of ["HEAD", "POST", "OPTIONS"]) assert.equal(await from(path, "document", site, method), 403, `${method} ${path}`);
    }
    for (const [path, dest] of [["/page/page.ts", "script"], ["/page/style.css", "style"], ["/page/icon.svg", "image"], ["/words/labels.ts", "document"], ["/nothing", "document"]] as const) {
      assert.equal(await from(path, dest, site), 403, path);
      assert.equal(await from(path, dest, "same-origin"), path === "/nothing" ? 404 : 200, path);
    }
    for (const path of [CHECK, "/api/view", "/api/enter"]) assert.equal(await from(path, "document", site, "POST"), 403, path);
  }
  assert.deepEqual(checked, []);
});

test("9. the port: drawn anew at each start, another one when it's taken, and no start at all when none of them is free", async () => {
  const options = { check: async () => new Uint8Array(), open: () => {} };
  const drawn = new Set<number>();
  for (let i = 0; i < 6; i += 1) {
    const { port } = await start(options);
    assert.ok(port >= 49_152 && port <= 65_535, `${port}`);
    drawn.add(port);
    await closeAll();
  }
  // Once in a thousand times two of the six are the same, and that's no mistake.
  assert.ok(drawn.size > 4, [...drawn].join());

  // The first one never answers.
  const [silent, busy, free] = [await squatOn(0), await squatOn(0, (_, response) => response.end("busy")), await squatOn(0)];
  await free.close();
  assert.equal((await start({ ...options, port: [silent.port, busy.port, free.port] })).port, free.port);
  await assert.rejects(start({ ...options, port: [silent.port, busy.port] }), /none of 2 ports is free/);
});

test("a file arrives byte for byte, also when a letter is split between two packets", async () => {
  const { ringi, headers, checked } = await launch();
  const file = Buffer.from('{"name":"会計 é 🖋"}');
  const at = file.indexOf("計") + 1;
  for (const cuts of [[at], [at, at + 1], Array.from({ length: file.length - 1 }, (_, i) => i + 1)]) {
    const body = [0, ...cuts].map((from, i) => file.subarray(from, cuts[i]));
    const answer = await ask(ringi.port, {
      method: "POST",
      path: CHECK,
      headers: headers({ ...FILE, Origin: ringi.origin, "Transfer-Encoding": "chunked" }),
      body,
    });
    assert.equal(answer.status, 200);
    assert.deepEqual(Buffer.from(checked.at(-1) ?? []), file);
  }
});

test("a file of 5 MB is checked, and one byte more is refused before it's kept", async () => {
  const { ringi, headers, checked } = await launch();
  const most = new Uint8Array(5 * 1024 * 1024);
  const send = (body: readonly Uint8Array[], more: Record<string, string>) =>
    ask(ringi.port, { method: "POST", path: CHECK, headers: headers({ ...FILE, Origin: ringi.origin, ...more }), body });
  assert.equal((await send([most], { "Content-Length": `${most.length}` })).status, 200);
  const chunked = { "Transfer-Encoding": "chunked" };
  for (const [body, more] of [
    [[], { "Content-Length": `${most.length + 1}` }],
    [[most, new Uint8Array(1)], chunked],
  ] as const) {
    const answer = await send(body, more).catch((error: NodeJS.ErrnoException) => ({ status: error.code, body: "" }));
    // The connection may close before all of the file is sent.
    assert.ok([413, "ECONNRESET", "EPIPE"].includes(answer.status ?? ""), String(answer.status));
    if (answer.status === 413) assert.match(answer.body, /larger than 5 MB/);
  }
  assert.deepEqual(checked.map(({ length }) => length), [most.length]);
});

test("two files at a time are checked, a third is told to wait, and the page answers meanwhile", async () => {
  const done: (() => void)[] = [];
  const { ringi, headers } = await launch({
    check: () =>
      new Promise((resolve) => {
        const answer = () => resolve(new TextEncoder().encode("{}"));
        // The third one that gets as far as this is answered at once: here nobody waits for one that never should.
        if (done.push(answer) > 2) answer();
      }),
  });
  const send = () => ask(ringi.port, post(headers({ ...FILE, Origin: ringi.origin })));
  const both = [send(), send()];
  while (done.length < 2) await new Promise((resolve) => setTimeout(resolve, 5));
  const third = await send();
  assert.equal(third.status, 503);
  assert.match(third.body, /still checking/);
  assert.equal((await ask(ringi.port, { headers: headers() })).status, 200);
  for (const each of done) each();
  assert.deepEqual((await Promise.all(both)).map(({ status }) => status), [200, 200]);
  assert.equal((await send()).status, 200, "there's room again");
});

test("when the page is closed, its check stops", async () => {
  const signals: AbortSignal[] = [];
  const { ringi, headers } = await launch({
    check: (_, signal) => {
      signals.push(signal);
      return new Promise(() => {});
    },
  });
  const socket = connect(ringi.port, "127.0.0.1");
  const all = Object.entries(headers({ ...FILE, Origin: ringi.origin, "Content-Length": "2" }));
  socket.write(`POST ${CHECK} HTTP/1.1\r\n${all.map(([name, value]) => `${name}: ${value}\r\n`).join("")}\r\n{}`);
  while (signals.length === 0) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(signals[0]?.aborted, false);
  socket.destroy();
  for (let i = 0; i < 6000 && signals[0]?.aborted === false; i++) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(signals[0]?.aborted, true);
});

test("a failure inside stays inside", async () => {
  const { ringi, headers, logged } = await launch({ check: () => Promise.reject(new Error("a secret detail")) });
  const answer = await ask(ringi.port, post(headers({ ...FILE, Origin: ringi.origin })));
  assert.equal(answer.status, 500);
  assert.doesNotMatch(answer.body, /secret/);
  assert.match(logged.at(-1) ?? "", /500|failed/);
  assert.equal((await ask(ringi.port, { path: "//", headers: headers() })).status < 600, true);
  assert.equal((await ask(ringi.port, { headers: headers() })).status, 200, "it goes on");
});

// Ringi as someone starts it, from the terminal to a checked file. Each of these ends what it has started: there's one
// Ringi at a time for the folder with this home's groups.

const programs: ChildProcess[] = [];
after(() => {
  for (const each of programs) each.kill("SIGKILL");
});

interface Run {
  readonly program: ChildProcess;
  /** Waits until a text stands there that wasn't there when this was last asked, and gives it. */
  readonly says: (wanted: RegExp) => Promise<string>;
  /** How it ended: its code, or the signal. */
  readonly ended: Promise<string>;
}

/** Each has a home of its own, without a group: whoever runs these tests may use Ringi, and their groups are none of our business. */
const home = mkdtempSync(join(tmpdir(), "ringi-home-"));
after(() => rmSync(home, { recursive: true, force: true }));
const OWN = { HOME: home, USERPROFILE: home, LOCALAPPDATA: join(home, "AppData", "Local"), XDG_DATA_HOME: "" };
const DATA = dataFolder({ platform: process.platform, home, env: OWN });

/** Starts Ringi in a terminal. Without a word more it only writes the link, or each of these would open a browser. */
function run(words: readonly string[] = ["--link"], { flags = [], env = {} }: { readonly flags?: readonly string[]; readonly env?: NodeJS.ProcessEnv } = {}): Run {
  const program = spawn(process.execPath, [...flags, ...START, ...words], { cwd: ROOT, env: { ...process.env, ...OWN, ...env } });
  programs.push(program);
  let written = "";
  for (const stream of [program.stdout, program.stderr]) stream.setEncoding("utf8").on("data", (part: string) => (written += part));
  return {
    program,
    ended: new Promise((resolve) => program.on("close", (code, signal) => resolve(String(signal ?? code)))),
    async says(wanted) {
      for (let i = 0; i < 3000; i++) {
        const found = wanted.exec(written);
        if (found !== null) {
          written = written.slice(found.index + found[0].length);
          return found[0];
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      throw new Error(`Ringi wrote: ${written}`);
    },
  };
}

const LINK = /http:\/\/127\.0\.0\.1:\d+\/#[0-9a-f]{48}/;
const PAYS = "This pays 100 CKB to one address, from the group's money.";

/** The title of what Ringi says about a payment, in the browser that these headers belong to. */
async function checks(link: string, headers: Headers): Promise<string> {
  const { origin, port } = new URL(link);
  let words: Loose = TOO_SLOW;
  // On a crowded computer a check can take longer than Ringi allows. This is the program as people start it, so its limit stays.
  for (let i = 0; i < 20 && words.id === TOO_SLOW.id; i++) {
    const answer = await ask(Number(port), { ...post(headers({ ...FILE, Origin: origin })), body: REAL });
    words = JSON.parse(answer.body);
  }
  return words.title;
}

test("one command, one link, one file, and a second start gets in again", async () => {
  // Node itself holds Ringi to what it says it does: it reads its own code, and all else is in the folder for the groups.
  const reads = [join(ROOT, isPacked ? MAIN : ""), DATA].map((each) => `--allow-fs-read=${each}`);
  mkdirSync(DATA, { recursive: true });
  const ringi = run(["--link"], { flags: ["--permission", "--allow-net", "--allow-child-process", ...reads, `--allow-fs-write=${DATA}`] });
  const link = await ringi.says(LINK);
  const { headers } = await enter(link);
  const { origin, port, host } = new URL(link);
  const { body } = await ask(Number(port), { method: "POST", path: "/api/groups", headers: headers({ ...FILE, Origin: origin }), body: "{}" });
  assert.deepEqual([JSON.parse(body).outcome, JSON.parse(body).groups], ["groups", []], "no group yet, and the first page says so");
  for (const path of ["/", "/check"]) assert.match((await ask(Number(port), { path, headers: headers({ Host: host }) })).body, new RegExp(`Ringi ${VERSION} works on testnet only\\.`));
  assert.equal(await checks(link, headers), PAYS);

  const again = run();
  await again.says(/Ringi is already running, and has opened its page again/);
  assert.equal(await again.ended, "0");
  const second = await ringi.says(LINK);
  assert.equal(new URL(second).origin, new URL(link).origin);
  await enter(second);
  ringi.program.kill("SIGKILL");
  await ringi.ended;
});

test("`--version` says which Ringi this is, and nothing is started", async () => {
  const ringi = run(["--version"]);
  assert.equal(await ringi.ended, "0");
  assert.equal(await ringi.says(/^[^]*$/), `${VERSION}\n`);
});

test("where Ringi can't start, it says so in one line, and ends", async () => {
  // The system lets no program listen any more.
  const NONE = `data:text/javascript,import { Server } from "node:net"; Server.prototype.listen = function () { setImmediate(() => this.emit("error", Object.assign(new Error("a secret"), { code: "EMFILE" }))); return this; };`;
  const ringi = run(["--link"], { flags: ["--import", NONE] });
  assert.equal(await ringi.ended, "1");
  assert.match(await ringi.says(/^[^]*$/), /^Ringi can't start on this computer\. For whoever repairs it: Error EMFILE\b(?!.*secret).*\n$/);
});

test("two starts at the same moment: one of them runs, and the other has it open its page again", async () => {
  const both = [run(), run()] as const;
  const other = await Promise.race(both.map((each) => each.ended.then(() => each)));
  await other.says(/^Ringi is already running, and has opened its page again\. .*\n$/);
  assert.equal(await other.ended, "0");
  const ringi = both.find((each) => each !== other)!;
  await ringi.says(LINK);
  await enter(await ringi.says(LINK));
  ringi.program.kill("SIGKILL");
  await ringi.ended;
  assert.deepEqual(readdirSync(DATA).filter((name) => name !== "lock"), ["running"], "a Ringi that was killed leaves its file");
  const next = run();
  await enter(await next.says(LINK));
  next.program.kill("SIGKILL");
  await next.ended;
});

test("another version that still runs has to be closed first, and the terminal says so", async (t) => {
  const old = await takeAlone(DATA);
  assert.ok(old.isNew);
  t.after(old.release);
  const { port } = await squatOn(0, ({ headers }, response) => {
    const proof = createHmac("sha256", old.secret).update(`Ringi: the page is open\n${headers["x-ringi-number"]}\n12.3.45`).digest("hex");
    response.end(JSON.stringify({ version: "12.3.45", proof }));
  });
  await old.tell(port);
  const ringi = run();
  assert.equal(await ringi.ended, "0");
  const sentence = `Ringi 12.3.45 is still running in another window, and this is Ringi ${VERSION}. Close that window first, then start this one again.\n`;
  assert.equal(await ringi.says(/^[^]*$/), sentence);
});

test("a Ringi that has the groups and doesn't answer: none starts beside it, and the terminal says what to do", async (t) => {
  const old = await takeAlone(DATA);
  assert.ok(old.isNew);
  t.after(old.release);
  const ringi = run();
  assert.equal(await ringi.ended, "1");
  assert.match(await ringi.says(/^[^]*$/), /^Another Ringi on this computer has your groups open, but it doesn't answer\. Close the window where it runs, .*\n$/);
});

const LINUX = { skip: process.platform === "linux" ? false : "elsewhere the browser would really open" };
const NO_WINDOWS = { skip: process.platform === "win32" ? "Windows has no signals: `install/windows.test.ts` closes a real window there" : false };

test("the browser is started with a file, never with the link, and where none opens, the link in the terminal is enough", LINUX, async (t) => {
  const home = mkdtempSync(join(tmpdir(), "ringi-home-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const [folder, asked] = [join(home, "programs"), join(home, "asked.txt")];
  mkdirSync(folder);
  writeFileSync(join(folder, "xdg-open"), `#!/bin/sh\nprintf '%s\\n' "$@" > "$HOME/asked.txt"\n`, { mode: 0o755 });
  // The second home has no program that opens anything.
  for (const PATH of [folder, home]) {
    const ringi = run([], { env: { HOME: home, PATH } });
    await ringi.says(/Ringi opens in your browser\. If it doesn't, open this link within a minute\. It works once:/);
    const link = await ringi.says(LINK);
    await ringi.says(/Ringi runs until you close this window or press Ctrl\+C\./);
    const file = join(home, "Ringi", "open-ringi.html");
    assert.ok(readFileSync(file, "utf8").includes(link));
    if (PATH === folder) {
      for (let i = 0; i < 3000 && !existsSync(asked); i++) await new Promise((resolve) => setTimeout(resolve, 20));
      assert.equal(readFileSync(asked, "utf8"), `${file}\n`);
    }
    assert.equal(await checks(link, (await enter(link)).headers), PAYS);
    for (let i = 0; i < 3000 && existsSync(join(home, "Ringi")); i++) await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepEqual(readdirSync(home).sort(), [".local", "asked.txt", "programs"], "nothing is left of it");
    ringi.program.kill("SIGKILL");
    await ringi.ended;
  }
});

test("Ringi ends with its window, and with Ctrl+C", NO_WINDOWS, async () => {
  for (const signal of ["SIGHUP", "SIGINT", "SIGTERM"] as const) {
    const ringi = run();
    const { port } = new URL(await ringi.says(LINK));
    ringi.program.kill(signal);
    await ringi.says(/Ringi is closing\./);
    assert.equal(await ringi.ended, signal);
    assert.equal(await reach("127.0.0.1", Number(port)), "ECONNREFUSED");
  }
});

test("no program can open Node's debugger in Ringi, and a fault that nobody caught ends nothing", NO_WINDOWS, async () => {
  const FAULT = `data:text/javascript,process.on("SIGUSR2", () => setTimeout(() => { throw new RangeError("https://discord.com/api/webhooks/1/secret"); }));`;
  const ringi = run(["--link"], { flags: ["--import", FAULT] });
  const link = await ringi.says(LINK);
  await ringi.says(/Ringi runs until .*\n/);
  // Node's documentation: "SIGUSR1 is reserved by Node.js to start the debugger."
  ringi.program.kill("SIGUSR1");
  ringi.program.kill("SIGUSR2");
  assert.match(await ringi.says(/^[^]*For whoever repairs it: .*\n/), /^Something went wrong inside Ringi, and it goes on\. For whoever repairs it: a fault that nobody caught: RangeError[^/]*\n$/);
  assert.equal(await checks(link, (await enter(link)).headers), PAYS);
  ringi.program.kill("SIGINT");
  await ringi.says(/^\s*Ringi is closing\./);
  assert.equal(await ringi.ended, "SIGINT");
});

/** Its clock jumps ahead by nine hours when it's told to. */
const NIGHT = "data:text/javascript,const now = Date.now; let night = 0; Date.now = () => now() + night; process.on('SIGUSR2', () => (night = 9 * 3600 * 1000));";

test("the computer sleeps for a night: the page that's open works on, a link from the evening doesn't, and a new start opens the page again", NO_WINDOWS, async () => {
  const ringi = run(["--link"], { flags: ["--import", NIGHT] });
  const link = await ringi.says(LINK);
  const { headers } = await enter(link);
  await run().ended;
  const evening = await ringi.says(LINK);
  ringi.program.kill("SIGUSR2");
  ringi.program.kill("SIGSTOP");
  await new Promise((resolve) => setTimeout(resolve, 2000));
  ringi.program.kill("SIGCONT");

  assert.equal(await checks(link, headers), PAYS);
  assert.equal((await handIn(evening)).status, 401);
  await run().ended;
  await enter(await ringi.says(LINK));
  ringi.program.kill("SIGKILL");
  await ringi.ended;
});

test("the disk, the network and other programs are used in these places only", () => {
  // In all of Ringi's code. Only `chain/ask.ts` asks the two public nodes, only `post/socket.ts` connects to relays, and only
  // `chat/send.ts` writes to a chat.
  // What runs the groups uses these parts, the one for Neuron and the store. Without a group, the program asks nobody on
  // the network, reads no other file, and writes only two small ones: for the browser, and for a second start.
  const RUNS_A_GROUP = /^(?:program[\\/](?:alone|clock|compared|groups|loop|main|memory|notes|others|outside|payments|ringi|run|sending|setup|signing|telling)|setup[\\/](?:door|folder|notes|out))\.ts$/;
  const found: string[] = [];
  const folder = new URL("../src/", import.meta.url);
  for (const file of readdirSync(folder, { recursive: true, encoding: "utf8" })) {
    if (!file.endsWith(".ts") || file.endsWith(".d.ts")) continue;
    const text = readFileSync(new URL(file.replaceAll("\\", "/"), folder), "utf8").replace(/^\s*\/\/.*$/gm, "");
    if (!/^(?:chain|neuron|post|store)/.test(file) && !RUNS_A_GROUP.test(file)) {
      assert.doesNotMatch(text, /from "[^"]*\/(?:chain|neuron|post|store)\//, file);
      if (file.startsWith("program")) assert.doesNotMatch(text, /from "\.\/(?:others|run)\.ts"/, file);
    }
    for (const [use] of text.matchAll(/\b(?:readFileSync|spawn|request|fetch|connect|createServer)\([^,)]*/g)) {
      found.push(`${file.replaceAll("\\", "/")}: ${use}`);
    }
    for (const [, name] of text.matchAll(/from "((?:node:)?[^."][^"]*)"/g)) {
      if (!name?.startsWith("@noble/") && !name?.startsWith("@scure/")) found.push(`${file.replaceAll("\\", "/")}: ${name}`);
    }
  }
  assert.deepEqual(found.sort(), [
    "chain/ask.ts: node:crypto",
    "chain/ask.ts: node:http",
    "chain/ask.ts: node:https",
    "chain/look.ts: node:timers/promises",
    "chat/chat.ts: node:crypto",
    "chat/send.ts: node:http",
    "chat/send.ts: node:https",
    "chat/standing.ts: node:crypto",
    "neuron/find.ts: node:fs/promises",
    "neuron/find.ts: node:path",
    "neuron/find.ts: node:timers/promises",
    "neuron/folder.ts: node:crypto",
    "neuron/folder.ts: node:fs/promises",
    "neuron/folder.ts: node:path",
    "neuron/usual.ts: node:fs/promises",
    "neuron/usual.ts: node:os",
    "neuron/usual.ts: node:path",
    "page/door.ts: fetch(path",
    "post/clock.ts: node:crypto",
    "post/nip44.ts: node:crypto",
    "post/socket.ts: ws",
    "post/sums.ts: node:crypto",
    "program/alone.ts: node:crypto",
    "program/alone.ts: node:fs/promises",
    "program/alone.ts: node:http",
    "program/alone.ts: node:timers/promises",
    "program/alone.ts: request(options",
    "program/browser.ts: node:child_process",
    "program/browser.ts: node:fs/promises",
    "program/browser.ts: node:os",
    "program/browser.ts: node:path",
    'program/browser.ts: spawn(commands[process.platform] ?? "xdg-open"',
    "program/checker.ts: node:child_process",
    "program/checker.ts: node:url",
    "program/checker.ts: spawn(process.execPath",
    "program/code.ts: node:fs",
    "program/code.ts: node:module",
    'program/code.ts: readFileSync(at("../../package.json"',
    "program/code.ts: readFileSync(at(`..${path}`",
    "program/desk.ts: node:crypto",
    "program/end.ts: node:timers/promises",
    "program/folders.ts: node:os",
    "program/folders.ts: node:path",
    "program/loop.ts: node:timers/promises",
    "program/payments.ts: node:fs",
    "program/payments.ts: node:path",
    "program/ringi.ts: node:timers/promises",
    "program/run.ts: node:path",
    "program/run.ts: node:timers/promises",
    "program/server.ts: createServer((message",
    "program/server.ts: node:crypto",
    "program/server.ts: node:http",
    "program/server.ts: node:net",
    "program/setup.ts: node:crypto",
    "program/setup.ts: node:util",
    "setup/code.ts: node:crypto",
    "setup/notes.ts: node:crypto",
    "store/disk.ts: node:fs",
    "store/disk.ts: node:fs/promises",
    "store/folder.ts: node:fs",
    "store/folder.ts: node:path",
    "store/key.ts: node:crypto",
    "store/key.ts: node:fs",
    "store/key.ts: node:path",
    "store/lines.ts: node:buffer",
    "store/lines.ts: node:fs",
    "store/lines.ts: node:timers/promises",
    "store/lock.ts: createServer(",
    "store/lock.ts: node:fs",
    "store/lock.ts: node:net",
    "store/lock.ts: node:path",
    "store/notes.ts: node:crypto",
    "store/run.ts: node:fs",
    "store/run.ts: node:path",
    "store/store.ts: node:path",
  ]);
});
