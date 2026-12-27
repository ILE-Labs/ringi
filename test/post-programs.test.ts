// Members that are programs of their own, with files on the disk and real connections to relays on this computer. They're
// ended with kill -9 at any moment, and the relays lose things. For more of everything than usual:
// MEMBERS=15 KILLS=60 SEED=2 ITEMS=50 node --test test/post-programs.test.ts
// RELAYS="ws://127.0.0.1:7777/ ws://127.0.0.1:7778/" is for real relays on this computer. These lose nothing.

import assert from "node:assert/strict";
import { fork, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { publicKeyOf } from "../src/nostr/event.ts";
import { openFile } from "./post/file.ts";
import { openFront } from "./post/front.ts";
import { HARMS } from "./post/harm.ts";
import type { Done } from "./post/harmful.ts";
import { chance } from "./post/member.ts";
import type { Orders, Said, Wish } from "./post/ringi.ts";
import { writeItem, type Known } from "./post/rules.ts";

const MEMBERS = Number(process.env["MEMBERS"] ?? 3);
const KILLS = Number(process.env["KILLS"] ?? 9);
const SEED = Number(process.env["SEED"] ?? 1);
/** So many items have to get past the harmful relays, one after the other. */
const ITEMS = Number(process.env["ITEMS"] ?? 5);
const RELAYS = process.env["RELAYS"]?.split(" ");
/** Lists go round every ten minutes. If nothing has come for so long, nothing will. */
const LONG = 25 * 60_000;

/** One member, whose program can be started and killed again and again. */
class Member {
  readonly secret: Uint8Array;
  readonly key: string;
  /** What's on its disk, and since when it says so. */
  readonly holds = new Map<string, number>();
  /** What was shown as sent, and to whom. */
  shown: Readonly<Record<string, readonly string[]>> = {};
  child: ChildProcess | undefined;
  cost = { memory: 0, work: 0 };
  /** So many words it was told to write since it started, and hasn't said yet that it wrote them. */
  owes = 0;
  /** How much it has said, and who waits for that. */
  #said = 0;
  #heard = (): void => {};

  constructor(place: number) {
    this.secret = new Uint8Array(32).fill(place + 1);
    this.key = publicKeyOf(this.secret);
  }

  /** Starts it. Once it has said what it holds, it listens. */
  async start(orders: Omit<Orders, "secret">, wrote: (id: string) => void = () => {}): Promise<void> {
    const child = fork(new URL("./post/ringi.ts", import.meta.url), { execArgv: [] });
    this.child = child;
    this.owes = 0;
    child.once("exit", (code) => assert.notEqual(this.child, child, `it ended by itself: ${code}`));
    let isFirst = true;
    child.on("message", ({ holds = [], wrote: id, shown, cost }: Said) => {
      this.#said += 1;
      this.#heard();
      for (const each of holds) if (!this.holds.has(each)) this.holds.set(each, Date.now());
      if (id !== undefined) {
        this.holds.set(id, Date.now());
        if (this.child === child) this.owes -= 1;
        wrote(id);
      }
      this.cost = cost ?? this.cost;
      if (shown === undefined) return;
      // A new start shows at least what the last one did.
      for (const [item, keys] of Object.entries(isFirst ? this.shown : {})) {
        assert.deepEqual(keys.filter((key) => !shown[item]?.includes(key)), [], "it was shown as sent, and now it isn't");
      }
      isFirst = false;
      this.shown = shown;
    });
    child.send({ ...orders, secret: Buffer.from(this.secret).toString("hex") } satisfies Orders);
    await once(child, "message");
  }

  tell(wish: Wish): void {
    if (this.child?.connected !== true) return;
    if ("write" in wish) this.owes += 1;
    this.child.send(wish);
  }

  /** Until it has said so many more things, or for five seconds if there's nothing to say. */
  async says(count: number): Promise<void> {
    const end = this.#said + count;
    const over = sleep(5_000, "over", { ref: false });
    while (this.#said < end) {
      if ((await Promise.race([over, new Promise<void>((resolve) => (this.#heard = resolve))])) === "over") return;
    }
  }

  /** Its end, however it comes. */
  async end(how: "kill" | "close"): Promise<number | null> {
    const child = this.child;
    if (child === undefined) return null;
    this.child = undefined;
    const over = new Promise<number | null>((resolve) => child.once("exit", resolve));
    if (how === "kill") child.kill("SIGKILL");
    else child.send({ close: true } satisfies Wish);
    return over;
  }
}

/** A group that's a month old, and a file for each member with its first items. */
async function prepare(t: TestContext, members: readonly Member[], relays: readonly string[]) {
  const folder = await mkdtemp(join(tmpdir(), "ringi-programs-"));
  t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const [creator] = members as readonly [Member];
  const time = Date.now() - 30 * 86_400_000;
  const group = writeItem({ type: "group" }, null, creator.secret, time);
  const joins = members.slice(1).map(({ key }, i) => writeItem({ type: "joined", key }, group.id, creator.secret, time + i));
  const request = writeItem({ type: "request" }, group.id, creator.secret, time + members.length);
  const first: readonly Known[] = [group, ...joins, request];
  const back = { [relays[0]!]: members.map(({ key }) => key) };
  const files = members.map((_, i) => join(folder, `${i}.txt`));
  for (const file of files) {
    const lines = first.flatMap(({ id, text }) => [{ item: id, text }, { note: `back ${id}`, value: back }]);
    await writeFile(file, lines.map((line) => `${JSON.stringify(line)}\n`).join(""));
  }
  const start = (member: Member, wrote?: (id: string) => void): Promise<void> =>
    member.start({ group: group.id, relays, file: files[members.indexOf(member)]! }, wrote);
  return { first, start, files };
}

test(`${MEMBERS} programs, killed ${KILLS} times: what was written and sent stays so, and all have the same at the end`, async (t) => {
  const random = chance(SEED);
  const one = <T>(all: readonly T[]): T => all[Math.floor(random() * all.length)]!;
  const fronts = RELAYS === undefined ? [await openFront(), await openFront(), await openFront()] : [];
  const relays = RELAYS ?? fronts.map(({ keeper }) => keeper.address);
  t.after(() => fronts.forEach(({ close }) => close()));
  const members = Array.from({ length: MEMBERS }, (_, i) => new Member(i));
  t.after(() => Promise.all(members.map((member) => member.end("kill"))));

  const { first, start, files } = await prepare(t, members, relays);
  const written = new Set(first.map(({ id }) => id));
  const begin = (member: Member) => start(member, (id) => written.add(id));

  let words = 0;
  const write = (member: Member) => member.tell({ write: { type: "word", word: `word ${(words += 1)}` } });
  await Promise.all(members.map(begin));
  for (let kills = 0; kills < KILLS; ) {
    // Whoever was killed is back sooner or later.
    for (const member of members) if (member.child === undefined && random() < 0.6) await begin(member);
    const there = members.filter(({ child }) => child !== undefined);
    if (there.length === 0) continue;
    for (let i = Math.floor(random() * 4); i > 0; i -= 1) write(one(there));
    const keeper = fronts.length > 0 ? one(fronts).keeper : undefined;
    const chosen = random();
    if (keeper === undefined || chosen < 0.5) void 0;
    else if (chosen < 0.6) keeper.forget();
    else if (chosen < 0.7) keeper.hangUp();
    else if (chosen < 0.8) keeper.refuses = () => (random() < 0.5 ? "lie" : undefined);
    else if (chosen < 0.9) keeper.refuses = () => undefined;
    else {
      keeper.isDown = !keeper.isDown;
      if (keeper.isDown) keeper.hangUp();
    }
    // The end comes in the middle of writing, or while things come and go. Not by the clock: a busy computer is slower.
    const member = one(there);
    if (random() < 0.5) await sleep(random() * 20);
    else await member.says(Math.floor(random() * 8));
    await member.end("kill");
    kills += 1;
  }
  for (const { keeper } of fronts) {
    keeper.isDown = false;
    keeper.refuses = () => undefined;
  }
  // Everybody is there, everything works again, and each has one more word.
  for (const member of members) {
    if (member.child === undefined) await begin(member);
    write(member);
  }
  const before = Date.now();
  // Also what somebody has written and didn't come to say.
  const all = () => new Set([...written, ...members.flatMap(({ holds }) => [...holds.keys()])]);
  const lacking = () => members.map(({ holds }) => all().size - holds.size);
  let [last, lastAt] = [lacking().join(), before];
  while (members.some(({ owes }) => owes > 0) || lacking().some((count) => count > 0)) {
    await sleep(500);
    if (lacking().join() !== last) [last, lastAt] = [lacking().join(), Date.now()];
    assert.ok(Date.now() - lastAt < LONG, `still lacking: ${last}`);
  }
  const took = Date.now() - before;
  // And it really is on the disk of each.
  for (const [i, member] of members.entries()) {
    assert.equal(await member.end("close"), 0);
    const file = await openFile(files[i]!);
    assert.deepEqual([...member.holds.keys()].filter((id) => !file.items.has(id)), [], `member ${i} said that it has these`);
    assert.deepEqual([...file.items.keys()].sort(), [...all()].sort(), `on the disk of member ${i}`);
    await file.close();
  }
  const wraps = fronts.reduce((sum, { keeper }) => sum + keeper.handedIn.length, 0);
  t.diagnostic(
    `${MEMBERS} programs, ${KILLS} kills, ${all().size - first.length} items, ${wraps} wraps handed in at ${relays.length} relays; ` +
      `${(took / 1_000).toFixed(0)} s at the end until all had the same; ` +
      `${Math.round(Math.max(...members.map(({ cost }) => cost.memory)) / 2 ** 20)} MB the largest program`,
  );
});

test("relays that do nothing but harm: over the one that's good everything arrives, and it costs little", async (t) => {
  // A group has five relays at most: four bad ones at a time, each with a harm of its own.
  const kinds = Object.keys(HARMS);
  for (let from = 0; from < kinds.length; from += 4) {
    const good = await openFront();
    const harm = fork(new URL("./post/harmful.ts", import.meta.url), kinds.slice(from, from + 4), { execArgv: [] });
    let bad: readonly Done[] = [];
    harm.on("message", (done: readonly Done[]) => (bad = done));
    await once(harm, "message");
    const [lin, kai] = [new Member(0), new Member(1)];
    t.after(async () => {
      for (const member of [lin, kai]) await member.end("kill");
      harm.kill("SIGKILL");
      good.close();
    });
    const { start } = await prepare(t, [lin, kai], [...bad.map(({ address }) => address), good.keeper.address]);
    const wrote: string[] = [];
    for (const member of [lin, kai]) await start(member, (id) => wrote.push(id));
    for (let i = 1; i <= ITEMS; i += 1) {
      lin.tell({ write: { type: "word", word: `word ${i}` } });
      const before = Date.now();
      while (wrote.length < i || wrote.some((id) => !kai.holds.has(id))) {
        await sleep(100);
        assert.ok(Date.now() - before < LONG, `word ${i} didn't come`);
      }
    }
    // Each of them has done to both of them what it does.
    while (bad.some(({ visits }) => visits < 2)) await sleep(100);
    const slowest = Math.max(...wrote.map((id) => kai.holds.get(id)! - lin.holds.get(id)!));
    assert.deepEqual([await lin.end("close"), await kai.end("close")], [0, 0]);
    assert.ok(kai.cost.memory < 400 * 2 ** 20, `${kai.cost.memory} bytes of memory`);
    harm.kill("SIGKILL");
    for (const { kind, visits, sent, gone } of bad) t.diagnostic(`${kind}: ${visits} visits, ${sent} messages, ${gone} times hung up on`);
    t.diagnostic(
      `${ITEMS} items, the slowest there after ${(slowest / 1_000).toFixed(1)} s; Kai's program had ` +
        `${Math.round(kai.cost.memory / 2 ** 20)} MB at the most, and ${(kai.cost.work / 1_000).toFixed(1)} s of work`,
    );
  }
});
