// The whole way over real programs, as four people see it on their pages: from asking to "landed". Rui has no key and
// asks. Two of the others sign in the scripted Neuron what their page has written.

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

test("Rui asks without a key, two sign, one of them is away for a while, and everybody sees when it has landed", CHROME, async (t) => {
  const { chain, all, sits, leaves, look, everybody, asks, turnOf, signs, saves } = await village(t, chrome, [1000]);
  for (const name of ["Rui", "Lin", "Kai", "Sam"] as const) await sits(name);
  await look();
  await everybody("Nobody has asked for a payment yet.");
  const id = await asks("Test", "100");
  await look();
  await everybody("Test");
  // The same two are asked on every screen, and each of them reads that it's their turn.
  const { asked, backup } = turnOf(id);
  const [one, other] = asked.map((name) => all.get(name) ?? assert.fail());
  assert.ok(one !== undefined && other !== undefined && backup.length === 1);
  for (const { name, text, button } of all.values()) {
    const seen = await text();
    for (const each of asked) assert.ok(seen.includes(`${each === name ? "Your" : `${each}'s`} turn (since`), `${name} reads whose turn it is`);
    assert.ok(seen.includes(name === backup[0] ? "You're the backup" : `${backup[0]} is the backup`), name);
    assert.equal(await button("Check and sign"), asked.includes(name) ? "there" : null, name);
  }

  await saves(one, await signs(one, id));
  await look();
  for (const { name, sees } of all.values()) await sees(name === one.name ? "You signed" : `${one.name} signed`);

  // Whoever has signed closes Ringi. For the others nothing changes.
  await leaves(one.name);
  await one.renew();
  await one.sees(LABELS.silent.slice(0, 20));
  await look();
  await everybody(`${one.name} signed`);

  // With the last signature, Neuron sends the payment.
  const neuron = await signs(other, id);
  assert.equal(neuron.button, "Sign & Broadcast");
  assert.ok("result" in chain.send(neuron.confirm()));
  // Their own program finds it at its look, and the others hear of it at their next one.
  await look();
  await look();
  await everybody("Sent");
  for (const { name, text } of all.values()) {
    const seen = await text();
    assert.ok(seen.includes(name === other.name ? "You signed" : `${other.name} signed`), name);
    assert.doesNotMatch(seen, /backup|has arrived|[Ll]anded,/, name);
  }
  chain.mine(5);
  await look();
  await everybody("2 of 24");

  // They're back, and everybody sees it land.
  await sits(one.name);
  chain.mine(27);
  await look();
  for (const { name, tab, text, press, button, sees } of all.values()) {
    if ((await button(LABELS.back)) !== null) {
      await sees("The money has arrived.");
      await press(LABELS.back);
    }
    await tab.until('document.querySelector(".landed h3.done") !== null');
    assert.match(await text(".landed"), /Test.*100 CKB.*Landed/s, name);
    assert.match(await text(), /Nothing waits for you\..*In the wallet: 899\.9999/s, name);
  }
});
