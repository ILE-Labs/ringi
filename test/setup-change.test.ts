// What changes in a group once it's there: somebody's Ringi is taken out and stays out, whatever the disk loses; a new line
// begins anew with a new key; and a new version of the group reaches everybody.

import assert from "node:assert/strict";
import { join } from "node:path";
import { after, test } from "node:test";

import { writeItem } from "../src/group/index.ts";
import { KEPT } from "../src/post/wrap.ts";
import type { ChangeForm } from "../src/program/setup-calls.ts";
import { readLine } from "../src/setup/line.ts";
import { writeKnock } from "../src/setup/letters.ts";
import { closeAll } from "./chain/servers.ts";
import { ask as askFor, requestIn } from "./run/people.ts";
import { HOUR, MINUTE, SECOND } from "./run/relays.ts";
import { between, failure, flushing } from "./store/disk.ts";
import { groupAt, isIn, isSame, lineFrom, linesIn, pastes, peopleAt, secretIn, sends, setsUp, textsOf, townOf, type Neighbor, type Town } from "./setup/town.ts";

after(closeAll);

const [LIN, KAI, RUI] = [0, 1, 2] as const;
const keyOf = (person: Neighbor, group: string): string => groupAt(person, group).me;
const isOut = (person: Neighbor, group: string, key: string): boolean => groupAt(person, group).known?.removed.includes(key) ?? false;
const holdAll = (all: readonly Neighbor[], group: string) => (): boolean => new Set(all.map((person) => JSON.stringify(textsOf(person, group)))).size === 1;
const says = async ({ ask }: Town, person: Neighbor, group: string): Promise<string> => linesIn(await ask(person, "people", { group }));

/** Lin has set the group up, and the others are in. */
async function together(town: Town, Lin: Neighbor, ...others: readonly (readonly [Neighbor, number])[]): Promise<string> {
  const { start, until } = town;
  await start(Lin);
  const group = await setsUp(town, Lin);
  for (const [person, seat] of others) {
    await start(person);
    await pastes(town, person, await lineFrom(town, Lin, group, seat));
    await until(`${person.name} is in`, () => isIn(person, group));
  }
  return group;
}
/** This disk with the last line of its items damaged that has this type. */
function loses({ disk, data }: Neighbor, group: string, type: "removed" | "joined"): void {
  const path = join(data, group, "items");
  const lines = disk.bytesOf(path).toString().split("\n");
  const at = lines.findLastIndex((line) => line.includes(String.raw`\"type\":\"${type}\"`));
  assert.ok(at > 0, "the item is there");
  lines[at] = lines[at]!.replace(/"sig":"(.)/, (_, digit: string) => `"sig":"${digit === "0" ? "1" : "0"}`);
  disk.put(path, Buffer.from(lines.join("\n")));
}

test("Kai's computer is taken out: all read it, what Kai has asked for still counts, and with a new line Kai begins anew with a new key", async (t) => {
  const town = await townOf(t, ["Lin", "Kai", "Rui"]);
  const { Lin, Kai, Rui, all, ask, close, relays, start, until } = town;
  const group = await together(town, Lin, [Kai, KAI], [Rui, RUI]);
  await relays.pass(2 * MINUTE);
  const request = await relays.during(askFor(groupAt(Kai, group).running.program, {}, "Before"));
  await until("all have it", holdAll(all, group));
  const old = keyOf(Kai, group);
  assert.equal(linesIn(await ask(Kai, "takeOut", { group, key: keyOf(Rui, group) })), "Only the Ringi that set the group up can do this, and that's another one. Nothing was changed.");
  assert.match(linesIn(await ask(Lin, "takeOut", { group, key: keyOf(Lin, group) })), /^There's no such place/);
  assert.equal((await ask(Lin, "takeOut", { group, key: old })).outcome, "done");
  const { length } = textsOf(Lin, group);
  assert.equal((await ask(Lin, "takeOut", { group, key: old })).outcome, "done");
  assert.equal(textsOf(Lin, group).length, length, "the second press does nothing");
  await until("all have read it, Kai too", () => all.every((person) => isOut(person, group, old)));
  await until("Lin's disk says that Kai has heard it", () => JSON.stringify(groupAt(Lin, group).running.store.notes.get(`out ${old}`)) === '{"isTold":true}');
  assert.match(await says(town, Kai, group), /You were Kai\n[^]*This Ringi was taken out of the group\. Nothing can be asked for or signed here any more\./);
  assert.match(await says(town, Rui, group), /Taken out /);
  for (const person of all) assert.equal(requestIn(groupAt(person, group).running.program, request).state, "open");
  await assert.rejects(relays.during(askFor(groupAt(Kai, group).running.program, {}, "Afterwards")), "whoever is out can't ask");

  for (const count of [1, 2]) {
    const before = keyOf(Kai, group);
    await pastes(town, Kai, await lineFrom(town, Lin, group, KAI));
    await until(`Kai is in again, ${count}`, () => isIn(Kai, group) && holdAll(all, group)());
    const now = keyOf(Kai, group);
    assert.notEqual(now, before);
    isSame(all, group, [1, 1, 1]);
    assert.deepEqual((await Kai.disk.readdir(Kai.data)).sort(), [group, ...Array.from({ length: count }, (_, i) => `${group}.old-${i + 1}`)]);
    assert.ok(Kai.disk.bytesOf(join(Kai.data, `${group}.old-${count}`, "items")).length > 0, "nothing is deleted");
    if (count === 1) {
      assert.equal((await ask(Lin, "takeOut", { group, key: now })).outcome, "done");
      await until("Kai has read it", () => isOut(Kai, group, now));
    }
  }
  // Under the other names nobody opens them.
  await close(Kai);
  await start(Kai);
  await until("it's read", () => isIn(Kai, group));
  assert.equal(linesIn(Kai.groups?.cards()).split("\n").length, 2);
});

test("a line for Kai's place is still out when Kai's computer is taken out: nobody gets in with it any more, and Rui does with theirs", async (t) => {
  const town = await townOf(t, ["Lin", "Kai", "Rui"], { seed: 7 });
  const { Lin, Kai, Rui, ask, start, until } = town;
  const group = await together(town, Lin, [Kai, KAI]);
  const [unused, ruis] = [await lineFrom(town, Lin, group, KAI), await lineFrom(town, Lin, group, RUI)];
  const key = keyOf(Kai, group);
  assert.equal((await ask(Lin, "takeOut", { group, key })).outcome, "done");
  await until("Kai has read it", () => isOut(Kai, group, key));
  // Whoever has that computer has read the other line there, too.
  await pastes(town, Kai, unused);
  await until("it says why not", async () => (await says(town, Kai, group)).includes("This line is too old"));
  assert.equal(groupAt(Lin, group).known?.members[KAI]?.keys.length, 0);
  await start(Rui);
  await pastes(town, Rui, ruis);
  await until("Rui is in", () => isIn(Rui, group));
});

test("Lin's disk loses that Kai is out, but not the note: Kai stays out, before anybody has said a word and with no relay there", async (t) => {
  const town = await townOf(t, ["Lin", "Kai"], { seed: 2 });
  const { Lin, Kai, ask, close, relays, start, until } = town;
  const group = await together(town, Lin, [Kai, KAI]);
  const key = keyOf(Kai, group);
  assert.equal((await ask(Lin, "takeOut", { group, key })).outcome, "done");
  await until("Kai has read it", () => isOut(Kai, group, key));
  const next = await lineFrom(town, Lin, group, KAI);
  await close(Lin);
  loses(Lin, group, "removed");
  relays.network(Lin, false);
  await start(Lin);
  await until("Kai is out", () => isIn(Lin, group) && isOut(Lin, group, key), MINUTE);
  assert.equal(groupAt(Lin, group).running.program.facts().heard, null, "nobody has said it to Lin's Ringi");
  relays.network(Lin, true);
  // With the key that's out no line helps. Ringi itself never tries it.
  const line = readLine(next);
  assert.ok(typeof line !== "string");
  sends(town, line.creator, writeKnock({ group, seat: KAI, secret: line.secret }, secretIn(Kai, group), relays.date()));
  await relays.pass(5 * MINUTE);
  assert.ok(isOut(Lin, group, key) && groupAt(Lin, group).known?.members[KAI]?.keys.length === 0);
  // And that hasn't used the line up. Pasted into Kai's Ringi, it's for a new key.
  await pastes(town, Kai, next);
  await until("Kai is in with a new key", () => isIn(Kai, group) && keyOf(Kai, group) !== key);
});

for (const lost of [["removed"], ["removed", "joined"]] as const) test(`the same with a disk that's slow, and full for a moment, and has lost ${lost.join(" and ")}: Kai doesn't get in through that gap, nor what Kai has written since`, async (t) => {
  // Each time another one of the writes to the items fails, until there are fewer than that.
  for (let [nth, writes] = [1, 1]; writes >= nth; nth += 1) {
    writes = 0;
    const town = await townOf(t, ["Lin", "Kai"], { seed: 6 });
    const { Lin, Kai, ask, close, relays, start, until } = town;
    const group = await together(town, Lin, [Kai, KAI]);
    const { me: key } = groupAt(Kai, group);
    const secret = secretIn(Kai, group);
    assert.equal((await ask(Lin, "takeOut", { group, key })).outcome, "done");
    await until("Kai has read it", () => isOut(Kai, group, key));
    await close(Lin);
    // Kai's Ringi is one that writes all the same.
    const late = writeItem({ type: "refused", group, content: { request: "ab".repeat(32) } }, secret, relays.date());
    assert.ok(late.outcome === "written");
    sends(town, groupAt(Kai, group).known!.creator, late.text);
    for (const type of lost) loses(Lin, group, type);
    let wasIn = false;
    relays.watches.push(() => {
      const here = Lin.groups?.here(group) ?? null;
      if (here === null || "outcome" in here) return;
      wasIn ||= here.running.items.has(late.item.id);
      // Before the first word about it is on the disk again, this Ringi knows only that Kai had come in, if that.
      if (lost.length === 2) wasIn ||= (here.known?.members[KAI]?.keys.length ?? 0) > 0;
    });
    await start(Lin, Infinity, (outside) => ({
      ...outside,
      disk: flushing(
        between(outside.disk!, (call, path) => {
          if (call !== "write" || !path.endsWith("items")) return null;
          writes += 1;
          return writes === nth ? { error: failure("ENOSPC") } : null;
        }),
        (_, sync) => relays.wait(2 * SECOND).then(sync),
      ),
    }));
    await until("Kai is out", () => isIn(Lin, group) && isOut(Lin, group, key));
    await relays.pass(5 * MINUTE);
    assert.ok(!wasIn, `write ${nth} of ${writes}`);
    assert.ok(!groupAt(Lin, group).running.items.has(late.item.id), "what was written afterwards isn't here");
    assert.equal(groupAt(Lin, group).known?.members[KAI]?.keys.length, 0);
    for (const person of [Lin, Kai]) await close(person);
    t.diagnostic(`write ${nth} of ${writes} failed`);
  }
});

test("a new version of the group: other names, one more who can ask, another link to the chat. The signers stay", async (t) => {
  const town = await townOf(t, ["Lin", "Kai"], { seed: 3 });
  const { Lin, Kai, all, ask, until } = town;
  const group = await together(town, Lin, [Kai, KAI]);
  const { change: form } = await peopleAt(town, Lin, group);
  assert.ok(form !== null && (await peopleAt(town, Kai, group)).change === null);
  const changes = async (changed: ChangeForm, person = Lin) => ask(person, "change", { group, form: changed });
  const { length } = textsOf(Lin, group);
  assert.equal((await changes(form)).outcome, "done");
  assert.equal(textsOf(Lin, group).length, length, "nothing was changed, so there's no new version");
  assert.match(linesIn(await changes(form, Kai)), /^Only the Ringi that set the group up/);
  assert.match(linesIn(await changes({ ...form, people: form.people.slice(1) })), /A place in the group stays there/);
  assert.match(linesIn(await changes({ ...form, name: "" })), /Give the group a name/);
  const news = async (person: Neighbor): Promise<string> => linesIn(await town.relays.during(person.groups!.of(group)!.view({ open: null })));
  assert.equal((await changes({ ...form, chat: "https://discord.com/api/webhooks/111111111111111111/abcd" })).outcome, "done");
  await until("both have the first link", () => all.every((person) => groupAt(person, group).known?.group.version === 2));
  assert.doesNotMatch(await news(Kai), /a new link/, "the first one takes nobody's place");
  const chat = "https://discord.com/api/webhooks/222222222222222222/efgh";
  const next: ChangeForm = { name: "Garden club", people: [...form.people.map((each) => (each.name === "Kai" ? { ...each, name: "Kai Lee" } : each)), { name: "Tom", chat: "" }], chat };
  assert.equal((await changes(next)).outcome, "done");
  await until("both have it", () => all.every((person) => groupAt(person, group).known?.group.version === 3));
  for (const person of all) {
    const { name, people, chat: end } = await peopleAt(town, person, group);
    assert.equal(linesIn(name), "Garden club");
    assert.deepEqual(people.map((each) => linesIn(each.name)), ["Lin", "Kai Lee", "Rui", "Tom"]);
    assert.equal(end, "efgh");
    assert.deepEqual(groupAt(person, group).known?.members.map(({ signer }) => signer !== null), [true, true, false, false]);
  }
  // Whoever writes into the old link isn't heard any more: everybody but Lin reads that it's another one.
  assert.match(await news(Kai), /Lin has given the group's chat a new link, on \d+ \w+\./);
  assert.doesNotMatch(await news(Lin), /a new link/);
  // Whoever is new gets a line like everybody else.
  assert.match(await lineFrom(town, Lin, group, 3), /^ringi1/);
});

test("Lin's program is killed at any moment while Kai is taken out: at the next start Kai is out, or Lin presses once more", { timeout: 900_000 }, async (t) => {
  let done = 0;
  const run = async (last: number): Promise<number> => {
    const town = await townOf(t, ["Lin", "Kai"], { seed: 4 });
    const { Lin, Kai, all, ask, close, kill, relays, start, until } = town;
    const group = await together(town, Lin, [Kai, KAI]);
    const key = keyOf(Kai, group);
    await until("both have the same", holdAll(all, group));
    await relays.pass(10 * SECOND);
    const { life } = Lin;
    const before = life.calls.length;
    if (last < Infinity) life.endIn(last);
    const isDone = await ask(Lin, "takeOut", { group, key }).then(({ outcome }) => outcome === "done", () => false);
    if (last === Infinity) await until("Kai has heard it", () => isOut(Kai, group, key));
    else await relays.pass(5 * SECOND);
    const calls = life.calls.length - before;
    if (life.isOver) {
      kill(Lin, last % 2 === 0);
      await start(Lin);
      await until("it's read", () => isIn(Lin, group));
      await relays.pass(SECOND);
      if (isDone) assert.ok(isOut(Lin, group, key), "Lin was told that Kai is out");
      done += isDone ? 1 : 0;
      if (!isOut(Lin, group, key)) assert.equal((await ask(Lin, "takeOut", { group, key })).outcome, "done");
    }
    await until("both know it", () => all.every((person) => isOut(person, group, key)));
    for (const person of all) await close(person);
    return calls;
  };
  const calls = Math.min(40, await run(Infinity));
  for (let last = 1; last <= calls; last += 1) await run(last);
  t.diagnostic(`${calls} moments, after ${done} of them Lin had been told that it's done`);
});

test("the relays take Kai's message and lose it: an hour later it's there again, and nobody has to start anything", async (t) => {
  const town = await townOf(t, ["Lin", "Kai"], { seed: 5 });
  const { Lin, Kai, close, relays, start, until } = town;
  await start(Lin);
  const group = await setsUp(town, Lin);
  const line = await lineFrom(town, Lin, group, KAI);
  await close(Lin);
  await start(Kai);
  await pastes(town, Kai, line);
  const sent = () => relays.keepers.map(({ handedIn }) => handedIn.filter(({ kind }) => kind === KEPT).length);
  await until("it's at the relays", () => sent().every((count) => count > 0));
  await relays.pass(MINUTE);
  const before = sent();
  for (const keeper of relays.keepers) keeper.forget();
  await relays.pass(HOUR - 5 * MINUTE);
  assert.deepEqual(sent(), before, "not before the hour is over");
  await relays.pass(10 * MINUTE);
  assert.deepEqual(sent(), before.map((count) => count + 1));
  await start(Lin);
  await until("Kai is in", () => isIn(Kai, group));
  assert.equal(groupAt(Lin, group).known?.members[LIN]?.keys.length, 1);
});
