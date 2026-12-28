// Somebody in front of the pages for the groups on this computer: what they can do there, and what Ringi answers.

import assert from "node:assert/strict";

import type { GroupForm, SetupCalls } from "../../src/program/setup-calls.ts";
import type { Started } from "../../src/program/server.ts";
import { start } from "../program/browser.ts";
import type { Chrome } from "../program/chrome.ts";
import { visit, type Hands } from "../screens/player.ts";
import { quickCheck } from "../screens/stage.ts";
import type { Loose } from "../vectors.ts";
import { scripted } from "./scenes.ts";

const json = (value: unknown): string => JSON.stringify(value);
type Call = keyof SetupCalls;

/** In the page: what a field, a button or a heading is called for whoever can't see it. */
const NAMED = `((each) => (each.getAttribute("aria-labelledby")?.split(" ").map((id) => document.getElementById(id)) ?? [...(each.labels ?? [])]).map((its) => its.textContent).join(" ") || each.textContent)`;
const FIELDS = '[...document.querySelectorAll("main :is(input, textarea):not([type=file])")].filter((each) => each.checkVisibility())';

export interface Front extends Hands {
  readonly ringi: Started;
  /** Every question that has reached Ringi: which call, and what it was asked. */
  readonly asked: (readonly [Call, Loose])[];
  readonly count: (call: Call) => number;
  /** What the program would write into its terminal. */
  readonly logged: readonly string[];
  /** Types into the field with this whole name. */
  readonly fill: (name: string, text: string) => Promise<void>;
  /** Chooses one of several. */
  readonly pick: (name: string) => Promise<void>;
  /** The whole first step by hand: the group's name, everybody who signs, which of them one is, and how many have to. */
  readonly fillGroup: (form: GroupForm) => Promise<void>;
  /** Each field on the screen, with what's in it. */
  readonly fields: () => Promise<Record<string, string | boolean>>;
  /** Each mistake on the screen, with the name of its own field. */
  readonly mistakes: () => Promise<[field: string, mistake: string][]>;
  /** The whole name of what the keyboard is on. */
  readonly at: () => Promise<string>;
}

export interface FrontOptions {
  /** Which scene a call is answered with. It can change on the way. Without one it's the first. */
  readonly chosen?: { [Name in Call]?: string };
  /** What Ringi answers instead of a scene. */
  readonly answers?: Partial<SetupCalls>;
}

export async function inFront(chrome: Chrome, path: string, { chosen = {}, answers = {} }: FrontOptions = {}, width = 1000): Promise<Front> {
  const asked: (readonly [Call, Loose])[] = [];
  const logged: string[] = [];
  const calls = Object.entries({ ...scripted(chosen), ...answers }) as [Call, (question: unknown, file: unknown) => unknown][];
  const setup = Object.fromEntries(calls.map(([name, call]) => [name, async (question: Loose, file: unknown) => (asked.push([name, question]), call(question, file))])) as unknown as SetupCalls;
  const ringi = await start({ check: quickCheck, desks: { setup, of: () => null }, open: () => {}, log: (line) => void logged.push(line), port: 0 });
  assert.ok(ringi.isNew);
  const hands = await visit(chrome, ringi, path, width);
  const { tab, press, sees } = hands;
  const on = async (name: string, does: string) => assert.equal(await tab.run(`{ const field = ${FIELDS}.find((each) => ${NAMED}(each) === ${json(name)}); if (field) { ${does}; } field !== undefined; }`), true, `no field "${name}"`);
  const fill = (name: string, text: string) => on(name, `field.focus(); field.value = ${json(text)}; field.dispatchEvent(new Event("input", { bubbles: true }))`);
  const pick = (name: string) => on(name, "field.click()");
  return {
    ...hands,
    ...{ ringi, asked, logged, fill, pick },
    count: (call) => asked.filter(([name]) => name === call).length,
    async fillGroup({ name, people, threshold, me }) {
      const signers = people.filter(({ address }) => address !== null);
      await fill("Name of the group", name);
      for (const [i, person] of signers.entries()) {
        if (i > 0) await press("One more person");
        await sees(`Person ${i + 1}`);
        await fill(`Name Person ${i + 1}`, person.name);
        await fill(`Address in Neuron Person ${i + 1}`, person.address ?? "");
      }
      await pick(signers[me ?? -1]?.name ?? "None of them: I have no key");
      await fill("How many of them have to sign", threshold);
    },
    fields: () => tab.run(`Object.fromEntries(${FIELDS}.map((each) => [${NAMED}(each), each.type === "radio" ? each.checked : each.value]))`),
    mistakes: () =>
      tab.run(`[...document.querySelectorAll(".mistake")].filter((each) => each.checkVisibility() && each.textContent !== "").map((each) => {
        const its = [...document.querySelectorAll("[aria-describedby]")].find((other) => other.getAttribute("aria-describedby").split(" ").includes(each.id));
        return [its === undefined ? "" : ${NAMED}(its), each.textContent];
      })`),
    at: () => tab.run(`${NAMED}(document.activeElement)`),
  };
}
