// The group's page in a real browser: that it shows all that the program says and nothing else, that nobody signs or
// sends what they haven't seen, and that it never looks up to date when it isn't. These tests need Chrome, Chromium or
// Edge on this computer, and are left out where there's none.

import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";

import type { Calls, View } from "../src/program/calls.ts";
import { LABELS } from "../src/words/labels.ts";
import { closeAll } from "./program/browser.ts";
import { PROGRAM, startChrome, type Chrome } from "./program/chrome.ts";
import { EVIL, LOOSE, TAGS, TURNED, poisoned } from "./screens/evil.ts";
import { against, isUsable } from "./screens/player.ts";
import { SCENES, type SceneOf } from "./screens/scenes.ts";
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

/** What the program would send, as it comes out of the wire. */
const sent = <T>(value: T): T => JSON.parse(JSON.stringify(value));

/** The fields that anybody can ever fill in. None is for a key, secret words or a password. */
const FIELDS = [LABELS.purpose, LABELS.recipient, LABELS.link, LABELS.payee, LABELS.amount, LABELS.due, LABELS.note, LABELS.compare, LABELS.why, LABELS.whyBack];

test("each state shows everything that the program says, in its order, and nothing else", CHROME, async (t) => {
  let scene = Object.values(SCENES)[0] as SceneOf;
  const view = (open: string | null): View => sent(viewFor({ ...scene, open }));
  const calls: Partial<Calls> = { view: async ({ open }) => view(open) };
  const player = await against(chrome, calls);
  const { tab, shows, sees } = player;
  let count = 0;
  for (const [name, each] of Object.entries(SCENES)) {
    scene = each;
    const wanted = view(scene.open);
    assert.equal(wanted.opened?.request ?? null, scene.open, name);
    await shows(wanted).catch((error: Error) => assert.fail(`${name}: ${error.message}`));
    // The tab says how much waits for its reader, also while it lies behind others.
    const waits = wanted.alarms.length + (wanted.blocks.find(({ kind }) => kind === "yours")?.cards.length ?? 0);
    assert.equal(/^\((\d+)\) /.exec(await tab.run("document.title"))?.[1] ?? "0", `${waits}`, name);

    await isUsable(player, name, FIELDS);
    count += 1;
  }
  await sees(LABELS.story);
  assert.deepEqual([...tab.problems], []);
  t.diagnostic(`${count} states`);
});

test("whatever a member writes is text, stays in its place and turns nothing around", CHROME, async () => {
  for (const name of ["Lin, a payment that nothing explains", "Lin, corrected in everything", "Rui, refused, on another computer"]) {
    const scene = SCENES[name];
    assert.ok(scene !== undefined, `no scene: ${name}`);
    let evil = "";
    const view = async () => poisoned(sent(viewFor(scene)), evil) as View;
    const { tab, shows, outside } = await against(chrome, { view });
    // Each page has its own links, and nobody's words make one more.
    await shows(await view());
    const shell = await tab.run(TAGS);
    for (const [kind, its] of Object.entries(EVIL)) {
      evil = its;
      const wanted = await view();
      const all: string[] = [];
      JSON.stringify(scene.open === null ? { ...wanted, opened: null } : { ...wanted, alarms: [], says: [], blocks: [] }, (key, value) => (key === "theirs" && all.push(value), value));
      assert.ok(all.length > 2, name);
      await shows(wanted).catch((error: Error) => assert.fail(`${kind}: ${error.message}`));
      assert.equal(await tab.run(TAGS), shell, kind);
      assert.deepEqual(await tab.run('[...new Set([...document.querySelectorAll("bdi")].map((each) => each.textContent))]'), [its], kind);
      assert.deepEqual(await tab.run(TURNED), [], kind);
      assert.deepEqual(await tab.run(LOOSE(its)), [], kind);
      for (const width of [320, 1000]) assert.deepEqual(await outside(width), [], `${kind}, ${width}`);
    }
    assert.deepEqual([...tab.problems], []);
  }
});
