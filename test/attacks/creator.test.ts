// Whoever has set the group up cheats. They can't sign for anybody. But their Ringi alone lets others in, takes them out
// and says who is called what: so whatever it changes, the others have to be able to see.

import assert from "node:assert/strict";
import { after, test } from "node:test";

import { writeItem } from "../../src/group/index.ts";
import { publicKeyOf } from "../../src/nostr/event.ts";
import type { Neighbor, Town } from "../setup/town.ts";
import { PAYEE, addressOf, groupOf } from "../chain.ts";
import { closeAll } from "../chain/servers.ts";
import { ask, requestIn } from "../run/people.ts";
import { addressOfKey, groupAt, isIn, lineFrom, linesIn, pastes, secretIn, setsUp, signs, strangerOf, townOf } from "../setup/town.ts";

after(closeAll);

const LONG = { timeout: 900_000 } as const;
const NAMES = ["Lin", "Kai", "Rui"] as const;

/** Lin has set the group up. All three have a key, and two of them have to sign. */
async function threeOf(t: Parameters<typeof townOf>[0]) {
  const town = await townOf(t, NAMES, { settings: groupOf("multisig-v2", 0, 2, [11, 12, 13]) });
  const { Lin, Kai, Rui } = town;
  for (const person of [Lin, Kai, Rui]) await town.start(person);
  const group = await setsUp(town, Lin, { people: NAMES.map((name, i) => ({ name, address: addressOfKey(11 + i), chat: "" })) });
  for (const [seat, person] of [[1, Kai], [2, Rui]] as const) {
    await pastes(town, person, await lineFrom(town, Lin, group, seat));
    await town.until(`${person.name} is in`, () => isIn(person, group));
  }
  return { ...town, town: town as unknown as Town, group };
}
/** An item that no page of Lin's would write, with their own message key or another one that they've made. */
async function linWrites({ relays, until }: Town, lin: Neighbor, others: readonly Neighbor[], group: string, draft: Parameters<typeof writeItem>[0], key = secretIn(lin, group)): Promise<string> {
  const written = writeItem(draft, key, relays.date());
  assert(written.outcome === "written", JSON.stringify(written));
  await relays.during(groupAt(lin, group).running.addAll([written], []));
  const { id } = written.item;
  await until("everybody has it", () => others.every((person) => groupAt(person, group).running.items.has(id)));
  return id;
}
const firstPage = async ({ relays }: Town, person: Neighbor, group: string, open: string | null = null): Promise<string> =>
  linesIn(await relays.during(person.groups!.of(group)!.view({ open })));

test("Lin and Kai change names: Rui reads who was called what before, and doesn't take Lin's signature for Kai's", LONG, async (t) => {
  const { town, group, Lin, Kai, Rui } = await threeOf(t);
  const { version: _, seats, ...rest } = groupAt(Lin, group).known!.group;
  const [lin, kai, rui] = seats.map(({ name }) => name) as [string, string, string];
  const content = { ...rest, version: 2, seats: [kai, lin, rui].map((name, i) => ({ ...seats[i]!, name })) };
  await linWrites(town, Lin, [Kai, Rui], group, { type: "group", group, content });
  const request = await town.relays.during(ask(groupAt(Lin, group).running.program));
  await signs(town, Lin, group, request);
  await town.until("Rui has it", () => groupAt(Rui, group).running.items.has(request) && requestIn(groupAt(Rui, group).running.program, request).signing !== null);

  const page = await firstPage(town, Rui, group, request);
  assert.match(page, /^Kai \(called Lin before\) signed/m, page);
  assert.doesNotMatch(page, /^Kai signed/m);
  assert.match(linesIn(await town.ask(Rui, "people", { group })), /^Kai \(called Lin before\)$/m);
});

test("Lin lets a key of their own in at Kai's place, and says no in Kai's name: Kai reads that another computer speaks for them", LONG, async (t) => {
  const { town, group, Lin, Kai, Rui } = await threeOf(t);
  const second = strangerOf(1);
  await linWrites(town, Lin, [Kai, Rui], group, { type: "joined", group, content: { seat: 1, key: publicKeyOf(second) } });
  const { program } = groupAt(Rui, group).running;
  await town.until("Rui's Ringi has asked both nodes", () => program.before({ payee: addressOf(PAYEE), amount: 100_00000000n, link: null, corrects: null }).outcome === "can ask");
  const request = await town.relays.during(ask(program));
  await town.until("Lin has it", () => groupAt(Lin, group).running.items.has(request));
  await linWrites(town, Lin, [Kai, Rui], group, { type: "refused", group, content: { request, why: "Not needed any more" } }, second);

  assert.match(await firstPage(town, Rui, group, request), /Kai said no/, "Kai has never seen it");
  assert.match(await firstPage(town, Kai, group), /isn't the only computer that speaks for you/, "Kai alone can know whose it is");
  assert.doesNotMatch(await firstPage(town, Rui, group), /the only computer/);
});

test("Lin takes Kai's computer out, and leaves Kai's no out of what still counts: Rui reads that there was one", LONG, async (t) => {
  const { town, group, Lin, Kai, Rui } = await threeOf(t);
  const request = await town.relays.during(ask(groupAt(Lin, group).running.program));
  await town.until("Kai has it", () => groupAt(Kai, group).running.items.has(request));
  const no = groupAt(Kai, group).running.program.write("refused", { request, why: "Lin made this up: don't sign" });
  assert(no.outcome === "written");
  await town.relays.during(groupAt(Kai, group).running.program.add(no));
  await town.until("Rui has it", () => groupAt(Rui, group).running.items.has(no.item.id));
  assert.match(await firstPage(town, Rui, group, request), /Lin made this up/);

  const kai = groupAt(Kai, group);
  const others = [...kai.running.items.values()].filter(({ key, id }) => key === kai.me && id !== no.item.id).map(({ id }) => id);
  await linWrites(town, Lin, [Rui], group, { type: "removed", group, content: { key: kai.me, items: others } });
  const page = await firstPage(town, Rui, group, request);
  assert.doesNotMatch(page, /Lin made this up/, "it doesn't count any more");
  assert.match(page, /Kai said no to this, from a computer that was taken out of the group, so that doesn't count\. Ask Kai before you sign\./);
  assert.doesNotMatch(await firstPage(town, Rui, group), /taken out/, "on the first page it would stand for ever");
});
