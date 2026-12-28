// Four people, each with a program of their own (`people.ts`) and its page in a browser, on one chain. Kai, Lin and Sam
// hold the keys, two of them have to sign, and Rui has none and can only ask.

import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { TestContext } from "node:test";

import { deskOf } from "../../src/program/desk.ts";
import type { Running } from "../../src/program/run.ts";
import { LABELS } from "../../src/words/labels.ts";
import { PAYEE, addressOf, groupOf } from "../chain.ts";
import { Chain } from "../chain/node.ts";
import { money, two } from "../chain/story.ts";
import { groupContent } from "../group/items.ts";
import type { Opened } from "../neuron/scripted.ts";
import { desksWith, start } from "../program/browser.ts";
import type { Chrome } from "../program/chrome.ts";
import { sit, type Player } from "../screens/player.ts";
import { quickCheck } from "../screens/stage.ts";
import { openFor, peopleOf, requestIn, type Person } from "./people.ts";

export const NAMES = ["Kai", "Lin", "Sam", "Rui"] as const;
export type Name = (typeof NAMES)[number];

export interface Seated extends Player {
  readonly name: Name;
  readonly person: Person;
  readonly running: Running;
}

/** `amounts`: the group's money, in CKB, one cell each. */
export async function village(t: TestContext, chrome: Chrome, amounts: readonly number[]) {
  const settings = groupOf();
  const chain = new Chain().land(money(amounts, settings.lock)).mine(30);
  const { nodes, one, other } = await two(chain);
  const { seats } = groupContent(settings);
  const content = groupContent(settings, { name: "Treasury", seats: NAMES.map((name, i) => ({ ...seats[i], name })) });
  const { people, start: run } = await peopleOf(t, chain, nodes, settings, undefined, content);
  const now = () => Number(chain.blocks.at(-1)?.header.timestamp) + 4000;
  const all = new Map<Name, Seated>();
  const at = (name: Name): Seated => all.get(name) ?? assert.fail(`${name} isn't there`);

  /** Somebody starts Ringi, and its page opens. */
  const sits = async (name: Name): Promise<Seated> => {
    const person = people[NAMES.indexOf(name)] ?? assert.fail();
    const running = await run(person);
    const calls = deskOf(running.program, { check: quickCheck, zone: "UTC", now, patience: 60_000 });
    const ringi = await start({ check: quickCheck, ...desksWith(calls), open: () => {}, port: 0 });
    assert.ok(ringi.isNew);
    const seated = { name, person, running, ...(await sit(chrome, ringi)) };
    all.set(name, seated);
    return seated;
  };
  /** Somebody stops Ringi. Their page stays open. */
  const leaves = async (name: Name): Promise<void> => {
    const { running, ringi } = at(name);
    all.delete(name);
    await running.close();
    await ringi.close();
  };
  /**
   * Everybody's program looks, one after another, and then every page asks for what's new. What somebody has written
   * gets to all others with that. What a program only finds at this look gets to those before it at the next one.
   */
  const look = async (): Promise<void> => {
    for (const { running } of all.values()) await running.look();
    for (const { renew } of all.values()) await renew();
  };
  /** Each of them has this in front of them. */
  const everybody = async (what: string): Promise<void> => {
    for (const { sees } of all.values()) await sees(what);
  };

  /** Rui asks for a payment to the usual address on the page, and goes back to the overview. */
  const asks = async (purpose: string, amount: string): Promise<string> => {
    const { press, type, sees, tab } = at("Rui");
    await press(LABELS.ask);
    await type(LABELS.purpose, purpose);
    await type(LABELS.payee, addressOf(PAYEE));
    await type(LABELS.amount, amount);
    await press(LABELS.goOn);
    await sees(LABELS.look);
    await press(LABELS.send);
    await sees("What has happened");
    const id = (await tab.run("history.state.request")) as string;
    await press(LABELS.back);
    return id;
  };
  /** Who's asked to sign, and who's the backup. The rules turn that with every request. */
  const turnOf = (id: string): { readonly asked: Name[]; readonly backup: Name[] } => {
    const { turn } = requestIn(at("Rui").running.program, id);
    const names = (seats: readonly { readonly seat: number }[] = []) => seats.map(({ seat }) => NAMES[seat] ?? assert.fail());
    return { asked: names(turn?.asked), backup: names(turn?.backup) };
  };
  /** Opens a request from the overview, as soon as it stands there: after a look, what's new comes with the page's next answer. */
  const opens = async ({ tab }: Seated, id: string): Promise<void> => {
    const card = `document.getElementById("open-${id}")`;
    await tab.until(`${card} !== null`);
    await tab.run(`${card}.click()`);
  };
  /** From the overview to the steps in Neuron, with the whole address compared. Gives back what this member's Neuron shows. */
  const signs = async (seated: Seated, id: string): Promise<Opened> => {
    const { person, press, sees, type, text } = seated;
    await opens(seated, id);
    await sees(LABELS.compare);
    await type(LABELS.compare, addressOf(PAYEE));
    await sees("The same, all");
    await press(LABELS.sign);
    await sees("Now sign it in Neuron");
    const neuron = openFor(person, id, settings, chain);
    assert.ok((await text()).includes(neuron.button), `${person.name}'s page names the button "${neuron.button}"`);
    return neuron;
  };
  /** Neuron saves its file beside the one that the page has written, and Ringi finds it by itself. */
  const saves = async ({ person, running, renew, sees }: Seated, neuron: Opened): Promise<void> => {
    assert.equal(neuron.button, "Sign & Export");
    writeFileSync(join(person.signHere, `transaction_${Date.now()}.json`), neuron.signAndExport());
    for (let i = 0; i < 6000 && running.program.facts().atNeuron.length > 0; i++) await new Promise((resolve) => setTimeout(resolve, 50));
    await renew();
    await sees("You signed");
  };
  return { settings, chain, one, other, all, at, sits, leaves, look, everybody, asks, turnOf, opens, signs, saves };
}
