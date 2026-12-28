// One of them sets a group up, sends somebody one line, and both hold the same group: whoever's Ringi is open when, and
// whatever ends in the middle.

import assert from "node:assert/strict";
import { after, test } from "node:test";

import { settingsForNeuron } from "../src/neuron/index.ts";
import { LINE_WORKS } from "../src/setup/notes.ts";
import { readLine } from "../src/setup/line.ts";
import type { GroupForm, People } from "../src/program/setup-calls.ts";
import { closeAll } from "./chain/servers.ts";
import { addressOf } from "./chain.ts";
import { Random } from "./random.ts";
import { MINUTE, SECOND } from "./run/relays.ts";
import { addressOfKey, formFor, groupAt, linesIn, townOf, type Neighbor, type Town } from "./setup/town.ts";

after(closeAll);

const [LIN, KAI] = [0, 1] as const;

async function setsUp({ ask, relays }: Town, person: Neighbor, changes: Partial<GroupForm> = {}): Promise<string> {
  const plan = await ask(person, "plan", formFor(relays, changes));
  assert.ok(plan.outcome === "plan", linesIn(plan));
  const made = await ask(person, "setUp", { draft: plan.draft });
  assert.ok(made.outcome === "here", linesIn(made));
  return made.group;
}
async function lineFrom({ ask }: Town, person: Neighbor, group: string, seat: number): Promise<string> {
  const made = await ask(person, "invite", { group, seat });
  assert.ok(made.outcome === "line", linesIn(made));
  return made.line;
}
async function pastes({ ask }: Town, person: Neighbor, line: string): Promise<void> {
  assert.equal((await ask(person, "join", { line })).outcome, "here");
}
const isIn = ({ groups }: Neighbor, group: string): boolean => {
  const here = groups?.here(group) ?? null;
  return here !== null && !("outcome" in here) && here.seat !== null;
};
const textsOf = (person: Neighbor, group: string): string[] => groupAt(person, group).running.texts().sort();
/** Both hold the same items, and at each place there are as many keys. */
function isSame(all: readonly Neighbor[], group: string, keys: readonly number[]): void {
  for (const person of all) {
    assert.deepEqual(textsOf(person, group), textsOf(all[0]!, group), `${person.name} holds what ${all[0]?.name} holds`);
    assert.deepEqual(groupAt(person, group).known?.members.map((member) => member.keys.length), keys);
  }
}
async function peopleAt({ ask }: Town, person: Neighbor, group: string): Promise<People> {
  const people = await ask(person, "people", { group });
  assert.ok(people.outcome === "people", linesIn(people));
  return people;
}

test("whoever has Neuron's settings file sets a group up and sends one line, and both hold the same group", async (t) => {
  const town = await townOf(t, ["Lin", "Kai"]);
  const { Lin, Kai, all, ask, close, relays, settings, start, until } = town;
  for (const person of all) await start(person);
  const file = settingsForNeuron([{ group: settings, name: "Treasury" }]);
  assert.ok(file.outcome === "written");
  const found = await ask(Lin, "settings", {}, file.file);
  assert.ok(found.outcome === "settings" && found.groups.length === 1);
  const { form } = found.groups[0]!;
  assert.ok(form !== null && form.name === "Treasury" && form.threshold === "2" && form.people.length === 2);
  const people = [...form.people.map((each, i) => ({ ...each, name: ["Lin", "Kai"][i] ?? "" })), { name: "Rui", address: "", chat: "" }];
  const plan = await ask(Lin, "plan", { ...form, people, me: LIN, relays: formFor(relays).relays });
  assert.ok(plan.outcome === "plan", linesIn(plan));
  // Pressed twice, at the same moment.
  const [first, second] = await Promise.all([ask(Lin, "setUp", { draft: plan.draft }), ask(Lin, "setUp", { draft: plan.draft })]);
  assert.ok(first.outcome === "here");
  assert.deepEqual(first, second);
  const { group } = first;
  assert.equal(linesIn((await ask(Lin, "groups", {}) as { groups: unknown }).groups).includes("Treasury\nYou are Lin"), true);
  const forNeuron = await ask(Lin, "forNeuron", { group });
  assert.ok(forNeuron.outcome === "file" && forNeuron.text === new TextDecoder().decode(file.file) && /^multisig-config_[0-9a-f]{4}\.json$/.test(forNeuron.name));

  const line = await lineFrom(town, Lin, group, KAI);
  assert.match(linesIn(await peopleAt(town, Lin, group)), /Kai\nK\nSigns\n[^]*Has a line that works until /);
  assert.equal(linesIn(await ask(Lin, "join", { line })), "This line comes from this very Ringi. Send it to the person that it's for: they paste it into their own.");
  // It came in a chat message, and the chat has broken it.
  await pastes(town, Kai, `Hi Kai, this is for you:\n${line.slice(0, 50)}\n${line.slice(50)}\nSee you!`);
  const waiting = await ask(Kai, "people", { group });
  assert.ok(waiting.outcome === "waiting" && linesIn(waiting).startsWith("Waiting for Lin's Ringi. It has to be open once."), linesIn(waiting));
  await until("Kai is in", () => isIn(Kai, group));
  await until("Lin knows that Kai knows it", () => textsOf(Kai, group).length === textsOf(Lin, group).length);
  isSame(all, group, [1, 1, 0]);
  const [lins, kais] = [await peopleAt(town, Lin, group), await peopleAt(town, Kai, group)];
  assert.equal(linesIn(kais.me), "You are Kai");
  assert.match(lins.people[KAI]!.computers[0]!.text, /^Joined /);
  assert.equal(linesIn(lins.people[KAI]!.state), "");
  // Once Kai is in, the same line does nothing more there.
  await pastes(town, Kai, line);
  isSame(all, group, [1, 1, 0]);

  // What each of them compares with their Neuron.
  const its = async (person: Neighbor, what: "own" | "group", address: string) => linesIn(await ask(person, "compare", { group, what, address }));
  assert.match(await its(Kai, "own", addressOfKey(11)), /^Not the same: the group has another address for you/);
  assert.match(await its(Kai, "group", addressOfKey(12)), /^Not the same: Neuron shows another group/);
  assert.match(await its(Kai, "own", "ckt1"), /^This isn't a whole CKB address/);
  assert.deepEqual((await peopleAt(town, Kai, group)).proofs.map(({ isDone }) => isDone), [false, false]);
  assert.match(await its(Kai, "own", ` ${addressOfKey(12)} `), /^The same: the group has your key/);
  assert.match(await its(Kai, "group", addressOf(settings.lock)), /^The same: Neuron and Ringi have the same group/);
  await close(Kai);
  await start(Kai);
  await until("Kai's Ringi has read it", () => isIn(Kai, group));
  assert.deepEqual((await peopleAt(town, Kai, group)).proofs.map(({ isDone }) => isDone), [true, true]);

  // The secret is on nobody's disk but, until Kai was in, on Kai's.
  const read = readLine(line);
  assert.ok(typeof read !== "string");
  for (const name of ["items", "notes", "key"]) assert.ok(!Lin.disk.bytesOf(`${Lin.data}/${group}/${name}`).toString().includes(read.secret), name);
});

test("their Ringis are never open at the same moment, and Kai gets in all the same", async (t) => {
  const town = await townOf(t, ["Lin", "Kai"]);
  const { Lin, Kai, all, ask, close, relays, start, until } = town;
  await start(Lin);
  const group = await setsUp(town, Lin);
  const line = await lineFrom(town, Lin, group, KAI);
  await close(Lin);
  await start(Kai);
  await pastes(town, Kai, line);
  const knocks = () => relays.keepers.every(({ handedIn }) => handedIn.length > 0);
  await until("Kai's message is at the relays", knocks);
  await close(Kai);
  await start(Lin);
  await until("Lin has let Kai in", () => (groupAt(Lin, group).known?.members[KAI]?.keys.length ?? 0) === 1);
  await relays.pass(MINUTE);
  await close(Lin);
  await start(Kai);
  assert.match(linesIn(await ask(Kai, "groups", {})), /A group that Lin has set up\nWaiting for Lin's Ringi/);
  await until("Kai is in", () => isIn(Kai, group));
  await start(Lin);
  await until("both have the same", () => textsOf(Kai, group).length === textsOf(Lin, group).length);
  isSame(all, group, [1, 1, 0]);
});

test("a line that somebody else has used, one that's too old and one with a newer one after it: Kai hears which, and what to do", async (t) => {
  const town = await townOf(t, ["Lin", "Kai", "Rui"]);
  const { Lin, Kai, Rui, all, ask, later, relays, start, until } = town;
  for (const person of all) await start(person);
  const group = await setsUp(town, Lin);
  const says = async (person: Neighbor) => linesIn(await ask(person, "people", { group })).split("\n")[0] ?? "";

  const first = await lineFrom(town, Lin, group, KAI);
  const second = await lineFrom(town, Lin, group, KAI);
  await pastes(town, Kai, first);
  await until("the first is told off", async () => (await says(Kai)).includes("has made a newer line for you"));
  await later(LINE_WORKS + 2 * MINUTE);
  await pastes(town, Kai, second);
  await until("the second is too old", async () => (await says(Kai)).startsWith("This line is too old"));

  // Somebody reads the third, and is faster.
  const third = await lineFrom(town, Lin, group, KAI);
  await pastes(town, Rui, third);
  await until("somebody has Kai's place", () => isIn(Rui, group));
  await pastes(town, Kai, third);
  await until("Kai knows", async () => (await says(Kai)).startsWith("Another Ringi has used this line before yours."));
  assert.equal(groupAt(Lin, group).known?.members[KAI]?.keys.length, 1);

  // It stays so after a start, and a new line helps.
  await town.close(Kai);
  await start(Kai);
  await until("it's read", () => Kai.groups?.here(group) !== null && !("outcome" in (Kai.groups?.here(group) ?? {})));
  assert.match(await says(Kai), /^Another Ringi has used this line/);
  // Lin's clock is a year ahead when the next line is made, and stays so.
  relays.off.set(Lin, 365 * LINE_WORKS);
  await pastes(town, Kai, await lineFrom(town, Lin, group, KAI));
  await until("Kai is in", () => isIn(Kai, group));
});

/** Runs this once without an end, and then ends somebody's program in the middle of each call that it made. */
async function atEachCall(run: (last: number, isPower: boolean) => Promise<number>): Promise<number> {
  const calls = await run(Infinity, false);
  for (let last = 1; last <= calls; last += 1) await run(last, last % 2 === 0);
  return calls;
}

test("Lin's program is killed at any moment while Kai is let in: Kai gets in once, and Lin's disk says who used the line", { timeout: 900_000 }, async (t) => {
  const count = await atEachCall(async (last, isPower) => {
    const town = await townOf(t, ["Lin", "Kai"], { seed: 3 });
    const { Lin, Kai, all, close, kill, relays, start, until } = town;
    await start(Lin);
    const group = await setsUp(town, Lin);
    const line = await lineFrom(town, Lin, group, KAI);
    await close(Lin);
    await start(Kai);
    await pastes(town, Kai, line);
    await until("Kai's message is at the relays", () => relays.keepers.every(({ handedIn }) => handedIn.length > 0));
    await start(Lin, last);
    const { life } = Lin;
    await until("Lin's program has ended, or Kai is in", () => life.isOver || (isIn(Kai, group) && textsOf(Kai, group).length === 3));
    const { length } = life.calls;
    if (life.isOver) {
      kill(Lin, isPower);
      await relays.pass(10 * SECOND);
      await start(Lin);
    }
    await until("Kai is in", () => isIn(Lin, group) && isIn(Kai, group) && textsOf(Kai, group).length === textsOf(Lin, group).length);
    isSame(all, group, [1, 1, 0]);
    for (const person of all) await close(person);
    return length;
  });
  t.diagnostic(`${count} moments`);
});

test("Kai's program is killed at any moment while the line is pasted and the group comes in: pasted once more, it goes on", { timeout: 900_000 }, async (t) => {
  const count = await atEachCall(async (last, isPower) => {
    const town = await townOf(t, ["Lin", "Kai"], { seed: 4 });
    const { Lin, Kai, all, ask, close, kill, relays, start, until } = town;
    await start(Lin);
    const group = await setsUp(town, Lin);
    const line = await lineFrom(town, Lin, group, KAI);
    await start(Kai, last);
    const { life } = Kai;
    const isOver = async (): Promise<boolean> => {
      if (life.isOver || Kai.groups === null) return true;
      return ask(Kai, "join", { line }).then(() => false, () => true);
    };
    if (!(await isOver())) await until("Kai's program has ended, or Kai is in", () => life.isOver || (isIn(Kai, group) && textsOf(Kai, group).length === 3));
    const { length } = life.calls;
    if (life.isOver) {
      kill(Kai, isPower);
      await relays.pass(10 * SECOND);
      await start(Kai);
      await until("everything there is has been read", () => !linesIn(Kai.groups?.cards()).includes("still reading"));
      // If Kai was told that the line is kept, it still is. Otherwise it's pasted once more.
      if (Kai.groups?.here(group) === null) await pastes(town, Kai, line);
    }
    await until("Kai is in", () => isIn(Kai, group) && textsOf(Kai, group).length === textsOf(Lin, group).length);
    isSame(all, group, [1, 1, 0]);
    for (const person of all) await close(person);
    return length;
  });
  t.diagnostic(`${count} moments`);
});

test("Lin's program is killed at any moment while the group is set up: it's there whole at the next start, or it isn't there", { timeout: 900_000 }, async (t) => {
  let whole = 0;
  const count = await atEachCall(async (last, isPower) => {
    const town = await townOf(t, ["Lin"], { seed: 5 });
    const { Lin, close, kill, start, until } = town;
    await start(Lin, last);
    const made = Lin.groups === null ? null : await setsUp(town, Lin).catch((error: Error) => (assert.equal(error.message, "killed"), null));
    const { life } = Lin;
    const { length } = life.calls;
    if (!life.isOver) {
      await close(Lin);
      return length;
    }
    kill(Lin, isPower);
    await start(Lin);
    await until("everything there is has been read", () => !linesIn(Lin.groups?.cards()).includes("still reading"));
    const cards = Lin.groups!.cards();
    assert.ok(!("outcome" in cards));
    if (made !== null) assert.equal(cards.length, 1);
    for (const { group, me } of cards) {
      whole += 1;
      assert.equal(linesIn(me), "You are Lin");
      assert.equal(textsOf(Lin, group).length, 2);
      await lineFrom(town, Lin, group, KAI);
    }
    // Set up once more, it's there.
    const again = await setsUp(town, Lin);
    assert.ok(isIn(Lin, again));
    await close(Lin);
    return length;
  });
  t.diagnostic(`${count} moments, and the group was there after ${whole}`);
});

test("their programs are stopped, killed and started at random moments, one or both, and each line has let in one key at most", { timeout: 900_000 }, async (t) => {
  for (let seed = 1; seed <= 30; seed += 1) {
    const random = new Random(seed);
    const town = await townOf(t, ["Lin", "Kai"], { seed });
    const { Lin, Kai, all, ask, close, kill, relays, start, until } = town;
    await start(Lin);
    const group = await setsUp(town, Lin);
    const line = await lineFrom(town, Lin, group, KAI);
    let isPasted = false;
    for (let i = 0; i < 12; i += 1) {
      const person = random.pick(all);
      if (person.groups === null) {
        await start(person);
        await relays.pass(random.int(0, 3) * SECOND);
      } else if (random.chance(0.6)) {
        if (random.chance(0.5)) await close(person);
        else kill(person, random.chance(0.5));
      } else if (person === Kai && !isPasted) {
        await ask(Kai, "join", { line });
        isPasted = true;
      }
      await relays.pass(random.int(0, 4000));
    }
    for (const person of all) if (person.groups === null) await start(person);
    if (!isPasted) await ask(Kai, "join", { line });
    await until(`seed ${seed}: Kai is in`, () => isIn(Kai, group) && isIn(Lin, group) && textsOf(Kai, group).length === textsOf(Lin, group).length);
    isSame(all, group, [1, 1, 0]);
    for (const person of all) await close(person);
  }
});
