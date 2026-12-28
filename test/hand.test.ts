// Three people who have never seen Ringi, by script: from three empty computers and one of Neuron's settings files to
// "Landed" on all three screens. Each of them has the whole program, and does only what stands on its pages, in a real
// browser. Lin sets the group up, Rui asks and has no key, Lin and Kai sign, and Lin's Ringi is closed in between. Neuron
// is a scripted one with test keys, and the nodes, the relays and the chat are on this computer. This needs Chrome,
// Chromium or Edge on this computer, and is left out where there's none.

import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { encodeAddress } from "../src/engine/address.ts";
import { settingsForNeuron } from "../src/neuron/index.ts";
import { LABELS } from "../src/words/labels.ts";
import { SETUP_LABELS as ITS } from "../src/words/setup/labels.ts";
import { PAYEE, addressOf } from "./chain.ts";
import { closeAll } from "./chain/servers.ts";
import { closeAll as closeChats } from "./chat/mock.ts";
import type { Opened } from "./neuron/scripted.ts";
import { PROGRAM, startChrome, type Chrome, type Tab } from "./program/chrome.ts";
import { mine } from "./run/around.ts";
import { WINDOWS, confirms, heardBy, inNeuron, membersOf, until, type Member, type Together } from "./run/members.ts";
import { handsOn } from "./screens/player.ts";
import { fingersOn, leavesBy, type Fingers } from "./setup/front.ts";
import { addressOfKey } from "./setup/town.ts";

const CHROME = { skip: PROGRAM === undefined ? "there's no browser on this computer" : false, timeout: 1_800_000 };
let chrome: Chrome;
before(async () => {
  if (PROGRAM !== undefined) chrome = await startChrome(PROGRAM);
});
after(async () => {
  if (PROGRAM !== undefined) await chrome.close();
  await closeAll();
  await closeChats();
});

/** Somebody at their computer, with Ringi's page in front of them. */
interface Seated extends Fingers {
  readonly member: Member;
  /** Waits for this text, as long as it takes: others may have to do something first, and the nodes and relays too. */
  readonly waits: (text: string) => Promise<void>;
  /** Follows a link of the page. */
  readonly goes: (text: string) => Promise<void>;
}

/** Whether this is so in the page. While one page gives way to the next, neither says anything. */
const isSo = ({ run }: Tab, expression: string): Promise<boolean> => run(expression).then(Boolean, () => false);

/** Starts Ringi, which opens its page in the browser. */
async function sits(member: Member): Promise<Seated> {
  await member.start();
  const hands = fingersOn(handsOn(await chrome.open(await member.again()), 1000));
  const waits = async (text: string): Promise<void> => {
    let seen = "";
    await until(() => `${member.person.name} reads "${text}", and not\n${seen}`, async () => (seen = await hands.text("body").catch(() => "")).includes(text));
  };
  const goes = async (text: string): Promise<void> => {
    const link = `[...document.querySelectorAll("main a")].find((each) => each.textContent === ${JSON.stringify(text)})`;
    await until(`the link "${text}"`, () => isSo(hands.tab, `${link} !== undefined`));
    await leavesBy(hands.tab, `${link}.click()`);
  };
  return { ...hands, member, waits, goes };
}

/** Pastes what Neuron shows, or types what somebody reads out. */
async function compares({ fill, pressNamed, waits }: Seated, label: string, title: string, text: string, same: string): Promise<void> {
  await fill(`${label} ${title}`, text);
  await pressNamed(`${ITS.compare} ${title}`);
  await waits(same);
}
const compareAddresses = async (seated: Seated, own: string, group: string): Promise<void> => {
  await compares(seated, ITS.addressTyped, "Your own address, from Neuron", own, "The same: the group has your key, and you can sign.");
  await compares(seated, ITS.addressTyped, "The group's address, from Neuron", group, "The same: Neuron and Ringi have the same group.");
};
/** The group's code, as somebody reads it out: in blocks of four. */
const readsOut = async ({ tab }: Seated): Promise<string> =>
  tab.run(`[...[...document.querySelectorAll("main section")].find((each) => each.querySelector("h2").textContent === ${JSON.stringify(ITS.code)}).querySelectorAll(".address span")].map((each) => each.textContent).join(" ")`);
/** The group's whole address on this page. */
const addressOn = async ({ tab }: Seated): Promise<string> =>
  tab.run(`[...document.querySelectorAll("main section")].find((each) => each.querySelector("h2").textContent === ${JSON.stringify(ITS.address)}).querySelector(".address").textContent`);

/** From the payment's page into Neuron: compares the whole address with the sheet, and does what the steps say. */
async function toNeuron(seated: Seated, all: Together): Promise<Opened> {
  const { member, press, sees, text, type, waits } = seated;
  await type(LABELS.compare, addressOf(PAYEE));
  await sees("The same, all");
  await press(LABELS.sign);
  await waits("Now sign it in Neuron");
  const steps = await text();
  const [, file = "", folder] = /Choose the file (.+?\.json) in the folder “(.+?)”/.exec(steps) ?? assert.fail(`no file is named in ${steps}`);
  assert.equal(folder, member.person.signHere, "the page names the folder in which the file lies");
  const neuron = inNeuron(member, "this one", file, all);
  assert.ok(steps.includes(`Press “${neuron.button}”`), `the page names the button "${neuron.button}"`);
  return neuron;
}
/** What has happened, as those beside them read it: with their name in place of "You". A seal's letter stands right before it, and a date behind it. */
const storyOn = async ({ member: { person }, text }: Seated): Promise<string> =>
  (await text(".story")).replace(/(?<![a-z])[Yy]ou(?![a-z])/g, person.name).replace(/(?<![a-z])[Yy]our(?![a-z])/g, `${person.name}'s`);

test(`three people, three empty computers, one settings file: only by what stands on the pages, it comes to "Landed" on all of them`, CHROME, async (t) => {
  const all = await membersOf(t);
  const { chain, chat, content, lin, kai, rui, settings } = all;
  const [LINS, KAIS] = [addressOfKey(11), addressOfKey(12)];
  const GROUPS = encodeAddress(settings.lock, "testnet");
  const people = [await sits(lin), await sits(kai), await sits(rui)] as const;
  const [, kais, ruis] = people;
  let [lins] = people;
  for (const { waits } of people) await waits(ITS.none);

  // Lin has the settings file, and sets the group up.
  await lins.press(ITS.add);
  const file = settingsForNeuron([{ group: settings, name: content.name }]);
  assert.ok(file.outcome === "written");
  await lins.choose(file.file);
  await lins.waits(ITS.signersAbout);
  for (const [i, name] of ["Lin", "Kai", "Sam"].entries()) await lins.fill(`${ITS.personName} ${ITS.person} ${i + 1}`, name);
  await lins.pick("Lin");
  await lins.press(LABELS.goOn);
  await lins.waits(ITS.askersAbout);
  await lins.press(ITS.more);
  await lins.fill(`${ITS.personName} ${ITS.person} 4`, "Rui");
  await lins.press(LABELS.goOn);
  await lins.waits(ITS.chatAbout);
  await lins.fill(`${ITS.webhook} ${LABELS.optional}`, content.chat ?? "");
  // In life the relays that stand there are fine. Here they have to be the ones on this computer.
  await lins.tab.run('document.querySelector("details").open = true');
  await lins.fill(ITS.relays, content.relays.join("\n"));
  await lins.press(LABELS.goOn);
  await lins.waits(LABELS.look);
  assert.ok((await lins.text()).includes(GROUPS), "the whole address stands there before anything is made");
  await lins.press(ITS.setUp);
  await lins.waits(ITS.people);
  await compareAddresses(lins, LINS, GROUPS);

  // A line for each of the two, and they paste it.
  const lineFor = async (name: string): Promise<string> => {
    await lins.press(`Make a line for ${name}`);
    await until(`a line for ${name}`, () => isSo(lins.tab, 'document.querySelector(".line") !== null'));
    const line = await lins.tab.run('document.querySelector(".line").textContent');
    assert.ok((await lins.text()).includes(`Send it to ${name} alone`));
    return line;
  };
  for (const [seated, name] of [[kais, "Kai"], [ruis, "Rui"]] as const) {
    const line = await lineFor(name);
    await seated.press(ITS.paste);
    await seated.fill(ITS.line, line);
    await seated.press(ITS.join);
    await seated.waits(`You are ${name}`);
    await until(`Lin sees that ${name} is in`, () => isSo(lins.tab, `[...document.querySelectorAll(".person.signed h2")].some((each) => each.textContent === ${JSON.stringify(name)}) && document.querySelector(".line") === null`));
  }
  // The same group on all three screens. Lin and Rui read its code out to each other.
  for (const seated of [lins, kais, ruis]) assert.equal(await addressOn(seated), GROUPS, seated.member.person.name);
  const SAME = "The same: you're both in the same group.";
  await compares(lins, ITS.codeTyped, ITS.code, await readsOut(ruis), SAME);

  // Rui has no key, and asks.
  await ruis.goes(LABELS.payments);
  await until("the group's money is there, and Rui can ask", async () => (await ruis.button(LABELS.ask).catch(() => null)) === "there");
  await ruis.press(LABELS.ask);
  for (const [label, text] of [[LABELS.purpose, "Test"], [LABELS.payee, addressOf(PAYEE)], [LABELS.amount, "100"]] as const) await ruis.type(label, text);
  await ruis.press(LABELS.goOn);
  await ruis.waits(LABELS.look);
  await ruis.press(LABELS.send);
  await ruis.waits(LABELS.story);

  // Whose turn it is depends on a hash: it can be Sam's, who isn't there. Then one of the two is the backup, and can sign too.
  const opens = async ({ goes, tab, waits }: Seated): Promise<void> => {
    await goes(LABELS.payments);
    const card = '[...document.querySelectorAll("main .blocks button")].find((each) => each.id.startsWith("open-"))';
    await until("the payment is there", () => isSo(tab, `${card} !== undefined`));
    await tab.run(`${card}.click()`);
    await waits(LABELS.compare);
    await until("it can be signed", () => isSo(tab, `[...document.querySelectorAll("button")].some((each) => each.textContent === ${JSON.stringify(LABELS.sign)} && each.checkVisibility() && each.ariaDisabled !== "true")`));
  };
  await opens(lins);
  assert.doesNotMatch(await lins.text(), /haven't compared/, "Lin has compared all three");
  await until("the chat hears whose turn it is", async () => chat.shown.length > 0);
  assert.equal(confirms(lin, await toNeuron(lins, all), all), true);
  await lins.waits("You signed");
  await ruis.waits("Lin signed");

  // Lin closes Ringi, and for the others nothing changes.
  assert.equal(await lin.end("close"), WINDOWS ? "0" : "SIGINT");
  await lins.waits(LABELS.silent.slice(0, 20));

  // Kai hasn't compared anything yet, and reads that before the first signature. The page leads there, and back.
  await opens(kais);
  await kais.waits("Lin signed");
  await kais.waits("You haven't compared your own address, the group's address and the group's code yet.");
  await kais.goes(ITS.compareThem);
  await kais.waits("Your own address, from Neuron");
  await compareAddresses(kais, KAIS, GROUPS);
  await ruis.press(LABELS.back);
  await ruis.goes(ITS.people);
  await ruis.waits(ITS.codeAbout);
  await compares(kais, ITS.codeTyped, ITS.code, await readsOut(ruis), SAME);
  await leavesBy(kais.tab, "history.back()");
  await kais.waits(LABELS.compare);
  await until("nothing is missing any more", async () => !(await kais.text()).includes("haven't compared") && (await kais.button(LABELS.sign)) === "there");
  const last = await toNeuron(kais, all);
  assert.equal(last.button, "Sign & Broadcast", "with Lin's signature there are enough");
  assert.equal(confirms(kai, last, all), true);
  await kais.waits("Sent");

  // It lands, and meanwhile Lin is back. Each of the three reads the same.
  mine(chain, 3);
  lins = await sits(lin);
  await lins.waits(`You are Lin`);
  await lins.goes(content.name);
  await ruis.goes(LABELS.payments);
  mine(chain, 30);
  const landed = [];
  await kais.press(LABELS.back);
  for (const seated of [lins, kais, ruis]) {
    const { member, tab, text } = seated;
    await until(`${member.person.name} sees that it has landed`, () => isSo(tab, 'document.querySelector(".landed h3.done") !== null'));
    assert.match(await text(".landed"), /Test.*100 CKB.*Landed/s, member.person.name);
    await tab.run(`document.querySelector('.landed [id^="open-"]').click()`);
    await seated.waits("The money has arrived.");
    landed.push(await storyOn(seated));
    assert.deepEqual([...tab.problems], [], member.person.name);
  }
  assert.match(landed[0] ?? "", /Lin signed.*Kai signed/s);
  for (const story of landed) assert.equal(story, landed[0], "all three tell the same");
  await until("the chat hears that it has landed", async () => chat.shown.some(({ content }) => /landed/i.test(content)));
  // Three browsers work here as well, so nobody's turn comes in time for sure.
  const texts = heardBy(chat, false);
  assert.equal(texts.length, 3, texts.join("\n"));
  t.diagnostic(`all three read: ${landed[0]}`);
  t.diagnostic(`the chat: ${texts.join(" | ")}`);
  for (const { member } of [lins, kais, ruis]) assert.equal(await member.end("close"), WINDOWS ? "0" : "SIGINT");
});
