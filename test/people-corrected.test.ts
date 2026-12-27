// Over real programs, as four people see it on their pages: two say no at the same time, whoever asked corrects the
// request, two sign the new version, and taking that one back comes too late.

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

const LAND = "Enough had signed it before, so it can still land.";

test("two say no, Rui corrects it, two sign the new version, and taking that back comes too late", CHROME, async (t) => {
  const { chain, all, at, sits, look, everybody, asks, turnOf, signs, saves } = await village(t, chrome, [1000]);
  for (const name of ["Rui", "Lin", "Kai", "Sam"] as const) await sits(name);
  await look();
  const first = await asks("Hall", "100");
  await look();

  // Both of those who are asked say no, before either has heard of the other's.
  const { asked: [one = assert.fail(), two = assert.fail()], backup: [third = assert.fail()] } = turnOf(first);
  for (const name of [one, two]) {
    const { tab, press, type, sees } = at(name);
    await tab.run(`document.getElementById("open-${first}").click()`);
    await press(LABELS.refuse);
    await type(LABELS.why, `${name} says that 90 is enough.`);
    await press(LABELS.sayNo);
    await sees("You said no");
    await press(LABELS.back);
  }
  await look();
  await everybody("Refused: there can't be enough signatures any more");
  for (const { name, text, button } of all.values()) {
    assert.match(await text(), name === "Rui" ? /Your turnHall/ : /Nothing waits for you\..*Not paidHall/s, name);
    assert.equal(await button("Check and sign"), null, name);
  }

  // Now it's up to Rui, who changes the amount and nothing else.
  const rui = at("Rui");
  await rui.tab.run(`document.getElementById("open-${first}").click()`);
  for (const name of [one, two]) await rui.sees(`“${name} says that 90 is enough.”`);
  await rui.press("Correct it");
  await rui.type(LABELS.amount, "90");
  await rui.press(LABELS.goOn);
  await rui.sees(LABELS.look);
  await rui.press(LABELS.send);
  await rui.sees("What has happened");
  const second = (await rui.tab.run("history.state.request")) as string;
  assert.notEqual(second, first);
  await rui.press(LABELS.back);
  await look();
  await everybody("90 CKB");
  for (const { name, text } of all.values()) assert.doesNotMatch(await text(), /100 CKB|Refused|said no/, name);

  // Nobody has said no to this one, so all three can sign it.
  const { asked: [a = assert.fail(), b = assert.fail()], backup } = turnOf(second);
  assert.deepEqual([a, b, ...backup].sort(), [one, two, third].sort());
  await at(a).tab.run(`document.getElementById("open-${second}").click()`);
  await at(a).sees("Rui corrected this request. What's different from the version before: the amount.");
  await at(a).sees("This pays 90 CKB to one address");
  await at(a).press(LABELS.back);
  await saves(at(a), await signs(at(a), second));
  await look();
  const neuron = await signs(at(b), second);
  assert.equal(neuron.button, "Sign & Broadcast");
  assert.ok("result" in chain.send(neuron.confirm()));
  await look();
  await look();
  await everybody("Sent");

  // Rui wants it back when it's on its way already. Everybody reads that this may not help.
  await rui.tab.run(`document.getElementById("open-${second}").click()`);
  await rui.press(LABELS.takeBack);
  await rui.type(LABELS.whyBack, "It isn't needed any more.");
  await rui.tab.run(`[...document.querySelectorAll("button")].filter((each) => each.textContent === ${JSON.stringify(LABELS.takeBack)} && each.checkVisibility()).at(-1).click()`);
  await rui.sees("You took it back");
  await rui.sees(LAND);
  await look();
  for (const name of [a, b]) {
    await at(name).sees("Rui took it back");
    await at(name).sees(LAND);
  }
  await at(backup[0] ?? assert.fail()).sees("Taken back by Rui");
  await at(backup[0] ?? assert.fail()).sees("but it can still land");

  // It lands all the same, once, and nobody is alarmed.
  chain.mine(32);
  await look();
  for (const { name, tab, text, press, button, sees } of all.values()) {
    if ((await button(LABELS.back)) !== null) {
      await sees("The money has arrived.");
      await press(LABELS.back);
    }
    await tab.until('document.querySelector(".landed h3.done") !== null');
    assert.match(await text(".landed"), /Hall.*90 CKB.*Landed/s, name);
    const seen = await text();
    assert.match(seen, /Nothing waits for you\..*In the wallet: 909\.9999/s, name);
    assert.doesNotMatch(seen, /explains|100 CKB/, name);
    assert.deepEqual([...tab.problems], [], name);
  }
});
