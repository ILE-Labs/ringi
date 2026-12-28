// The pages for the groups on this computer, in a real browser: each of Ringi's answers is on the screen, all of it and
// nothing else, for whoever has a small screen or can't see it as well. These tests need Chrome, Chromium or Edge on this
// computer, and are left out where there's none.

import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";

import type { GroupMistakes, People, SetupCalls } from "../src/program/setup-calls.ts";
import { plain } from "../src/words/group/text.ts";
import { LABELS } from "../src/words/labels.ts";
import { SETUP_LABELS as ITS } from "../src/words/setup/labels.ts";
import { GROUP, closeAll } from "./program/browser.ts";
import { PROGRAM, startChrome, type Chrome } from "./program/chrome.ts";
import { EVIL, LOOSE, TAGS, TURNED, poisoned } from "./screens/evil.ts";
import { sayText } from "./screens/onpage.ts";
import { isUsable } from "./screens/player.ts";
import { inFront, type Front, type FrontOptions } from "./setup/front.ts";
import { groupsOnPage, pasteOnPage, peopleOnPage, planOnPage, startOnPage, topOnPage } from "./setup/onpage.ts";
import { FORM, KAI, RUI, SCENES } from "./setup/scenes.ts";

const CHROME = { skip: PROGRAM === undefined ? "there's no browser on this computer" : false };
let chrome: Chrome;
before(async () => {
  if (PROGRAM !== undefined) chrome = await startChrome(PROGRAM);
});
afterEach(closeAll);
after(async () => {
  if (PROGRAM !== undefined) await chrome.close();
});

/** Every field that these pages can have. None is for a key, secret words or a password. */
const FIELDS = [ITS.line, ITS.name, ITS.personName, ITS.personAddress, ITS.threshold, ITS.webhook, ITS.numbers, ITS.relays, ITS.addressTyped, ITS.codeTyped, ITS.newWebhook, ITS.number];
const PEOPLE = `/people?group=${GROUP}`;
const FILE = new TextEncoder().encode("{}");
/** All scenes of a call, one after the other: which one it is, and what Ringi answers. */
const scenesOf = <Name extends keyof SetupCalls>(call: Name) => Object.entries(SCENES[call]) as [string, Awaited<ReturnType<SetupCalls[Name]>>][];
const shows = async (front: Front, scene: string, wanted: Readonly<Record<string, string>>) => {
  await front.reads(wanted).catch((error: Error) => assert.fail(`${scene}: ${error.message}`));
  await isUsable(front, scene, FIELDS);
};
/** The links on the page, and where they lead. */
const LINKS = '[...document.querySelectorAll("main a")].map((each) => [each.textContent, each.getAttribute("href")])';

test("the first page shows each group, how one stands in it and the two ways to one more, and nothing else", CHROME, async () => {
  const chosen: FrontOptions["chosen"] = {};
  const front = await inFront(chrome, "/", { chosen });
  for (const [scene, its] of scenesOf("groups")) {
    chosen.groups = scene;
    if (its.outcome === "no") {
      // There was an answer before: that stays, and nothing in it can be pressed.
      const before = await front.text();
      await front.renew();
      await shows(front, scene, { "#band": `Not up to date. ${plain(its.text)}`, main: before });
      assert.equal(await front.button(ITS.add), "off");
      const fresh = await inFront(chrome, "/", { chosen });
      await shows(fresh, scene, { "#band": plain(its.text), main: "" });
      continue;
    }
    await front.renew();
    await shows(front, scene, { header: "Ringi", "#band": "", main: groupsOnPage(its) });
    // Whoever isn't in a group yet, or is in none that can be opened, finds out why on the page about its people.
    const links = its.groups.map(({ group, name, isIn }) => [plain(name), `/${isIn ? "group" : "people"}?group=${group}`]);
    assert.deepEqual(await front.tab.run(LINKS), links, scene);
    assert.equal(await front.tab.run("document.title"), `${its.groups.length === 0 ? ITS.none : ITS.groups}: Ringi`);
  }
  assert.deepEqual([...front.tab.problems], []);
});

test("a group's page shows who's in it, or how far it is with joining it, and nothing else", CHROME, async () => {
  const chosen: FrontOptions["chosen"] = {};
  let front = await inFront(chrome, PEOPLE, { chosen });
  let was = "people";
  for (const [scene, its] of scenesOf("people")) {
    chosen.people = scene;
    // Nobody who's in a group waits for it once more.
    if (its.outcome !== was) front = await inFront(chrome, PEOPLE, { chosen });
    was = its.outcome;
    if (its.outcome === "no") {
      await shows(front, scene, { header: "Ringi", "#band": plain(its.text), main: "" });
      continue;
    }
    await front.renew();
    await shows(front, scene, { header: topOnPage(its), "#band": "", main: peopleOnPage(its) });
    const links = [[ITS.groups, "/"], ...(its.outcome === "people" ? [[LABELS.payments, `/group?group=${GROUP}`]] : [])];
    assert.deepEqual(await front.tab.run(LINKS), links, scene);
    assert.equal(await front.tab.run("document.title"), its.outcome === "people" ? "Who's in the group, Treasury: Ringi" : "You're joining a group: Ringi");
    // Only the seals of those whose Ringi is in are filled in.
    const seals = its.outcome === "people" ? its.people.map(({ letter, computers }) => [letter, computers.length > 0]) : [];
    assert.deepEqual(await front.tab.run('[...document.querySelectorAll("main .seal")].map((each) => [each.textContent, each.closest(".signed") !== null])'), seals, scene);
    assert.deepEqual([...front.tab.problems], []);
  }
});

test("the page about a group's people asks for the one in its address, and two of them are none", CHROME, async () => {
  const other = "b".repeat(64);
  for (const [search, group] of [[`?group=${GROUP}`, GROUP], [`?group=${GROUP}&group=${other}`, `${GROUP},${other}`], ["", ""], ["?group=%3Cb%3E%26group%3Dx", "<b>&group=x"]] as const) {
    const { asked, tab } = await inFront(chrome, `/people${search}`, {});
    assert.deepEqual(asked.find(([call]) => call === "people")?.[1], { group });
    assert.deepEqual([...tab.problems], []);
  }
});

test("a line stands beside the person it's for, with all that one has to know, and so does the reason why there's none", CHROME, async () => {
  const before = SCENES.people["Lin, just set up"];
  assert.ok(before?.outcome === "people");
  for (const [scene, its] of scenesOf("invite")) {
    const front = await inFront(chrome, PEOPLE, { chosen: { people: "Lin, just set up", invite: scene } });
    const [seat, name] = scene === "For Rui" ? [RUI, "Rui"] : [KAI, "Kai"];
    await front.press(`Make a line for ${name}`);
    await shows(front, scene, { main: peopleOnPage(before, its.outcome === "line" ? { seat, line: its } : { seat, told: plain(its.text) }) });
    if (its.outcome === "line") assert.equal(await front.at(), `${its.says.map(sayText).join("")}${its.line}${ITS.copyLine}`, "the keyboard is on the line");
    assert.deepEqual(front.asked.filter(([call]) => call === "invite"), [["invite", { group: GROUP, seat }]], scene);
    assert.deepEqual([...front.tab.problems], []);
  }
});

test("each line that somebody pastes is taken, or its field says what's wrong with it", CHROME, async () => {
  for (const [scene, its] of scenesOf("join")) {
    const front = await inFront(chrome, "/", { chosen: { join: scene, people: "Kai is waiting" } });
    await front.press(ITS.paste);
    await shows(front, scene, { main: pasteOnPage() });
    assert.equal(await front.at(), ITS.paste);
    await front.fill(ITS.line, " ringi1qqqq ");
    await front.press(ITS.join);
    if (its.outcome === "here") {
      await front.tab.until(`location.pathname + location.search === "/people?group=${its.group}"`);
      await front.sees("It has to be open once.");
    } else {
      const mistake = its.outcome === "mistakes" ? (its.fields.line ?? "") : "";
      await shows(front, scene, { main: pasteOnPage(mistake, its.outcome === "no" ? plain(its.text) : "") });
      assert.deepEqual(await front.mistakes(), mistake === "" ? [] : [[ITS.line, mistake]], scene);
      if (mistake !== "") assert.equal(await front.at(), ITS.line, scene);
      assert.deepEqual(await front.fields(), { [ITS.line]: " ringi1qqqq " }, "what was pasted stays there");
      // It was about what stood there before.
      await front.fill(ITS.line, "ringi1pppp");
      await shows(front, scene, { main: pasteOnPage() });
    }
    assert.deepEqual(front.asked.filter(([call]) => call === "join"), [["join", { line: " ringi1qqqq " }]], scene);
    assert.deepEqual([...front.tab.problems], []);
  }
});

test("Neuron's file shows each group in it with its whole address, or why Ringi can't have it", CHROME, async () => {
  const chosen: FrontOptions["chosen"] = {};
  const front = await inFront(chrome, "/", { chosen });
  await front.press(ITS.add);
  await shows(front, "before", { main: startOnPage([]) });
  assert.equal(await front.at(), ITS.add);
  for (const [scene, its] of scenesOf("settings")) {
    chosen.settings = scene;
    await front.choose(FILE);
    // Nothing of the file before is left.
    await shows(front, scene, { main: its.outcome === "no" ? startOnPage([], plain(its.text)) : startOnPage(its.groups) });
  }
  const before = front.count("settings");
  await front.choose(new Uint8Array(5 * 1024 * 1024 + 1));
  await shows(front, "too large", { main: startOnPage([], LABELS.loadLarge) });
  assert.equal(front.count("settings"), before, "it doesn't even reach Ringi");
  assert.deepEqual([...front.tab.problems], []);
});

/** Goes on until this is the heading. */
const goesTo = async (front: Front, heading: string) => {
  await front.press(LABELS.goOn);
  await front.tab.until(`document.querySelector("h1").textContent === ${JSON.stringify(heading)}`);
};

test("before a group is made, all of it is on the screen, and so is the reason if it can't be made", CHROME, async () => {
  const plans = scenesOf("plan").flatMap(([scene, its]) => (its.outcome === "plan" ? [[scene, its] as const] : []));
  assert.ok(plans.length > 1);
  for (const [scene, its] of plans) {
    const chosen: FrontOptions["chosen"] = { plan: scene };
    const front = await inFront(chrome, "/", { chosen });
    await front.press(ITS.add);
    await front.press(ITS.typeIn);
    for (const heading of [ITS.askers, ITS.chat, LABELS.look]) await goesTo(front, heading);
    await shows(front, scene, { main: planOnPage(its) });
    assert.equal(await front.at(), LABELS.look);
    for (const [why, no] of scenesOf("setUp")) {
      if (no.outcome !== "no") continue;
      chosen.setUp = why;
      await front.press(ITS.setUp);
      await shows(front, why, { main: planOnPage(its, plain(no.text)) });
    }
    chosen.setUp = "Set up";
    await front.press(ITS.setUp);
    await front.tab.until('location.pathname === "/people"');
    assert.deepEqual(front.asked.filter(([call]) => call === "setUp").at(-1), ["setUp", { draft: its.draft }]);
    assert.deepEqual([...front.tab.problems], []);
  }
});

test("whatever is wrong stands at its own field, on the step that has this field, and the first one gets the keyboard", CHROME, async () => {
  let answer: GroupMistakes | null = null;
  const front = await inFront(chrome, "/", { answers: { plan: async (form) => answer ?? SCENES.plan["Lin sets up the group"] ?? assert.fail(form.name) } });
  const { tab, press, fill, mistakes, at } = front;
  await press(ITS.add);
  await press(ITS.typeIn);
  await front.fillGroup(FORM);
  await goesTo(front, ITS.askers);
  await press(ITS.more);
  await fill("Name Person 4", "Rui");
  await goesTo(front, ITS.chat);
  await tab.run("history.go(-2)");
  await front.sees(ITS.threshold);
  // Every field that a form for this group has, each with a mistake of its own.
  const all: GroupMistakes = {
    outcome: "mistakes",
    fields: { name: "wrong name", people: "wrong people", threshold: "wrong threshold", me: "wrong me", chat: "wrong chat", relays: "wrong relays" },
    people: FORM.people.map((_, i) => ({ name: `wrong name ${i + 1}`, address: `wrong address ${i + 1}`, chat: `wrong number ${i + 1}` })),
  };
  answer = all;
  await press(LABELS.goOn);
  await front.sees("wrong name");
  const signers = [1, 2, 3].flatMap((i) => [[`${ITS.personName} Person ${i}`, `wrong name ${i}`], [`${ITS.personAddress} Person ${i}`, `wrong address ${i}`]]);
  assert.deepEqual(await mistakes(), [[ITS.name, "wrong name"], ...signers, [ITS.more, "wrong people"], ["Kai", "wrong me"], [ITS.threshold, "wrong threshold"]]);
  assert.equal(await at(), ITS.name);
  await isUsable(front, "the first step with every mistake", FIELDS);
  // What's wrong further on isn't said yet, and what's wrong here is gone as soon as somebody writes something else.
  assert.doesNotMatch(await front.text(), /wrong chat|wrong relays|wrong number|wrong name 4/);
  await fill(ITS.name, "Garden club");
  await front.pick("Sam");
  assert.deepEqual((await mistakes()).filter(([field]) => field === ITS.name || field === "Kai"), []);

  // With nothing wrong here it goes on, and the next step doesn't begin with mistakes that nobody could have mended yet.
  answer = { ...all, fields: { chat: "wrong chat" }, people: [{}, {}, {}, { name: "wrong name 4" }] };
  await goesTo(front, ITS.askers);
  assert.deepEqual(await mistakes(), []);
  answer = { ...all, fields: { people: "wrong people" }, people: [{}, {}, {}, { name: "wrong name 4" }] };
  await press(LABELS.goOn);
  await front.sees("wrong name 4");
  assert.deepEqual(await mistakes(), [["Name Person 4", "wrong name 4"], [ITS.more, "wrong people"]]);
  assert.equal(await at(), "Name Person 4");
  await isUsable(front, "the second step with every mistake", FIELDS);

  answer = null;
  await goesTo(front, ITS.chat);
  // What's folded away opens for the mistake in it.
  answer = { ...all, fields: { relays: "wrong relays" }, people: [] };
  assert.equal(await tab.run('document.querySelector("details").open'), false);
  await press(LABELS.goOn);
  await front.sees("wrong relays");
  assert.equal(await at(), ITS.relays);
  answer = { ...all, fields: { chat: "wrong chat", relays: "wrong relays" }, people: all.people.map(({ chat = "" }) => ({ chat })) };
  await press(LABELS.goOn);
  await front.sees("wrong chat");
  assert.deepEqual(await mistakes(), [[`${ITS.webhook} (optional)`, "wrong chat"], ...FORM.people.map(({ name }, i) => [`${ITS.numbers} ${name}`, `wrong number ${i + 1}`]), [ITS.relays, "wrong relays"]]);
  assert.equal(await at(), `${ITS.webhook} (optional)`);
  await isUsable(front, "the third step with every mistake", FIELDS);

  // Something on a step before was right a moment ago, and isn't any more: the page goes back there and says it.
  answer = { ...all, fields: { name: "wrong name" }, people: [] };
  await press(LABELS.goOn);
  await front.sees("wrong name");
  assert.equal(await at(), ITS.name);
  assert.deepEqual(await mistakes(), [[ITS.name, "wrong name"]]);
  assert.deepEqual([...tab.problems], []);
});

test("whatever somebody writes is text, stays in its place and turns nothing around", CHROME, async () => {
  let evil = "";
  const its = <Name extends keyof SetupCalls>(call: Name, scene: string): SetupCalls[Name] => (async () => poisoned(SCENES[call][scene], evil)) as unknown as SetupCalls[Name];
  const answers: Partial<SetupCalls> = {
    groups: its("groups", "In one group, taken out of another, joining two"),
    people: async () => {
      const its = poisoned(SCENES.people["Lin has another computer, and lines for Lin and Kai are out"], evil) as People;
      const people = (its.change?.people ?? []).map((each) => ({ ...each, name: evil }));
      return { ...its, change: { name: evil, people, chat: null } };
    },
    invite: its("invite", "For Kai"),
    compare: its("compare", "Another code"),
    settings: its("settings", "Two groups in one file"),
    plan: its("plan", "Lin has one with this address"),
  };
  const isText = async (front: Front, kind: string, shell: string) => {
    // Right after a press the page can still show for a moment what stood there before.
    await front.tab.until(`JSON.stringify([...new Set([...document.querySelectorAll("bdi")].filter((each) => each.checkVisibility()).map((each) => each.textContent))]) === ${JSON.stringify(JSON.stringify([evil]))}`);
    assert.equal(await front.tab.run(TAGS), shell, kind);
    assert.deepEqual(await front.tab.run(TURNED), [], kind);
    assert.deepEqual(await front.tab.run(LOOSE(evil)), [], kind);
    for (const width of [320, 1000]) assert.deepEqual(await front.outside(width), [], `${kind}, ${width}`);
  };
  for (const [kind, each] of Object.entries(EVIL)) {
    evil = "";
    const [list, one] = [await inFront(chrome, "/", { answers }), await inFront(chrome, PEOPLE, { answers })];
    const [shell, other] = [await list.tab.run(TAGS), await one.tab.run(TAGS)];
    evil = each;
    const wanted = (await answers.groups?.({})) ?? assert.fail();
    assert.ok(wanted.outcome === "groups");
    await list.renew();
    await list.reads({ main: groupsOnPage(wanted) }).catch((error: Error) => assert.fail(`${kind}: ${error.message}`));
    await isText(list, kind, shell);
    await one.renew();
    await isText(one, kind, other);
    await one.tab.run('document.querySelector(".person > .buttons button").click()');
    await one.tab.until('document.querySelector(".line") !== null');
    await one.tab.run('for (const each of document.querySelectorAll(".computers div > .buttons:first-child button")) each.click()');
    await one.fill(`${ITS.codeTyped} ${ITS.code}`, "qpzr");
    await one.pressNamed(`${ITS.compare} ${ITS.code}`);
    await one.tab.until('document.querySelector(".different") !== null');
    await one.tab.run('document.querySelector("summary").click()');
    await one.tab.until('document.querySelector("details .row") !== null');
    assert.equal(await one.tab.run('[...document.querySelectorAll(".sure")].filter((each) => each.checkVisibility()).length'), 4, "each question is open");
    await isText(one, kind, other);
    // A field of one line has no line break in it.
    assert.deepEqual([...new Set(Object.entries(await one.fields()).flatMap(([name, text]) => (name.startsWith("Name") ? [text] : [])))], [each.replace(/[\r\n]/g, "")], kind);

    await list.press(ITS.add);
    const file = await list.tab.run(TAGS);
    await list.choose(FILE);
    await list.tab.until('document.querySelectorAll("main h3").length === 2');
    await isText(list, kind, file);
    await list.press(ITS.typeIn);
    for (const heading of [ITS.askers, ITS.chat, LABELS.look]) await goesTo(list, heading);
    await isText(list, kind, file);
    for (const { tab } of [list, one]) assert.deepEqual([...tab.problems], []);
  }
});
