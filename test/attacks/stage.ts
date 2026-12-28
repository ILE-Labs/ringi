// What the attacks are played on: a group whose members each have a program and a page of their own, on two mock nodes.
// Whoever attacks writes with the message key of a member, or runs a node. All that counts is what the chain has in the
// end, and what the others' pages have said.

import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import { SETTLED } from "../../src/chain/index.ts";
import type { GroupSettings } from "../../src/engine/index.ts";
import type { Script } from "../../src/engine/sheet.ts";
import type { Contents } from "../../src/group/types.ts";
import type { Calls, Opened, Say, View } from "../../src/program/calls.ts";
import { deskOf } from "../../src/program/desk.ts";
import type { Outside } from "../../src/program/outside.ts";
import { plain } from "../../src/words/group/text.ts";
import { PAYEE, groupOf } from "../chain.ts";
import { Chain, type MockNode } from "../chain/node.ts";
import { money, two } from "../chain/story.ts";
import { groupContent } from "../group/items.ts";
import { clocksWith, itemBy, peopleOf, signByFile, type Person } from "../run/people.ts";
import { quickCheck } from "../screens/stage.ts";

export interface Crowd {
  readonly chain: Chain;
  readonly nodes: readonly [MockNode, MockNode];
  readonly people: readonly Person[];
  readonly group: string;
  readonly settings: GroupSettings;
  /** Everybody looks at the chain and asks the others, so many times. */
  readonly look: (times?: number) => Promise<void>;
  /** What the first page says, and the payment that's open on it. */
  readonly page: (person: Person, open?: string | null) => Promise<View>;
  /** What their page can ask. */
  readonly desk: (person: Person) => Calls;
}

export async function crowd(
  t: TestContext,
  amounts: readonly number[],
  { keys = [11, 12, 13], content = {}, change }: { readonly keys?: readonly number[]; readonly content?: Partial<Contents["group"]>; readonly change?: (person: Person, outside: Outside) => Outside } = {},
): Promise<Crowd> {
  const settings = groupOf("multisig-v2", 0, 2, keys);
  const chain = new Chain().land(money(amounts, settings.lock)).mine(30);
  const { one, other, nodes } = await two(chain);
  const { people, start, group } = await peopleOf(t, chain, nodes, settings, undefined, groupContent(settings, content));
  const desks = new Map<Person, Calls>();
  for (const person of people) {
    const { program } = await start(person, (outside) => change?.(person, outside) ?? outside);
    desks.set(person, deskOf(program, { check: quickCheck, zone: "UTC", now: clocksWith(chain).now, patience: 60_000 }));
  }
  const look = async (times = 1): Promise<void> => {
    for (let i = 0; i < times; i += 1) for (const { running } of people) await running?.look();
  };
  const desk = (person: Person): Calls => desks.get(person) as Calls;
  const page = async (person: Person, open: string | null = null): Promise<View> => {
    const view = await desk(person).view({ open });
    assert(view.outcome === "view", JSON.stringify(view));
    return view;
  };
  await look();
  return { chain, nodes: [one, other], people, group, settings, look, page, desk };
}

/** The payment on somebody's page, once it's opened there. */
export async function openedBy({ page }: Crowd, person: Person, request: string): Promise<Opened> {
  const { opened } = await page(person, request);
  assert(opened !== null, `${person.name}'s page has the request`);
  return opened;
}
/** Everything that a page warns of, one line for each. */
export const warnings = (says: readonly Say[]): string[] => says.filter(({ tone }) => tone !== "note").map(({ text }) => plain(text));

/** Something that no Ringi would write, with a member's message key, for everybody. */
export async function writes(person: Person, draft: Parameters<typeof itemBy>[1], time?: number): Promise<string> {
  const text = itemBy(person, draft, time);
  await person.running?.take([text]);
  return JSON.parse(text).id as string;
}

/** Signs as somebody does who reads their page first, and doesn't sign what it warns of with these words. */
export async function signsUnless(crowd: Crowd, person: Person, request: string, words: RegExp): Promise<boolean> {
  const { says } = await openedBy(crowd, person, request);
  if (warnings(says).some((line) => words.test(line))) return false;
  await signByFile(person, request);
  return true;
}

/** Whatever is on its way lands, and stays. */
export async function lands({ chain, look }: Crowd): Promise<void> {
  await look(2);
  chain.mine(3);
  await look();
  chain.mine(Number(SETTLED));
  await look();
}

/** How much each payment on the chain has given to a lock. */
export const paidTo = ({ chain }: Crowd, lock: Script = PAYEE): bigint[] =>
  chain.blocks
    .slice(2)
    .flatMap(({ txs }) => txs)
    .flatMap(({ outputs }) => outputs.filter((output) => output.lock.args === lock.args).map(({ capacity }) => BigInt(capacity)));
