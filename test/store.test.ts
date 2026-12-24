// What this computer keeps of a group, on real files. Everything happens in folders that are made for the test.

import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";

import { openStore, type Cannot, type Options, type Store } from "../src/store/index.ts";
import { item, items, read } from "./store/items.ts";

const isWindows = process.platform === "win32";

/** A place for a group's folder, which isn't there yet. */
async function newPlace(t: TestContext): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "ringi-store-"));
  t.after(() => rm(folder, { recursive: true }));
  return join(folder, "Ringi", "data", "group");
}

function opened(answer: Store | Cannot): Store {
  assert.ok(answer.outcome === "opened", JSON.stringify(answer));
  return answer;
}
const open = async (folder: string, options?: Options): Promise<Store> => opened(await openStore(folder, read, options));

function reasonOf(answer: { readonly outcome: string } | Cannot): string {
  assert.ok("reason" in answer, answer.outcome);
  assert.ok(answer.sentence.length > 20);
  return answer.reason;
}

const textsIn = (store: Store): string[] => [...store.items].map(([, text]) => text);

test("what was saved is there after a new start, whole, once, and in order", async (t) => {
  const folder = await newPlace(t);
  const first = await open(folder, { create: true });
  assert.deepEqual([first.items.size, first.notes.size, first.damage], [0, 0, []]);
  const all = [...items(1, 5), item(6, 40_960), item(7, 40_960, "漢字 é \\n \u2028"), ...items(8, 20)];
  assert.deepEqual(await first.add(all.slice(0, 10)), { outcome: "saved" });
  // Some of them again, some twice at once.
  assert.deepEqual(await first.add([...all.slice(5), ...all]), { outcome: "saved" });
  assert.deepEqual(textsIn(first), all.map(({ text }) => text));
  assert.deepEqual(await first.note([{ name: "by hand", value: ["0x01", 2, { three: null }] }, { name: "gone", value: 1 }]), { outcome: "saved" });
  assert.deepEqual(await first.note([{ name: "gone", value: null }, { name: "block", value: 1 }]), { outcome: "saved" });
  assert.deepEqual(await first.note([{ name: "block", value: 2 }, { name: "block", value: 3 }]), { outcome: "saved" });
  const notes = [...first.notes];
  assert.deepEqual(notes, [["by hand", ["0x01", 2, { three: null }]], ["block", 3]]);
  const key = first.key();
  assert.equal(key.length, 32);
  await first.close();

  assert.equal(await readFile(join(folder, "items"), "utf8"), all.map(({ text }) => `${text}\n`).join(""));
  const second = await open(folder);
  assert.deepEqual(textsIn(second), all.map(({ text }) => text));
  assert.deepEqual([...second.items.keys()], all.map(({ id }) => id));
  assert.deepEqual([...second.notes], notes);
  assert.deepEqual([second.key(), second.damage], [key, []]);
  assert.equal(second.items.get(item(6, 40_960).id), item(6, 40_960).text);
  assert.ok(!second.items.has("nothing") && second.items.get("nothing") === undefined);
  await second.close();
});

test("nobody else gets into the folder or can read its files", { skip: isWindows }, async (t) => {
  const folder = await newPlace(t);
  const store = await open(folder, { create: true });
  for (const each of [folder, join(folder, ".."), join(folder, "..", "..")]) {
    assert.equal((await stat(each)).mode & 0o777, 0o700, each);
  }
  for (const name of await readdir(folder)) assert.equal((await stat(join(folder, name))).mode & 0o777, 0o600, name);
  await store.close();
});

test("a second one hears that the folder is in use, and gets in once the first is done", async (t) => {
  const folder = await newPlace(t);
  const first = await open(folder, { create: true });
  for (const options of [{}, { create: true }]) {
    assert.equal(reasonOf(await openStore(folder, read, options)), "folder.in-use");
  }
  // Another group's folder is another matter.
  const other = await open(`${folder}-2`, { create: true });
  await other.close();
  await first.close();
  await (await open(folder)).close();
});

test("a folder that's gone isn't made anew without a word", async (t) => {
  const folder = await newPlace(t);
  assert.equal(reasonOf(await openStore(folder, read)), "folder.missing");
  const store = await open(folder, { create: true });
  await store.add([item(1)]);
  await store.close();
  assert.deepEqual(reasonOf(await store.add([item(2)])), "store.closed");
  const path = join(folder, "key");
  const key = await readFile(path);
  await rm(path);
  const answer = await openStore(folder, read, { create: true });
  assert.ok(answer.outcome === "can't");
  assert.deepEqual([answer.reason, answer.file], ["file.missing", "key"]);
  await writeFile(path, key, { mode: 0o600 });
  await (await open(folder)).close();
});
