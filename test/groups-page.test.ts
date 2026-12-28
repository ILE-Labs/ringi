// The pages for several groups in a real browser. Which group a page is about stands in its address, so two of them can
// be open side by side. These tests need Chrome, Chromium or Edge on this computer, and are left out where there's none.

import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";

import type { Calls } from "../src/program/calls.ts";
import type { GroupCard } from "../src/program/setup-calls.ts";
import { NO_SETUP, closeAll, start } from "./program/browser.ts";
import { PROGRAM, startChrome, type Chrome, type Tab } from "./program/chrome.ts";
import { VISIBLE } from "./screens/player.ts";
import { SCENES as SCREENS } from "./screens/scenes.ts";
import { quickCheck } from "./screens/stage.ts";
import { viewFor } from "./screens/text.ts";
import { SCENES } from "./setup/scenes.ts";

const CHROME = { skip: PROGRAM === undefined ? "there's no browser on this computer" : false };
let chrome: Chrome;
before(async () => {
  if (PROGRAM !== undefined) chrome = await startChrome(PROGRAM);
});
afterEach(closeAll);
after(async () => {
  if (PROGRAM !== undefined) await chrome.close();
});

const sees = (tab: Tab, text: string) => tab.until(`(${VISIBLE})(document.body).includes(${JSON.stringify(text)})`);

test("the list leads to each group's page, two of them stay apart side by side, and an address without a group says so", CHROME, async () => {
  const [one, other, joining] = ["1a", "2b", "3c"].map((each) => each.repeat(32)) as [string, string, string];
  const cards: GroupCard[] = [
    { group: one, name: [{ theirs: "Treasury" }], me: ["You are ", { theirs: "Kai" }], isIn: true, says: [] },
    { group: other, name: [{ theirs: "Garden club" }], me: ["You are ", { theirs: "Lin" }], isIn: true, says: [] },
    { group: joining, name: ["A group that ", { theirs: "Ada" }, " has set up"], me: ["Waiting for ", { theirs: "Ada" }, "'s Ringi"], isIn: false, says: [{ tone: "careful", text: ["Something to know."] }] },
  ];
  const [scene] = Object.values(SCREENS);
  assert.ok(scene !== undefined);
  const view = viewFor(scene);
  const asked: string[] = [];
  const callsOf = (group: string, name: string) => ({ view: async () => (asked.push(group), { ...view, group: [{ theirs: name }] }) }) as unknown as Calls;
  const calls = new Map([[one, callsOf(one, "Treasury")], [other, callsOf(other, "Garden club")]]);
  const setup = new Proxy(NO_SETUP, {
    get: (none, name) =>
      name === "groups" ? async () => ({ outcome: "groups", groups: cards, form: { name: "", people: [], threshold: "", first: 0, lock: "multisig-v2", me: null, chat: "", relays: "" } })
      : name === "people" ? async () => SCENES.people["Kai is waiting"]
      : Reflect.get(none, name),
  });
  const ringi = await start({ check: quickCheck, desks: { setup, of: (group) => calls.get(group) ?? null }, open: () => {}, port: 0 });
  assert.ok(ringi.isNew);

  const press = (tab: Tab, name: string) => tab.run(`[...document.querySelectorAll("main a")].find((each) => each.textContent === ${JSON.stringify(name)}).click()`);
  const [first, second, third] = [await chrome.open(ringi.launchLink()), await chrome.open(ringi.launchLink()), await chrome.open(ringi.launchLink())];
  for (const tab of [first, second, third]) for (const text of ["Your groups", "You are Kai", "You are Lin", "Something to know."]) await sees(tab, text);
  await press(first, "Treasury");
  await press(second, "Garden club");
  await press(third, "A group that Ada has set up");
  await first.until('document.title.includes("Treasury")');
  await second.until('document.title.includes("Garden club")');
  await sees(third, "It has to be open once.");
  // The page asks every three seconds. By then the other one was opened last, and nothing has changed.
  const before = asked.length;
  await first.until(`performance.now() > 7000`);
  await second.until(`performance.now() > 7000`);
  assert.ok(asked.length > before && asked.includes(one) && asked.includes(other));
  assert.match(await first.run("document.title"), /Treasury/);
  assert.match(await second.run("document.title"), /Garden club/);

  for (const wrong of ["/group", `/group?group=${joining}`, `/group?group=${one}&group=${other}`]) {
    await first.run(`location.assign(${JSON.stringify(wrong)})`);
    await first.until(`location.pathname + location.search === ${JSON.stringify(wrong)}`);
    await sees(first, "This group isn't on this computer.");
  }
  for (const tab of [first, second, third]) assert.deepEqual([...tab.problems], []);
});
