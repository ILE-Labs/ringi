// What happens on the group's page when somebody types and presses: nothing typed gets lost, nobody hands back a payment
// that wasn't on their screen, one press is one thing done, and whatever Ringi doesn't answer isn't claimed.

import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";

import { LABELS } from "../src/words/labels.ts";
import { singleKey } from "./build.ts";
import { PAYEE, addressOf } from "./chain.ts";
import { closeAll } from "./program/browser.ts";
import { PROGRAM, startChrome, type Chrome } from "./program/chrome.ts";
import { KAI, LIN, RUI, at, no } from "./screens/answers.ts";
import { VISIBLE, play, sit, type Player } from "./screens/player.ts";
import type { Stage } from "./screens/stage.ts";

const CHROME = { skip: PROGRAM === undefined ? "there's no browser on this computer" : false, timeout: 170_000 };
let chrome: Chrome;
before(async () => {
  if (PROGRAM !== undefined) chrome = await startChrome(PROGRAM);
});
afterEach(closeAll);
after(async () => {
  if (PROGRAM !== undefined) await chrome.close();
});

const OTHER = addressOf(singleKey(9));
const FIELD = "(({ value, selectionStart, selectionEnd }) => [value, selectionStart, selectionEnd])(document.activeElement)";

/** Fills in what a request needs, and goes on to the look at it. */
async function fillIn({ type, press }: Player, purpose = "Hall for the meeting", amount = "100") {
  await type(LABELS.purpose, purpose);
  await type(LABELS.payee, addressOf(PAYEE));
  await type(LABELS.amount, amount);
  await press(LABELS.goOn);
}

test("nothing typed gets lost, and the keyboard stays where it is, however often the page renews", CHROME, async () => {
  const player = await play(chrome, LIN, (stage) => void stage.ask(1));
  const { stage, tab, type, press, sees, text, focus, button } = player;
  const { id } = stage.requests[0] ?? assert.fail();
  await press("Check and sign");
  await sees(LABELS.compare);
  await type(LABELS.compare, "ckt1 half an address");
  await tab.run("document.activeElement.setSelectionRange(5, 9)");
  stage.replace(id, { refusals: [no(KAI, at(12), "Not before Monday.")] });
  await sees("Not before Monday.");
  assert.deepEqual(await tab.run(FIELD), ["ckt1 half an address", 5, 9]);

  await press(LABELS.refuse);
  await type(LABELS.why, "Their post names");
  await tab.run("document.activeElement.setSelectionRange(3, 3)");
  stage.replace(id, { refusals: [no(KAI, at(12), "Not before Tuesday.")] });
  await sees("Not before Tuesday.");
  assert.deepEqual(await tab.run(FIELD), ["Their post names", 3, 3]);
  // Somebody has marked the address to copy it.
  const marked = 'getSelection().toString().replace(/\\s/g, "")';
  await tab.run('getSelection().selectAllChildren(document.querySelector(".address"))');
  assert.equal(await tab.run(marked), addressOf(PAYEE));
  stage.replace(id, { refusals: [no(KAI, at(12), "Not before Wednesday.")] });
  await sees("Not before Wednesday.");
  assert.equal(await tab.run(marked), addressOf(PAYEE));
  // A button that's drawn anew, because it's in a list that has changed, has the keyboard again.
  await press(LABELS.back);
  await tab.run(`document.getElementById("open-${id}").focus()`);
  assert.match(await text(), /Kai said no/);
  stage.replace(id, { refusals: [] });
  await tab.until('!document.body.textContent.includes("said no")');
  assert.equal(await focus(), "Check and sign");

  // Whoever leaves the page and comes back finds what they've typed, and so does whoever has asked for something else.
  await press("Check and sign");
  await sees(LABELS.compare);
  assert.equal(await tab.run('document.getElementById("pasted").value'), "ckt1 half an address");
  assert.equal(await tab.run('document.getElementById("field-why-refuse").value'), "Their post names");
  await press(LABELS.back);
  await press(LABELS.ask);
  await fillIn(player, "", "1,5");
  await sees("Say in a few words");
  const typed = '[...document.querySelectorAll(".fields input, .fields textarea")].map(({ value }) => value)';
  assert.deepEqual(await tab.run(typed), ["", "", "", addressOf(PAYEE), "1,5", "", ""], "after a mistake");
  assert.equal(await focus(), LABELS.purpose);
  await type(LABELS.purpose, "Hall");
  await tab.run("history.back()");
  await sees("Your turn");
  await press(LABELS.ask);
  assert.deepEqual(await tab.run(typed), ["Hall", "", "", addressOf(PAYEE), "1,5", "", ""], "after a visit elsewhere");
  await type(LABELS.amount, "1500");
  await press(LABELS.goOn);
  await sees(LABELS.look);
  await press(LABELS.edit);
  assert.deepEqual(await tab.run(typed), ["Hall", "", "", addressOf(PAYEE), "1500", "", ""], "after the look");
  stage.answer = { outcome: "can't", reason: "group.failed", sentence: "The rules failed." };
  await sees("Not up to date since");
  assert.deepEqual(await tab.run(typed), ["Hall", "", "", addressOf(PAYEE), "1500", "", ""], "while Ringi has no answer");
  assert.equal(await button(LABELS.goOn), "off");
  assert.equal(await text("h1"), LABELS.ask);
  assert.deepEqual([...tab.problems], []);
});

test("a payment on the screen changes only after a press, and only what was on it can be signed", CHROME, async () => {
  const { stage, tab, press, sees, text, button, type } = await play(chrome, LIN, (its) => void its.ask(1));
  const { id } = stage.requests[0] ?? assert.fail();
  await press("Check and sign");
  await sees(LABELS.sign);
  const words = await text("section.first");
  assert.match(words, /^This pays 100 CKB to one address/);

  // Kai signs: the file is another one now, though it pays the same.
  stage.ask(1, { by: [[KAI, at(12)]] });
  await sees(LABELS.changed);
  assert.equal(await text("section.first"), words);
  assert.equal(await button(LABELS.sign), null, "there's nothing to sign before somebody has looked");
  await press(LABELS.showNow);
  await sees("Yours is the last signature");
  assert.equal(await button(LABELS.sign), "there");
  assert.equal(await tab.run(`(${VISIBLE})(document.querySelector("main")).includes(${JSON.stringify(LABELS.changed)})`), false);

  // Between the look and the press the engine makes something else: nothing is written, and the page says so.
  await type(LABELS.compare, addressOf(PAYEE));
  const content = { ...(stage.requests[0] ?? assert.fail()).content, payee: OTHER };
  stage.change = (made) => ({ ...made, file: stage.fileOf(stage.paymentFor({ content })) });
  await press(LABELS.sign);
  await tab.until(`document.querySelector(".actions .told:not(:empty)") !== null && document.querySelector(".actions .told:not(:empty)").textContent !== ${JSON.stringify(LABELS.busy)}`);
  assert.deepEqual(stage.placed, []);
  assert.doesNotMatch(await text(), /Now sign it in Neuron/);
  assert.equal(stage.requests.find((each) => each.id === id)?.signing?.signed.length, 1);
});

test("the address that somebody pasted decides whether they can sign", CHROME, async () => {
  const { stage, tab, press, sees, text, type, focus } = await play(chrome, LIN, (its) => void its.ask(1));
  await press("Check and sign");
  await sees(LABELS.sign);
  await press(LABELS.sign);
  await sees(LABELS.isNew);
  assert.deepEqual(stage.placed, []);
  await press(LABELS.compareNow);
  assert.equal(await focus(), LABELS.compare);

  // Another address: there's no way to sign, not even "without comparing".
  await type(LABELS.compare, OTHER);
  await sees("Not the same.");
  await press(LABELS.sign);
  await sees(LABELS.different);
  assert.equal(await tab.run(`(${VISIBLE})(document.querySelector("main")).includes(${JSON.stringify(LABELS.signAnyway)})`), false);
  assert.deepEqual(stage.placed, []);

  await type(LABELS.compare, addressOf(PAYEE));
  await sees("The same, all 97 characters.");
  await press(LABELS.sign);
  await sees("Now sign it in Neuron");
  assert.equal(stage.placed.length, 1);
  assert.match(await text(), new RegExp(LABELS.compared));
});

test("one press, two presses or two tabs: one request, one refusal, one file", CHROME, async () => {
  /** How often this tab has asked for it. */
  const COUNT = "globalThis.counts = {}; { const its = fetch; fetch = (where, all) => { const name = where.split(/[/?]/)[2]; counts[name] = (counts[name] ?? 0) + 1; return its(where, all); }; }";
  const both = async (one: Player, other: Player, what: string) => {
    const click = `(() => { const all = [...document.querySelectorAll("button")].filter((each) => each.textContent === ${JSON.stringify(what)} && each.checkVisibility()); const last = all[all.length - 1]; last.click(); last.click(); })()`;
    await Promise.all([one.tab.run(click), other.tab.run(click)]);
  };
  const rui = await play(chrome, RUI, (stage) => void (stage.wait = 150));
  const again = await sit(chrome, rui.ringi);
  for (const each of [rui, again]) {
    await each.tab.run(COUNT);
    await each.press(LABELS.ask);
    await fillIn(each);
    await each.sees(LABELS.look);
  }
  await both(rui, again, LABELS.send);
  for (const each of [rui, again]) await each.sees("Waiting for Kai and Lin");
  assert.deepEqual(rui.stage.added.map(({ item }) => item.type), ["request"]);
  for (const each of [rui, again]) assert.equal(await each.tab.run("counts.ask"), 1, "the second press asked for nothing");

  // Whoever goes elsewhere while Ringi still works isn't called back, and finds what they've asked for in the list.
  await rui.press(LABELS.back);
  await rui.press(LABELS.ask);
  await fillIn(rui, "Paint", "200");
  await rui.sees(LABELS.look);
  rui.stage.wait = 600;
  await rui.press(LABELS.send);
  await rui.press(LABELS.back);
  await rui.sees("Paint");
  assert.equal(await rui.text("h1"), LABELS.payments);

  const lin = await play(chrome, LIN, (stage) => {
    stage.wait = 150;
    stage.ask(1);
    stage.ask(2, { content: { purpose: "Paint", payee: OTHER } });
  });
  const beside = await sit(chrome, lin.ringi);
  const [first, second] = lin.stage.requests.map(({ id }) => id);
  assert.ok(first !== undefined && second !== undefined);
  for (const each of [lin, beside]) {
    await each.open(first);
    await each.type(LABELS.compare, addressOf(PAYEE));
  }
  await both(lin, beside, LABELS.sign);
  for (const each of [lin, beside]) await each.sees("Now sign it in Neuron");
  const files = (stage: Stage) => new Set(stage.placed.map(({ made }) => Buffer.from(made.file).toString("hex"))).size;
  assert.equal(files(lin.stage), 1);
  assert.equal(lin.stage.so.atNeuron?.length, 1);

  for (const each of [lin, beside]) {
    await each.open(second);
    await each.press(LABELS.refuse);
    await each.type(LABELS.why, "Too much.");
  }
  await both(lin, beside, LABELS.sayNo);
  for (const each of [lin, beside]) await each.sees("You said no");
  assert.deepEqual(lin.stage.added.map(({ item }) => item.type), ["refused"]);
});
