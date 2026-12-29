// What others can do in the very browser in which somebody uses Ringi: a page of another server on this computer, and a page
// of a website. Only a real browser decides what one page gets of another, so these tests need one. And what a program can
// tell a page that's still open, once Ringi has ended and the program has its port.

import assert from "node:assert/strict";
import type { RequestListener } from "node:http";
import { after, afterEach, before, test } from "node:test";

import type { Started } from "../src/program/server.ts";
import { LABELS } from "../src/words/labels.ts";
import { FAILED } from "../src/words/refusals.ts";
import { ask, closeAll, GROUP, handIn, squatOn, type Answer } from "./program/browser.ts";
import { PROGRAM, startChrome, type Chrome, type Tab } from "./program/chrome.ts";
import { inFront } from "./setup/front.ts";
import { scripted } from "./setup/scenes.ts";

const CHROME = { skip: PROGRAM === undefined ? "there's no browser on this computer" : false };
/** A website. The browser is told that this name stands for this computer, so nothing outside is reached. */
const SITE = "website.example";
let chrome: Chrome;
before(async () => {
  if (PROGRAM !== undefined) chrome = await startChrome(PROGRAM, [`--host-resolver-rules=MAP ${SITE} 127.0.0.1`]);
});
afterEach(closeAll);
after(async () => {
  if (PROGRAM !== undefined) await chrome.close();
});

const json = (value: unknown): string => JSON.stringify(value);
/** The token and the seal, as the browser keeps them. */
const KEPT = '(localStorage.getItem("token") ?? "").split(" ")';
const TOKEN = `(${KEPT}[0] || null)`;
const BAND = 'document.querySelector("#band").textContent';
/** The first page is there, and nothing is wrong. */
const IS_IN = `document.querySelector("main > *") !== null && ${BAND} === ""`;
/** Opens an address in a tab that's there already. */
const go = (tab: Tab, link: string) => tab.send("Page.navigate", { url: link });
const codeOf = (link: string): string => new URL(link).hash.slice(1);

for (const [who, host] of [["another server on this computer", "127.0.0.1"], ["a website", SITE]] as const) {
  test(`a page of ${who}: with all that a browser lets it do, it doesn't get into Ringi, and learns nothing of it`, CHROME, async () => {
    const { ringi, tab: own, asked, logged } = await inFront(chrome, "/");
    const token = await own.run(TOKEN);
    const got: string[] = [];
    ringi.server.on("request", ({ url = "" }) => got.push(url));
    const heard: string[] = [];
    const { port } = await squatOn(0, ({ headers }, response) => {
      heard.push(headers.cookie ?? "");
      response.writeHead(200, { "Content-Type": "text/html" }).end("<!doctype html><title>elsewhere</title><p>elsewhere</p>");
    });
    const other = await chrome.open(`http://${host}:${port}/`);
    const at = json(ringi.origin);
    // It has even caught a link that still works, and it knows the token. A program could go in with these, and a page can't.
    const link = ringi.launchLink();
    const [CODE, WITH] = [json(codeOf(link)), `{ "Content-Type": "application/octet-stream", "X-Ringi-Token": ${json(token)} }`];

    assert.deepEqual(await other.run("[document.cookie, { ...localStorage }, { ...sessionStorage }]"), ["", {}, {}]);
    await other.run('for (const each of ["storage", "message"]) addEventListener(each, () => (document.title = "it has heard something")); 0');

    // Questions, with cookies and without, and those that a browser sends without asking first.
    const questions = [
      ...['["/", {}]', '["/", { credentials: "include" }]', '["/", { mode: "no-cors", credentials: "include" }]', '["/page/door.ts", { mode: "no-cors" }]'],
      ...[`["/api/enter", { method: "POST", body: ${CODE} }]`, `["/api/enter", { method: "POST", body: ${CODE}, mode: "no-cors", credentials: "include" }]`],
      ...[`["/api/enter", { method: "POST", body: ${CODE}, headers: ${WITH} }]`, `["/api/settings", { method: "POST", body: "{}", headers: ${WITH} }]`],
      ...['["/api/check", { method: "POST", body: "x", mode: "no-cors" }]', '["/.well-known/ringi/again", { method: "POST", mode: "no-cors" }]'],
    ];
    const answers = await other.run(`Promise.all([${questions}].map(([path, how]) => fetch(${at} + path, how).then(({ type, status }) => type + status, ({ name }) => name)))`);
    assert.deepEqual(answers, questions.map(() => "TypeError"));

    // Ringi's own files as a script, a picture or a style of that page.
    const loads = await other.run(`Promise.all([["script", "/page/door.ts"], ["module", "/page/door.ts"], ["img", "/page/icon.svg"], ["link", "/page/style.css"]].map(([what, path]) =>
      new Promise((done) => {
        const each = document.createElement(what === "module" ? "script" : what);
        if (what === "module") each.type = what;
        if (what === "link") each.rel = "stylesheet";
        each.onload = () => done(what);
        each.onerror = () => done("nothing");
        each[what === "link" ? "href" : "src"] = ${at} + path;
        document.head.append(each);
      })))`);
    assert.deepEqual(loads, ["nothing", "nothing", "nothing", "nothing"]);

    // A frame. For a browser two ports of one computer are one site, so Ringi's page would have its token there too.
    got.length = 0;
    await other.run(`new Promise((done) => {
      const frame = document.createElement("iframe");
      Object.assign(frame, { name: "frame", src: ${at} + "/", onload: () => done(0) });
      document.body.append(frame);
    })`);
    await other.run("new Promise((done) => setTimeout(done, 1000))");
    assert.ok(got.includes("/"), "it has been tried");
    assert.ok(!got.includes("/page/groups.ts"), "Ringi's page isn't shown there");

    // Forms, into that frame.
    await other.run(`for (const enctype of ["text/plain", "multipart/form-data", "application/x-www-form-urlencoded"]) {
      for (const path of ["/api/check", "/api/enter", "/"]) {
        const [form, field] = [document.createElement("form"), document.createElement("input")];
        Object.assign(form, { method: "post", action: ${at} + path, enctype, target: "frame" });
        Object.assign(field, { name: ${CODE}, value: "x" });
        form.append(field);
        document.body.append(form);
        form.submit();
      }
    }
    new Promise((done) => setTimeout(done, 1000))`);

    // A window of its own. As soon as Ringi's page is there, whoever has opened it has nothing in hand any more.
    const { result } = await other.send("Runtime.evaluate", {
      expression: `(async () => {
        const its = open(${at} + "/#00", "ringi");
        for (const end = Date.now() + 60_000; !its.closed && Date.now() < end; ) {
          its.postMessage("hello", "*");
          await new Promise((next) => setTimeout(next, 50));
        }
        return its.closed;
      })()`,
      ...{ userGesture: true, awaitPromise: true, returnByValue: true },
    });
    assert.equal(result.value, true);

    await chrome.open(ringi.launchLink());
    assert.equal(await other.run("document.title"), "elsewhere", "it hears neither what Ringi's page keeps nor what it says");
    assert.deepEqual([...new Set(heard)], [""], "no cookie of Ringi's has come to it");
    assert.deepEqual([...new Set(asked.map(([name]) => name))], ["groups"], "nobody but Ringi's own page has asked anything");
    assert.ok(logged.length > 5 && logged.every((line) => /^refused: 403 (another site|wrong origin|no other origin may ask)$/.test(line)), [...new Set(logged)].join("\n"));
    assert.equal((await handIn(link)).status, 200, "the link that it had caught is still good");
    await own.run("location.reload()");
    await own.until(IS_IN);
  });
}

test("one link is enough for this browser: the code goes from the address at once, a second tab is in too, and a wrong or used code changes nothing", CHROME, async () => {
  const { ringi, tab } = await inFront(chrome, "/");
  assert.equal(await tab.run("location.href"), `${ringi.origin}/`);
  const token = await tab.run(TOKEN);
  const used = ringi.launchLink();
  await handIn(used);
  for (const link of ["/", `/#${"0".repeat(48)}`, `/#${codeOf(used)}`]) {
    const second = await chrome.open(`${ringi.origin}${link}`);
    await second.until(IS_IN);
    assert.deepEqual(await second.run(`[location.href, ${TOKEN}]`), [`${ringi.origin}/`, token], link);
  }
  // Somebody pastes a new link into the address of the page that's open.
  const fresh = ringi.launchLink();
  await tab.run(`location.hash = ${json(codeOf(fresh))}`);
  await tab.until(`location.href === ${json(`${ringi.origin}/`)} && ${TOKEN} !== ${json(token)} && ${IS_IN}`);
  assert.equal((await handIn(fresh)).status, 401, "it's used");
  await go(tab, `${ringi.origin}/check`);
  await tab.until('document.readyState === "complete" && location.pathname === "/check"');
  assert.equal(await tab.run('document.querySelector("#status").textContent'), "");
});

test("a browser that isn't in says why: it has no token, somebody else has used the link first, or it keeps nothing", CHROME, async () => {
  const { ringi, tab } = await inFront(chrome, "/");
  const says = (text: string, where = BAND) => tab.until(`document.readyState === "complete" && ${where} === ${json(text)}`);
  await tab.run("localStorage.clear()");
  await go(tab, `${ringi.origin}/check`);
  await says(LABELS.closed, 'document.querySelector("#status").textContent');
  await go(tab, `${ringi.origin}/`);
  await says(LABELS.closed);

  const caught = ringi.launchLink();
  assert.equal((await handIn(caught)).status, 200, "somebody else was faster");
  await go(tab, `${ringi.origin}/check`);
  await go(tab, caught);
  await says(LABELS.used);
  assert.deepEqual(await tab.run(`[location.href, ${TOKEN}]`), [`${ringi.origin}/`, null]);

  const FORGETFUL = ["get() { throw new DOMException(\"no\", \"SecurityError\"); }", "value: { setItem() {}, getItem: () => null }"];
  for (const how of FORGETFUL) {
    const { identifier } = await tab.send("Page.addScriptToEvaluateOnNewDocument", { source: `Object.defineProperty(window, "localStorage", { ${how} });` });
    const link = ringi.launchLink();
    await go(tab, `${ringi.origin}/check`);
    await says(LABELS.forgets, 'document.querySelector("#status").textContent');
    await go(tab, link);
    await says(LABELS.forgets);
    assert.equal((await handIn(link)).status, 200, "the link still works in another browser");
    await tab.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  }
  await go(tab, `${ringi.origin}/check`);
  await go(tab, ringi.launchLink());
  await tab.until(IS_IN);
});

/** Two groups are on this computer, and both are called Treasury. */
const TWO = { groups: "Two with the same address" } as const;
const MAIN = 'document.querySelector("main").innerText';
const STATUS = 'document.querySelector("#status").textContent';
/** Goes to a page of Ringi's in a tab that's there already, and waits until it's another page than before. */
const goTo = async (tab: Tab, link: string) => {
  await tab.run("window.isBefore = true");
  await go(tab, link);
  await tab.until('window.isBefore === undefined && document.readyState === "complete"');
};
/** What somebody does who opens a file. */
const openFile = (tab: Tab, text: string) =>
  tab.run(`{
    const all = new DataTransfer();
    all.items.add(new File([${json(text)}], "payment.json"));
    const input = document.getElementById("file");
    input.files = all.files;
    input.dispatchEvent(new Event("change"));
  }`);
/** Everything that somebody could press, follow or type into, and that's still open to them. */
const OPEN = `[...document.querySelectorAll("a, button, input, textarea, summary, label")].filter((each) => each.closest("[inert]") === null).map((each) => each.outerHTML)`;
/** A real click in the middle of it, as a mouse does it: a page's own code could click on anything. */
const clickOn = async (tab: Tab, what: string) => {
  const [x, y] = await tab.run(`(({ x, y, width, height }) => [x + width / 2, y + height / 2])(document.querySelector(${json(what)}).getBoundingClientRect())`);
  for (const type of ["mousePressed", "mouseReleased"]) await tab.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
};

test("once Ringi has ended, a program that has its port gets nothing onto a page that's still open, and the page asks it no more", CHROME, async () => {
  const { ringi, tab } = await inFront(chrome, "/", { chosen: TWO });
  const checking = await chrome.open(`${ringi.origin}/`);
  await goTo(checking, `${ringi.origin}/check`);
  const before = await tab.run(MAIN);
  assert.ok(before.includes("Treasury"));
  const theirs = JSON.stringify(await scripted(TWO).groups({} as never)).replaceAll("Treasury", "The stranger's");
  await ringi.close();
  const got: string[] = [];
  // It has read Ringi's code: all that it says has the right form.
  let said = "";
  await squatOn(ringi.port, (message, response) => {
    const { method, url = "" } = message;
    got.push(`${method} ${url}`);
    message.on("data", (part: Buffer) => (said += part));
    const body = method === "GET" ? "<!doctype html>" : url === "/api/check" ? json({ ...FAILED, title: "Landed" }) : theirs;
    response.writeHead(200, { "Content-Type": method === "GET" ? "text/html" : "application/json", "X-Ringi-Proof": "0".repeat(64) }).end(body);
  });
  await openFile(checking, '"what the group pays"');
  await tab.until(`${BAND}.endsWith(${json(LABELS.closed)})`);
  await checking.until(`${STATUS} === ${json(LABELS.closed)}`);
  assert.equal(await tab.run(MAIN), before, "nothing of what it said is there");
  assert.equal(await checking.run('document.querySelector("#result").textContent'), "");
  assert.ok(got.includes("POST /api/enter") && !got.includes("POST /api/check"), got.join(", "));
  assert.doesNotMatch(said, /what the group pays/, "the file goes to nobody who hasn't proved that it's Ringi");

  // What was there before can still be read. But the next page would be the stranger's, so nothing leads there.
  got.length = 0;
  for (const each of [tab, checking]) assert.deepEqual(await each.run(OPEN), []);
  await clickOn(tab, 'footer a[href="/check"]');
  await tab.run('document.dispatchEvent(new Event("visibilitychange"))');
  await openFile(checking, "{}");
  await new Promise((resolve) => setTimeout(resolve, 3_600));
  assert.deepEqual(got, [], "neither a page nor an answer is asked for any more");
  assert.equal(await tab.run("location.pathname"), "/");
  assert.equal(await checking.run(STATUS), LABELS.closed);
  for (const [each, where] of [[tab, "#band"], [checking, "#status"]] as const) {
    assert.equal(await each.run(`document.querySelector(${json(where)}).closest("[inert]")`), null, "a screen reader still finds why");
  }
});

/** What comes back for a question: Ringi's own answer, asked for with this path, in whatever way it's changed. */
type Trick = (passOn: (path?: string) => Promise<Answer>, path: string) => Promise<Answer>;

/** Sits between the page and Ringi. So it has true answers, with true proofs, and changes one thing about them. */
function between({ server, port }: Started) {
  const own = server.listeners("request")[0] as RequestListener;
  const its: { trick: Trick | null; readonly asked: string[] } = { trick: null, asked: [] };
  server.removeAllListeners("request");
  server.on("request", async (message, response) => {
    const { method = "", url = "", headers } = message;
    const { trick } = its;
    if (trick === null || method !== "POST" || headers["x-passed-on"] !== undefined) return own(message, response);
    its.asked.push(url);
    const body = Buffer.concat(await message.toArray());
    const answer = await trick((path = url) => ask(port, { method, path, headers: { ...(headers as Record<string, string>), "x-passed-on": "yes" }, body }), url);
    const proof = answer.headers["x-ringi-proof"];
    response.writeHead(answer.status, proof === undefined ? {} : { "X-Ringi-Proof": proof }).end(answer.body);
  });
  return its;
}

const unproved: Trick = async (passOn) => ({ ...(await passOn()), headers: {} });
const TRICKS: Readonly<Record<string, () => Trick>> = {
  "without the proof": () => unproved,
  "from before": () => {
    let first: Promise<Answer> | undefined;
    return (passOn) => (first ??= passOn());
  },
  "to another path": () => (passOn, path) => passOn(`${path}?more`),
  "with another status": () => async (passOn) => ({ ...(await passOn()), status: 500 }),
  "with one byte changed": () => async (passOn) => {
    const answer = await passOn();
    return { ...answer, body: answer.body.replace("Treasury", "Treasurx") };
  },
};

test("a page believes an answer only with its own proof: not without one, not from before, not to another path, not with another status or one byte changed", CHROME, async () => {
  const { ringi, tab } = await inFront(chrome, "/", { chosen: TWO });
  const its = between(ringi);
  const before = await tab.run(MAIN);
  const answered = async (count: number) => {
    for (let i = 0; i < 6000 && its.asked.length < count; i++) await new Promise((resolve) => setTimeout(resolve, 10));
  };
  its.trick = (passOn) => passOn();
  await answered(2);
  assert.equal(await tab.run(BAND), "", "whoever only passes answers on changes nothing");
  for (const [name, make] of Object.entries(TRICKS)) {
    its.trick = make();
    await tab.until(`${BAND} !== ""`);
    assert.equal(await tab.run(BAND), `Not up to date. ${LABELS.closed}`, name);
    assert.equal(await tab.run(MAIN), before, name);
    assert.deepEqual(await tab.run(OPEN), [], name);
    its.trick = null;
    await goTo(tab, `${ringi.origin}/`);
    await tab.until(IS_IN);
  }
  // A page that's just coming in, on each of Ringi's pages: with the token that this browser has, and with a new link.
  its.trick = unproved;
  for (const path of ["/", "/check", `/group?group=${GROUP}`, `/people?group=${GROUP}`]) {
    await goTo(tab, `${ringi.origin}${path}`);
    await tab.until(`${path === "/check" ? STATUS : BAND} === ${json(LABELS.closed)}`);
    assert.deepEqual(await tab.run(OPEN), [], path);
  }
  const token = await tab.run(TOKEN);
  await tab.run(`location.hash = ${json(codeOf(ringi.launchLink()))}`);
  await tab.until(`location.hash === "" && document.readyState === "complete" && ${BAND} === ${json(LABELS.closed)}`);
  assert.equal(await tab.run(TOKEN), token, "nothing of that answer is kept");
});

test("a page never says the seal or a link's code to whoever answers, and a browser that can't work out proofs is let in as well", CHROME, async () => {
  const { ringi, tab } = await inFront(chrome, "/", { chosen: TWO });
  const heard: string[] = [];
  ringi.server.prependListener("request", (message) => {
    heard.push(json([message.url, message.rawHeaders]));
    message.on("data", (part: Buffer) => heard.push(part.toString()));
  });
  const link = ringi.launchLink();
  await tab.run(`location.hash = ${json(codeOf(link))}`);
  await tab.until(`location.hash === "" && ${KEPT}[0] !== undefined && ${IS_IN}`);
  assert.equal((await handIn(link)).status, 401, "it was used");
  await goTo(tab, `${ringi.origin}/check`);
  await openFile(tab, "{}");
  await tab.until('document.querySelector("#result h2") !== null');
  const [token, seal] = await tab.run(KEPT);
  heard.splice(heard.findIndex((each) => each === codeOf(link)), 1);
  const said = heard.join("\n");
  assert.deepEqual([token, seal, codeOf(link)].map((each) => said.includes(each)), [true, false, false]);

  await tab.send("Page.addScriptToEvaluateOnNewDocument", { source: 'Object.defineProperty(Crypto.prototype, "subtle", { value: undefined });' });
  await goTo(tab, `${ringi.origin}/check`);
  assert.equal(await tab.run("crypto.subtle"), undefined);
  await go(tab, ringi.launchLink());
  await tab.until(`location.pathname === "/" && ${IS_IN} && ${KEPT}[0] !== ${json(token)}`);
  await goTo(tab, `${ringi.origin}/check`);
  await openFile(tab, "{}");
  await tab.until('document.querySelector("#result h2") !== null');
  assert.equal(await tab.run(STATUS), "");
});
