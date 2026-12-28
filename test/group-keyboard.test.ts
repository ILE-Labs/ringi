// The group's page for whoever uses no mouse: everything can be done with the keyboard alone, it's always to be seen
// where the keyboard is, and it moves from the top to the bottom. And the one link in a request, which opens only after
// somebody has read where it goes.

import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";

import type { View } from "../src/program/calls.ts";
import { LABELS } from "../src/words/labels.ts";
import { PAYEE, addressOf } from "./chain.ts";
import { closeAll } from "./program/browser.ts";
import { PROGRAM, startChrome, type Chrome } from "./program/chrome.ts";
import { KAI, LIN, RUI, at } from "./screens/answers.ts";
import { chooseCharacter, tabTo, write } from "./screens/keys.ts";
import { against, play } from "./screens/player.ts";
import { SCENES } from "./screens/scenes.ts";
import { viewFor } from "./screens/text.ts";

const CHROME = { skip: PROGRAM === undefined ? "there's no browser on this computer" : false };
let chrome: Chrome;
before(async () => {
  if (PROGRAM !== undefined) chrome = await startChrome(PROGRAM);
});
afterEach(closeAll);
after(async () => {
  if (PROGRAM !== undefined) await chrome.close();
});

test("a payment is asked for, checked, signed and refused with the keyboard alone", CHROME, async () => {
  const rui = await play(chrome, RUI);
  assert.equal(await rui.focus(), LABELS.payments);
  await tabTo(rui, LABELS.ask);
  await rui.key("Enter");
  assert.equal(await rui.focus(), LABELS.ask);
  for (const [name, text] of [[LABELS.purpose, "Hall for the meeting"], [LABELS.link, "https://talk.example/t/hall/7"], [LABELS.payee, addressOf(PAYEE)], [LABELS.amount, "1,5"]] as const) {
    await tabTo(rui, name);
    await write(rui, text);
  }
  await tabTo(rui, LABELS.goOn);
  await rui.key("Enter");
  // A mistake takes the keyboard to its field, and there it says what's wrong.
  await rui.sees("Write the amount in figures");
  assert.equal(await rui.focus(), LABELS.amount);
  for (const _ of "1,5") await rui.key("Backspace");
  await write(rui, "1500");
  // In a field of one line, Enter goes on as well.
  await chooseCharacter(rui);
  assert.equal(await rui.text("h1"), LABELS.ask);
  await rui.key("Enter");
  await rui.sees(LABELS.look);
  assert.equal(await rui.focus(), LABELS.look);
  await tabTo(rui, LABELS.send);
  await rui.key("Space");
  await rui.sees("Waiting for Kai and Lin");
  assert.equal(await rui.focus(), "Waiting for Kai and Lin");
  assert.equal(rui.stage.added.length, 1);

  const lin = await play(chrome, LIN, (stage) => void stage.ask(1, { by: [[KAI, at(12)]], content: { link: "https://talk.example/t/hall/7" } }));
  await tabTo(lin, "Check and sign");
  await lin.key("Enter");
  await lin.sees(LABELS.sign);
  assert.equal(await lin.focus(), "Check before you sign");
  await tabTo(lin, LABELS.details);
  await lin.key("Enter");
  await lin.sees("Transaction hash");
  await tabTo(lin, LABELS.openPost);
  await lin.key("Enter");
  await lin.sees("https://talk.example/t/hall/7");
  await tabTo(lin, LABELS.cancel);
  await lin.key("Enter");
  assert.equal(await lin.focus(), LABELS.openPost);
  await tabTo(lin, LABELS.sign);
  await lin.key("Enter");
  await lin.sees(LABELS.isNew);
  await tabTo(lin, LABELS.compareNow);
  await lin.key("Enter");
  assert.equal(await lin.focus(), LABELS.compare);
  await write(lin, addressOf(PAYEE));
  await tabTo(lin, LABELS.sign);
  await lin.key("Enter");
  await lin.sees("Now sign it in Neuron");
  assert.equal(await lin.focus(), "Now sign it in Neuron");
  assert.equal(lin.stage.placed.length, 1);

  await tabTo(lin, LABELS.refuse);
  await lin.key("Enter");
  assert.equal(await lin.focus(), LABELS.why);
  await write(lin, "Their post names another hall.");
  await tabTo(lin, LABELS.sayNo);
  await lin.key("Enter");
  await lin.sees("You said no");
  assert.deepEqual(lin.stage.added.map(({ item }) => item.type), ["refused"]);
});

test("a link is read before it opens, and nothing but a page on the internet opens at all", CHROME, async () => {
  const link = "https://talk.example/t/lantern-wallet/42?page=2#post";
  const scene = SCENES["Lin, nobody has signed"] ?? assert.fail();
  let its = link;
  const withLink = (link: string | null): View => {
    const all = JSON.parse(JSON.stringify(viewFor(scene))) as View;
    return { ...all, opened: all.opened && { ...all.opened, asked: { ...all.opened.asked, link } } };
  };
  const { tab, shows, press, sees, button, text } = await against(chrome, { view: async () => withLink(its) });
  await tab.run("globalThis.opened = []; open = (...all) => void opened.push(all);");
  await shows(withLink(link));
  assert.ok(!(await text()).includes(link));
  await press(LABELS.openPost);
  await sees(`${LABELS.opens}${link}`);
  assert.deepEqual(await tab.run("opened"), []);
  await press(LABELS.open);
  assert.deepEqual(await tab.run("opened"), [[link, "_blank", "noopener,noreferrer"]]);
  for (const each of tab.requests) assert.ok(each.startsWith("http://127.0.0.1:"), each);
  await press(LABELS.cancel);

  // The rules take no such link. The page wouldn't open it either.
  for (const bad of ["javascript:opened.push(1)", "http://talk.example/", "data:text/html,x", "file:///etc/passwd", "//talk.example/", " https://talk.example/", "https:talk.example"]) {
    // The right one first, each time: otherwise nobody could tell when the next wrong one has come.
    its = link;
    await shows(withLink(link));
    its = bad;
    await shows(withLink(null)).catch((error: Error) => assert.fail(`${bad}: ${error.message}`));
    assert.equal(await button(LABELS.openPost), null, bad);
  }
});
