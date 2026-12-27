// What the page says after a press stands there as long as it's so. It goes as soon as what it was about has changed.

import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";

import { LABELS } from "../src/words/labels.ts";
import { PAYEE, addressOf } from "./chain.ts";
import { closeAll } from "./program/browser.ts";
import { PROGRAM, startChrome, type Chrome } from "./program/chrome.ts";
import { KAI, LIN, RUI, SAM, at, signed, turn } from "./screens/answers.ts";
import { play, type Player } from "./screens/player.ts";
import { strange } from "./screens/scenes.ts";
import type { Stage } from "./screens/stage.ts";

const CHROME = { skip: PROGRAM === undefined ? "there's no browser on this computer" : false };
let chrome: Chrome;
before(async () => {
  if (PROGRAM !== undefined) chrome = await startChrome(PROGRAM);
});
afterEach(closeAll);
after(async () => {
  if (PROGRAM !== undefined) await chrome.close();
});

const right = addressOf(PAYEE);
const wrong = right.replace(/.$/, (last) => (last === "q" ? "p" : "q"));
/** A minute later the page has asked again, and shows the answer. */
const minuteLater = async ({ stage, renew, sees }: Player & { readonly stage: Stage }) => {
  stage.now += 60_000;
  await renew();
  await sees(`Up to date, ${new Date(stage.now).toISOString().slice(11, 16)}`);
};
const isGone = async ({ text }: Player, what: string) => assert.ok(!(await text("body")).includes(what), what);
/** For a moment nobody listens there. */
const CUT = 'globalThis.whole = fetch; fetch = async () => { throw new TypeError("Failed to fetch"); };';
const MEND = "fetch = whole;";

test("that the pasted address is another one is said until the field changes", CHROME, async () => {
  const lin = await play(chrome, LIN, (stage) => void stage.ask(1));
  const { press, sees, type } = lin;
  await press("Check and sign");
  await sees(LABELS.compare);
  await type(LABELS.compare, wrong);
  await press(LABELS.sign);
  await sees(LABELS.different);
  await minuteLater(lin);
  await sees(LABELS.different);
  await type(LABELS.compare, right);
  await sees("The same, all");
  await isGone(lin, LABELS.different);
  // Another wrong one is another matter: the field itself says so.
  await type(LABELS.compare, wrong);
  await press(LABELS.sign);
  await sees(LABELS.different);
  await type(LABELS.compare, `${wrong}q`);
  await isGone(lin, LABELS.different);
  assert.equal(lin.stage.placed.length, 0);
});

test("the question about a new address goes once it's been compared", CHROME, async () => {
  const lin = await play(chrome, LIN, (stage) => void stage.ask(1));
  await lin.press("Check and sign");
  await lin.sees(LABELS.compare);
  await lin.press(LABELS.sign);
  await lin.sees(LABELS.isNew);
  await lin.type(LABELS.compare, right);
  await lin.sees("The same, all");
  await isGone(lin, LABELS.isNew);
});

test("a mistake goes with the first change in its field, and the others stay", CHROME, async () => {
  const rui = await play(chrome, RUI);
  const { stage, press, sees, type, text } = rui;
  await press(LABELS.ask);
  await type(LABELS.amount, "1,5");
  await press(LABELS.goOn);
  await sees("Write the amount in figures");
  const mistakes = async () => ((await text()).match(/✗|Write the amount in figures|Paste the address/g) ?? []).join();
  assert.equal(await mistakes(), "Paste the address,Write the amount in figures");
  await type(LABELS.amount, "1.5");
  assert.equal(await mistakes(), "Paste the address");
  assert.equal(await rui.tab.run('document.getElementById("field-amount").ariaInvalid'), "false");

  // What Ringi said about the whole of it goes with the first change, too.
  await type(LABELS.purpose, "Hall");
  await type(LABELS.payee, right);
  stage.fails.set("before", "can't");
  await press(LABELS.goOn);
  await sees("This can't be asked for right now.");
  await minuteLater(rui);
  await sees("This can't be asked for right now.");
  await type(LABELS.amount, "2.5");
  await isGone(rui, "This can't be asked for right now.");
});

test("why somebody has to give a reason is said until they write one, or change their mind", CHROME, async () => {
  const lin = await play(chrome, LIN, (stage) => void stage.ask(1));
  const { press, sees, type, tab } = lin;
  const mistake = () => tab.run('document.getElementById("field-why-refuse").closest(".field").querySelector(".mistake").textContent');
  await press("Check and sign");
  await sees(LABELS.compare);
  await press(LABELS.refuse);
  await press(LABELS.sayNo);
  await tab.until('document.getElementById("field-why-refuse").ariaInvalid === "true"');
  assert.notEqual(await mistake(), "");
  await type(LABELS.why, "T");
  assert.equal(await mistake(), "");
  await type(LABELS.why, "");
  await press(LABELS.sayNo);
  await tab.until('document.getElementById("field-why-refuse").ariaInvalid === "true"');
  await press(LABELS.cancel);
  await press(LABELS.refuse);
  assert.equal(await mistake(), "");
});

test("that Ringi doesn't answer is said beside a button only until it answers again", CHROME, async () => {
  const lin = await play(chrome, LIN, (stage) => {
    stage.ask(1);
    stage.more = { unexplained: [strange({ stops: [] })] };
  });
  const { press, sees, tab, renew, text, open, type } = lin;
  const said = () => tab.run('[...document.querySelectorAll(".told")].map((each) => each.textContent).join("")');
  const isBack = async (where: string) => {
    assert.match(await said(), new RegExp(LABELS.silent.slice(0, 20)), where);
    await tab.run(MEND);
    await renew();
    await tab.until('document.querySelector("#band").hidden');
    assert.equal(await said(), "", where);
  };
  const cut = async () => {
    await tab.run(CUT);
    await renew();
    await sees("Not up to date since");
  };
  await press(LABELS.byHand);
  await cut();
  await press(LABELS.byHandYes);
  await isBack("the alarm");
  await open(lin.stage.requests[0]?.id ?? "");
  await sees(LABELS.compare);
  await type(LABELS.compare, right);
  await cut();
  await press(LABELS.sign);
  await isBack("signing");
  await press(LABELS.refuse);
  await type(LABELS.why, "No.");
  await cut();
  await press(LABELS.sayNo);
  await isBack("saying no");
  await press(LABELS.back);
  await press(LABELS.ask);
  await cut();
  await press(LABELS.goOn);
  await isBack("asking");
  assert.ok(!(await text("body")).includes(LABELS.silent));
  assert.deepEqual([lin.stage.placed.length, lin.stage.added.length], [0, 0]);
});

test("what came of a file goes once the signature is there, and what came of a press once it's possible again", CHROME, async () => {
  const lin = await play(chrome, LIN, (stage) => void stage.ask(1));
  const { stage, press, sees, type, choose, renew } = lin;
  const [asked] = stage.requests;
  assert.ok(asked !== undefined);
  await press("Check and sign");
  await sees(LABELS.compare);
  await type(LABELS.compare, right);
  stage.fails.set("place", "can't");
  await press(LABELS.sign);
  await sees("Ringi couldn't put the file into “Sign here”.");
  await minuteLater(lin);
  // It's still like that, and it stays there until the next press.
  await sees("Ringi couldn't put the file into “Sign here”.");
  stage.fails.clear();
  await press(LABELS.sign);
  await sees("Now sign it in Neuron");
  await isGone(lin, "Ringi couldn't put the file");
  stage.fails.set("load", "can't");
  await choose(new Uint8Array([1]));
  await sees("Nothing was signed.");
  await minuteLater(lin);
  await sees("Nothing was signed.");
  // Ringi finds the right file by itself.
  const { made } = stage.placed.at(-1) ?? assert.fail();
  stage.replace(asked.id, {
    signing: { payment: made.payment, cells: [stage.money.out_point], signed: signed([LIN, stage.now]), isComplete: false, heldBy: null },
    missing: 1,
    turn: turn([[KAI, at(9)]], [SAM]),
  });
  stage.so = { atNeuron: [] };
  await renew();
  await sees("You signed");
  await isGone(lin, "Nothing was signed.");
});
