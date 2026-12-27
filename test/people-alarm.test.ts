// Over real programs, as people see it on their pages: a group without money, nodes that fall silent, and a payment that
// nobody asked for.

import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";

import { LABELS } from "../src/words/labels.ts";
import { closeAll as closeNodes } from "./chain/servers.ts";
import { PAYEE, addressOf } from "./chain.ts";
import { coin, money, pay } from "./chain/story.ts";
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

test("without money nobody can ask, without nodes nothing moves, and what nobody asked for is an alarm until somebody explains it", CHROME, async (t) => {
  const { settings, chain, one, other, all, at, sits, look, everybody, asks, turnOf } = await village(t, chrome, []);
  for (const name of ["Rui", "Lin", "Kai"] as const) await sits(name);
  await look();
  const rui = at("Rui");
  await rui.press(LABELS.ask);
  await rui.type(LABELS.purpose, "Chairs");
  await rui.type(LABELS.payee, addressOf(PAYEE));
  await rui.type(LABELS.amount, "100");
  await rui.press(LABELS.goOn);
  await rui.sees("no money");
  assert.equal(await rui.button(LABELS.send), null);
  await rui.press(LABELS.back);

  const its = money([1000], settings.lock);
  chain.land(its).mine(30);
  await look();
  await everybody("In the wallet: 1,000 CKB");
  const id = await asks("Chairs", "100");
  await look();
  await everybody("Chairs");
  const places = () => Promise.all([...all.values()].map(({ tab }) => tab.run('[...document.querySelectorAll(".blocks section")].map((each) => `${each.className}: ${[...each.querySelectorAll("h3")].map((its) => its.textContent)}`).join("; ")')));
  const before = await places();

  // First one node says nothing any more, then both.
  one.how = (socket) => socket.destroy();
  await look();
  await everybody("Only one of the two public nodes answers.");
  assert.deepEqual(await places(), before);
  other.how = (socket) => socket.destroy();
  await look();
  await everybody("Neither of the two public nodes answers.");
  assert.deepEqual(await places(), before);
  for (const { button, name } of all.values()) assert.equal(await button("Check and sign"), null, name);
  one.how = null;
  other.how = null;
  await look();
  await everybody("Up to date,");
  const [signer] = turnOf(id).asked.filter((name) => all.has(name));
  assert.equal(await at(signer ?? "Lin").button("Check and sign"), "there");

  // Money leaves the group, and nobody here has asked for it.
  chain.land(pay([coin(its, 0)], 250)).mine(30);
  await look();
  await everybody("no request here explains it");
  for (const { button, name } of all.values()) assert.equal(await button("Check and sign"), null, name);
  const lin = at("Lin");
  await lin.press(LABELS.byHand);
  await lin.press(LABELS.byHandYes);
  await lin.tab.until('!document.body.textContent.includes("no request here explains it")');
  // At the next look it's still like that. More money has come in, so whoever reads the new amount has the new answer.
  chain.land(money([100], settings.lock)).mine(30);
  await look();
  await everybody("In the wallet: 849.9999");
  assert.ok(!(await lin.text()).includes("no request here explains it"));
  // Each of them has to say it for themselves.
  for (const name of ["Rui", "Kai"] as const) assert.ok((await at(name).text()).includes("no request here explains it"), name);
});
