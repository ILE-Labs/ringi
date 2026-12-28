// The whole story with four programs: a settings file from Neuron, three lines, a payment that somebody without a key asks
// for, two signatures, and it lands. At every step all four say the same. Then somebody is taken out in the middle of one.

import assert from "node:assert/strict";
import { after, test } from "node:test";

import { settingsForNeuron } from "../src/neuron/index.ts";
import { closeAll } from "./chain/servers.ts";
import { CKB, groupOf } from "./chain.ts";
import { ask as askFor, seen } from "./run/people.ts";
import { MINUTE, SECOND } from "./run/relays.ts";
import { formFor, groupAt, isIn, isSame, lands, lineFrom, linesIn, pastes, peopleAt, setsUp, signs, textsOf, townOf, type Neighbor } from "./setup/town.ts";

after(closeAll);

const NAMES = ["Lin", "Kai", "Sam", "Rui"] as const;

test("four programs, one settings file, three lines, two payments: all say the same at every step, also when Kai is taken out in between", { timeout: 600_000 }, async (t) => {
  const settings = groupOf();
  const town = await townOf(t, NAMES, { settings, amounts: [1000, 500] });
  const { Lin, Kai, Sam, Rui, all, ask, close, relays, start, until } = town;
  for (const person of all) await start(person);

  const file = settingsForNeuron([{ group: settings, name: "Treasury" }]);
  assert.ok(file.outcome === "written");
  const found = await ask(Lin, "settings", {}, file.file);
  assert.ok(found.outcome === "settings");
  const form = found.groups[0]?.form ?? assert.fail();
  const people = [...form.people, { name: "", address: null, chat: "" }].map((each, i) => ({ ...each, name: NAMES[i] ?? "" }));
  const plan = await ask(Lin, "plan", { ...form, people, me: 0, relays: formFor(relays).relays });
  assert.ok(plan.outcome === "plan", linesIn(plan));
  const made = await ask(Lin, "setUp", { draft: plan.draft });
  assert.ok(made.outcome === "here");
  const { group } = made;

  // The three lines are out at the same time, and are pasted in another order.
  const lines = [];
  for (const seat of [1, 2, 3]) lines.push(await lineFrom(town, Lin, group, seat));
  for (const seat of [3, 1, 2]) await pastes(town, all[seat]!, lines[seat - 1]!);
  const isAlike = (who: readonly Neighbor[] = all) => new Set(who.map((person) => JSON.stringify(textsOf(person, group)))).size === 1;
  await until("everybody is in, and holds the same", () => all.every((person) => isIn(person, group)) && isAlike());
  isSame(all, group, [1, 1, 1, 1]);
  const placesFor = async (person: Neighbor) => linesIn((await peopleAt(town, person, group)).people.map(({ name, what, address, state, computers }) => [name, what, address, state, computers.map(({ text }) => text.replace(/^This computer, (.)/, (_, first: string) => first.toUpperCase()))]));
  const places = await placesFor(Lin);
  for (const person of all) assert.equal(await placesFor(person), places, person.name);
  assert.match(places, /Lin\n[^]*Set the group up[^]*Kai\n[^]*Joined[^]*Rui\nCan ask, and has no key/);

  const programOf = (person: Neighbor) => groupAt(person, group).running.program;
  /** What somebody's page says of a request, as those beside them read it: with their name in place of "You". */
  async function pageOf(person: Neighbor, request: string): Promise<{ readonly all: string; readonly payment: string | null }> {
    const look = async () => {
      const view = await relays.during(person.groups!.of(group)!.view({ open: request }));
      assert.ok(view.outcome === "view" && view.opened !== null, person.name);
      return { ...view, opened: view.opened };
    };
    let view = await look();
    for (; view.opened.isMaking; view = await look()) await relays.pass(SECOND);
    const { asked, paid, payment, story, title } = view.opened;
    const named = (value: unknown): string => linesIn(value).replace(/\b[Yy]ou\b/g, person.name).replace(/\b[Yy]our\b/g, `${person.name}'s`);
    // The amount stands there as long as this page has no payment to say it itself.
    const rows = asked.rows.filter(({ name }) => name !== "Amount");
    return { all: named([view.group, view.rule, view.balance, title, rows, asked.by, paid, story]), payment: payment && named(payment.words) };
  }
  const steps: string[] = [];
  /** Waits until all of them are there, and compares every word. */
  async function allSay(what: string, request: string, wanted: { readonly state: string; readonly signed: number }, who: readonly Neighbor[] = all): Promise<void> {
    const isThere = (person: Neighbor): boolean => {
      const { answer } = programOf(person).facts();
      const its = answer?.outcome === "worked out" ? answer.requests.find(({ id }) => id === request) : undefined;
      return its?.state === wanted.state && (its.signing?.signed.length ?? wanted.signed) === wanted.signed;
    };
    await until(what, () => who.every(isThere) && isAlike(who) && new Set(who.map((person) => seen(programOf(person)))).size === 1);
    const pages = [];
    for (const person of who) pages.push(await pageOf(person, request));
    for (const [i, { all: page }] of pages.entries()) assert.equal(page, pages[0]?.all, `${what}: ${who[i]?.name} reads the same as ${who[0]?.name}`);
    const payments = pages.flatMap(({ payment }) => payment ?? []);
    assert.equal(new Set(payments).size, payments.length === 0 ? 0 : 1, `${what}: one and the same payment`);
    steps.push(`${what} (${pages.length} pages, ${payments.length} with the payment)`);
  }

  // Everybody's Ringi has asked both nodes since.
  await relays.pass(2 * MINUTE);
  const first = await relays.during(askFor(programOf(Rui), {}, "Hall for the meeting"));
  await allSay("Rui has asked", first, { state: "open", signed: 0 });
  await signs(town, Lin, group, first);
  await allSay("Lin has signed", first, { state: "open", signed: 1 });
  await signs(town, Kai, group, first);
  await lands(town, all, group, first);
  await allSay("it has landed", first, { state: "landed", signed: 2 });

  // The second one: Kai signs it, and then Kai's computer is taken out.
  const second = await relays.during(askFor(programOf(Rui), {}, "Chairs"));
  await allSay("Rui has asked for another one", second, { state: "open", signed: 0 });
  await signs(town, Kai, group, second);
  await allSay("Kai has signed", second, { state: "open", signed: 1 });
  assert.equal((await ask(Lin, "takeOut", { group, key: groupAt(Kai, group).me })).outcome, "done");
  await until("Kai has read it too", () => all.every((person) => (groupAt(person, group).known?.removed.length ?? 0) === 1));
  const left = [Lin, Sam, Rui];
  await allSay("Kai is out, and the signature counts", second, { state: "open", signed: 1 }, left);
  assert.match(linesIn(await ask(Kai, "people", { group })), /You were Kai/);
  await assert.rejects(relays.during(askFor(programOf(Kai), {}, "Not for Kai to ask")));
  await signs(town, Sam, group, second);
  await lands(town, left, group, second);
  await allSay("the second one has landed", second, { state: "landed", signed: 2 }, left);

  // The next morning.
  for (const person of all) await close(person);
  await relays.pass(MINUTE);
  for (const person of all) await start(person);
  await until("all have looked", () => all.every((person) => isIn(person, group) && programOf(person).facts().answer !== null));
  for (const id of [first, second]) await allSay("after a start", id, { state: "landed", signed: 2 }, left);
  t.diagnostic(`${steps.length} steps: ${steps.join("; ")}`);
});

test("the group's relays are gone for good, and it's set up anew with the same address and others: what it says of what was paid before", async (t) => {
  const town = await townOf(t, ["Lin", "Kai"], { amounts: [1000, 500], seed: 2 });
  const { Lin, Kai, all, relays, start, until } = town;
  for (const person of all) await start(person);
  const three = formFor(relays).relays.split(" ");
  assert.equal(three.length, 3);
  const viewOf = async (person: Neighbor, group: string): Promise<string> => linesIn(await relays.during(person.groups!.of(group)!.view({ open: null })));
  const setUp = async (changes: Parameters<typeof setsUp>[2]): Promise<string> => {
    const group = await setsUp(town, Lin, changes);
    await pastes(town, Kai, await lineFrom(town, Lin, group, 1));
    await until("both are in", () => all.every((person) => isIn(person, group)));
    await relays.pass(3 * MINUTE);
    return group;
  };
  const asks = async (group: string, purpose: string, amount = 100n * CKB): Promise<string> => {
    const request = await relays.during(askFor(groupAt(Lin, group).running.program, { amount }, purpose));
    await until("Kai has it", () => groupAt(Kai, group).running.items.has(request));
    return request;
  };
  const pays = async (group: string, purpose: string, amount?: bigint): Promise<void> => {
    const request = await asks(group, purpose, amount);
    for (const person of all) await signs(town, person, group, request);
    await lands(town, all, group, request);
  };
  const balanceIn = (page: string): string => /In the wallet: ([\d,.]+) CKB/.exec(page)?.[1] ?? assert.fail(page);
  const old = await setUp({ relays: three.slice(0, 2).join(" ") });
  await pays(old, "Hall for the meeting");
  // This one is still open when the relays go.
  await asks(old, "Chairs");
  const anew = await setUp({ name: "Treasury again", relays: three.slice(1).join(" ") });
  assert.notEqual(anew, old);
  for (const person of all) {
    const page = await viewOf(person, anew);
    assert.match(page, /Nobody has asked for a payment yet/);
    assert.doesNotMatch(page, /Hall for the meeting|Somebody has to look/, "it has no word for what was paid before");
    assert.equal(balanceIn(page), balanceIn(await viewOf(person, old)));
  }
  /** After the new group has paid: what it says itself, and what the old one says. */
  const afterwards = async (purpose: string, says: RegExp): Promise<void> => {
    await relays.pass(5 * MINUTE);
    for (const person of all) {
      const [page, before] = [await viewOf(person, anew), await viewOf(person, old)];
      assert.ok(page.includes(purpose) && !before.includes(purpose));
      assert.doesNotMatch(page, /Hall for the meeting|Somebody has to look/);
      assert.equal(balanceIn(page), balanceIn(before));
      assert.match(before, says);
    }
  };
  // The new group can pay at once. The same payment as the open one of the old group is the same on the chain, too: there it's
  // the open one that has landed, so nobody pays it twice.
  await pays(anew, "Chairs, once more");
  await afterwards("Chairs, once more", /landed\n[^]*Chairs\n100 CKB\nLanded/);
  // Any other payment is one that the old group knows nothing of: nobody can sign for its open one until somebody has looked.
  await asks(old, "Lamps");
  await pays(anew, "Paint", 150n * CKB);
  await afterwards("Paint", /Somebody has to look at this payment[^]*Until it's cleared up, nothing can be signed for “Lamps”/);
});
