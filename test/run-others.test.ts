// A group's programs with the whole delivery between them, over relays: what one writes is on the others' disks and
// screens, whatever happens to programs, computers and relays on the way.

import assert from "node:assert/strict";
import { join } from "node:path";
import { after, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { readItem, type Draft } from "../src/group/index.ts";
import { publicKeyOf } from "../src/nostr/event.ts";
import { KEPT, PASSING, wrap } from "../src/post/wrap.ts";
import { deskOf } from "../src/program/desk.ts";
import type { GroupProgram } from "../src/program/group.ts";
import type { Outside } from "../src/program/outside.ts";
import { closeAll } from "./chain/servers.ts";
import { coin, pay } from "./chain/story.ts";
import { messageKey, secretOf } from "./group/items.ts";
import type { Keeper } from "./post/keeper.ts";
import { ask, itemBy, requestIn, seen, signByFile, type Person } from "./run/people.ts";
import { DAY, HOUR, MINUTE, SECOND, villageOf, type Village } from "./run/relays.ts";
import { quickCheck } from "./screens/stage.ts";
import { between, failure, flushing, type MemoryDisk } from "./store/disk.ts";

after(closeAll);

const programOf = ({ name, running }: Person): GroupProgram => {
  assert.ok(running !== null, `${name}'s program runs`);
  return running.program;
};
const reasons = (person: Person): string[] => programOf(person).facts().troubles.map(({ about, reason }) => `${about} ${reason}`);
const holds = ({ running }: Person, id: string): boolean => running!.items.has(id);
const signaturesIn = (person: Person, id: string): number => programOf(person).facts().answer?.outcome === "worked out" ? (requestIn(programOf(person), id).signing?.signed.length ?? 0) : 0;

/** Whether this member is asked right now if somebody paid by hand. */
function isAsked(person: Person): boolean {
  const { answer } = programOf(person).facts();
  if (answer?.outcome !== "worked out") return false;
  return answer.unexplained.length > 0 || answer.requests.some(({ offer }) => offer?.do === "explain");
}
/** Looks at this member's screen at every moment from now on, and counts for how long they're asked. */
function watch({ relays }: Village, person: Person): { asked: number } {
  const count = { asked: 0 };
  let since: number | null = null;
  relays.watches.push(() => {
    const is = person.running !== null && isAsked(person);
    if (since !== null) count.asked += relays.time.now() - since;
    since = is ? relays.time.now() : null;
  });
  return count;
}

/** Something that this member's program has no button for yet: it's written with their key, and their program keeps it. */
async function writes(person: Person, draft: Draft, { relays }: Village): Promise<void> {
  const text = itemBy(person, draft, relays.date());
  const read = readItem(text);
  assert.ok(read.outcome !== "refused" && read.item.type !== "newer");
  assert.equal((await programOf(person).add({ outcome: "written", item: read.item, text })).outcome, "kept");
}

/** A request that everybody has and that waits. If its money goes with a payment that somebody knows nothing of, they're asked about it. */
async function waits({ relays }: Village, first: Person, ...others: readonly Person[]): Promise<void> {
  const id = await ask(programOf(first), { amount: 61_00000000n }, "It can wait");
  await relays.pass(MINUTE, () => others.every((other) => holds(other, id)));
}

/** The first asks, both sign, and it lands. Whoever else is there gets all of it. */
async function payment({ chain, look, relays }: Village, first: Person, second: Person): Promise<string> {
  const id = await ask(programOf(first));
  await signByFile(first, id);
  await relays.pass(MINUTE, () => holds(second, id) && signaturesIn(second, id) === 1);
  await signByFile(second, id);
  for (const blocks of [3, 27]) {
    await relays.pass(5 * SECOND);
    chain.mine(blocks);
    await look(first, second);
  }
  assert.equal(requestIn(programOf(first), id).state, "landed");
  return id;
}

/** A disk that needs a second and a half for each flush. */
const slowDisk = ({ relays }: Village) => (outside: Outside): Outside => ({
  ...outside,
  disk: flushing(between(outside.disk!, () => null), (_, sync) => relays.wait(1.5 * SECOND).then(sync)),
});

/** Nodes that need so long to say what the newest block is. The program waits for that before it connects. */
const slowNodes = ({ relays }: Pick<Village, "relays">) => (outside: Outside): Outside => ({
  ...outside,
  nodes: { ...outside.nodes, newestBlocks: () => relays.wait(400).then(() => outside.nodes.newestBlocks()) },
});

/** What this member's page says: about a payment that nothing explains, and whether "That was by hand" can be pressed for it. */
async function alarmOf(person: Person, { relays }: Village) {
  const desk = deskOf(programOf(person), { check: quickCheck, now: () => relays.date(), zone: "UTC" });
  const view = await desk.view({ open: null });
  assert.ok(view.outcome === "view");
  const [alarm] = view.alarms;
  return { isThere: alarm !== undefined, canSay: alarm?.ways.some(({ isByHand }) => isByHand) ?? false, say: () => desk.byHand({ payment: alarm?.payment ?? "" }) };
}

/** So much later. */
async function later({ chain, relays }: Village, milliseconds: number): Promise<void> {
  chain.late += milliseconds;
  chain.mine();
  await relays.pass(MINUTE);
}

const isSame = (people: readonly Person[]): void =>
  assert.equal(new Set(people.map((person) => seen(programOf(person)))).size, 1, people.map((person) => seen(programOf(person))).join("\n"));

test("one asks, two sign, it lands: over three relays, and all see the same", async (t) => {
  const village = await villageOf(t);
  const { chain, close, look, people, relays, start } = village;
  const [ada, ben, cleo] = people as [Person, Person, Person];
  for (const person of people) await start(person);
  await look(ada, ben, cleo);
  const id = await ask(programOf(ada));
  await relays.pass(MINUTE, () => holds(ben, id) && holds(cleo, id));
  await signByFile(ben, id);
  await relays.pass(MINUTE, () => signaturesIn(cleo, id) === 1);
  await signByFile(cleo, id);
  for (const blocks of [3, 27]) {
    await relays.pass(5 * SECOND);
    chain.mine(blocks);
    await look(ada, ben, cleo);
  }
  for (const person of people) assert.equal(requestIn(programOf(person), id).state, "landed");
  isSame(people);
  await close(ada, ben, cleo);
});

test("what the others don't have yet is called so, until a relay has given it back for each of them, and no look is needed for that", async (t) => {
  const { close, look, people, relays, start } = await villageOf(t);
  const [ada, ben, cleo] = people as [Person, Person, Person];
  for (const person of people) await start(person);
  await look(ada, ben, cleo);
  // They all say that they take it, and none does.
  for (const keeper of relays.keepers) keeper.refuses = () => "lie";
  const id = await ask(programOf(ada));
  await relays.pass(MINUTE);
  assert.ok(programOf(ada).facts().onlyHere.has(id), "no relay has it");
  // One takes it now, but only for Ben.
  relays.keepers[1]!.refuses = ({ tags }) => (tags.some(([, key]) => key === publicKeyOf(cleo.key)) ? "lie" : undefined);
  await relays.pass(HOUR, () => holds(ben, id));
  await relays.pass(MINUTE);
  assert.ok(programOf(ada).facts().onlyHere.has(id), "Cleo can't have it yet");
  relays.keepers[2]!.refuses = () => undefined;
  await relays.pass(2 * HOUR, () => !programOf(ada).facts().onlyHere.has(id));
  assert.ok(!programOf(ada).facts().onlyHere.has(id), "both can have it");
  await close(...people);
  // And it stays known.
  await start(ada);
  await look(ada);
  assert.deepEqual([...programOf(ada).facts().onlyHere], []);
  await close(ada);
});

test("whoever has told the chat of a request has it, and that's how the others hear of it", async (t) => {
  const { close, look, people, relays, start } = await villageOf(t);
  const [ada, , cleo] = people as [Person, Person, Person];
  for (const person of people) await start(person);
  await look(...people);
  // They say that they take what's for Cleo, and don't.
  for (const keeper of relays.keepers) keeper.refuses = ({ tags }) => (tags.some(([, key]) => key === publicKeyOf(cleo.key)) ? "lie" : undefined);
  const id = await ask(programOf(ada));
  await relays.pass(MINUTE);
  assert.ok(programOf(ada).facts().onlyHere.has(id), "Cleo can't have it yet");
  // It gets there in another way, and Cleo's Ringi tells the chat of it.
  await relays.during(cleo.running!.take(ada.running!.texts()));
  const told = programOf(cleo).write("told", { request: id, state: "0x0123456789abcdef", reminder: 0 });
  assert(told.outcome === "written");
  await relays.during(programOf(cleo).add(told));
  await relays.pass(5 * SECOND);
  assert.ok(holds(ada, told.item.id) && !programOf(ada).facts().onlyHere.has(id));
  await close(...people);
});

test("away for two days: whoever comes back is never asked about a payment that the others have explained, not for a moment", async (t) => {
  const kinds: Record<string, (village: Village) => void> = {
    "three good ones": () => {},
    // Its first word comes after 2.9 seconds, and all that it has later.
    "one that's slow, one that has forgotten everything, and one that's gone": ({ relays: { keepers } }) => {
      keepers[0]!.delay = () => 725;
      keepers[1]!.forget();
      keepers[2]!.isDown = true;
    },
    "one that's good, one that never answers, and one that refuses": ({ relays: { keepers } }) => {
      keepers[1]!.delay = () => HOUR;
      keepers[2]!.declines = () => "auth-required: who are you?";
    },
    // It has said its first words, and what counts comes after three and a half seconds.
    "one that's slow once it has begun, and two that have forgotten everything": ({ relays: { keepers } }) => {
      let messages = 0;
      keepers[0]!.delay = () => ((messages += 1) <= 8 ? 100 : 3.2 * SECOND);
      for (const keeper of keepers.slice(1)) keeper.forget();
    },
    "three good ones, and a disk that takes its time": () => {},
  };
  for (const [kind, become] of Object.entries(kinds)) {
    const village = await villageOf(t);
    const { close, look, people, relays, start } = village;
    const [ada, ben, cleo] = people as [Person, Person, Person];
    for (const person of people) await start(person);
    await look(ada, ben, cleo);
    await waits(village, ada, ben, cleo);
    await close(cleo);
    const id = await payment(village, ada, ben);
    await close(ada, ben);
    await later(village, 2 * DAY);
    become(village);
    const count = watch(village, cleo);
    const began = relays.time.now();
    await start(cleo, kind.includes("disk") ? slowDisk(village) : undefined);
    await look(cleo);
    const took = relays.time.now() - began;
    t.diagnostic(`${kind}: the first look took ${Math.round(took)} ms of waiting for relays`);
    assert.ok(took < (/slow|disk/.test(kind) ? 20 : 4) * SECOND, kind);
    assert.equal(requestIn(programOf(cleo), id).state, "landed", kind);
    await relays.pass(5 * MINUTE);
    await look(cleo);
    assert.equal(count.asked, 0, kind);
    assert.ok(programOf(cleo).facts().heard !== null, kind);
    await close(cleo);
  }
});

test("whoever comes back is asked whether a payment was made by hand only while no relay that knows better has said a word", async (t) => {
  // An honest relay's first word takes four ways. Null: no relay is there.
  for (const way of [100, 725, 1250, 2500, null]) {
    const village = await villageOf(t);
    const { close, look, people, relays, start } = village;
    const [ada, ben, cleo] = people as [Person, Person, Person];
    for (const person of people) await start(person);
    await look(ada, ben, cleo);
    await waits(village, ada, ben, cleo);
    await close(cleo);
    const id = await payment(village, ada, ben);
    await close(ada, ben);
    await later(village, 2 * DAY);
    const [forgetful, ...honest] = relays.keepers as [Keeper, Keeper, Keeper];
    forgetful.forget();
    for (const keeper of honest) keeper.delay = () => way ?? 100;
    for (const keeper of relays.keepers) keeper.isDown = way === null;
    const count = watch(village, cleo);
    await start(cleo);
    await look(cleo);
    if (way === null) {
      // The page doesn't take an answer to it, because nobody was heard.
      assert.deepEqual([isAsked(cleo), programOf(cleo).facts().heard, reasons(cleo)], [true, null, ["relays relays.silent"]]);
      for (const keeper of relays.keepers) keeper.isDown = false;
      await look(cleo);
    }
    await relays.pass(MINUTE, () => holds(cleo, id));
    await relays.pass(5 * SECOND);
    t.diagnostic(`${way === null ? "no relay is there at first" : `the honest ones' first word comes after ${(4 * way) / 1000} s`}: asked for ${Math.round(count.asked)} ms`);
    assert.equal(count.asked > 0, way === null || 4 * way > 3000);
    assert.ok(!isAsked(cleo));
    assert.equal(requestIn(programOf(cleo), id).state, "landed");
    await close(cleo);
  }
});

test("a relay that has lost everything answers alone: nobody can say on its word that a payment was made by hand", async (t) => {
  const village = await villageOf(t);
  const { close, goOn, look, people, relays, start } = village;
  const [ada, ben, cleo] = people as [Person, Person, Person];
  for (const person of people) await start(person);
  await look(ada, ben, cleo);
  await waits(village, ada, ben, cleo);
  await close(cleo);
  await payment(village, ada, ben);
  await close(ada, ben);
  const [forgetful, ...silent] = relays.keepers as [Keeper, Keeper, Keeper];
  forgetful.forget();
  for (const keeper of silent) keeper.delay = () => HOUR;
  await start(cleo);
  for (const minutes of [1, 30]) {
    await goOn(minutes, [cleo]);
    const { isThere, canSay, say } = await alarmOf(cleo, village);
    assert.deepEqual([isThere, canSay, (await say()).outcome], [true, false, "no"], `after ${minutes} minutes`);
  }
  // One of the two is back, and knows whose payment it was.
  silent[0]!.delay = () => 100;
  await goOn(15, [cleo], () => programOf(cleo).facts().isAllHere);
  assert.deepEqual([programOf(cleo).facts().isAllHere, (await alarmOf(cleo, village)).isThere], [true, false]);
  await close(cleo);
});

test("a payment that was made by hand: two of three relays know nothing of it, and that's enough to say so", async (t) => {
  const village = await villageOf(t);
  const { cash, chain, close, look, people, relays, start } = village;
  const [ada, ben, cleo] = people as [Person, Person, Person];
  for (const person of people) await start(person);
  await look(ada, ben, cleo);
  await waits(village, ada, ben, cleo);
  await close(ada, ben, cleo);
  chain.land(pay([coin(cash, 0)], 100)).mine(30);
  relays.keepers[2]!.delay = () => HOUR;
  await start(cleo);
  await look(cleo);
  const { isThere, canSay, say } = await alarmOf(cleo, village);
  assert.deepEqual([isThere, canSay, (await say()).outcome], [true, true, "done"]);
  assert.ok(!(await alarmOf(cleo, village)).isThere);
  await close(cleo);
});

test("a computer that slept for two days, and one whose network was gone for two minutes: nobody is asked for nothing", async (t) => {
  for (const way of ["slept, and its clock stood still", "slept, and its clock went on", "no network: it looks at once", "no network: it looks later"]) {
    const village = await villageOf(t);
    const { close, look, people, relays, start } = village;
    const [ada, ben, cleo] = people as [Person, Person, Person];
    for (const person of people) await start(person);
    await look(ada, ben, cleo);
    await waits(village, ada, ben, cleo);
    await relays.pass(3 * MINUTE);
    await look(cleo);
    const count = watch(village, cleo);
    if (way.startsWith("no network")) {
      relays.network(cleo, false);
      const id = await payment(village, ada, ben);
      relays.network(cleo, true);
      // Later its relays are back before it looks. By themselves they'd be read once more only after some minutes.
      if (way.endsWith("later")) await relays.pass(2 * MINUTE);
      await look(cleo);
      assert.equal(requestIn(programOf(cleo), id).state, "landed", way);
      assert.deepEqual(reasons(cleo), [], way);
    } else {
      relays.sleep(cleo);
      const id = await payment(village, ada, ben);
      await close(ben);
      await later(village, 5 * DAY);
      await start(ben);
      await look(ada, ben);
      await close(ben);
      relays.wake(cleo, way.endsWith("still"));
      // Written at once, while this computer still takes it for five days ago. Whoever isn't there now finds it later.
      const next = await ask(programOf(cleo), { amount: 70_00000000n });
      await relays.pass(5 * SECOND);
      await look(cleo);
      assert.equal(requestIn(programOf(cleo), id).state, "landed", way);
      await relays.pass(5 * MINUTE, () => !programOf(cleo).facts().onlyHere.has(next));
      assert.ok(!programOf(cleo).facts().onlyHere.has(next), way);
      await close(ada, cleo);
      await start(ben);
      await look(ben);
      assert.ok(holds(ben, next), way);
      for (const person of [ada, cleo]) await start(person);
    }
    assert.equal(count.asked, 0, way);
    await close(...people);
  }
});

test("without a network nobody is reached, and that's said. When it's back, the next look has everything", async (t) => {
  const village = await villageOf(t);
  const { close, look, people, relays, start } = village;
  const [ada, ben, cleo] = people as [Person, Person, Person];
  for (const person of people) await start(person);
  await look(ada, ben, cleo);
  await waits(village, ada, ben, cleo);
  await close(cleo);
  relays.network(cleo, false);
  await start(cleo);
  await look(cleo);
  assert.deepEqual(reasons(cleo), ["nodes nodes.silent", "relays relays.silent"]);
  assert.equal(programOf(cleo).facts().heard, null);
  const count = watch(village, cleo);
  const id = await payment(village, ada, ben);
  for (let i = 0; i < 40; i += 1) {
    village.chain.mine(20);
    await relays.pass(3 * MINUTE);
    await look(cleo);
  }
  relays.network(cleo, true);
  await look(cleo);
  assert.deepEqual([reasons(cleo), requestIn(programOf(cleo), id).state, count.asked], [[], "landed", 0]);
  await close(...people);
});

test("a full disk: what comes isn't there, and that's said. Once there's room it comes again, without anybody sending it again", async (t) => {
  let isFull = false;
  const { close, goOn, look, people, start } = await villageOf(t);
  const [ada, ben] = people as [Person, Person, Person];
  await start(ada);
  await start(ben, (outside) => ({
    ...outside,
    disk: between(outside.disk!, (call, path) => (call === "write" && isFull && /items|notes/.test(path) ? { error: failure("ENOSPC"), part: 0.5 } : null)),
  }));
  await look(ada, ben);
  isFull = true;
  const id = await ask(programOf(ada));
  await goOn(5, [ben]);
  assert.ok(!holds(ben, id));
  assert.deepEqual(reasons(ben), ["files disk.full"]);
  assert.ok(!programOf(ben).facts().isAllHere);
  isFull = false;
  await goOn(11, [ben], () => holds(ben, id));
  await look(ben);
  assert.deepEqual([holds(ben, id), reasons(ben), programOf(ben).facts().isAllHere], [true, [], true]);
  await close(ada, ben);
});

test("a part of the disk was damaged: all that was lost comes back from the relays at the next start", async (t) => {
  const village = await villageOf(t);
  const { close, group, look, people, relays, start } = village;
  const [ada, ben, cleo] = people as [Person, Person, Person];
  for (const person of people) await start(person);
  await look(ada, ben, cleo);
  const id = await payment(village, ada, ben);
  await relays.pass(3 * MINUTE);
  await close(...people);
  // A start reads the last three days again. This is far longer ago.
  await later(village, 20 * DAY);
  await start(cleo);
  await look(cleo);
  await close(cleo);
  const [path, disk] = [join(cleo.data, group, "items"), cleo.disk as MemoryDisk];
  const lines = disk.bytesOf(path).toString().split("\n");
  const at = lines.findIndex((line) => line.includes(id));
  assert.ok(at >= 0);
  disk.put(path, Buffer.from(lines.map((line, i) => (i === at ? line.replace(/[0-9]/g, "x") : line)).join("\n")));
  await start(cleo);
  assert.deepEqual(reasons(cleo), ["files files.items"]);
  assert.ok(!holds(cleo, id));
  await look(cleo);
  assert.ok(holds(cleo, id));
  assert.equal(requestIn(programOf(cleo), id).state, "landed");
  await close(cleo);
});

test("a clock that's wrong by a day: everything arrives and lands all the same", async (t) => {
  for (const wrong of [DAY, -DAY]) {
    const village = await villageOf(t);
    const { close, look, people, relays, start } = village;
    const [ada, ben, cleo] = people as [Person, Person, Person];
    relays.off.set(ben, wrong);
    for (const person of people) await start(person);
    await look(ada, ben, cleo);
    const id = await payment(village, ben, ada);
    assert.deepEqual(reasons(ben), [`clock clock.${wrong > 0 ? "fast" : "slow"}`]);
    // It's set right, and Ben goes on.
    relays.off.delete(ben);
    await relays.pass(MINUTE);
    await look(ben);
    assert.deepEqual(reasons(ben), []);
    const next = await ask(programOf(ben), { amount: 70_00000000n });
    await relays.pass(5 * MINUTE, () => holds(cleo, next));
    await look(cleo);
    isSame([ada, ben, cleo]);
    assert.ok(holds(cleo, next) && requestIn(programOf(cleo), id).state === "landed");
    await close(...people);
  }
});

test("a computer that was taken out: what it signed before still counts, also for whoever hadn't heard of it. The rest doesn't", async (t) => {
  const village = await villageOf(t);
  const { close, group, look, people, relays, start } = village;
  const [ada, ben, cleo] = people as [Person, Person, Person];
  for (const person of people) await start(person);
  await look(ada, ben, cleo);
  const id = await ask(programOf(ada));
  await relays.pass(MINUTE, () => holds(ben, id) && holds(cleo, id));
  // Ada and Cleo hear nothing of what Ben does now, and Ada takes his computer out.
  await close(cleo);
  relays.network(ada, false);
  await signByFile(ben, id);
  const late = await ask(programOf(ben), { amount: 70_00000000n });
  await relays.pass(MINUTE, () => programOf(ben).facts().onlyHere.size === 0);
  await close(ben);
  await writes(ada, { type: "removed", group, content: { key: publicKeyOf(ben.key), items: [] } }, village);
  relays.network(ada, true);
  await look(ada);
  // Cleo hears of both at the same time.
  await relays.pass(MINUTE, () => programOf(ada).facts().onlyHere.size === 0);
  await start(cleo);
  await look(cleo);
  for (const person of [ada, cleo]) {
    assert.equal(signaturesIn(person, id), 1, `${person.name} counts Ben's signature`);
    assert.ok(!holds(person, late), `${person.name} doesn't take what else came from there`);
  }
  isSame([ada, cleo]);
  await close(ada, cleo);
});

test("one member with two computers: each knows what was done on the other one", async (t) => {
  const village = await villageOf(t);
  const { close, group, look, people, relays, start } = village;
  const [ada, ben, second] = people as [Person, Person, Person];
  for (const person of people) await start(person);
  await look(ada, ben, second);
  // From now on Cleo's computer is Ben's second one.
  await writes(ada, { type: "joined", group, content: { seat: ben.seat, key: publicKeyOf(second.key) } }, village);
  await relays.pass(MINUTE, () => programOf(ada).facts().onlyHere.size === 0);
  const id = await ask(programOf(ada));
  await relays.pass(MINUTE, () => holds(ben, id) && holds(second, id));
  await look(ada, ben, second);
  assert.deepEqual([ben, second].map((person) => requestIn(programOf(person), id).offer?.do), ["build", "build"]);
  await signByFile(ben, id);
  await relays.pass(MINUTE, () => signaturesIn(second, id) === 1);
  assert.deepEqual([ben, second].map((person) => requestIn(programOf(person), id).offer), [null, null], "nobody is asked twice");
  isSame(people);
  // And the same folder can't be used by two programs at once.
  await assert.rejects(start(ben), /can't/);
  await close(...people);
});

test("a folder that was copied to a second computer, and is used on both: each gets what the other one wrote, from the others", async (t) => {
  const { close, look, people, relays, start } = await villageOf(t);
  const [ada, ben] = people as [Person, Person, Person];
  for (const person of [ada, ben]) await start(person);
  await look(ada, ben);
  await close(ben);
  const twin: Person = { ...ben, name: "Ben's twin", disk: (ben.disk as MemoryDisk).afterPowerCut() };
  await start(ben);
  await start(twin);
  await look(ben, twin);
  const id = await ask(programOf(twin));
  await relays.pass(HOUR, () => holds(ada, id) && holds(ben, id));
  await look(ada, ben, twin);
  isSame([ada, ben, twin]);
  assert.ok(holds(ben, id));
  await close(ada, ben, twin);
});

test("closed after half a minute and started again: nothing is sent twice, and only the last days are read again", async (t) => {
  const village = await villageOf(t);
  const { close, look, people, relays, start } = village;
  const [ada, ben, cleo] = people as [Person, Person, Person];
  for (const person of people) await start(person);
  await look(ada, ben, cleo);
  await ask(programOf(ada));
  await relays.pass(30 * SECOND);
  await close(...people);
  const kept = () => relays.keepers.map(({ handedIn }) => handedIn.filter(({ kind }) => kind === KEPT).length);
  const before = kept();
  assert.ok(before.every((count) => count > 0));
  for (const { asked } of relays.keepers) asked.splice(0);
  for (const person of people) await start(person);
  await look(ada, ben, cleo);
  await relays.pass(MINUTE);
  assert.deepEqual(kept(), before);
  const old = relays.keepers.flatMap(({ asked }) => asked).filter(({ kinds, limit }) => kinds?.includes(KEPT) && limit !== 1);
  assert.ok(old.length >= 9);
  for (const { since = 0 } of old) assert.ok(since > relays.date() / SECOND - 4 * 86_400, `it reads from ${since} on`);
  await close(...people);
});

test("lists go round while something is open. Once all is settled, nobody says anything", async (t) => {
  const village = await villageOf(t);
  const { chain, close, look, people, relays, start } = village;
  const [ada, ben, cleo] = people as [Person, Person, Person];
  for (const person of people) await start(person);
  await look(ada, ben, cleo);
  let late = 0;
  for (const keeper of relays.keepers) {
    keeper.refuses = ({ kind, created_at }) => void (late += kind === PASSING && created_at < relays.date() / SECOND - 60 ? 1 : 0);
  }
  // One of the two nodes is two days behind, and says so in the time of its newest block.
  await later(village, 2 * DAY);
  village.nodes[0].eyes.behind = 1;
  await look(ada, ben, cleo);
  /** Lists and questions in an hour, with a look every three minutes. */
  const anHour = async (): Promise<number> => {
    for (const { handedIn } of relays.keepers) handedIn.splice(0);
    for (let i = 0; i < 20; i += 1) {
      chain.mine(22);
      village.nodes[0].eyes.behind += 22;
      await relays.pass(3 * MINUTE);
      await look(ada, ben, cleo);
    }
    return relays.keepers.flatMap(({ handedIn }) => handedIn).filter(({ kind }) => kind === PASSING).length;
  };
  const id = await ask(programOf(ada));
  await relays.pass(MINUTE, () => holds(ben, id));
  const among = await anHour();
  village.nodes[0].eyes.behind = 0;
  // What a relay has lost comes to light, though nobody writes it once more.
  relays.network(cleo, false);
  await signByFile(ada, id);
  await relays.pass(MINUTE);
  for (const keeper of relays.keepers) keeper.forget();
  relays.network(cleo, true);
  await relays.pass(30 * MINUTE, () => signaturesIn(cleo, id) === 1);
  assert.equal(signaturesIn(cleo, id), 1);
  await signByFile(ben, id);
  for (const blocks of [3, 60]) {
    await relays.pass(5 * SECOND);
    chain.mine(blocks);
    await look(ada, ben, cleo);
  }
  await anHour();
  const after = await anHour();
  t.diagnostic(`${among} lists and questions in an hour with an open request, ${after} once all is settled`);
  assert.ok(among >= 6 * 3 * 2, `${among}`);
  assert.deepEqual([after, late], [0, 0], "none was so old that a relay turns it away");
  await close(...people);
});

test("the same item from several people, and relays that repeat everything: each counts once, and nothing is written or sent for it", async (t) => {
  const { close, group, look, people, relays, start } = await villageOf(t);
  const [ada, ben, cleo] = people as [Person, Person, Person];
  for (const person of people) await start(person);
  await look(ada, ben, cleo);
  const id = await ask(programOf(ada));
  await relays.pass(MINUTE, () => holds(ben, id));
  await signByFile(ben, id);
  await relays.pass(3 * MINUTE);
  const now = () => people.map((person) => [person.running!.items.size, signaturesIn(person, id), (person.disk as MemoryDisk).bytesOf(join(person.data, group, "items")).length]);
  const before = now();
  const sent = () => relays.keepers.map(({ handedIn }) => handedIn.filter(({ kind }) => kind === KEPT).length);
  const given: number[] = relays.keepers.map(() => 0);
  const counted = sent();
  for (let round = 0; round < 5; round += 1) {
    for (const [i, keeper] of relays.keepers.entries()) {
      const envelopes = ada.running!.texts().flatMap((text) => people.map(({ key }) => wrap(text, publicKeyOf(key), relays.date(), KEPT)));
      const { kept } = keeper;
      keeper.forget();
      for (const event of [...kept, ...envelopes]) keeper.hand(event);
      given[i]! += [...kept, ...envelopes].filter(({ kind }) => kind === KEPT).length;
    }
    await relays.pass(MINUTE);
    await look(ada, ben, cleo);
  }
  assert.deepEqual(now(), before);
  assert.deepEqual(sent(), counted.map((many, i) => many + given[i]!));
  await close(...people);
});

test("something from a key that isn't in yet waits, and counts as soon as its key is let in. Another group's is dropped for good", async (t) => {
  const village = await villageOf(t);
  const { close, group, look, people, relays, start } = village;
  const [ada, ben, cleo] = people as [Person, Person, Person];
  for (const person of people) await start(person);
  await look(ada, ben, cleo);
  const id = await ask(programOf(ada));
  await relays.pass(MINUTE, () => holds(cleo, id));
  await close(cleo);
  // Dan isn't in yet, and refuses. And there's something that Ada wrote in another group, for whatever reason.
  const dan: Pick<Person, "key" | "name"> = { key: secretOf(77), name: "Dan" };
  const no = itemBy(dan as Person, { type: "refused", group, content: { request: id } }, relays.date());
  const other = itemBy(ada, { type: "refused", group: id, content: { request: id } }, relays.date());
  for (const text of [no, other]) {
    for (const { key } of people) {
      const event = wrap(text, publicKeyOf(key), Math.floor(relays.date() / SECOND), KEPT, relays.random);
      for (const keeper of relays.keepers) keeper.hand(event);
    }
  }
  const [theirs, strange] = [no, other].map((text) => (JSON.parse(text) as { readonly id: string }).id) as [string, string];
  await start(cleo);
  await look(cleo);
  assert.ok(!holds(cleo, theirs));
  await close(cleo);
  await writes(ada, { type: "joined", group, content: { seat: 1, key: messageKey(77) } }, village);
  await relays.pass(MINUTE, () => holds(ada, theirs) && holds(ben, theirs));
  assert.deepEqual([holds(ada, theirs), holds(ben, theirs)], [true, true], "for whoever let them in, and for whoever hears of it");
  await relays.pass(MINUTE);
  // Both come in one go, whatever their order, and the first look has them, however slow the disk is.
  await start(cleo, slowDisk(village));
  await look(cleo);
  assert.ok(holds(cleo, theirs), "it counts now");
  for (const { asked } of relays.keepers) asked.splice(0);
  await relays.pass(HOUR);
  assert.ok(!holds(cleo, strange));
  assert.equal(relays.keepers.flatMap(({ asked }) => asked).filter(({ kinds, limit }) => kinds?.includes(KEPT) && limit !== 1).length, 0, "nothing is read again for it");
  await close(...people);
});

test("closed at any moment, while it connects or while a look waits for a relay: it ends soon, and nothing is done after that", async (t) => {
  const { close, look, people, relays, start } = await villageOf(t);
  const [ada, ben] = people as [Person, Person, Person];
  await start(ada);
  await look(ada);
  await ask(programOf(ada));
  await relays.pass(MINUTE);
  await close(ada);
  for (const keeper of relays.keepers.slice(1)) keeper.delay = () => HOUR;
  for (const moment of [0, 10, 100, 500, 1000, 2000, 2990, 3010, 5000]) {
    await start(ben, slowNodes({ relays }));
    const { running } = ben;
    let isDone = false;
    void running!.look().then(() => (isDone = true));
    await relays.pass(moment, () => isDone);
    const before = relays.time.now();
    await close(ben);
    assert.ok(relays.time.now() - before < 1500, `after ${moment} ms it took ${relays.time.now() - before} ms`);
    const [asked, wrote] = [relays.keepers[0]!.asked.length, relays.keepers[0]!.handedIn.length];
    await relays.pass(MINUTE);
    assert.deepEqual([relays.keepers[0]!.asked.length, relays.keepers[0]!.handedIn.length], [asked, wrote], `after ${moment} ms`);
  }
});

// Half a minute of signing and checking on a fast computer, and minutes on GitHub's Mac, or on its Windows with other tests
// beside it. Nothing in it depends on the system.
const LONG = { skip: process.platform === "linux" ? false : "that can take six minutes on this system's machine" };
test("a member's 2,001 items: whoever was away has 2,000 of them after one look, and doesn't ask for the last one for ever", LONG, async (t) => {
  const { close, group, look, people, relays, start } = await villageOf(t);
  const [ada, ben, cleo] = people as [Person, Person, Person];
  for (const person of [ada, cleo]) await start(person);
  await look(ada, cleo);
  await close(cleo);
  const id = await ask(programOf(ada));
  const time = Math.floor(relays.date() / SECOND);
  for (let i = 0; i < 2_001; i += 1) {
    const text = itemBy(ben, { type: "refused", group, content: { request: id, why: `No. ${i}` } }, relays.date() - i);
    const event = wrap(text, publicKeyOf(cleo.key), time, KEPT, relays.random);
    for (const keeper of relays.keepers) keeper.put(event);
  }
  const [before, began] = [performance.now(), relays.time.now()];
  await start(cleo);
  await look(cleo);
  const its = publicKeyOf(ben.key);
  const count = () => [...cleo.running!.items.values()].filter(({ key }) => key === its).length;
  t.diagnostic(`${count()} items after the first look: ${Math.round(relays.time.now() - began)} ms for the relays, ${Math.round(performance.now() - before)} ms on this computer`);
  // Ringi has all these signatures to check. Until then the relays' time goes on as fast as this computer's, as in life:
  // else ten minutes of it are over before a slow computer has done a tenth of the work.
  for (let last = performance.now(); count() < 2_000 && last < before + 10 * MINUTE; ) {
    await sleep(50);
    const now = performance.now();
    await relays.pass(now - last);
    last = now;
  }
  assert.equal(count(), 2_000);
  for (const { asked } of relays.keepers) asked.splice(0);
  await relays.pass(HOUR);
  assert.equal(relays.keepers.flatMap(({ asked }) => asked).filter(({ kinds, limit }) => kinds?.includes(KEPT) && limit !== 1).length, 0, "nothing is read again for it");
  assert.equal(count(), 2_000);
  await close(ada, cleo);
});

test("relays that are there and of no use: nobody was heard then, and it's said that nothing gets through", async (t) => {
  const { close, goOn, look, people, relays, start } = await villageOf(t);
  const [ada, ben, cleo] = people as [Person, Person, Person];
  // They give everything, and take nothing.
  for (const keeper of relays.keepers) keeper.refuses = () => "blocked: not for you";
  await start(ada);
  await look(ada);
  await relays.pass(MINUTE);
  await look(ada);
  assert.deepEqual(reasons(ada), ["relays relays.silent"]);
  // They answer, but never to the end.
  for (const keeper of relays.keepers) {
    let trips = 0;
    keeper.refuses = () => undefined;
    keeper.delay = () => ((trips += 1) > 6 ? HOUR : 100);
  }
  const before = relays.time.now();
  await start(ben);
  await look(ben);
  assert.deepEqual([reasons(ben), programOf(ben).facts().heard], [["relays relays.silent"], null]);
  assert.ok(relays.time.now() - before < 25 * SECOND);
  // None says a word.
  for (const keeper of relays.keepers) keeper.delay = () => HOUR;
  await start(cleo);
  await look(cleo);
  assert.deepEqual([reasons(cleo), programOf(cleo).facts().heard], [["relays relays.silent"], null]);
  for (const keeper of relays.keepers) keeper.delay = () => 100;
  // Ben's were stopped in the middle, so they're read once more after ten minutes. Cleo's never began.
  await goOn(1, [cleo]);
  assert.deepEqual(reasons(cleo), []);
  await goOn(13, [ben, cleo]);
  assert.deepEqual([reasons(ben), reasons(cleo)], [[], []]);
  await close(ada, ben, cleo);
});

test("a fault while something comes in: the program goes on, and what came is there", async (t) => {
  const { close, faults, look, people, relays, start } = await villageOf(t);
  const [ada, ben] = people as [Person, Person, Person];
  let isBad = false;
  await start(ada);
  await start(ben, (outside) => {
    const transactionsOf: typeof outside.nodes.transactionsOf = async (hashes) => {
      if (isBad) throw new Error("made for the test");
      return outside.nodes.transactionsOf(hashes);
    };
    return { ...outside, nodes: { ...outside.nodes, transactionsOf } };
  });
  await look(ada, ben);
  // To show what the request would pay with, Ben's program asks where the group's money came from.
  isBad = true;
  const id = await ask(programOf(ada));
  await relays.pass(MINUTE, () => faults.length > 0);
  assert.ok(faults.length > 0 && faults.every((line) => /^Ben: a fault in Ringi: Error, run-others\.test\.ts:\d+/.test(line)), `these faults: ${faults.join("\n")}`);
  assert.ok(ben.running!.items.has(id));
  faults.length = 0;
  isBad = false;
  await signByFile(ada, id);
  await relays.pass(MINUTE, () => signaturesIn(ben, id) === 1);
  assert.equal(signaturesIn(ben, id), 1);
  await close(ada, ben);
});
