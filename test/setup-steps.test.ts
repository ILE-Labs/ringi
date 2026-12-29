// Setting a group up and joining one, step by step in a real browser: nothing typed gets lost, nothing is done that wasn't
// on the screen, nothing is done twice, the page claims nothing that Ringi hasn't answered, and a secret stays nowhere.
// These tests need Chrome, Chromium or Edge on this computer, and are left out where there's none.

import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";

import { settingsForNeuron } from "../src/neuron/index.ts";
import type { GroupForm, SetupCalls } from "../src/program/setup-calls.ts";
import { LABELS } from "../src/words/labels.ts";
import { planWords, readGroupForm } from "../src/words/setup/index.ts";
import { SETUP_LABELS as ITS } from "../src/words/setup/labels.ts";
import { closeAll as closeNodes } from "./chain/servers.ts";
import { GROUP, closeAll } from "./program/browser.ts";
import { PROGRAM, startChrome, type Chrome } from "./program/chrome.ts";
import { BREAK, BROKEN, CLOSED, MEND, WAYS } from "./screens/broken.ts";
import { chooseCharacter, tabTo, write } from "./screens/keys.ts";
import { catches, held, inFront, leavesBy, type Front, type FrontOptions } from "./setup/front.ts";
import { peopleOnPage, planOnPage, startOnPage } from "./setup/onpage.ts";
import { EMPTY, FORM, KAI, SCENES } from "./setup/scenes.ts";
import { formFor, isIn, townOf, type Neighbor } from "./setup/town.ts";
import type { Loose } from "./vectors.ts";

const CHROME = { skip: PROGRAM === undefined ? "there's no browser on this computer" : false };
let chrome: Chrome;
before(async () => {
  if (PROGRAM !== undefined) chrome = await startChrome(PROGRAM);
});
afterEach(closeAll);
after(closeNodes);
after(async () => {
  if (PROGRAM !== undefined) await chrome.close();
});

const PEOPLE = `/people?group=${GROUP}`;
const FILE = new TextEncoder().encode("{}");
const { unsure } = LABELS;
const WEBHOOK = `${ITS.webhook} (optional)`;

/** What Ringi really finds in a form, and what the group would be. The draft names the form that it's for. */
const plan = async (form: GroupForm) => {
  const read = readGroupForm(form);
  return "content" in read ? planWords(read.content, read.me, `draft of ${form.name}`, []) : read;
};
const fileOf = SCENES.settings["Two groups in one file"];
assert.ok(fileOf?.outcome === "settings");
const [treasury] = fileOf.groups;
assert.ok(treasury?.form != null);
const oneGroup = async () => ({ outcome: "settings" as const, groups: [treasury] });
const waitingFor = async (group: string, text: string) => ({ outcome: "groups" as const, groups: [{ group, name: [text], me: ["You are ", { theirs: "Lin" }], isIn: true, says: [] }], form: EMPTY });

const json = (value: unknown): string => JSON.stringify(value);
const heading = ({ tab }: Front): Promise<string> => tab.run('document.querySelector("h1").textContent');
const isAt = ({ tab }: Front, what: string) => tab.until(`document.querySelector("h1")?.textContent === ${json(what)}`);
const goesTo = async (front: Front, what: string) => {
  await front.press(LABELS.goOn);
  await isAt(front, what);
};
const backTo = async (front: Front, what: string) => {
  await front.press(ITS.back);
  await isAt(front, what);
};
const isOpen = ({ tab }: Front) => tab.run('document.querySelector("details").open = true');
const questions = ({ asked }: Front, call: keyof SetupCalls): Loose[] => asked.filter(([name]) => name === call).map(([, question]) => question);

/** The whole way by hand, as far as this step. */
async function byHand(front: Front, until: string, form = FORM) {
  const { press, fill } = front;
  await press(ITS.add);
  await press(ITS.typeIn);
  await front.fillGroup(form);
  if (until === ITS.signers) return;
  await goesTo(front, ITS.askers);
  for (const [i, person] of form.people.entries()) {
    if (person.address !== null) continue;
    await press(ITS.more);
    assert.equal(await front.at(), `${ITS.personName} Person ${i + 1}`);
    await fill(`${ITS.personName} Person ${i + 1}`, person.name);
  }
  if (until === ITS.askers) return;
  await goesTo(front, ITS.chat);
  await fill(WEBHOOK, form.chat);
  await isOpen(front);
  for (const { name, chat } of form.people) if (chat !== "") await fill(`${ITS.numbers} ${name}`, chat);
  if (until === ITS.chat) return;
  await goesTo(front, LABELS.look);
}

test("a group from Neuron's file, and one by hand: what was typed reaches Ringi, and exactly what's on the screen is set up", CHROME, async () => {
  const shown = await plan(FORM);
  assert.ok(shown.outcome === "plan");
  for (const way of ["file", "hand"]) {
    const front = await inFront(chrome, "/", { answers: { plan, settings: oneGroup } });
    const { press, fill, pick, text } = front;
    if (way === "hand") await byHand(front, LABELS.look);
    else {
      await press(ITS.add);
      // With one group in the file there's nothing to choose.
      await front.choose(FILE);
      await isAt(front, ITS.signers);
      assert.equal(await front.at(), ITS.signers);
      assert.equal((await front.fields())[ITS.name], "Treasury");
      const all = await text();
      assert.ok(all.includes(`2 of 3 sign${ITS.signersAbout}`), "how many have to sign isn't a question");
      for (const [i, { text: address }] of treasury.addresses.entries()) assert.ok(all.includes(`Person ${i + 1}${address}`), "whoever this is can be told by the address");
      for (const [i, { name }] of FORM.people.slice(0, 3).entries()) await fill(`${ITS.personName} Person ${i + 1}`, name);
      await pick("Lin");
      await goesTo(front, ITS.askers);
      await press(ITS.more);
      await fill(`${ITS.personName} Person 4`, "Rui");
      await goesTo(front, ITS.chat);
      await fill(WEBHOOK, FORM.chat);
      await isOpen(front);
      await fill(`${ITS.numbers} Kai`, FORM.people[0]?.chat ?? "");
      await goesTo(front, LABELS.look);
    }
    assert.deepEqual(questions(front, "plan").at(-1), FORM, way);
    await front.reads({ main: planOnPage(shown) });
    assert.equal(front.count("setUp"), 0, "nothing is made before the last press");
    const before = await front.tab.run("history.length");
    await press(ITS.setUp);
    await front.tab.until('location.pathname === "/people"');
    assert.equal(await front.tab.run("history.length"), before, "the way back doesn't lead to a group that's made already");
    assert.deepEqual(questions(front, "setUp"), [{ draft: "draft of Treasury" }], way);
    assert.deepEqual([...front.tab.problems], []);
  }
});

test("whoever has no key says so, and is one of those who can ask", CHROME, async () => {
  const front = await inFront(chrome, "/", { answers: { plan } });
  await front.press(ITS.add);
  await front.press(ITS.typeIn);
  await front.fillGroup({ ...FORM, me: null });
  await goesTo(front, ITS.askers);
  // Their own name is what's missing first.
  assert.deepEqual(await front.fields(), { [`${ITS.personName} Person 4`]: "", "Person 4": true });
  await front.press(LABELS.goOn);
  await front.sees("Write a name.");
  assert.equal(await front.at(), `${ITS.personName} Person 4`);
  await front.fill(`${ITS.personName} Person 4`, "Rui");
  await front.press(ITS.more);
  await front.fill(`${ITS.personName} Person 5`, "Mia");
  await front.pick("Mia");
  await goesTo(front, ITS.chat);
  assert.equal(questions(front, "plan").at(-1)?.me, 4);
  // Whoever is taken away isn't anybody any more.
  await backTo(front, ITS.askers);
  await front.tab.run('[...document.querySelectorAll("button")].filter((each) => each.textContent === "Remove" && each.checkVisibility()).at(-1).click()');
  assert.equal(await front.at(), `${ITS.personName} Person 4`);
  await front.press(LABELS.goOn);
  await front.sees("Say which of them you are.");
  assert.equal(await front.at(), "Rui");
  await front.pick("Rui");
  await goesTo(front, ITS.chat);
  assert.deepEqual(questions(front, "plan").at(-1)?.me, 3);
  // They do have a key after all: then nobody asks them that here.
  await backTo(front, ITS.askers);
  await backTo(front, ITS.signers);
  await front.pick("Lin");
  await goesTo(front, ITS.askers);
  assert.deepEqual(await front.fields(), { [`${ITS.personName} Person 4`]: "Rui" });
  await goesTo(front, ITS.chat);
  assert.equal(questions(front, "plan").at(-1)?.me, 1);
  // And if Lin's place goes, nobody takes them for Rui, whom they had chosen before.
  await backTo(front, ITS.askers);
  await backTo(front, ITS.signers);
  await front.tab.run('[...document.querySelectorAll("button")].filter((each) => each.textContent === "Remove" && each.checkVisibility())[1].click()');
  await front.press(LABELS.goOn);
  await front.sees("Say which of them you are.");
  assert.equal(await front.at(), "Kai");
});

test("a mistake is said where it can be mended, and with nothing typed the first field gets the keyboard", CHROME, async () => {
  const front = await inFront(chrome, "/", { answers: { plan } });
  const { press, fill, mistakes, at } = front;
  await press(ITS.add);
  await press(ITS.typeIn);
  await press(LABELS.goOn);
  await front.sees("Give the group a name.");
  assert.deepEqual((await mistakes()).map(([field]) => field), [ITS.name, "Name Person 1", "Address in Neuron Person 1", "Person 1", ITS.threshold]);
  assert.equal(await at(), ITS.name);
  await front.fillGroup({ ...FORM, threshold: "4" });
  await fill("Address in Neuron Person 3", "");
  await press(LABELS.goOn);
  await front.sees("Put in their address.");
  // Somebody without an address was forgotten: they aren't somebody without a key.
  assert.deepEqual((await mistakes()).map(([field]) => field), ["Address in Neuron Person 3", ITS.threshold]);
  assert.equal(await at(), "Address in Neuron Person 3");
  await fill("Address in Neuron Person 3", FORM.people[2]?.address ?? "");
  await fill(ITS.threshold, "2");
  await goesTo(front, ITS.askers);
  await goesTo(front, ITS.chat);
  await fill(WEBHOOK, "https://chat.example/hook");
  await press(LABELS.goOn);
  await front.sees("This isn't the address of a webhook.");
  assert.equal(await at(), WEBHOOK);
  // Kai's name changes to Lin's later on. That's wrong on a step that was right before.
  await fill(WEBHOOK, "");
  await backTo(front, ITS.askers);
  await press(ITS.more);
  await fill("Name Person 4", "Kai");
  await press(LABELS.goOn);
  await front.sees("This name stands here twice");
  assert.equal(await at(), "Name Person 4", "the one on this step comes first");
  assert.equal(await heading(front), ITS.askers);
  // A mistake that no field on the page is for stands beside the button.
  const strangeFile = await inFront(chrome, "/", { answers: { settings: oneGroup, plan: async () => ({ outcome: "mistakes", fields: { threshold: "wrong threshold" }, people: [{ address: "wrong address" }] }) } });
  await strangeFile.press(ITS.add);
  await strangeFile.choose(FILE);
  await isAt(strangeFile, ITS.signers);
  await strangeFile.press(LABELS.goOn);
  await strangeFile.sees(`${LABELS.goOn}wrong address wrong threshold`);
  for (const { tab } of [front, strangeFile]) assert.deepEqual([...tab.problems], []);
});

test("nothing typed gets lost on the way back and forth, whichever way that is", CHROME, async () => {
  const front = await inFront(chrome, "/", { answers: { plan, settings: oneGroup } });
  const { tab, press, fields } = front;
  await byHand(front, ITS.chat);
  await front.fill(ITS.relays, `${FORM.relays}\nwss://four.relay.example/`);
  const steps = [ITS.signers, ITS.askers, ITS.chat];
  const seen: Record<string, unknown> = { [ITS.chat]: await fields() };
  assert.deepEqual(seen[ITS.chat], { [WEBHOOK]: FORM.chat, ...Object.fromEntries(FORM.people.map(({ name, chat }) => [`${ITS.numbers} ${name}`, chat])), [ITS.relays]: `${FORM.relays}\nwss://four.relay.example/` });
  await backTo(front, ITS.askers);
  seen[ITS.askers] = await fields();
  assert.deepEqual(seen[ITS.askers], { "Name Person 4": "Rui" });
  await backTo(front, ITS.signers);
  seen[ITS.signers] = await fields();
  assert.equal(Object.keys(seen[ITS.signers] as object).length, 1 + 3 * 2 + 4 + 1);
  const isAsBefore = async (step: string, way: string) => {
    await isAt(front, step);
    assert.deepEqual(await fields(), seen[step], `${step}, ${way}`);
  };

  // With the browser's own buttons.
  await leavesBy(tab, "history.back()");
  await isAsBefore(ITS.askers, "the browser's way back");
  await leavesBy(tab, "history.back()");
  await isAsBefore(ITS.chat, "the browser's way back");
  await tab.run("history.go(2)");
  await isAsBefore(ITS.signers, "the browser's way on");

  // As far back as it goes, and on again.
  await backTo(front, ITS.add);
  await press(ITS.groups);
  await isAt(front, ITS.none);
  await press(ITS.add);
  await isAt(front, ITS.add);
  // Meanwhile somebody has looked into a file.
  await front.choose(FILE);
  await isAt(front, ITS.signers);
  assert.equal(await tab.run('document.querySelectorAll("fieldset.person textarea").length'), 0);
  await front.fill("Name Person 2", "Ada");
  await backTo(front, ITS.add);
  await front.reads({ main: startOnPage([treasury]) });
  await press(ITS.typeIn);
  for (const [i, step] of steps.entries()) {
    if (i > 0) await press(LABELS.goOn);
    await isAsBefore(step, "after a look at a file");
  }
  await goesTo(front, LABELS.look);
  for (const step of [...steps].reverse()) {
    await press(ITS.back);
    await isAsBefore(step, "back from the plan");
  }
  await backTo(front, ITS.add);
  await press(LABELS.goOn);
  await isAt(front, ITS.signers);
  assert.equal((await fields())["Name Person 2"], "Ada", "what was typed about the file's group is there as well");
  assert.deepEqual([...tab.problems], []);

  // On a page that was loaded anew nothing is left, so it begins at the beginning.
  await tab.run("location.reload()");
  await isAt(front, ITS.none);
});

const soon = () => new Promise((resolve) => setTimeout(resolve, 300));

test("only what was on the screen is set up: after any change the page shows it anew", CHROME, async () => {
  const slow = held(plan);
  const front = await inFront(chrome, "/", { answers: { plan: slow.call } });
  const { tab, press, fill } = front;
  await byHand(front, LABELS.look);
  await tab.run("history.go(-3)");
  await isAt(front, ITS.signers);
  await fill(ITS.name, "Garden club");
  // The browser's way on leads back to what nobody has looked at yet.
  await tab.run("history.go(3)");
  await isAt(front, ITS.chat);
  assert.equal(await front.button(ITS.setUp), null);
  // Something is typed while the answer is on its way: then it's about something else.
  slow.hold();
  await press(LABELS.goOn);
  await tab.until(`document.querySelector(".told:not(:empty)") !== null`);
  await fill(WEBHOOK, "");
  slow.free();
  await isAt(front, LABELS.look);
  const now = await plan({ ...FORM, name: "Garden club", chat: "" });
  assert.ok(now.outcome === "plan");
  await front.reads({ main: planOnPage(now) });
  assert.equal(questions(front, "plan").at(-1)?.chat, "");
  await press(ITS.setUp);
  await tab.until('location.pathname === "/people"');
  assert.deepEqual(questions(front, "setUp"), [{ draft: "draft of Garden club" }]);
});

test("one press or five: one step, one group, one line, and whoever has gone elsewhere meanwhile isn't called back", CHROME, async () => {
  const chosen: FrontOptions["chosen"] = { people: "Lin, just set up" };
  const [slowPlan, slowSetUp] = [held(plan), held(async (_: { readonly draft: string }) => ({ outcome: "here" as const, group: GROUP }))];
  const again = async ({ tab }: Front, name: string) => {
    await tab.run(`{ const button = [...document.querySelectorAll("button")].find((each) => each.textContent === ${json(name)} && each.checkVisibility()); for (let i = 0; i < 5; i += 1) button.click(); }`);
    await soon();
  };
  let isThere = false;
  const front = await inFront(chrome, "/", { chosen, answers: { plan: slowPlan.call, setUp: slowSetUp.call, groups: async () => (isThere ? waitingFor(GROUP, "The new one") : { outcome: "groups", groups: [], form: EMPTY }) } });
  await byHand(front, ITS.askers);
  slowPlan.hold();
  const before = front.count("plan");
  await again(front, LABELS.goOn);
  assert.equal(front.count("plan"), before + 1);
  await front.sees(LABELS.busy);
  // Back, before the answer is there. The button on that step works all the same.
  await backTo(front, ITS.signers);
  await again(front, LABELS.goOn);
  assert.equal(front.count("plan"), before + 2);
  await backTo(front, ITS.add);
  slowPlan.free();
  await soon();
  assert.equal(await heading(front), ITS.add);
  await front.press(ITS.typeIn);
  await goesTo(front, ITS.askers);
  await goesTo(front, ITS.chat);
  await goesTo(front, LABELS.look);
  slowSetUp.hold();
  await again(front, ITS.setUp);
  assert.equal(front.count("setUp"), 1);
  await front.sees(LABELS.busy);
  // Whoever has gone to the list by then finds the group there, and stays.
  await front.tab.run("history.go(-9)");
  await isAt(front, ITS.none);
  isThere = true;
  slowSetUp.free();
  await front.sees("The new one");
  await soon();
  assert.equal(await front.tab.run("location.pathname"), "/");

  const one = await inFront(chrome, PEOPLE, { chosen });
  await again(one, "Make a line for Kai");
  assert.equal(one.count("invite"), 1);
  const other = await inFront(chrome, "/", { chosen });
  await other.press(ITS.paste);
  await other.fill(ITS.line, "ringi1qqqq");
  await again(other, ITS.join);
  await other.tab.until('location.pathname === "/people"');
  assert.equal(other.count("join"), 1);
  for (const each of [front, one, other]) assert.deepEqual([...each.tab.problems], []);
});

type Pressed = "settings" | "plan" | "setUp" | "invite" | "join" | "takeOut" | "compare" | "forNeuron" | "change";
interface Press {
  readonly path: string;
  /** Which group it is, if it isn't one that was just set up. */
  readonly people?: string;
  /** Goes to where it's pressed. */
  readonly come: (front: Front) => Promise<unknown>;
  readonly press: (front: Front) => Promise<void>;
  /** What's on the page once it's done, and never before. */
  readonly done: string;
  /** The other way round: it's there until it's done. */
  readonly isGone?: true;
}
const PRESSES: Record<Pressed, Press> = {
  settings: { path: "/", come: ({ press }) => press(ITS.add), press: ({ choose }) => choose(FILE), done: ITS.signersAbout },
  plan: { path: "/", come: (front) => byHand(front, ITS.signers), press: ({ press }) => press(LABELS.goOn), done: ITS.askersAbout },
  setUp: { path: "/", come: (front) => byHand(front, LABELS.look), press: ({ press }) => press(ITS.setUp), done: ITS.people },
  invite: { path: PEOPLE, come: async () => {}, press: ({ press }) => press("Make a line for Kai"), done: "ringi1" },
  join: {
    path: "/",
    come: async ({ press, fill }) => {
      await press(ITS.paste);
      await fill(ITS.line, "ringi1qqqq");
    },
    press: ({ press }) => press(ITS.join),
    done: ITS.people,
  },
  takeOut: { path: PEOPLE, people: "Lin, all are in, and Kai with two computers", come: ({ press }) => press("Take Sam out"), press: ({ press }) => press("Yes, take Sam out"), done: "Sam can still sign in Neuron", isGone: true },
  compare: {
    path: PEOPLE,
    people: "Kai, just joined",
    come: ({ fill }) => fill(`${ITS.codeTyped} ${ITS.code}`, "qpzr"),
    press: ({ pressNamed }) => pressNamed(`${ITS.compare} ${ITS.code}`),
    done: "The same: the group has your key",
  },
  // Without this, the file would go to the folder for downloads of whoever runs the tests.
  forNeuron: { path: PEOPLE, people: "Kai, just joined", come: ({ tab }) => catches(tab), press: ({ press }) => press(ITS.save), done: "Press the arrow that points up" },
  change: {
    path: PEOPLE,
    come: async ({ tab, sees }) => {
      await tab.run('document.querySelector("summary").click()');
      await sees(ITS.keep);
    },
    press: ({ press }) => press(ITS.keep),
    done: ITS.saved,
  },
};
for (const [name, { path, people, come, press, done, isGone = false }] of Object.entries(PRESSES) as [Pressed, Press][]) {
  test(`${name}: the page claims nothing that Ringi hasn't answered, and stays of use`, CHROME, async () => {
    const front = await inFront(chrome, path, { chosen: people === undefined ? {} : { people }, answers: { plan, settings: oneGroup } });
    const { sees, text } = front;
    await come(front);
    const before = await text();
    const start = front.count(name);
    assert.equal(before.includes(done), isGone);
    const breaks = async (ways: Readonly<Record<string, readonly [way: string, what: string]>>) => {
      for (const [kind, [way, what]] of Object.entries(ways)) {
        await front.tab.run(BREAK(name, way));
        await press(front);
        await sees(`${what} ${unsure}`);
        assert.equal((await text()).replace(`${what} ${unsure}`, ""), before, kind);
      }
    };
    await breaks(WAYS);
    assert.equal(front.count(name), start, "nothing has reached Ringi");
    // Ringi does it, but the page can't tell.
    await breaks(BROKEN);
    await front.tab.run(MEND);
    const entries = () => front.tab.requests.filter((each) => each.endsWith("/api/enter")).length;
    const entered = entries();
    await press(front);
    if (isGone) while ((await text()).includes(done)) await new Promise((resolve) => setTimeout(resolve, 50));
    else await sees(done);
    // Some presses lead to the next page, and that one comes in as well.
    assert.ok(entries() > entered, "it asked first whether that's still Ringi");
    assert.deepEqual([...front.tab.problems], []);
  });
}

test("a press that somebody else answers in Ringi's place: nothing says that it was done, and the page is closed for good", CHROME, async () => {
  const { path, people = "", come, press } = PRESSES.compare as Press;
  const front = await inFront(chrome, path, { chosen: { people } });
  await come(front);
  const before = await front.text();
  await front.tab.run(BREAK("compare", CLOSED[0]));
  await press(front);
  await front.sees(`${CLOSED[1]} ${unsure}`);
  assert.equal((await front.text()).replace(`${CLOSED[1]} ${unsure}`, ""), before);
  await front.reads({ "#band": `Not up to date. ${CLOSED[1]}` });
  assert.equal(front.count("compare"), 0, "nothing has reached Ringi");
});

test("what's old says so, whatever comes instead of an answer, and nothing on it can be pressed", CHROME, async () => {
  for (const [path, call, button] of [["/", "groups", ITS.add], [PEOPLE, "people", "Make a line for Kai"]] as const) {
    const front = await inFront(chrome, path, {});
    const { tab, text, renew, press } = front;
    const before = await text();
    const isMended = 'document.querySelector("#band").hidden';
    for (const [kind, [way, what]] of Object.entries({ ...WAYS, ...BROKEN })) {
      await tab.run(BREAK(call, way));
      await renew();
      await front.reads({ "#band": `Not up to date. ${what}`, main: before }).catch((error: Error) => assert.fail(`${kind}: ${error.message}`));
      assert.equal(await front.button(button), "off", kind);
      await tab.run(MEND);
      await renew();
      await tab.until(isMended);
      assert.equal(await front.button(button), "there", kind);
    }
    // A press only says why it does nothing.
    if (call === "people") {
      await tab.run(BREAK(call, WAYS["nobody listens"][0]));
      await renew();
      await tab.until(`!${isMended}`);
      await press(button);
      await front.sees(`${button}${LABELS.silent}`);
      assert.equal(front.count("invite"), 0);
      await tab.run(MEND);
      await renew();
      await tab.until(isMended);
      assert.equal(await text(), before, "and that goes once it's mended");
    }
    // Started anew, Ringi doesn't know this page any more, and the page asks nothing after that.
    await tab.run(BREAK(call, CLOSED[0]));
    await renew();
    await front.reads({ "#band": `Not up to date. ${CLOSED[1]}`, main: before });
    await tab.run(MEND);
    const asked = front.count(call);
    await renew();
    await new Promise((resolve) => setTimeout(resolve, 3_600));
    assert.equal(front.count(call), asked);
    // The first answer never came.
    const fresh = await inFront(chrome, path, { answers: { [call]: async () => ({ outcome: "no", text: ["Ringi's own reason."] }) } });
    await fresh.reads({ "#band": "Ringi's own reason.", main: "" });
    for (const each of [front, fresh]) assert.deepEqual([...each.tab.problems], []);
  }
  // Whatever somebody is typing meanwhile stays where it is.
  const front = await inFront(chrome, "/", { answers: { plan } });
  await byHand(front, ITS.signers);
  const typed = await front.fields();
  await front.tab.run(BREAK("groups", WAYS["nobody listens"][0]));
  await front.renew();
  await front.sees(`Not up to date. ${LABELS.silent}`);
  assert.deepEqual([await front.button(LABELS.goOn), await front.button(ITS.back)], ["off", "there"]);
  await front.fill(ITS.threshold, "3");
  await front.tab.run(MEND);
  await front.renew();
  await front.tab.until('document.querySelector("#band").hidden');
  assert.deepEqual(await front.fields(), { ...typed, [ITS.threshold]: "3" });
  await goesTo(front, ITS.askers);
});

test("a line stands there until somebody has used it, and one press copies all of it, or says that it can't", CHROME, async () => {
  const chosen: FrontOptions["chosen"] = { people: "Lin, just set up" };
  const line = SCENES.invite["For Kai"];
  assert.ok(line?.outcome === "line");
  const out = SCENES.people["Lin, two lines are out"];
  assert.ok(out?.outcome === "people");
  const invite = async ({ seat }: { readonly seat: number }) => {
    chosen.people = "Lin, two lines are out";
    return seat === KAI ? line : SCENES.invite["For Rui"] ?? assert.fail();
  };
  const front = await inFront(chrome, PEOPLE, { chosen, answers: { invite } });
  const { tab, press, sees, renew, reads } = front;
  const beside = { seat: KAI, line };
  await press("Make a line for Kai");
  // Lin's page has heard by now that there's a line.
  await reads({ main: peopleOnPage(out, beside) });
  for (let i = 0; i < 3; i += 1) {
    const before = front.count("people");
    await renew();
    await tab.until("true");
    while (front.count("people") === before) await soon();
  }
  await reads({ main: peopleOnPage(out, beside) });

  await tab.run("globalThis.copied = []; navigator.clipboard.writeText = async (text) => void copied.push(text);");
  await press(ITS.copyLine);
  await sees(`${ITS.copyLine}${LABELS.copied}`);
  assert.deepEqual(await tab.run("copied"), [line.line]);
  await tab.run('navigator.clipboard.writeText = async () => { throw new DOMException("no", "NotAllowedError"); };');
  await press(ITS.copyLine);
  await sees(`${ITS.copyLine}${LABELS.notCopied}`);
  // Then one press marks all of it.
  const { x, y } = await tab.run('((its) => ({ x: its.left + 40, y: its.top + its.height / 2 }))((document.querySelector(".line").scrollIntoView({ block: "center" }), document.querySelector(".line").getBoundingClientRect()))');
  for (const type of ["mousePressed", "mouseReleased"]) await tab.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  assert.equal(await tab.run("getSelection().toString()"), line.line);

  // Kai has pasted it: it's good for nothing any more.
  const all = SCENES.people["Lin, all are in, and Kai with two computers"];
  assert.ok(all?.outcome === "people");
  chosen.people = "Lin, all are in, and Kai with two computers";
  await reads({ main: peopleOnPage(all) });
  assert.deepEqual([...tab.problems], []);
});

test("whoever waits sees the group as soon as it's there, and can paste a newer line where the old one doesn't work", CHROME, async () => {
  const chosen: FrontOptions["chosen"] = { people: "Kai is waiting" };
  const join = async () => {
    chosen.people = "Kai is waiting";
    return { outcome: "here" as const, group: GROUP };
  };
  const front = await inFront(chrome, PEOPLE, { chosen, answers: { join } });
  const { sees, renew, fill, press, tab, reads } = front;
  await sees("It has to be open once.");
  assert.equal(await front.button(ITS.join), null);
  chosen.people = "Kai's line is too old";
  await fillsIn();
  async function fillsIn() {
    await tab.until(`document.querySelector("textarea")?.checkVisibility() === true`);
    await fill(ITS.line, "ringi1pppp");
    // The page goes on asking, and the line stays there.
    const before = front.count("people");
    await renew();
    while (front.count("people") < before + 2) await soon();
    assert.deepEqual(await front.fields(), { [ITS.line]: "ringi1pppp" });
  }
  await press(ITS.join);
  await sees("It has to be open once.");
  assert.deepEqual(questions(front, "join"), [{ line: "ringi1pppp" }]);
  assert.equal(await front.button(ITS.join), null);
  // Nobody presses anything, and nobody has to.
  chosen.people = "Kai, just joined";
  const its = SCENES.people["Kai, just joined"];
  assert.ok(its?.outcome === "people");
  await reads({ header: "RingiTreasury 2 of 3 signYou are Kai", main: peopleOnPage(its) });
  assert.equal(await front.at(), ITS.people, "a screen reader hears that it's another page");
  assert.deepEqual([...tab.problems], []);
});

/** Everything that a page leaves somewhere, and with `isLeft` what's still on it. */
const LEFT = (isLeft: boolean) => `(async () => JSON.stringify([
  location.href, document.title, history.state, { ...localStorage }, { ...sessionStorage }, document.cookie, await indexedDB.databases(), await caches.keys(),
  ${isLeft ? 'document.documentElement.outerHTML, [...document.querySelectorAll("input, textarea")].map((each) => each.value)' : ""}
]))()`;
/** The page is left as by a link, and seen again by the browser's way back. */
const leave = async (front: Front) => {
  await leavesBy(front.tab, '[...document.querySelectorAll("a")].find((each) => each.textContent === "Open a payment file").click()');
  await front.tab.until('location.pathname === "/check" && document.readyState === "complete"');
  await leavesBy(front.tab, "history.back()");
  await front.tab.until('location.pathname !== "/check" && document.querySelector("main > *") !== null');
};

test("a line and a webhook stand nowhere but on their own page: not in an address, a title, a log or the browser's storage, and not once the page was left", CHROME, async () => {
  const line = SCENES.invite["For Kai"];
  assert.ok(line?.outcome === "line");
  const secrets = [line.line, FORM.chat, "abcd1234", "ringi1"];
  const has = async (front: Front, isLeft: boolean, when: string) => {
    const all = [await front.tab.run(LEFT(isLeft)), ...front.logged, ...front.tab.requests, ...front.tab.problems].join("\n");
    // The words beside the field say how a line begins.
    for (const secret of secrets) assert.ok(!all.replaceAll(ITS.lineHint, "").includes(secret), `${when}: ${secret.slice(0, 8)}`);
  };

  const adding = await inFront(chrome, "/", { answers: { plan } });
  await byHand(adding, ITS.chat);
  await has(adding, false, "while the webhook is typed");
  // Else a browser keeps what was typed, and offers it the next time.
  assert.equal(await adding.tab.run('[...document.querySelectorAll("input, textarea")].every((each) => each.autocomplete === "off")'), true);
  await goesTo(adding, LABELS.look);
  await has(adding, false, "before the last press");
  await adding.press(ITS.setUp);
  await adding.tab.until('location.pathname === "/people"');
  await adding.sees(ITS.people);
  await has(adding, true, "once the group is there");
  await leavesBy(adding.tab, "history.back()");
  await adding.tab.until('location.pathname === "/" && document.querySelector("main > *") !== null');
  await has(adding, true, "back from the group");

  const away = await inFront(chrome, "/", { answers: { plan } });
  await byHand(away, ITS.chat);
  await leave(away);
  await has(away, true, "back from another page, with the webhook");

  const pasting = await inFront(chrome, "/", { chosen: { people: "Kai's line is too old" } });
  await pasting.press(ITS.paste);
  await pasting.fill(ITS.line, line.line);
  await has(pasting, false, "while the line is there");
  await pasting.press(ITS.groups);
  await has(pasting, true, "back on the list");
  await pasting.press(ITS.paste);
  assert.deepEqual(await pasting.fields(), { [ITS.line]: "" });
  await pasting.fill(ITS.line, line.line);
  await leave(pasting);
  await has(pasting, true, "back from another page, with a line");
  await pasting.fill(ITS.line, line.line);
  await pasting.press(ITS.join);
  await pasting.tab.until('location.pathname === "/people"');
  await pasting.sees(ITS.join);
  await has(pasting, true, "once it's used");
  await pasting.fill(ITS.line, line.line);
  await leave(pasting);
  await has(pasting, true, "back from another page, with a newer line");

  const inviting = await inFront(chrome, PEOPLE, { chosen: { people: "Lin, just set up" } });
  await inviting.press("Make a line for Kai");
  await inviting.sees(line.line);
  await has(inviting, false, "while the line is shown");
  await leave(inviting);
  await inviting.sees(ITS.people);
  await has(inviting, true, "back from another page, after a line was made");

  const changing = await inFront(chrome, PEOPLE, { chosen: { people: "Lin, just set up" } });
  const field = `${ITS.newWebhook} (optional)`;
  const opens = async () => {
    await changing.tab.run('document.querySelector("summary").click()');
    await changing.tab.until('document.querySelector("details .row") !== null');
  };
  await opens();
  await changing.fill(field, FORM.chat);
  await has(changing, false, "while another webhook is typed");
  assert.equal(await changing.tab.run('[...document.querySelectorAll("input, textarea")].every((each) => each.type === "checkbox" || each.autocomplete === "off")'), true);
  await changing.press(ITS.keep);
  await changing.sees(ITS.saved);
  await has(changing, true, "once the webhook is saved");
  await opens();
  await changing.fill(field, FORM.chat);
  await leave(changing);
  await has(changing, true, "back from another page, with another webhook");

  // A browser can keep the whole page for the way back. As soon as it's left, nothing of it is in there.
  const kept = 'dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));';
  const webhook = await inFront(chrome, "/", { answers: { plan } });
  await byHand(webhook, ITS.chat);
  await webhook.tab.run(kept);
  assert.equal((await webhook.fields())[WEBHOOK], "");
  const pasted = await inFront(chrome, "/", {});
  await pasted.press(ITS.paste);
  await pasted.fill(ITS.line, line.line);
  await pasted.tab.run(kept);
  assert.deepEqual(await pasted.fields(), { [ITS.line]: "" });
  await inviting.press("Make a line for Kai");
  await inviting.sees(line.line);
  await inviting.tab.run(kept);
  await has(inviting, true, "in the page that the browser keeps");
  await changing.sees(ITS.people);
  await opens();
  await changing.fill(field, FORM.chat);
  await changing.tab.run(kept);
  assert.equal((await changing.fields())[field], "");
});

test("a group is set up, somebody is let in, and a line is pasted with the keyboard alone, on a small screen", CHROME, async () => {
  const front = await inFront(chrome, "/", { chosen: { people: "Lin, just set up" }, answers: { plan } }, 320);
  const { key, at, sees } = front;
  const enter = async (name: string, wanted: string) => {
    await tabTo(front, name);
    await key("Enter");
    await isAt(front, wanted);
    assert.equal(await at(), wanted);
  };
  assert.equal(await at(), ITS.none);
  await enter(ITS.add, ITS.add);
  await enter(ITS.typeIn, ITS.signers);
  await tabTo(front, ITS.name);
  await write(front, "Treasury");
  for (const [i, { name, address }] of FORM.people.slice(0, 3).entries()) {
    if (i > 0) {
      await tabTo(front, ITS.more);
      await key("Enter");
      assert.equal(await at(), `${ITS.personName} Person ${i + 1}`);
    } else await tabTo(front, ITS.personName);
    await write(front, name);
    await tabTo(front, ITS.personAddress);
    await write(front, address ?? "");
  }
  // One stop for the whole question, and the arrows go from one name to the next.
  await tabTo(front, "Kai");
  await key("ArrowDown");
  assert.equal(await at(), "Lin");
  await tabTo(front, ITS.threshold);
  await write(front, "2");
  // In a field of one line, Enter goes on.
  const before = front.count("plan");
  await chooseCharacter(front);
  assert.equal(front.count("plan"), before);
  await key("Enter");
  await isAt(front, ITS.askers);
  assert.equal(await at(), ITS.askers);
  await enter(LABELS.goOn, ITS.chat);
  await tabTo(front, ITS.rare);
  await key("Enter");
  await tabTo(front, "Kai");
  await write(front, "12");
  await key("Enter");
  // The mistake takes the keyboard to its field.
  await sees("17 to 20 figures");
  assert.equal(await at(), `${ITS.numbers} Kai`);
  for (const _ of "12") await key("Backspace");
  await enter(LABELS.goOn, LABELS.look);
  await tabTo(front, ITS.setUp);
  await key("Enter");
  await isAt(front, ITS.people);
  assert.equal(await at(), ITS.people);
  assert.deepEqual(questions(front, "plan").at(-1), { ...FORM, chat: "", people: FORM.people.slice(0, 3).map((each) => ({ ...each, chat: "" })) });
  await tabTo(front, "Make a line for Kai");
  await key("Enter");
  await sees("ringi1");
  await tabTo(front, ITS.copyLine);

  const other = await inFront(chrome, "/", { chosen: { join: "A character is wrong" } }, 320);
  await tabTo(other, ITS.paste);
  await other.key("Enter");
  await tabTo(other, ITS.line);
  await write(other, "ringi1qqqq");
  await other.key("Enter");
  await other.tab.until('document.querySelector(".mistake").textContent !== ""');
  assert.equal(await other.at(), ITS.line);
  for (const each of [front, other]) assert.deepEqual([...each.tab.problems], []);
});

test("two people with their whole programs: one has the group in Neuron and sets it up, the other pastes the line, and both pages say that they're in", CHROME, async (t) => {
  const town = await townOf(t, ["Lin", "Kai"]);
  const { Lin, Kai, relays } = town;
  for (const person of [Lin, Kai]) await town.start(person);
  const behind = (person: Neighbor) =>
    Object.fromEntries((Object.keys(SCENES) as (keyof SetupCalls)[]).map((name) => [name, (question: never, file: Uint8Array) => town.ask(person, name, question, file)])) as unknown as SetupCalls;
  const [lins, kais] = [await inFront(chrome, "/", { answers: behind(Lin) }), await inFront(chrome, "/", { answers: behind(Kai) })];
  const file = settingsForNeuron([{ group: town.settings, name: "Treasury" }]);
  assert.ok(file.outcome === "written");
  await lins.press(ITS.add);
  await lins.choose(file.file);
  await isAt(lins, ITS.signers);
  for (const [i, name] of ["Lin", "Kai"].entries()) await lins.fill(`${ITS.personName} Person ${i + 1}`, name);
  await lins.pick("Lin");
  await goesTo(lins, ITS.askers);
  await goesTo(lins, ITS.chat);
  await isOpen(lins);
  await lins.fill(ITS.relays, formFor(relays).relays);
  await goesTo(lins, LABELS.look);
  await lins.press(ITS.setUp);
  await isAt(lins, ITS.people);
  await lins.press("Make a line for Kai");
  await lins.tab.until('document.querySelector(".line") !== null');
  const line = await lins.tab.run('document.querySelector(".line").textContent');

  await kais.press(ITS.paste);
  await kais.fill(ITS.line, `Hi Kai, this is for you:\n${line}\nSee you!`);
  await kais.press(ITS.join);
  await isAt(kais, ITS.joining);
  await kais.sees("Waiting for Lin's Ringi.");
  const group = await kais.tab.run('new URLSearchParams(location.search).get("group")');
  await town.until("Kai is in", () => isIn(Kai, group));
  await isAt(kais, ITS.people);
  await kais.sees("You are Kai");
  await lins.tab.until('document.querySelector(".line") === null && document.querySelectorAll("main .signed").length === 2');
  await kais.tab.run('[...document.querySelectorAll("a")].find((each) => each.textContent === "Your groups").click()');
  await isAt(kais, ITS.groups);
  await kais.sees("TreasuryYou are Kai");
  for (const { tab, logged } of [lins, kais]) assert.deepEqual([...tab.problems, ...logged], []);
});
