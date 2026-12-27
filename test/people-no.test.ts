// Over real programs, as four people see it on their pages: somebody says no and thinks again, and whoever asked takes
// the request back.

import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";

import { LABELS } from "../src/words/labels.ts";
import { closeAll as closeNodes } from "./chain/servers.ts";
import { closeAll } from "./program/browser.ts";
import { PROGRAM, startChrome, type Chrome } from "./program/chrome.ts";
import { village } from "./run/village.ts";

const CHROME = { skip: PROGRAM === undefined ? "there's no browser on this computer" : false };
let chrome: Chrome;
before(async () => {
  if (PROGRAM !== undefined) chrome = await startChrome(PROGRAM);
});
afterEach(closeAll);
after(async () => {
  if (PROGRAM !== undefined) await chrome.close();
  await closeNodes();
});

const WHY = "Their post names another address.";

test("one says no and the turn moves on, then signs all the same, and Rui takes the request back", CHROME, async (t) => {
  const { all, at, sits, look, asks, turnOf, signs, saves } = await village(t, chrome, [1000]);
  for (const name of ["Rui", "Lin", "Kai", "Sam"] as const) await sits(name);
  await look();
  const id = await asks("Hall", "100");
  await look();
  const { asked: [first, second], backup: [third] } = turnOf(id);
  assert.ok(first !== undefined && second !== undefined && third !== undefined);
  const [one, two, three, rui] = [at(first), at(second), at(third), at("Rui")];
  await three.sees("You're the backup");

  // A no, with its reason.
  await one.tab.run(`document.getElementById("open-${id}").click()`);
  await one.press(LABELS.refuse);
  await one.type(LABELS.why, WHY);
  await one.press(LABELS.sayNo);
  await one.sees("You said no on");
  await look();
  assert.deepEqual(turnOf(id), { asked: [second, third], backup: [] });
  for (const each of [two, three, rui]) await each.sees(`${first} said no`);
  await three.sees("Your turn (since");
  assert.equal(await three.button("Check and sign"), "there");
  await two.tab.run(`document.getElementById("open-${id}").click()`);
  await two.sees(`${first} said no: “${WHY}”`);

  // Whoever said no signs all the same. The others read both, and the turn moves back.
  await one.press(LABELS.back);
  await saves(one, await signs(one, id));
  await look();
  await two.sees(`${first} signed it, and also said no: “${WHY}” The signature counts.`);
  await rui.tab.until(`/${first} signed, [^,]*, and said no/.test(document.body.textContent)`);
  await three.sees("You're the backup");
  assert.equal(await three.button("Check and sign"), null);

  // Rui takes it back while somebody has the page open to sign. With that signature it's another file than the one that
  // was on the screen, so it waits to be shown.
  assert.equal(await two.button(LABELS.sign), null);
  await two.press(LABELS.showNow);
  await two.tab.until(`[...document.querySelectorAll("button")].some((each) => each.textContent === ${JSON.stringify(LABELS.sign)} && each.checkVisibility())`);
  await rui.tab.run(`document.getElementById("open-${id}").click()`);
  await rui.press(LABELS.takeBack);
  await rui.type(LABELS.whyBack, "Paid in cash.");
  await rui.tab.run(`[...document.querySelectorAll("button")].filter((each) => each.textContent === ${JSON.stringify(LABELS.takeBack)} && each.checkVisibility()).at(-1).click()`);
  await rui.sees("You took it back");
  await look();
  for (const each of [one, two]) await each.sees("Rui took it back");
  assert.equal(await two.button(LABELS.sign), null);
  await three.sees("Not paid");
  assert.match(await three.text(".ended"), /Hall.*Taken back by Rui/s);
  for (const { tab, name } of all.values()) assert.deepEqual([...tab.problems], [], name);
});
