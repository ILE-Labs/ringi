// How much time and memory a start takes, measured in a program of its own.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";

import { openStore } from "../src/store/index.ts";
import { item, read } from "./store/items.ts";

const GROUP = "0f".repeat(32);

/** Starts a program that opens a group with these pieces as its items. */
async function cost(t: TestContext, pieces: Iterable<string | Buffer>) {
  const data = await mkdtemp(join(tmpdir(), "ringi-store-"));
  t.after(() => rm(data, { recursive: true }));
  const store = await openStore(data, GROUP, read, { create: true });
  assert.ok(store.outcome === "opened");
  await store.close();
  const file = await open(join(data, GROUP, "items"), "a");
  for (const piece of pieces) await file.appendFile(piece);
  await file.close();
  const program = fileURLToPath(new URL("./store/reader.ts", import.meta.url));
  const { stdout, stderr } = spawnSync(process.execPath, [program, data, GROUP], { encoding: "utf8" });
  assert.equal(stderr, "");
  const { items, damage, ms, cpu, own, most } = JSON.parse(stdout);
  const [time, work, memory, node] = [ms, cpu, most, own].map(Math.round);
  t.diagnostic(`${items} items: ${time} ms, ${work} ms of them at work; ${memory} MB, ${node} MB of them before it began`);
  return { items, damage, cpu, megabytes: most - own };
}

function* lines(count: number, size: number, filler?: string): Generator<string> {
  for (let number = 1; number <= count; number += 1) yield `${item(number, size, filler).text}\n`;
}

test("2,000 items of 3 kB are read back in less than half a second", async (t) => {
  const { items, damage, cpu } = await cost(t, lines(2000, 3000));
  assert.deepEqual([items, damage], [2000, []]);
  // The time at work, not the clock's: this computer may have other things to do.
  assert.ok(cpu < 500, `${cpu} ms`);
});

test("2,000 of the largest items take less than twice their own size in memory, whatever is written in them", async (t) => {
  // In a string, one Chinese character makes the system take two bytes for every other one too.
  const { items, damage, megabytes } = await cost(t, lines(2000, 40_960, "漢"));
  assert.deepEqual([items, damage], [2000, []]);
  // Their own size is 78 MB. On Linux they take about 105, and with strings it would be 185.
  assert.ok(megabytes < 2 * 78, `${megabytes} MB`);
});

test("a line without an end takes no memory", async (t) => {
  const part = Buffer.alloc(8 * 1024 * 1024, "x");
  const { items, damage, megabytes } = await cost(t, [`${item(1).text}\n`, ...Array(25).fill(part), `\n${item(2).text}\n`]);
  assert.deepEqual([items, damage], [2, [{ file: "items", cut: 0, bad: 1, lines: [2] }]]);
  assert.ok(megabytes < 60, `${megabytes} MB`);
});
