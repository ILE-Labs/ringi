// What others can do in the very browser in which somebody uses Ringi: a page of another server on this computer, and a page
// of a website. Only a real browser decides what one page gets of another, so these tests need one.

import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";

import { LABELS } from "../src/words/labels.ts";
import { closeAll, handIn, squatOn } from "./program/browser.ts";
import { PROGRAM, startChrome, type Chrome, type Tab } from "./program/chrome.ts";
import { inFront } from "./setup/front.ts";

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
const TOKEN = 'localStorage.getItem("token")';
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
