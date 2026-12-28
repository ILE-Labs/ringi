// Who's in a group, in a real browser: taking a computer out, comparing once that it's the group that one means, the file
// for Neuron, other names and another chat. Nothing is done before all of it was on the screen, every mistake stands at
// its own field, nothing typed gets lost, and the keyboard never ends up nowhere. These tests need Chrome, Chromium or
// Edge on this computer, and are left out where there's none.

import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, test } from "node:test";

import { settingsForNeuron } from "../src/neuron/index.ts";
import type { Done, View } from "../src/program/calls.ts";
import type { ChangeForm, ChangeMistakes, OfGroup, People, Proof } from "../src/program/setup-calls.ts";
import { plain } from "../src/words/group/text.ts";
import { LABELS } from "../src/words/labels.ts";
import { IMPORT, readChangeForm, readGroupForm } from "../src/words/setup/index.ts";
import { SETUP_LABELS as ITS } from "../src/words/setup/labels.ts";
import { groupOf } from "./chain.ts";
import { GROUP, closeAll } from "./program/browser.ts";
import { PROGRAM, startChrome, type Chrome } from "./program/chrome.ts";
import { tabTo } from "./screens/keys.ts";
import { isUsable } from "./screens/player.ts";
import { SCENES as SCREENS } from "./screens/scenes.ts";
import { viewFor } from "./screens/text.ts";
import { SAVES, catches, caught, held, inFront, leavesBy, type Front, type FrontOptions } from "./setup/front.ts";
import { changeOnPage, peopleOnPage, sureOnPage, type Pressed } from "./setup/onpage.ts";
import { FORM, KAI, LIN, SAM, SCENES } from "./setup/scenes.ts";

const CHROME = { skip: PROGRAM === undefined ? "there's no browser on this computer" : false };
let chrome: Chrome;
before(async () => {
  if (PROGRAM !== undefined) chrome = await startChrome(PROGRAM);
});
afterEach(closeAll);
after(async () => {
  if (PROGRAM !== undefined) await chrome.close();
});

const PEOPLE = `/people?group=${GROUP}`;
const OPTIONAL = LABELS.optional;
/** Every field on this page. */
const FIELDS = [ITS.addressTyped, ITS.codeTyped, ITS.name, ITS.personName, ITS.number, ITS.newWebhook, ITS.webhook];
const peopleIn = (scene: string): People => {
  const its = SCENES.people[scene];
  assert.ok(its?.outcome === "people", scene);
  return its;
};
const wordsOf = (scene: string): string => {
  const its = SCENES.compare[scene];
  assert.ok(its?.outcome === "compared", scene);
  return plain(its.text);
};
const mistakeIn = (scene: string): string => {
  const its = SCENES.compare[scene];
  assert.ok(its?.outcome === "mistakes" && its.fields.address !== undefined, scene);
  return its.fields.address;
};
/** The page shows exactly this, as soon as the last answer is on it. */
const shows = (front: Front, what: string, its: People, pressed?: Pressed) =>
  front.reads({ main: peopleOnPage(its, pressed) }).catch((error: Error) => assert.fail(`${what}: ${error.message}`));
const soon = () => new Promise((resolve) => setTimeout(resolve, 300));
/** The page asks once more, and has shown what came back. */
const asksOn = async (front: Front) => {
  const asked = front.count("people");
  await front.renew();
  while (front.count("people") === asked) await new Promise((resolve) => setTimeout(resolve, 20));
  await soon();
};
const isFine = ({ tab }: Front) => assert.deepEqual([...tab.problems], []);

const ALL = peopleIn("Lin, all are in, and Kai with two computers");
const TWO = peopleIn("Lin has another computer, and lines for Lin and Kai are out");
/** The same page once this computer is out. */
const without = (its: People, key: string): People => ({ ...its, people: its.people.map((each) => ({ ...each, computers: each.computers.filter((one) => one.key !== key) })) });
const computerOf = ({ people }: People, seat: number, nth: number) => {
  const { name, computers } = people[seat] ?? assert.fail();
  const { key, text, takeOut } = computers[nth] ?? assert.fail();
  assert.ok(takeOut !== null);
  const [button, yes, cancel] = [plain(takeOut.button), plain(takeOut.yes), LABELS.cancel].map((each) => `${each} ${plain(name)} ${text}`) as [string, string, string];
  return { key, text, takeOut, button, yes, cancel };
};

test("a computer goes with two presses, and before the second one stands what that does and what it doesn't", CHROME, async () => {
  let now = ALL;
  const slow = held(async (_: OfGroup & { readonly key: string }): Promise<Done> => ({ outcome: "done" }));
  const front = await inFront(chrome, PEOPLE, { answers: { people: async () => now, takeOut: slow.call } });
  const { at, key, pressNamed, questions } = front;

  // One computer of somebody who stays in the group.
  const its = computerOf(ALL, KAI, 1);
  await pressNamed(its.button);
  await shows(front, "asked", ALL, { asked: [its.key] });
  assert.equal(await at(), sureOnPage(its.takeOut), "whoever can't see the page hears all of it");
  assert.match(await at(), /^This computer of Kai's gets nothing new .*what was read on it stays there\.Careful Whoever has this computer still has the link .* If that isn't Kai any more/);
  await pressNamed(its.cancel);
  await shows(front, "not after all", ALL);
  assert.equal(await at(), its.button, "the keyboard is where it was");
  assert.deepEqual(questions("takeOut"), [], "the first press only asks");

  await key("Enter");
  await shows(front, "asked once more", ALL, { asked: [its.key] });
  await tabTo(front, plain(its.takeOut.yes));
  slow.hold();
  for (let i = 0; i < 3; i += 1) await key("Enter");
  await front.sees(LABELS.busy);
  now = without(ALL, its.key);
  slow.free();
  await shows(front, "out", now);
  assert.deepEqual(questions("takeOut"), [{ group: GROUP, key: its.key }], "this one, and once");
  assert.equal(await at(), "Kai", "the keyboard goes on with the person");

  // Two questions at once: nobody takes one for the other.
  now = ALL;
  await asksOn(front);
  const [kais, sams] = [computerOf(ALL, KAI, 0), computerOf(ALL, SAM, 0)];
  for (const { button } of [its, kais, sams]) await pressNamed(button);
  await shows(front, "three questions", ALL, { asked: [its.key, kais.key, sams.key] });
  await isUsable(front, "three questions", FIELDS);
  await pressNamed(sams.cancel);
  await shows(front, "two questions", ALL, { asked: [its.key, kais.key] });
  isFine(front);
});

test("taking somebody out says that their key stays, one's own other computer is one's own, and what has changed since is asked anew", CHROME, async () => {
  let now = TWO;
  let answer: Done | Awaited<ReturnType<typeof notYours>> = { outcome: "done" };
  const front = await inFront(chrome, PEOPLE, { answers: { people: async () => now, takeOut: async () => answer } });
  const { at, pressNamed, questions } = front;

  const own = computerOf(TWO, LIN, 1);
  await pressNamed(own.button);
  await shows(front, "one's own", TWO, { asked: [own.key] });
  assert.match(await at(), /^Your other computer gets nothing new .* If that isn't you any more, .*The line for you that nobody has used .*Yes, take your other computer out/);
  answer = await notYours();
  await pressNamed(own.yes);
  await shows(front, "refused", TWO, { asked: [own.key], refused: { [own.key]: "Only the Ringi that set the group up can do this, and that's another one. Nothing was changed." } });
  answer = { outcome: "done" };
  now = without(TWO, own.key);
  await pressNamed(own.yes);
  await shows(front, "one's own is out", now);
  assert.equal(await at(), "Lin");

  // The last one of somebody.
  const last = computerOf(TWO, KAI, 0);
  await pressNamed(last.button);
  await shows(front, "the last one", now, { asked: [last.key] });
  assert.match(await at(), /^Kai's Ringi gets nothing new .*Kai can still sign in Neuron: .*a new group, with a new address\..*Yes, take Kai out/);
  // Meanwhile another computer of theirs has come in. Whatever was read isn't so any more, and nobody can say yes to it.
  const before = questions("takeOut").length;
  now = ALL;
  await asksOn(front);
  await shows(front, "asked anew", ALL);
  assert.equal(await front.tab.run('document.activeElement.closest(".computers li")?.firstChild.textContent'), last.text, "the keyboard is still there");
  assert.equal(questions("takeOut").length, before);
  now = TWO;
  await asksOn(front);
  await pressNamed(last.button);
  now = peopleIn("Lin has taken Kai's computer out");
  await pressNamed(last.yes);
  await shows(front, "Kai is out", now);
  assert.equal(await at(), "Kai");
  assert.deepEqual(questions("takeOut"), [own.key, own.key, last.key].map((key) => ({ group: GROUP, key })));
  isFine(front);
});
const notYours = async () => {
  const its = SCENES.takeOut["It's not Kai's to do"];
  assert.ok(its?.outcome === "no");
  return its;
};

/** Each comparison: its field, and the scenes with what can come of it. */
const COMPARISONS: Record<Proof["what"], { readonly label: string; readonly typed: string; readonly wrong: readonly string[]; readonly another: string; readonly same: string }> = {
  own: { label: ITS.addressTyped, typed: "ckt1own", wrong: ["No address", "An address on mainnet"], another: "Not Kai's own address", same: "Kai's own address" },
  group: { label: ITS.addressTyped, typed: "ckt1group", wrong: ["No address", "An address on mainnet"], another: "Not the group's address", same: "The group's address" },
  code: { label: ITS.codeTyped, typed: "QPZR y9x8", wrong: ["Not a whole code"], another: "Another code", same: "The group's code" },
};
const JOINED = peopleIn("Kai, just joined");
const isDone = (its: People, ...what: readonly Proof["what"][]): People => ({
  ...its,
  proofs: its.proofs.map((proof) => (what.includes(proof.what) ? (ALL.proofs.find((each) => each.what === proof.what) ?? assert.fail()) : proof)),
});
for (const [what, { label, typed, wrong, another, same }] of Object.entries(COMPARISONS) as [Proof["what"], (typeof COMPARISONS)["own"]][]) {
  test(`${what}: what's compared is what was typed, each answer stands at its own field, and what's the same is done for good`, CHROME, async () => {
    const chosen: FrontOptions["chosen"] = {};
    let now = JOINED;
    const slow = held(async () => SCENES.compare[chosen.compare ?? ""] ?? assert.fail());
    const front = await inFront(chrome, PEOPLE, { chosen, answers: { people: async () => now, compare: slow.call } });
    const { at, fill, key, mistakes, pressNamed, questions } = front;
    const title = JOINED.proofs.find((each) => each.what === what)?.title ?? assert.fail();
    const [field, button] = [`${label} ${title}`, `${ITS.compare} ${title}`];

    for (const [i, scene] of wrong.entries()) {
      const mistake = mistakeIn(scene);
      chosen.compare = scene;
      await fill(field, `${typed} ${i}`);
      await pressNamed(button);
      await shows(front, scene, JOINED, { compared: { [what]: { mistake } } });
      assert.deepEqual([await mistakes(), await at()], [[[field, mistake]], field], scene);
      await isUsable(front, scene, FIELDS);
    }
    // While the page asks on, everything that somebody types stays, also when something else is new.
    await fill(field, typed);
    now = { ...JOINED, people: JOINED.people.map((each) => (each.seat === SAM ? { ...each, state: ["Something new"] } : each)) };
    await asksOn(front);
    await shows(front, "typed", now);
    assert.equal((await front.fields())[field], typed);

    // In the field, Enter does the same as the button. One press or five are one question.
    chosen.compare = another;
    await key("Enter");
    await shows(front, another, now, { compared: { [what]: { told: wordsOf(another) } } });
    assert.equal(await front.tab.run('document.querySelector(".different")?.textContent'), wordsOf(another), "and it looks like it");
    assert.equal((await front.fields())[field], typed, "no line break, and nothing is gone");
    await asksOn(front);
    await shows(front, "it stays", now, { compared: { [what]: { told: wordsOf(another) } } });
    await fill(field, `${typed}!`);
    await shows(front, "it was about what stood there before", now);
    slow.hold();
    await pressNamed(button, 5);
    await front.sees(LABELS.busy);
    assert.equal(slow.count(), 1);
    // An answer to what isn't there any more says nothing.
    await fill(field, `${typed}?`);
    slow.free();
    await soon();
    await shows(front, "too late", now);

    chosen.compare = same;
    slow.hold();
    await fill(field, `  ${typed}  `);
    await pressNamed(button);
    now = isDone(now, what);
    slow.free();
    await shows(front, same, now, { compared: { [what]: { told: wordsOf(same) } } });
    assert.equal(await at(), title, "the field is gone, and the keyboard is at what it was about");
    assert.equal((await front.fields())[field], undefined);
    const asked = [...wrong.map((_, i) => `${typed} ${i}`), typed, `${typed}!`, `  ${typed}  `];
    assert.deepEqual(questions("compare"), asked.map((address) => ({ group: GROUP, what, address })));
    isFine(front);
  });
}

test("the file for Neuron is saved with the name and the text that the program gave, to the letter, and then the steps stand there", CHROME, async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "ringi-saved-"));
  t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }));
  const written = settingsForNeuron([{ group: groupOf(), name: "Gärtner & 金庫" }]);
  assert.ok(written.outcome === "written");
  const [name, text] = ["multisig-config_a7f3.json", new TextDecoder().decode(written.file)];
  assert.ok(text.includes("Gärtner & 金庫"));
  let isThere = false;
  const none = SCENES.forNeuron["No such group"];
  assert.ok(none?.outcome === "no");
  const front = await inFront(chrome, PEOPLE, { answers: { people: async () => JOINED, forNeuron: async () => (isThere ? { outcome: "file", name, text, steps: IMPORT } : none) } });
  if (SAVES) await front.tab.send("Page.setDownloadBehavior", { behavior: "allow", downloadPath: folder });
  else await catches(front.tab);
  await front.press(ITS.save);
  await front.sees(`${ITS.save}${plain(none.text)}`);
  isThere = true;
  await front.press(ITS.save);
  await shows(front, "saved", JOINED, { steps: IMPORT });
  assert.equal(await front.at(), IMPORT.map(plain).join(""), "the keyboard goes on with the steps");
  if (SAVES) {
    let files: string[] = [];
    while (!files.includes(name)) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      files = await readdir(folder);
    }
    assert.deepEqual([files, await readFile(join(folder, name), "utf8")], [[name], text]);
  } else assert.deepEqual(await caught(front.tab), [name, text]);
  // The page asks on, and the steps stay for whoever is on their way through Neuron.
  await asksOn(front);
  await shows(front, "still there", JOINED, { steps: IMPORT });
  isFine(front);
});

// Other names, one more person, and another chat.

const nameOf = (nth: number): string => `${ITS.personName} ${ITS.person} ${nth}`;
const numberOf = (nth: number): string => `${ITS.number} ${OPTIONAL} ${ITS.person} ${nth}`;
const WEBHOOK = `${ITS.newWebhook} ${OPTIONAL}`;
const read = readGroupForm(FORM);
assert.ok("content" in read);
const { content } = read;
/** What Ringi really finds in a form. */
const change = async ({ form }: { readonly form: ChangeForm }): Promise<Done | ChangeMistakes> => {
  const its = readChangeForm(form, content);
  return "content" in its ? { outcome: "done" } : its;
};
const BEFORE: ChangeForm = ALL.change ?? assert.fail();
/** Opens the form, or closes it. */
const opens = async ({ tab }: Front, isOpen = true) => {
  await tab.run('document.querySelector("summary").click()');
  await tab.until(`(document.querySelector("details .row")?.checkVisibility() ?? false) === ${isOpen}`);
};
const fieldsOf = ({ name, people }: ChangeForm): Record<string, string> =>
  Object.fromEntries([[ITS.name, name], ...people.flatMap(({ name: its, chat }, i) => [[nameOf(i + 1), its], [numberOf(i + 1), chat]])]);

test("a change is exactly what's in the form, and all that isn't touched stays", CHROME, async () => {
  let now = ALL;
  const slow = held(change);
  const front = await inFront(chrome, PEOPLE, { answers: { people: async () => now, change: slow.call } });
  const { at, fill, press, questions } = front;
  await opens(front);
  await shows(front, "open", ALL, { change: changeOnPage(BEFORE, true) });
  assert.deepEqual(await front.fields(), { ...fieldsOf(BEFORE), [WEBHOOK]: "", [ITS.noChat]: false });
  await isUsable(front, "the form for changes", FIELDS);

  await fill(ITS.name, "Garden club");
  await fill(nameOf(1), "Kai Lee");
  await fill(numberOf(1), "");
  await press(ITS.moreAsk);
  assert.equal(await at(), nameOf(5));
  await press(ITS.moreAsk);
  await fill(nameOf(5), "Ada");
  await fill(nameOf(6), "Tom");
  // Somebody who isn't in the group yet can go again, and the next one takes their place.
  await front.pressNamed(`${ITS.less} Person 5`);
  const left = await front.fields();
  assert.deepEqual([await at(), left[nameOf(5)], left[nameOf(6)]], [nameOf(5), "Tom", undefined]);
  await shows(front, "one more", ALL, { change: changeOnPage(BEFORE, true, 1) });
  await isUsable(front, "one more", FIELDS);
  const wanted: ChangeForm = { name: "Garden club", people: [{ name: "Kai Lee", chat: "" }, ...BEFORE.people.slice(1), { name: "Tom", chat: "" }], chat: null };
  slow.hold();
  await front.pressNamed(ITS.keep, 5);
  await front.sees(LABELS.busy);
  now = { ...ALL, name: [{ theirs: "Garden club" }], change: wanted };
  slow.free();
  await shows(front, "saved", now, { change: ITS.saved });
  assert.deepEqual(questions("change"), [{ group: GROUP, form: wanted }]);
  assert.equal(await at(), ITS.change, "the keyboard is on what opens it again");
  // It shows how the group is now.
  await opens(front);
  await shows(front, "open once more", now, { change: changeOnPage(wanted, true) });
  assert.equal((await front.fields())[nameOf(5)], "Tom");
  isFine(front);
});

test("another webhook, none any more, or the one that's there: the form says which, and without a chat there's none to take away", CHROME, async () => {
  const chat = "https://discord.com/api/webhooks/222222222222222222/wxyz9876";
  let now = ALL;
  const front = await inFront(chrome, PEOPLE, { answers: { people: async () => now, change } });
  const { fields, fill, pick, press, questions, sees } = front;
  await opens(front);
  await fill(WEBHOOK, chat);
  // None, and another one: it can't be both, and what's on the screen counts.
  await pick(ITS.noChat);
  assert.equal((await fields())[WEBHOOK], undefined);
  await press(ITS.keep);
  await sees(ITS.saved);
  await opens(front);
  assert.deepEqual([(await fields())[WEBHOOK], (await fields())[ITS.noChat]], ["", false], "nothing of the webhook is left");
  await fill(WEBHOOK, chat);
  await pick(ITS.noChat);
  await pick(ITS.noChat);
  await press(ITS.keep);
  await sees(ITS.saved);
  await opens(front);
  await press(ITS.keep);
  await sees(ITS.saved);
  assert.deepEqual(questions("change").map(({ form }) => form), ["", chat, null].map((each) => ({ ...BEFORE, chat: each })));

  now = peopleIn("Lin and Kai have two computers each, in a group without a chat");
  await asksOn(front);
  await opens(front);
  await shows(front, "without a chat", now, { change: changeOnPage(now.change ?? assert.fail(), false) });
  assert.equal((await fields())[ITS.noChat], undefined);
  await fill(`${ITS.webhook} ${OPTIONAL}`, chat);
  await press(ITS.keep);
  await sees(ITS.saved);
  assert.equal(questions("change").at(-1)?.form.chat, chat);
  isFine(front);
});

test("whatever is wrong with a change stands at its own field, the first one gets the keyboard, and nothing typed gets lost", CHROME, async () => {
  let now = ALL;
  let answer: ChangeMistakes | null = null;
  const slow = held(async (question: OfGroup & { readonly form: ChangeForm }) => answer ?? change(question));
  const front = await inFront(chrome, PEOPLE, { answers: { people: async () => now, change: slow.call } });
  const { at, fields, fill, mistakes, press, sees } = front;
  await opens(front);
  const people = BEFORE.people.map((_, i) => ({ name: `wrong name ${i + 1}`, chat: `wrong number ${i + 1}` }));
  answer = { outcome: "mistakes", fields: { name: "wrong name", people: "wrong people", chat: "wrong chat" }, people };
  await press(ITS.keep);
  await sees("wrong name");
  const all = people.flatMap(({ name, chat }, i) => [[nameOf(i + 1), name], [numberOf(i + 1), chat]]);
  assert.deepEqual(await mistakes(), [[ITS.name, "wrong name"], ...all, [ITS.moreAsk, "wrong people"], [WEBHOOK, "wrong chat"]]);
  assert.equal(await at(), ITS.name);
  await isUsable(front, "every mistake", FIELDS);
  await fill(numberOf(2), "1");
  assert.equal((await mistakes()).some(([field]) => field === numberOf(2)), false, "it was about what stood there before");
  await fill(numberOf(2), "");
  for (const [its, left, wanted] of [
    [{ fields: {}, people: [{}, {}, { chat: "wrong number 3" }] }, 1, numberOf(3)],
    [{ fields: { people: "wrong people", chat: "wrong chat" }, people: [] }, 2, ITS.moreAsk],
    [{ fields: { chat: "wrong chat" }, people: [] }, 1, WEBHOOK],
  ] as const) {
    answer = { outcome: "mistakes", ...its };
    await press(ITS.keep);
    await front.tab.until(`document.querySelectorAll(".mistake:not(:empty)").length === ${left}`);
    assert.equal(await at(), wanted);
  }

  // What Ringi really says, on the way to a form that it takes. In the fields, Enter does the same as the button.
  answer = null;
  await fill(ITS.name, " ");
  await fill(nameOf(2), "kai");
  await fill(numberOf(3), "Sam");
  await fill(WEBHOOK, "https://chat.example/hook");
  const typed = await fields();
  await front.key("Enter");
  await sees("Give the group a name.");
  assert.deepEqual((await mistakes()).map(([field]) => field), [ITS.name, nameOf(1), nameOf(2), numberOf(3), WEBHOOK]);
  // The page asks on, and meanwhile the group has changed.
  now = { ...ALL, change: { ...BEFORE, name: "Garden club" }, people: ALL.people.slice(0, 3) };
  await asksOn(front);
  assert.deepEqual(await fields(), typed);
  assert.equal(await at(), ITS.name);

  // Whoever types on while the answer is on its way loses nothing of it.
  for (const [field, text] of [[ITS.name, "Treasury"], [nameOf(2), "Lin"], [numberOf(3), ""], [WEBHOOK, ""]] as const) await fill(field, text);
  slow.hold();
  await front.key("Enter");
  await sees(LABELS.busy);
  await fill(nameOf(3), "Sam B.");
  slow.free();
  await soon();
  assert.equal((await fields())[nameOf(3)], "Sam B.");
  assert.doesNotMatch(await front.text(), /Saved\./);
  await press(ITS.keep);
  await sees(ITS.saved);
  assert.equal(front.questions("change").at(-1)?.form.people[2].name, "Sam B.");
  isFine(front);
});

test("a payment's page leads to what isn't compared yet, and from there back to the same payment", CHROME, async () => {
  const scene = SCREENS["Lin, and nothing is compared yet"];
  assert.ok(scene?.open != null);
  let its = JOINED;
  const view = async ({ open }: { readonly open: string | null }): Promise<View> => {
    const now = viewFor({ ...scene, open });
    return its.proofs.every((each) => each.isDone) && now.opened !== null ? { ...now, opened: { ...now.opened, unproven: null } } : now;
  };
  const compare = async ({ what }: { readonly what: Proof["what"] }) => {
    its = isDone(its, what);
    return SCENES.compare[COMPARISONS[what].same] ?? assert.fail();
  };
  const front = await inFront(chrome, `/group?group=${GROUP}`, { calls: { view }, answers: { people: async () => its, compare } });
  const { at, sees, tab, text } = front;
  await tab.until(`document.getElementById("open-${scene.open}") !== null`);
  await tab.run(`document.getElementById("open-${scene.open}").click()`);
  await sees("You haven't compared");
  const title = await at();
  const titles = JOINED.proofs.map((each) => each.title);
  for (const [i, { what }] of JOINED.proofs.entries()) {
    // It leads to the first thing that's still missing.
    await leavesBy(tab, `[...document.querySelectorAll("main a")].find((each) => each.textContent === ${JSON.stringify(ITS.compareThem)}).click()`);
    await tab.until('location.pathname === "/people" && document.querySelector("main h1") !== null');
    assert.equal(await at(), titles[i]);
    const { top, bottom, high } = await tab.run('(({ top, bottom }) => ({ top, bottom, high: innerHeight }))(document.activeElement.getBoundingClientRect())');
    assert.ok(top > -1 && bottom <= high, `and it's on the screen: ${top}, ${bottom} of ${high}`);
    const { label, typed, same } = COMPARISONS[what];
    await front.fill(`${label} ${titles[i]}`, typed);
    await front.pressNamed(`${ITS.compare} ${titles[i]}`);
    await sees(wordsOf(same));
    await leavesBy(tab, "history.back()");
    await tab.until('location.pathname === "/group" && document.querySelector("main h1") !== null');
    await tab.until(`document.querySelector("h1").textContent === ${JSON.stringify(title)}`);
    if (i < titles.length - 1) await sees("You haven't compared");
  }
  await tab.until('document.querySelector("#band").hidden');
  assert.doesNotMatch(await text(), /haven't compared|Compare them now/, "once all is compared, nothing of it is left");
  isFine(front);
});
