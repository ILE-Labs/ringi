// Somebody means it: with a line that isn't theirs, with a made-up one, in somebody else's name, or with a wrong clock and a
// full disk at the worst moment. All of it over the tests' relays, against whole programs.

import assert from "node:assert/strict";
import { after, test } from "node:test";

import { writeItem, type Draft } from "../src/group/index.ts";
import { publicKeyOf } from "../src/nostr/event.ts";
import { writeAnswer, writeKnock } from "../src/setup/letters.ts";
import { readLine, writeLine, type Line } from "../src/setup/line.ts";
import { nameOf } from "../src/setup/notes.ts";
import { closeAll } from "./chain/servers.ts";
import { secretOf } from "./group/items.ts";
import { DAY, MINUTE, SECOND } from "./run/relays.ts";
import { between, failure } from "./store/disk.ts";
import { groupAt, isIn, lineFrom, linesIn, pastes, secretIn, sends, setsUp, strangerOf, textsOf, townOf, type Neighbor, type Town } from "./setup/town.ts";

after(closeAll);

const [KAI, RUI] = [1, 2] as const;
const partsOf = (line: string): Line => {
  const read = readLine(line);
  assert.ok(typeof read !== "string");
  return read;
};
const says = async ({ ask }: Town, person: Neighbor, group: string): Promise<string> => linesIn(await ask(person, "people", { group })).split("\n")[0] ?? "";
const keysAt = (person: Neighbor, group: string, seat: number): readonly string[] => groupAt(person, group).known?.members[seat]?.keys ?? [];
const itemOf = (draft: Draft, key: Uint8Array, time: number): string => {
  const written = writeItem(draft, key, time);
  assert.ok(written.outcome === "written");
  return written.text;
};

test("two paste the same line in the same second, and Lin's disk is full at that moment: nobody is told a wrong word, then one is in and the other hears why not", async (t) => {
  const town = await townOf(t, ["Lin", "Kai", "Rui"], { seed: 11 });
  const { Lin, Kai, Rui, all, ask, relays, start, until } = town;
  let isFull = false;
  await start(Lin, Infinity, (outside) => ({ ...outside, disk: between(outside.disk!, (call, path) => (isFull && call === "write" && /items$|notes$/.test(path) ? { error: failure("ENOSPC") } : null)) }));
  await start(Kai);
  await start(Rui);
  const group = await setsUp(town, Lin);
  const line = await lineFrom(town, Lin, group, KAI);
  isFull = true;
  const [one, two] = await Promise.all([ask(Kai, "join", { line }), ask(Rui, "join", { line })]);
  assert.deepEqual([one.outcome, two.outcome], ["here", "here"]);
  await relays.pass(3 * MINUTE);
  for (const person of [Kai, Rui]) assert.match(await says(town, person, group), /^Waiting for Lin's Ringi/);
  assert.equal(keysAt(Lin, group, KAI).length, 0);
  isFull = false;
  await until("one is in", () => isIn(Kai, group) !== isIn(Rui, group));
  const other = isIn(Kai, group) ? Rui : Kai;
  await until("and the other hears it", async () => (await says(town, other, group)).startsWith("Another Ringi has used this line before yours."));
  assert.equal(keysAt(Lin, group, KAI).length, 1);
  assert.equal(all.filter((person) => isIn(person, group)).length, 2);
});

test("Lin's clock is a year ahead or a year behind after the line was made: it lets nobody in, and says so", async (t) => {
  for (const off of [365 * DAY, -365 * DAY, DAY + MINUTE, -DAY - MINUTE]) {
    const town = await townOf(t, ["Lin", "Kai"], { seed: 12 });
    const { Lin, Kai, relays, start, until } = town;
    await start(Lin);
    await start(Kai);
    const group = await setsUp(town, Lin);
    const line = await lineFrom(town, Lin, group, KAI);
    relays.off.set(Lin, off);
    await pastes(town, Kai, line);
    await until(`${off}`, async () => (await says(town, Kai, group)).startsWith("This line is too old"));
    assert.equal(keysAt(Lin, group, KAI).length, 0);
    for (const person of [Lin, Kai]) await town.close(person);
  }
});

test("a line that isn't whose it seems: another one's name for the creator, another group, another place, a key that has a place already", async (t) => {
  const town = await townOf(t, ["Lin", "Kai", "Rui"], { seed: 13 });
  const { Lin, Kai, Rui, relays, start, until } = town;
  for (const person of [Lin, Kai, Rui]) await start(person);
  const group = await setsUp(town, Lin);
  const other = await setsUp(town, Lin, { name: "Garden club" });
  const [creator, first] = [groupAt(Lin, group).me, groupAt(Lin, group).running.store.items.get(group) ?? ""];

  // Somebody who knows the group writes a line in their own name, and hands over the group's real first item.
  const eve = secretOf(66);
  await pastes(town, Kai, writeLine({ ...partsOf(await lineFrom(town, Lin, group, KAI)), creator: publicKeyOf(eve) }));
  sends(town, groupAt(Kai, group).me, first, itemOf({ type: "joined", group, content: { seat: KAI, key: groupAt(Kai, group).me } }, eve, relays.date()));
  await relays.pass(2 * MINUTE);
  assert.ok(groupAt(Kai, group).known === null && !groupAt(Kai, group).running.items.has(group), "the group is taken only from the line's maker");

  // The secret of a line for one group, in a line for the other. And for another place.
  const secret = partsOf(await lineFrom(town, Lin, group, KAI));
  const wrong = groupAt(Lin, other).me;
  sends(town, wrong, writeKnock({ group: other, seat: KAI, secret: secret.secret }, eve, relays.date()), writeKnock({ group, seat: KAI, secret: secret.secret }, eve, relays.date()));
  sends(town, creator, writeKnock({ group, seat: 0, secret: secret.secret }, eve, relays.date()));
  await relays.pass(2 * MINUTE);
  assert.deepEqual([keysAt(Lin, other, KAI).length, keysAt(Lin, group, KAI).length, keysAt(Lin, group, 0).length], [0, 0, 1]);

  // Kai gets the right one. Then Kai's key brings the line for Rui's place, which no Ringi does.
  await pastes(town, Kai, writeLine(secret));
  await until("Kai is in", () => isIn(Kai, group));
  const ruis = await lineFrom(town, Lin, group, RUI);
  assert.equal(linesIn(await town.ask(Kai, "join", { line: ruis })), "This Ringi is in this group already, as Kai, and the line is for somebody else. They need a Ringi of their own, on their own computer.");
  sends(town, creator, writeKnock({ group, seat: RUI, secret: partsOf(ruis).secret }, secretIn(Kai, group), relays.date()));
  await relays.pass(2 * MINUTE);
  assert.deepEqual([keysAt(Lin, group, KAI).length, keysAt(Lin, group, RUI).length], [1, 0]);
  await pastes(town, Rui, ruis);
  await until("the line still works for Rui", () => isIn(Rui, group));
});

test("somebody speaks in Lin's name to Kai, who waits: nothing of it counts", async (t) => {
  const town = await townOf(t, ["Lin", "Kai"], { seed: 14 });
  const { Lin, Kai, close, relays, start, until } = town;
  await start(Lin);
  const group = await setsUp(town, Lin);
  const line = await lineFrom(town, Lin, group, KAI);
  const lin = secretIn(Lin, group);
  await close(Lin);
  await start(Kai);
  await pastes(town, Kai, line);
  const { me } = groupAt(Kai, group);
  const [eve, its] = [secretOf(66), nameOf(partsOf(line).secret)];
  for (const turned of ["used", "old", "replaced"] as const) sends(town, me, writeAnswer({ group, line: its, turned }, eve, relays.date()));
  // By Lin's own Ringi, but about another line, which Kai had pasted before this one.
  sends(town, me, writeAnswer({ group, line: nameOf("0".repeat(32)), turned: "used" }, lin, relays.date()));
  // With Lin's own name under it, and a signature that isn't Lin's.
  sends(town, me, writeAnswer({ group, line: its, turned: "used" }, eve, relays.date()).replace(publicKeyOf(eve), partsOf(line).creator));
  sends(town, me, itemOf({ type: "joined", group, content: { seat: KAI, key: me } }, eve, relays.date()));
  await relays.pass(3 * MINUTE);
  assert.match(await says(town, Kai, group), /^Waiting for Lin's Ringi/);
  assert.equal(groupAt(Kai, group).running.items.size, 0);
  await start(Lin);
  await until("Kai is in", () => isIn(Kai, group));
});

test("Lin's Ringi tells two members different things: once the lists have gone round, all see the same", async (t) => {
  const town = await townOf(t, ["Lin", "Kai", "Rui"], { seed: 15 });
  const { Lin, Kai, Rui, relays, start, until } = town;
  for (const person of [Lin, Kai, Rui]) await start(person);
  const group = await setsUp(town, Lin);
  for (const [person, seat] of [[Kai, KAI], [Rui, RUI]] as const) await pastes(town, person, await lineFrom(town, Lin, group, seat));
  await until("both are in", () => [Kai, Rui].every((person) => isIn(person, group) && textsOf(person, group).length === 4));
  const content = groupAt(Lin, group).known!.group;
  const [lin, stranger] = [secretIn(Lin, group), publicKeyOf(secretOf(67))];
  await town.close(Lin);
  const version = (name: string): string => itemOf({ type: "group", group, content: { ...content, version: 2, name } }, lin, relays.date());
  sends(town, groupAt(Kai, group).me, version("For Kai"), itemOf({ type: "joined", group, content: { seat: RUI, key: stranger } }, lin, relays.date()));
  sends(town, groupAt(Rui, group).me, version("For Rui"));
  await until("each has only what was meant for them", () => groupAt(Kai, group).known?.group.name === "For Kai" && groupAt(Rui, group).known?.group.name === "For Rui", 30 * SECOND);
  // Nothing is open in the group, so the lists go round when somebody's Ringi starts. Lin's own is never there again.
  // On a chain blocks come all the time, and the lists go by their dates.
  await relays.pass(10 * MINUTE);
  town.chain.mine(60);
  await relays.pass(2 * MINUTE);
  await town.close(Kai);
  await start(Kai);
  await until("both have all of it", () => textsOf(Kai, group).length === 7 && textsOf(Rui, group).length === 7);
  assert.equal(groupAt(Kai, group).known?.group.name, groupAt(Rui, group).known?.group.name);
  assert.deepEqual(keysAt(Kai, group, RUI), keysAt(Rui, group, RUI));
  assert.equal(keysAt(Kai, group, RUI).length, 2, "and both see the key that Lin has let in without a word to Rui");
});

test("all that Lin's Ringi has sent to Kai gets lost: Kai's Ringi goes on telling Lin's that it has nothing, and gets it", async (t) => {
  const town = await townOf(t, ["Lin", "Kai"], { seed: 18 });
  const { Lin, Kai, close, relays, start, until } = town;
  await start(Lin);
  await start(Kai);
  const group = await setsUp(town, Lin);
  await pastes(town, Kai, await lineFrom(town, Lin, group, KAI));
  await relays.pass(200);
  await close(Kai);
  await until("Lin has let Kai in", () => keysAt(Lin, group, KAI).length === 1);
  await relays.pass(2 * MINUTE);
  for (const keeper of relays.keepers) keeper.forget();
  await start(Kai);
  await until("Kai is in", () => isIn(Kai, group), 60 * MINUTE);
});

test("300 strangers knock over the relays with guessed secrets, some with the largest letters there are: Kai gets in all the same", async (t) => {
  const town = await townOf(t, ["Lin", "Kai"], { seed: 16 });
  const { Lin, Kai, relays, start, until } = town;
  await start(Lin);
  await start(Kai);
  const group = await setsUp(town, Lin);
  const { me } = groupAt(Lin, group);
  const line = await lineFrom(town, Lin, group, KAI);
  sends(town, me, ...Array.from({ length: 300 }, (_, i) => (i % 3 === 0 ? "x".repeat(40_000) : writeKnock({ group, seat: KAI, secret: i.toString(16).padStart(32, "0") }, strangerOf(i), relays.date()))));
  await pastes(town, Kai, line);
  await until("Kai is in", () => isIn(Kai, group));
  assert.equal(groupAt(Lin, group).running.items.size, 3);
});

test("the line, its secret and the chat's address stand in no log, no error, no answer but the one for it, and no file's name", async (t) => {
  const town = await townOf(t, ["Lin", "Kai"], { seed: 17 });
  const { Lin, Kai, ask, faults, relays, start, until } = town;
  const logged: string[] = [];
  let isBroken = false;
  const strange = (person: Neighbor) =>
    start(person, Infinity, (outside) => ({
      ...outside,
      log: (text) => void logged.push(text),
      disk: between(outside.disk!, (call, path) => (isBroken && call === "write" && /items$|notes$/.test(path) ? { error: new Error("something that nobody has thought of") } : null)),
      nodes: { ...outside.nodes, newestBlocks: () => (isBroken ? Promise.reject(new Error("nor of this")) : outside.nodes.newestBlocks()) },
    }));
  await strange(Lin);
  await strange(Kai);
  const token = "aVerySecretToken";
  const chat = `https://discord.com/api/webhooks/333333333333333333/${token}`;
  const group = await setsUp(town, Lin, { chat });
  const line = await lineFrom(town, Lin, group, KAI);
  const answers: unknown[] = [];
  const asks = async (): Promise<void> => {
    for (const person of [Lin, Kai]) {
      answers.push(await ask(person, "groups", {}), await ask(person, "people", { group }), await ask(person, "compare", { group, what: "group", address: line }));
      answers.push(await ask(person, "join", { line }), await ask(person, "join", { line: `${line}x` }), await ask(person, "join", { line: line.replace(/.$/, "") }), await ask(person, "forNeuron", { group }));
    }
  };
  isBroken = true;
  await asks();
  await relays.pass(3 * MINUTE);
  await asks();
  isBroken = false;
  await asks();
  await until("Kai is in", () => isIn(Kai, group));
  isBroken = true;
  await asks();
  answers.push(await ask(Lin, "takeOut", { group, key: groupAt(Kai, group).me }), await ask(Lin, "invite", { group, seat: KAI }));
  await relays.pass(12 * MINUTE);
  isBroken = false;
  assert.ok(logged.length > 0, "something was logged");
  const names: string[] = [];
  for (const { data, disk } of [Lin, Kai]) for (const folder of await disk.readdir(data)) names.push(folder, ...(await disk.readdir(`${data}/${folder}`)));
  const all = JSON.stringify([logged, faults, answers, names, Lin.life.calls, Kai.life.calls]);
  const { secret } = partsOf(line);
  for (const [what, each] of [["the line", line.slice(0, 40)], ["its end", line.slice(-20)], ["the secret", secret], ["the chat", token]] as const) assert.ok(!all.includes(each), what);
});
