// Real programs, killed at random moments and at certain ones, and two of them at once.

import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { test, type TestContext } from "node:test";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { openStore } from "../src/store/index.ts";
import { item, numbered, read } from "./store/items.ts";
import { textsIn } from "./store/told.ts";

/** Few, for slow computers. Before a change of the store is published, 300 kills and 200 races should pass. */
const KILLS = Number(process.env["RINGI_KILLS"] ?? 6);
const RACES = Number(process.env["RINGI_RACES"] ?? 60);
/** So often in the same folder. Then a new one: otherwise most of the time would go into reading old items. */
const KILLS_PER_GROUP = KILLS > 30 ? 10 : 2;
/** Small items, usual ones, and large ones: then many at once are megabytes. */
const SIZES = [300, 6000, 40_000];
/** So many bytes go to the disk at a time. With few of them, a kill leaves half a line. */
const PIECES = [Infinity, 500, 100_000];

const groupOf = (number: number): string => number.toString(16).padStart(64, "0");

async function newFolder(t: TestContext): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "ringi-store-"));
  t.after(() => rm(folder, { recursive: true }));
  return folder;
}

const pathOf = (program: string): string => fileURLToPath(new URL(`./store/${program}`, import.meta.url));

const run = (program: string, ...args: string[]): ChildProcess =>
  spawn(process.execPath, [pathOf(program), ...args], { stdio: ["pipe", "pipe", "inherit"] });

test(`a program killed ${KILLS} times while it writes: all that was answered is there, whole, once, in order`, async (t) => {
  const data = await newFolder(t);
  const count = { cut: 0, untold: 0, opening: 0, items: 0 };
  let told = 0;
  let key: Uint8Array | null = null;
  for (let kill = 0; kill < KILLS; kill += 1) {
    if (kill % KILLS_PER_GROUP === 0) [told, key] = [0, null];
    const number = Math.floor(kill / KILLS_PER_GROUP);
    const group = groupOf(number);
    const size = SIZES[number % SIZES.length] ?? 0;
    const program = run("writer.ts", data, group, String(size), String(PIECES[number % PIECES.length]));
    let text = "";
    program.stdout?.setEncoding("utf8").on("data", (part) => (text += part));
    const ended = once(program, "close");
    // Now and then while it still opens the folder, but mostly after some answers.
    const answers = Math.random() < 0.2 ? 0 : 1 + Math.floor(Math.random() * 5);
    while (text.split("\n").length <= answers) await once(program.stdout!, "data");
    await setTimeout(Math.random() * 80);
    program.kill("SIGKILL");
    await ended;
    // Its last words may have been cut off.
    const words = text.slice(0, text.lastIndexOf("\n") + 1).trimEnd().split("\n");
    if (text === "") count.opening += 1;
    else for (const word of words) assert.match(word, /^saved \d+$/);
    told = Math.max(told, ...words.map((word) => Number(word.split(" ")[1] ?? 0)));

    // The next start gets in by itself, and everything is there.
    const store = await openStore(data, group, read, { create: true });
    assert.ok(store.outcome === "opened", JSON.stringify(store));
    const texts = textsIn(store);
    assert.ok(texts.length >= told, `${told} items were told, and ${texts.length} are there`);
    assert.ok(texts.every((each, i) => each === numbered(i + 1, size).text), "each is whole, once, in its place");
    for (let each = 3; each <= texts.length; each += 3) assert.equal(store.notes.get(`about ${each}`), each);
    for (const { bad, cut } of store.damage) {
      assert.equal(bad, 0);
      if (cut > 0) count.cut += 1;
    }
    key ??= store.key();
    assert.deepEqual(store.key(), key);
    count.untold += texts.length - told;
    count.items += texts.length;
    told = texts.length;
    await store.close();
  }
  t.diagnostic(
    `${count.cut} half lines cut off, ${count.untold} items there that nobody had been told of, ` +
      `${count.opening} killed before the folder was open, ${count.items} items checked`,
  );
});

/**
 * Moments while an item and its note are saved: how many calls to the disk came before, and what would come next. The
 * note is written by then, and mostly the item too: a kill takes nothing from what the system has already got.
 */
const MOMENTS = [
  { calls: 3, next: "sync notes", hasItem: false },
  { calls: 5, next: "lstat items", hasItem: false },
  { calls: 8, next: "sync items", hasItem: true },
  // Flushed, but nobody was told.
  { calls: 9, next: "close items", hasItem: true },
  { calls: 10, next: "the answer", hasItem: true },
];

test("a program killed while it saves an item: that's there whole and with its note, or not at all, and it goes on", async (t) => {
  const data = await newFolder(t);
  const all: string[] = [];
  for (const [i, { calls, next, hasItem }] of MOMENTS.entries()) {
    const number = 2 * i + 1;
    const args = [pathOf("last.ts"), data, groupOf(1), String(number), String(calls)];
    const { stdout, stderr } = spawnSync(process.execPath, args, { encoding: "utf8" });
    assert.deepEqual([stdout, stderr], [next, ""]);
    if (hasItem) all.push(item(number).text);
    const store = await openStore(data, groupOf(1), read);
    assert.ok(store.outcome === "opened", JSON.stringify(store));
    assert.deepEqual([textsIn(store), store.damage], [all, []], `killed before: ${next}`);
    assert.equal(store.notes.get(`about ${number}`), number);
    const after = item(number + 1);
    assert.equal((await store.add([after])).outcome, "saved");
    all.push(after.text);
    await store.close();
  }
});

test(`two programs start in the same instant, ${RACES} times: exactly one gets in`, async (t) => {
  const data = await newFolder(t);
  const rivals = [run("rival.ts"), run("rival.ts")].map((program) => {
    t.after(() => program.kill("SIGKILL"));
    const lines = createInterface({ input: program.stdout! })[Symbol.asyncIterator]();
    return async (line: string): Promise<string> => {
      program.stdin?.write(`${line}\n`);
      return (await lines.next()).value;
    };
  });
  const tellBoth = (line: string) => Promise.all(rivals.map((tell) => tell(line)));
  await tellBoth("");
  const wins = [0, 0];
  for (let race = 0; race < RACES; race += 1) {
    // Every second time there's no folder yet, and both want to make it.
    const group = groupOf(Math.floor(race / 2));
    const at = performance.timeOrigin + performance.now() + 8;
    const answers = await tellBoth(JSON.stringify({ at, data, group }));
    assert.deepEqual(answers.toSorted(), ["folder.in-use", "opened"], `race ${race}`);
    wins[answers.indexOf("opened")]! += 1;
    await tellBoth("");
  }
  t.diagnostic(`the first one got in ${wins[0]} times, the second one ${wins[1]} times`);
});

test("a program that was killed doesn't keep the next one out, and one that runs does", async (t) => {
  const data = await newFolder(t);
  const program = run("writer.ts", data, groupOf(1), "3000", "Infinity");
  t.after(() => program.kill("SIGKILL"));
  const ended = once(program, "close");
  await once(program.stdout!.setEncoding("utf8"), "data");
  const answer = await openStore(data, groupOf(1), read);
  assert.ok(answer.outcome === "can't" && answer.reason === "folder.in-use", JSON.stringify(answer));
  program.kill("SIGKILL");
  program.stdout!.resume();
  await ended;
  const store = await openStore(data, groupOf(1), read);
  assert.ok(store.outcome === "opened", JSON.stringify(store));
  await store.close();
});
