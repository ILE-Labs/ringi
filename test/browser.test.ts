// How the page opens in the browser: with a small file that only this user can read, and never with the link itself on
// a command line. The last part needs Chrome, Chromium or Edge, and is left out where there's none. `install/` tries the
// browser that each computer has.

import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, test } from "node:test";
import { pathToFileURL } from "node:url";

import { createLauncher } from "../src/program/browser.ts";
import { closeAll, start } from "./program/browser.ts";
import { PROGRAM, startChrome, type Chrome } from "./program/chrome.ts";

const LINK = "http://127.0.0.1:1/launch?code=0123456789abcdef";
const place = mkdtempSync(join(tmpdir(), "ringi-browser-"));
after(() => rmSync(place, { recursive: true, force: true }));
afterEach(closeAll);

/** A launcher with a home of its own, and what it had the browser open. */
function launcherIn(name: string) {
  const folder = join(place, name, "Ringi");
  mkdirSync(join(place, name), { recursive: true });
  const started: string[] = [];
  return { folder, started, ...createLauncher({ folder, start: (file) => void started.push(file) }) };
}

test("the browser gets a file that leads on to the link, and the file goes once a browser has come in", async () => {
  const { folder, started, open, done } = launcherIn("one");
  assert.equal(await open(LINK), true);
  const file = join(folder, "open-ringi.html");
  assert.deepEqual(started, [file]);
  assert.equal(readFileSync(file, "utf8").split(LINK).length, 3, "for the browser, and for a person if it doesn't go on");
  await done();
  assert.ok(!existsSync(folder), "nothing is left, not even the folder");
  await done();
});

test("nobody else on this computer can read the file, also when one was there before", { skip: process.platform === "win32" ? "Windows has no such numbers" : false }, async () => {
  const { folder, open } = launcherIn("two");
  await open(LINK);
  assert.equal(statSync(folder).mode & 0o777, 0o700);
  const file = join(folder, "open-ringi.html");
  assert.equal(statSync(file).mode & 0o777, 0o600);
  chmodSync(file, 0o666);
  await open(LINK);
  assert.equal(statSync(file).mode & 0o777, 0o600);
});

test("a folder that was there stays, with everything in it", async () => {
  const { folder, open, done } = launcherIn("three");
  mkdirSync(join(folder, "data"), { recursive: true });
  await open(LINK);
  await done();
  assert.ok(existsSync(join(folder, "data")));
  assert.ok(!existsSync(join(folder, "open-ringi.html")));
});

test("where no file can be written, no browser starts: the link is only on the terminal", async () => {
  const { folder, started, open, done } = launcherIn("four");
  writeFileSync(folder, "a file with the folder's name");
  assert.equal(await open(LINK), false);
  assert.deepEqual(started, []);
  await done();
  assert.equal(readFileSync(folder, "utf8"), "a file with the folder's name");
});

const CHROME = { skip: PROGRAM === undefined ? "there's no browser on this computer" : false };
let chrome: Chrome;
before(async () => {
  if (PROGRAM !== undefined) chrome = await startChrome(PROGRAM);
});
after(async () => {
  if (PROGRAM !== undefined) await chrome.close();
});

test("a real browser that opens the file gets to Ringi's page, and the file is gone", CHROME, async () => {
  const { folder, started, open, done } = launcherIn("Kévin's home, 王");
  const ringi = await start({ check: async () => new Uint8Array(), open: () => {}, entered: () => void done(), port: 0 });
  assert.ok(ringi.isNew);
  await open(ringi.launchLink());
  const tab = await chrome.open(pathToFileURL(started[0] ?? "").href);
  assert.equal(await tab.run("document.querySelector('h1').textContent"), "Check before you sign");
  assert.equal(await tab.run("history.length"), 2, "the empty tab and Ringi's page: going back leads to neither of the two before it");
  for (let i = 0; i < 3000 && existsSync(folder); i++) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(!existsSync(folder));
  assert.deepEqual([...tab.problems], []);
});
