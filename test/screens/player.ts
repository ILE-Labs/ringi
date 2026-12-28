// Somebody in front of the group's page: a browser's tab, and behind it either the stage with the real desk, or whatever
// a test wants the program to answer.

import assert from "node:assert/strict";

import type { Calls, View } from "../../src/program/calls.ts";
import { deskOf, type DeskOptions } from "../../src/program/desk.ts";
import type { Started } from "../../src/program/server.ts";
import { GROUP, desksWith, start } from "../program/browser.ts";
import type { Chrome, Tab } from "../program/chrome.ts";
import type { Loose } from "../vectors.ts";
import { homeOnPage, openedOnPage, topOnPage } from "./onpage.ts";
import { Stage, quickCheck } from "./stage.ts";

const json = (value: unknown): string => JSON.stringify(value);
/** The one that can be seen: a page keeps others for later. */
const BUTTON = (text: string) => `[...document.querySelectorAll("button")].find((each) => each.textContent === ${json(text)} && each.checkVisibility())`;

export interface Player {
  readonly tab: Tab;
  readonly ringi: Started;
  /** Everything that can be seen in this part of the page, in one string. */
  readonly text: (where?: string) => Promise<string>;
  readonly sees: (text: string) => Promise<void>;
  readonly press: (text: string) => Promise<void>;
  /** Whether there's such a button, and whether it can be pressed. */
  readonly button: (text: string) => Promise<"there" | "off" | null>;
  readonly type: (label: string, text: string) => Promise<void>;
  readonly key: (name: string, more?: Loose) => Promise<void>;
  /** Chooses the file that Neuron has saved. */
  readonly choose: (file: Uint8Array) => Promise<void>;
  /** The page asks Ringi now, as it does when somebody comes back to it. */
  readonly renew: () => Promise<void>;
  /** What the keyboard is on: a field's name, or a button's or a heading's words. */
  readonly focus: () => Promise<string>;
  readonly open: (request: string) => Promise<void>;
  /**
   * Goes to the page that this is the view of, and waits until it shows all of it and nothing else. What it showed before
   * stays there until the new answer has come, so nobody may read it sooner.
   */
  readonly shows: (view: View) => Promise<void>;
  /** Everything that sticks out of a screen of this width. */
  readonly outside: (width: number) => Promise<string[]>;
  /** What a screen reader finds to press, to fill in and to go to: what it is, and its name. */
  readonly named: () => Promise<{ readonly role: string; readonly name: string }[]>;
}

const OUTSIDE = `(() => {
  const { clientWidth } = document.documentElement;
  const isOut = (each) => { const { left, right } = each.getBoundingClientRect(); return left < -0.5 || right > clientWidth + 0.5; };
  const all = [...document.querySelectorAll("body *")].filter((each) => each.checkVisibility() && each.closest(".unseen") === null);
  return all.filter(isOut).map((each) => each.outerHTML.slice(0, 160));
})()`;
const ROLES = ["button", "link", "textbox", "Date", "DisclosureTriangle", "heading", "region", "checkbox", "combobox"];

/** A function in the page: every text below this element that can be seen, in one string. */
export const VISIBLE = `(root) => {
  const all = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let text = "";
  // The line breaks between two elements in the HTML file aren't on the screen.
  const isGap = (data) => /^\\s*\\n\\s*$/.test(data);
  while (all.nextNode()) if (!isGap(all.currentNode.data) && all.currentNode.parentElement.checkVisibility()) text += all.currentNode.data;
  return text;
}`;
const KEYS: Loose = { Backspace: 8, Tab: 9, Enter: 13, Space: 32 };

/** Goes in with the link that Ringi opens, and on to the group's page. */
export async function sit(chrome: Chrome, ringi: Started, width = 1000, group = GROUP): Promise<Player> {
  const tab = await chrome.open(ringi.launchLink());
  await tab.run(`location.assign("/group?group=${group}")`);
  await tab.until('location.pathname === "/group" && document.readyState === "complete"');
  await tab.send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: false });
  const text = (where = "main") => tab.run(`(${VISIBLE})(document.querySelector(${json(where)}))`);
  const sees = (what: string) => tab.until(`(${VISIBLE})(document.body).includes(${json(what)})`);
  const go = (request: string | null) => {
    const state = json(request === null ? null : { page: "payment", request });
    return tab.run(`{ const state = ${state}; history.pushState(state, ""); dispatchEvent(new PopStateEvent("popstate", { state })); }`);
  };
  const player: Player = {
    tab,
    ringi,
    text,
    sees,
    press: async (what) => {
      await tab.until(`${BUTTON(what)} !== undefined`);
      await tab.run(`${BUTTON(what)}.click()`);
    },
    button: (what) => tab.run(`((each) => each === undefined ? null : each.ariaDisabled === "true" ? "off" : "there")(${BUTTON(what)})`),
    type: async (label, what) => {
      const done = await tab.run(`{
        const label = [...document.querySelectorAll("label")].find((each) => each.textContent.startsWith(${json(label)}) && each.checkVisibility());
        const field = label?.control;
        if (field) { field.focus(); field.value = ${json(what)}; field.dispatchEvent(new Event("input", { bubbles: true })); }
        field?.value;
      }`);
      assert.equal(done, what, label);
    },
    key: async (name, more = {}) => {
      const code = { key: name === "Space" ? " " : name, code: name, windowsVirtualKeyCode: KEYS[name], ...more };
      const typed = name === "Enter" ? { text: "\r" } : name === "Space" ? { text: " " } : {};
      await tab.send("Input.dispatchKeyEvent", { type: "keyDown", ...code, ...typed });
      await tab.send("Input.dispatchKeyEvent", { type: "keyUp", ...code });
    },
    choose: (file) =>
      tab.run(`{
        const all = new DataTransfer();
        all.items.add(new File([Uint8Array.from(atob("${Buffer.from(file).toString("base64")}"), (each) => each.charCodeAt(0))], "signed.json"));
        const input = document.getElementById("neuron-file");
        input.files = all.files;
        input.dispatchEvent(new Event("change"));
      }`),
    renew: () => tab.run('document.dispatchEvent(new Event("visibilitychange"));'),
    focus: () => tab.run('((each) => each.labels?.[0]?.textContent ?? each.textContent)(document.activeElement)'),
    open: async (request) => {
      await go(request);
      await tab.until('document.querySelector("h1").textContent !== "One moment…"');
    },
    shows: async (view) => {
      const { opened } = view;
      await go(opened?.request ?? null);
      const { header, band } = topOnPage(view);
      const all = [["header", header], ["#band", band], ["main", opened === null ? homeOnPage(view) : openedOnPage(opened)]] as const;
      // All of it at once: two states can be alike in one part.
      await tab.until(all.map(([where, wanted]) => `(${VISIBLE})(document.querySelector(${json(where)})) === ${json(wanted)}`).join(" && ")).catch(async () => {
        for (const [where, wanted] of all) assert.equal(await text(where), wanted, where);
      });
    },
    outside: async (to) => {
      const wide = { height: 800, deviceScaleFactor: 1, mobile: false };
      await tab.send("Emulation.setDeviceMetricsOverride", { width: to, ...wide });
      const found = await tab.run(OUTSIDE);
      await tab.send("Emulation.setDeviceMetricsOverride", { width, ...wide });
      return found;
    },
    named: async () => {
      const { nodes } = await tab.send("Accessibility.getFullAXTree");
      const all = (nodes as Loose[]).filter(({ ignored, role }) => !ignored && ROLES.includes(role?.value));
      return all.map(({ role, name }) => ({ role: role.value, name: name?.value ?? "" }));
    },
  };
  // The page's script has begun, and the first answer has come.
  await tab.until('document.querySelector("main > *") !== null && document.querySelector("#band").textContent !== "One moment…"');
  return player;
}

/** One Ringi with the real desk, and its owner in front of it. */
export async function play(chrome: Chrome, seat: number, prepare: (stage: Stage) => void = () => {}, options: Partial<DeskOptions> = {}) {
  const stage = new Stage(seat);
  prepare(stage);
  const calls = deskOf(stage, { check: quickCheck, now: () => stage.now, zone: "UTC", ...options });
  const ringi = await start({ check: quickCheck, ...desksWith(calls), open: () => {}, port: 0 });
  assert.ok(ringi.isNew);
  return { stage, ...(await sit(chrome, ringi)) };
}

/** A Ringi that answers as a test wants it, and somebody in front of it. */
export async function against(chrome: Chrome, calls: Partial<Calls>, width?: number): Promise<Player> {
  const none = async () => ({ outcome: "no", text: ["This test answers nothing here."] }) as const;
  const all = { view: none, look: none, ask: none, refuse: none, takeBack: none, byHand: none, sign: none, load: none, ...calls } as Calls;
  const ringi = await start({ check: quickCheck, ...desksWith(all), open: () => {}, port: 0 });
  assert.ok(ringi.isNew);
  return sit(chrome, ringi, width);
}
