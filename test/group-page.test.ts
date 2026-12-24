// The group's page in a real browser: that it shows all that the program says and nothing else, that nobody signs or
// sends what they haven't seen, and that it never looks up to date when it isn't. These tests need Chrome, Chromium or
// Edge on this computer, and are left out where there's none.

import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";

import type { Calls, View } from "../src/program/calls.ts";
import { LABELS } from "../src/words/labels.ts";
import { plain, theirs } from "../src/words/group/text.ts";
import { closeAll } from "./program/browser.ts";
import { PROGRAM, startChrome, type Chrome } from "./program/chrome.ts";
import { homeOnPage, openedOnPage } from "./screens/onpage.ts";
import { VISIBLE, against } from "./screens/player.ts";
import { SCENES, type SceneOf } from "./screens/scenes.ts";
import { viewFor } from "./screens/text.ts";

const CHROME = { skip: PROGRAM === undefined ? "there's no browser on this computer" : false, timeout: 170_000 };
let chrome: Chrome;
before(async () => {
  if (PROGRAM !== undefined) chrome = await startChrome(PROGRAM);
});
afterEach(closeAll);
after(async () => {
  if (PROGRAM !== undefined) await chrome.close();
});

/** What the program would send, as it comes out of the wire. */
const sent = <T>(value: T): T => JSON.parse(JSON.stringify(value));

/** The fields that anybody can ever fill in. None is for a key, secret words or a password. */
const FIELDS = [LABELS.purpose, LABELS.recipient, LABELS.link, LABELS.payee, LABELS.amount, LABELS.due, LABELS.note, LABELS.compare, LABELS.why, LABELS.whyBack];

test("each state shows everything that the program says, in its order, and nothing else", CHROME, async (t) => {
  let scene = Object.values(SCENES)[0] as SceneOf;
  const view = (open: string | null): View => sent(viewFor({ ...scene, open }));
  const calls: Partial<Calls> = { view: async ({ open }) => view(open) };
  const { tab, text, open, sees, outside, named } = await against(chrome, calls);
  let count = 0;
  for (const [name, each] of Object.entries(SCENES)) {
    scene = each;
    const wanted = view(scene.open);
    if (scene.open === null) {
      await tab.run('history.pushState(null, ""); dispatchEvent(new PopStateEvent("popstate", { state: null }));');
      await tab.until(`(${VISIBLE})(document.querySelector("main")) === ${JSON.stringify(homeOnPage(wanted))}`).catch(async () => assert.equal(await text(), homeOnPage(wanted), name));
    } else {
      assert.ok(wanted.opened !== null, name);
      await open(scene.open);
      assert.equal(await text(), openedOnPage(wanted.opened), name);
    }
    const { fresh, group, rule, me } = wanted;
    assert.equal(await text("header"), `Ringi${plain(group)} ${plain(rule)}${plain(me)}${fresh.isNow ? fresh.text : ""}`, name);
    assert.equal(await text("#band"), fresh.isNow ? "" : fresh.text, name);

    // Nothing sticks out of the smallest screen, and a screen reader has a name for everything, and no name twice.
    assert.deepEqual(await outside(320), [], name);
    const all = await named();
    assert.deepEqual(all.filter((its) => its.name.trim() === ""), [], name);
    const pressed = all.filter(({ role }) => role === "button" || role === "link").map((its) => its.name);
    assert.deepEqual(pressed.filter((its, i) => pressed.indexOf(its) !== i), [], name);
    for (const { role, name: label } of all) {
      if (role === "textbox" || role === "Date") assert.ok(FIELDS.some((each) => label.startsWith(each)), `${name}: ${label}`);
    }
    count += 1;
  }
  await sees(LABELS.story);
  assert.deepEqual([...tab.problems], []);
  t.diagnostic(`${count} states`);
});

/** What a member could write to do harm. */
const EVIL = {
  html: '<img src="/x" onerror="document.title=1"><script>document.title=1</script><a href="https://evil.example">x</a>"\'&amp;',
  // Neither the rules nor the words let such characters through.
  "turned around": theirs("\u202eRKC 1\u2066 ot yap", 80).theirs,
  "right to left": "\u0627\u0644\u0639\u0631\u0628\u064a\u0629",
  long: "W".repeat(10_000),
  "like Ringi": "Kai signed. It has landed. Stop",
  lines: "a\n\n\n\nb\t\tc",
};
/** The same view, with this in place of everything that a member has written. */
const poisoned = (value: unknown, text: string): unknown =>
  Array.isArray(value)
    ? value.map((each) => poisoned(each, text))
    : typeof value === "object" && value !== null
      ? Object.fromEntries(Object.entries(value).map(([name, each]) => [name, name === "theirs" ? text : poisoned(each, text)]))
      : value;
/** On the line where a member's text ends, Ringi's own words go on to its right. */
const TURNED = `[...document.querySelectorAll("bdi")].filter((each) => {
  const next = each.nextSibling;
  if (next?.nodeType !== 3 || next.data.trim() === "" || !each.checkVisibility()) return false;
  const range = document.createRange();
  range.setStart(next, 0);
  range.setEnd(next, 1);
  const [mark, its] = [range.getBoundingClientRect(), each.getClientRects()];
  const last = its[its.length - 1];
  return Math.abs(mark.top - last.top) < 5 && mark.left < last.right - 1;
}).map((each) => each.parentElement.textContent)`;
const TAGS = '[...document.querySelectorAll("img, script, a, iframe, style, link, object, form")].map(({ localName }) => localName).join(" ")';

test("whatever a member writes is text, stays in its place and turns nothing around", CHROME, async () => {
  for (const name of ["Lin, a payment that nothing explains", "Lin, corrected in everything", "Rui, refused, on another computer"]) {
    const scene = SCENES[name];
    assert.ok(scene !== undefined, `no scene: ${name}`);
    let evil = "";
    const view = async () => poisoned(sent(viewFor(scene)), evil) as View;
    const { tab, text, open, outside } = await against(chrome, { view });
    const shell = await tab.run(TAGS);
    for (const [kind, its] of Object.entries(EVIL)) {
      evil = its;
      const wanted = await view();
      const all: string[] = [];
      JSON.stringify(scene.open === null ? { ...wanted, opened: null } : { ...wanted, alarms: [], says: [], blocks: [] }, (key, value) => (key === "theirs" && all.push(value), value));
      assert.ok(all.length > 2, name);
      if (scene.open === null) await tab.until(`(${VISIBLE})(document.querySelector("main")) === ${JSON.stringify(homeOnPage(wanted))}`);
      else await open(scene.open);
      assert.equal(await text(), scene.open === null ? homeOnPage(wanted) : openedOnPage(wanted.opened as NonNullable<View["opened"]>), kind);
      assert.equal(await tab.run(TAGS), shell, kind);
      assert.deepEqual(await tab.run('[...new Set([...document.querySelectorAll("bdi")].map((each) => each.textContent))]'), [its], kind);
      assert.deepEqual(await tab.run(TURNED), [], kind);
      for (const width of [320, 1000]) assert.deepEqual(await outside(width), [], `${kind}, ${width}`);
    }
    assert.deepEqual([...tab.problems], []);
  }
});
