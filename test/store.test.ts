// What this computer keeps of a group, on real files. Everything happens in folders that are made for the test.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { appendFile, chmod, cp, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { inspect } from "node:util";

import {
  DISK,
  createStore,
  findGroups,
  openStore,
  type Cannot,
  type Disk,
  type Options,
  type Store,
} from "../src/store/index.ts";
import { between } from "./store/disk.ts";
import { item, items, read } from "./store/items.ts";
import { textsIn } from "./store/told.ts";

const isWindows = process.platform === "win32";
/** The system's rules about files don't stop its administrator. */
const isStopped = !isWindows && process.getuid?.() !== 0;
/** Windows doesn't let everybody make links. */
const hasLinks = !isWindows;
const NEEDS_RIGHTS = { skip: isStopped ? false : "nothing is closed to this user" };

const GROUP = "0f".repeat(32);
const FILES = ["items", "notes", "key"] as const;
const SAVED = { outcome: "saved" };

/** A place for all groups, which isn't there yet, and the one for ours. */
async function newPlace(t: TestContext): Promise<{ data: string; folder: string }> {
  const place = await mkdtemp(join(tmpdir(), "ringi-store-"));
  t.after(() => rm(place, { recursive: true }));
  const data = join(place, "Ringi", "data");
  return { data, folder: join(data, GROUP) };
}

async function open(data: string, options?: Options, group = GROUP): Promise<Store> {
  const store = await openStore(data, group, read, options);
  assert.ok(store.outcome === "opened", JSON.stringify(store));
  return store;
}

/** The reason why something can't be done, and the file that it's about. */
function whyNot(answer: { readonly outcome: string } | Cannot): string {
  assert.ok("reason" in answer, answer.outcome);
  assert.match(answer.sentence, /^[A-Z].{20,}\.$/);
  return [answer.reason, answer.file].filter((each) => each !== null).join(", ");
}

/** A group with three items and a note, closed. */
async function newGroup(t: TestContext): Promise<{ data: string; folder: string }> {
  const place = await newPlace(t);
  const store = await open(place.data, { create: true });
  assert.deepEqual(await store.add(items(1, 3), [{ name: "by hand", value: true }]), SAVED);
  await store.close();
  return place;
}

test("what was saved is there after a new start: whole, once, and in order", async (t) => {
  const { data, folder } = await newPlace(t);
  const first = await open(data, { create: true });
  assert.deepEqual([first.items.size, first.notes.size, first.damage], [0, 0, []]);
  const all = [...items(1, 5), item(6, 40_960), item(7, 40_960, "漢字 é \\n \u2028 "), ...items(8, 20)];
  assert.ok(all.slice(5, 7).every(({ text }) => Buffer.byteLength(text) === 40_960));
  assert.deepEqual(await first.add(all.slice(0, 10)), SAVED);
  // Some of them again, and some twice at once.
  assert.deepEqual(await first.add([...all.slice(5), ...all]), SAVED);
  assert.deepEqual(textsIn(first), all.map(({ text }) => text));
  assert.deepEqual(await first.note([{ name: "by hand", value: ["0x01", 2, { three: null }] }, { name: "gone", value: 1 }]), SAVED);
  assert.deepEqual(await first.note([{ name: "gone", value: null }, { name: "block", value: 1 }]), SAVED);
  assert.deepEqual(await first.add([], [{ name: "block", value: 2 }, { name: "block", value: 3 }]), SAVED);
  const notes = [["by hand", ["0x01", 2, { three: null }]], ["block", 3]];
  assert.deepEqual([...first.notes], notes);
  const key = first.key();
  assert.equal(key.length, 32);
  await first.close();

  assert.equal(await readFile(join(folder, "items"), "utf8"), all.map(({ text }) => `${text}\n`).join(""));
  const second = await open(data);
  assert.deepEqual(textsIn(second), all.map(({ text }) => text));
  assert.deepEqual([...second.items.keys()], all.map(({ id }) => id));
  assert.deepEqual([...second.notes], notes);
  assert.deepEqual([second.key(), second.damage], [key, []]);
  assert.ok(!second.items.has("nothing") && second.items.get("nothing") === undefined);
  // What's there already isn't written again, and neither is a note that says nothing new.
  const before = await Promise.all(FILES.map((name) => readFile(join(folder, name))));
  assert.deepEqual(await second.add(all, [{ name: "block", value: 3 }, { name: "gone", value: null }]), SAVED);
  assert.deepEqual(await Promise.all(FILES.map((name) => readFile(join(folder, name)))), before);
  await second.close();
});

test("each group has a folder of its own, and only a group's id can name one", async (t) => {
  const { data } = await newPlace(t);
  assert.deepEqual(await findGroups(data), { outcome: "found", groups: [] });
  const other = "ab".repeat(32);
  const stores = [await open(data, { create: true }, other), await open(data, { create: true })];
  assert.notDeepEqual(stores[0]?.key(), stores[1]?.key());
  await stores[0]?.add([item(1)]);
  assert.equal(stores[1]?.items.size, 0);
  // Other things may lie there: some systems put files of their own into every folder.
  await writeFile(join(data, ".DS_Store"), "");
  await mkdir(join(data, "old"));
  assert.deepEqual(await findGroups(data), { outcome: "found", groups: [GROUP, other] });
  for (const name of ["", ".", "..", "../..", GROUP.toUpperCase(), GROUP.slice(1), `${GROUP}0`, `${GROUP}\n`, `../${GROUP}`]) {
    assert.equal(whyNot(await openStore(data, name, read, { create: true })), "group.unfit");
  }
  assert.equal((await readdir(data)).length, 4);
  for (const store of stores) await store.close();
  await writeFile(join(data, "file"), "");
  assert.equal(whyNot(await findGroups(join(data, "file"))), "folder.foreign");
});

test("whoever sets up a group gets the key first, for the item that names the group", async (t) => {
  const { data } = await newPlace(t);
  let given: Uint8Array | null = null;
  // Like the real first item: its id depends on the key that has signed it.
  const store = await createStore(data, read, (key) => {
    given = key;
    return item(key[0] ?? 0, 300, Buffer.from(key.subarray(0, 4)).toString("hex"));
  });
  assert.ok(store.outcome === "opened");
  assert.deepEqual(store.key(), given);
  const [group = ""] = store.items.keys();
  const texts = textsIn(store);
  await store.close();
  assert.deepEqual(await findGroups(data), { outcome: "found", groups: [group] });
  const again = await open(data, {}, group);
  assert.deepEqual([textsIn(again), again.key(), again.damage], [texts, given, []]);
  await again.close();
  // What goes wrong with the caller's own item comes out as it is, and nothing is made.
  await assert.rejects(createStore(data, read, () => { throw new Error("no name yet"); }), /^Error: no name yet$/);
  assert.equal(whyNot(await createStore(data, read, () => ({ id: "../elsewhere", text: "x" }))), "group.unfit");
  assert.deepEqual(await readdir(data), [group]);
});

test("nobody else gets into the folder or can read its files", NEEDS_RIGHTS, async (t) => {
  const { data, folder } = await newGroup(t);
  const modeOf = async (path: string): Promise<number> => (await stat(path)).mode & 0o777;
  for (const each of [folder, data, join(data, "..")]) assert.equal(await modeOf(each), 0o700, each);
  for (const name of FILES) assert.equal(await modeOf(join(folder, name)), 0o600, name);

  // If somebody could, Ringi doesn't go on.
  for (const more of [0o040, 0o004, 0o020, 0o002, 0o010]) {
    await chmod(folder, 0o700 | more);
    assert.equal(whyNot(await openStore(data, GROUP, read)), "folder.open");
    await chmod(folder, 0o700);
    for (const name of FILES) {
      await chmod(join(folder, name), 0o600 | more);
      assert.equal(whyNot(await openStore(data, GROUP, read, { create: true })), `file.open, ${name}`);
      await chmod(join(folder, name), 0o600);
    }
  }
  // The same if it belongs to somebody else. Only an administrator could make such a file, so here the disk says so.
  for (const name of ["", ...FILES]) {
    const lstat: Disk["lstat"] = async (path) => {
      const stats = await DISK.lstat(path);
      return path === join(folder, name) ? Object.create(stats, { uid: { value: stats.uid + 1n } }) : stats;
    };
    const answer = await openStore(data, GROUP, read, { disk: { ...DISK, lstat } });
    assert.equal(whyNot(answer), name === "" ? "folder.open" : `file.open, ${name}`);
    assert.match(("repair" in answer && answer.repair) || "", /^sudo chown -R "\$\(id -u\)" '.*' && chmod -R /);
  }
  await (await open(data)).close();
});

test("on Windows the home folder's own rights keep the others out", { skip: isWindows ? false : "only there" }, async (t) => {
  // Here the test's folder is below the home folder, as the real one is.
  const { folder } = await newGroup(t);
  for (const path of [folder, join(folder, "key")]) {
    const { status, stdout } = spawnSync("icacls", [path], { encoding: "utf8" });
    assert.equal(status, 0);
    assert.match(stdout, /SYSTEM:/);
    assert.doesNotMatch(stdout, /Everyone|BUILTIN\\Users|Authenticated Users|\\Guest/);
  }
});

test("a link, a folder or a file in place of something isn't used", async (t) => {
  const { data, folder } = await newGroup(t);
  const elsewhere = join(data, "elsewhere");
  for (const name of FILES) {
    const path = join(folder, name);
    await rename(path, elsewhere);
    if (hasLinks) {
      await symlink(elsewhere, path);
      assert.equal(whyNot(await openStore(data, GROUP, read, { create: true })), `file.foreign, ${name}`);
      await rm(path);
    }
    await mkdir(path);
    assert.equal(whyNot(await openStore(data, GROUP, read, { create: true })), `file.foreign, ${name}`);
    await rm(path, { recursive: true });
    await rename(elsewhere, path);
  }
  await rename(folder, elsewhere);
  if (hasLinks) {
    await symlink(elsewhere, folder);
    assert.equal(whyNot(await openStore(data, GROUP, read, { create: true })), "folder.foreign");
    await rm(folder);
  }
  await writeFile(folder, "");
  assert.equal(whyNot(await openStore(data, GROUP, read)), "folder.foreign");
  assert.equal(whyNot(await openStore(data, GROUP, read, { create: true })), "folder.foreign");
  await rm(folder);
  await rename(elsewhere, folder);
  await (await open(data)).close();
});

test("what's gone isn't made anew without a word", async (t) => {
  const { data, folder } = await newPlace(t);
  assert.equal(whyNot(await openStore(data, GROUP, read)), "folder.missing");
  assert.deepEqual(await findGroups(data), { outcome: "found", groups: [] });
  // The program ended while it made the folder.
  await mkdir(folder, { recursive: true, mode: 0o700 });
  for (const name of FILES) {
    assert.equal(whyNot(await openStore(data, GROUP, read)), "folder.missing");
    await writeFile(join(folder, name), "", { mode: 0o600 });
  }
  assert.equal(whyNot(await openStore(data, GROUP, read)), "folder.missing");
  const store = await open(data, { create: true });
  await store.close();
  // Now it's a group's folder, though nothing was ever added. Others may know the key already.
  const keyPath = join(folder, "key");
  const line = await readFile(keyPath, "utf8");
  await writeFile(keyPath, `x${line}`);
  assert.equal(whyNot(await openStore(data, GROUP, read, { create: true })), "key.damaged, key");
  assert.equal(await readFile(keyPath, "utf8"), `x${line}`);
  await writeFile(keyPath, line);
  for (const name of FILES) {
    const path = join(folder, name);
    const bytes = await readFile(path);
    await rm(path);
    if (name === "key") await appendFile(join(folder, "items"), `${item(1).text}\n`);
    assert.equal(whyNot(await openStore(data, GROUP, read, { create: true })), `file.missing, ${name}`);
    await writeFile(path, bytes, { mode: 0o600 });
  }
  const again = await open(data);
  assert.deepEqual([again.key(), again.items.size], [store.key(), 1]);
  await again.close();
});

test("one program at a time, and the next one gets in when the first is done", async (t) => {
  const { data } = await newPlace(t);
  const first = await open(data, { create: true });
  for (const options of [{}, { create: true }]) {
    assert.equal(whyNot(await openStore(data, GROUP, read, options)), "folder.in-use");
  }
  // What's still being written is finished before the next one gets in.
  const answers: unknown[] = [];
  void first.add([item(1)]).then((answer) => answers.push(answer));
  await Promise.all([first.close(), first.close()]);
  assert.deepEqual(answers, [SAVED]);
  assert.equal(whyNot(await first.add([item(2)])), "store.closed");
  assert.equal(whyNot(await first.note([{ name: "late", value: true }])), "store.closed");
  const second = await open(data);
  assert.deepEqual([second.items.size, second.notes.size], [1, 0]);
  // The first one is long done, and closing it again takes nothing from the second.
  await first.close();
  assert.equal(whyNot(await openStore(data, GROUP, read)), "folder.in-use");
  await second.close();
});

test("a start that fails doesn't keep the next one out", async (t) => {
  const { data, folder } = await newGroup(t);
  await rename(join(folder, "notes"), join(folder, "elsewhere"));
  assert.equal(whyNot(await openStore(data, GROUP, read)), "file.missing, notes");
  await rename(join(folder, "elsewhere"), join(folder, "notes"));
  await (await open(data)).close();
});

test("a file that's taken away or closed while Ringi runs: it's said, and the next try works once it's back", async (t) => {
  const { data, folder } = await newGroup(t);
  const store = await open(data);
  let number = 3;
  let hand = 0;
  const add = () => store.add([item(number + 1)], [{ name: "hand", value: hand + 1 }]);
  const works = async () => {
    assert.deepEqual(await add(), SAVED);
    [number, hand] = [number + 1, hand + 1];
    assert.deepEqual([store.items.size, store.notes.get("hand")], [number, hand]);
  };
  await works();
  for (const name of ["items", "notes"] as const) {
    const path = join(folder, name);
    const elsewhere = join(folder, "elsewhere");
    const failsWith = async (reason: string) => {
      assert.equal(whyNot(await add()), `${reason}, ${name}`);
      assert.deepEqual([store.items.size, store.notes.get("hand")], [number, hand]);
    };
    await rename(path, elsewhere);
    await failsWith("file.missing");
    if (hasLinks) {
      await symlink(elsewhere, path);
      await failsWith("file.foreign");
      await rm(path);
    }
    await mkdir(path);
    await failsWith("file.foreign");
    await rm(path, { recursive: true });
    await rename(elsewhere, path);
    await works();
    if (isStopped) {
      await chmod(path, 0o400);
      await failsWith("disk.closed");
      await chmod(path, 0o640);
      await failsWith("file.open");
      await chmod(path, 0o600);
      await works();
    }
  }
  await store.close();
  const again = await open(data);
  assert.deepEqual([textsIn(again), again.damage], [items(1, number).map(({ text }) => text), []]);
  assert.equal(again.notes.get("hand"), hand);
  await again.close();
});

test("a file that another program has changed isn't written to, until a new start has read it", async (t) => {
  const { data, folder } = await newGroup(t);
  for (const change of [
    (path: string) => appendFile(path, `${item(10).text}\n`),
    async (path: string) => writeFile(path, (await readFile(path, "utf8")).slice(0, -1)),
  ]) {
    const store = await open(data);
    const size = store.items.size;
    await change(join(folder, "items"));
    const changed = await readFile(join(folder, "items"));
    assert.equal(whyNot(await store.add([item(11)], [{ name: "eleven", value: 1 }])), "file.changed, items");
    assert.deepEqual([store.items.size, store.notes.has("eleven")], [size, false]);
    assert.deepEqual(await readFile(join(folder, "items")), changed);
    await store.close();
  }
  const again = await open(data);
  assert.deepEqual(textsIn(again), [...items(1, 3), item(10)].map(({ text }) => text));
  assert.deepEqual([...again.notes], [["by hand", true]]);
  await again.close();
});

test("what can't be a line isn't saved, and nothing that came with it", async (t) => {
  const { data, folder } = await newGroup(t);
  const store = await open(data);
  const before = await Promise.all(FILES.map((name) => readFile(join(folder, name))));
  for (const text of ["", "two\nlines", "\n", "half a character \ud83d", item(4, 40_961).text]) {
    const some = [item(5), { id: "it", text }, item(6)];
    assert.equal(whyNot(await store.add(some, [{ name: "it", value: 1 }])), "line.unfit, items");
  }
  const round: unknown[] = [];
  round.push(round);
  for (const value of ["x".repeat(40_960), undefined, 1n, round]) {
    assert.equal(whyNot(await store.add([item(5)], [{ name: "it", value: value as string }])), "line.unfit, notes");
  }
  assert.equal(whyNot(await store.note([{ name: 1 as unknown as string, value: 1 }])), "line.unfit, notes");
  assert.deepEqual([store.items.size, [...store.notes]], [3, [["by hand", true]]]);
  assert.deepEqual(await Promise.all(FILES.map((name) => readFile(join(folder, name)))), before);
  await store.close();
});

test("nobody can change here what's on the disk", async (t) => {
  const { data } = await newGroup(t);
  const store = await open(data);
  const value = { list: [1, 2], deep: { er: "yes" } };
  await store.note([{ name: "mine", value }]);
  value.list.push(3);
  const kept = store.notes.get("mine") as typeof value;
  assert.throws(() => kept.list.push(3), TypeError);
  assert.throws(() => (kept.deep.er = "no"), TypeError);
  assert.deepEqual(kept, { list: [1, 2], deep: { er: "yes" } });
  store.key().fill(0);
  const again = store.key();
  assert.ok(again.some((byte) => byte !== 0));
  await store.close();
});

test("the key is never shown: not by printing the store, not in a reason", async (t) => {
  const { data, folder } = await newGroup(t);
  const store = await open(data);
  const key = Buffer.from(store.key());
  const secrets = [key.toString("hex"), key.toString("base64"), [...key].join(","), [...key].join(", ")];
  const path = join(folder, "key");
  const line = await readFile(path, "utf8");
  assert.ok(line.includes(secrets[0] ?? ""));
  const shown = [
    inspect(store, { showHidden: true, getters: true, depth: Infinity, maxArrayLength: Infinity, maxStringLength: Infinity }),
    JSON.stringify(store),
    JSON.stringify(await findGroups(data)),
    JSON.stringify(await openStore(data, GROUP, read)),
  ];
  await store.close();
  // A key that isn't as it was isn't replaced either.
  const changed = line.replace(/[0-9a-f]"/, (digit) => (digit === '0"' ? '1"' : '0"'));
  for (const damaged of [changed, `${line}${line}`, `x${line}`, line.slice(0, -2), "\n", "x".repeat(50_000)]) {
    await writeFile(path, damaged);
    const answer = await openStore(data, GROUP, read, { create: true });
    assert.equal(whyNot(answer), "key.damaged, key");
    assert.equal(await readFile(path, "utf8"), damaged);
    shown.push(inspect(answer, { showHidden: true, depth: Infinity }));
  }
  for (const text of shown) {
    for (const secret of secrets) for (let at = 0; at + 12 <= secret.length; at += 1) {
      assert.ok(!text.includes(secret.slice(at, at + 12)), "a piece of the key is shown");
    }
  }
  // Without its line's end it's still whole, as some editors leave it.
  await writeFile(path, line.trimEnd());
  const again = await open(data);
  assert.deepEqual(Buffer.from(again.key()), key);
  await again.close();
});

test("a copy of the folder is as good as the folder, once it's closed to others", async (t) => {
  const { data, folder } = await newGroup(t);
  // Whatever the folder's name is, for example that of somebody's home.
  const other = join(data, "..", "Lin's $HOME; `echo` & copy");
  await cp(folder, join(other, GROUP), { recursive: true });
  if (isWindows) {
    await chmod(join(other, GROUP), 0o700);
  } else {
    // As it comes from a stick, or as others gave it away. The command that's shown puts all of it right.
    for (const [name, mode] of [["", 0o755], ["items", 0o644], ["key", 0o444]] as const) {
      await chmod(join(other, GROUP, name), mode);
      const answer = await openStore(other, GROUP, read);
      assert.equal(whyNot(answer), name === "" ? "folder.open" : `file.open, ${name}`);
      assert.ok(answer.outcome === "can't" && answer.repair !== null);
      assert.ok(!answer.repair.includes("sudo"));
      for (const each of ["items", "notes"]) await chmod(join(other, GROUP, each), 0o444);
      assert.equal(spawnSync("sh", ["-c", answer.repair]).status, 0);
      await (await open(other)).close();
    }
  }
  const [first, second] = [await open(data), await open(other)];
  assert.deepEqual([textsIn(second), [...second.notes], second.key()], [textsIn(first), [...first.notes], first.key()]);
  // Two folders are two groups to this part: it can't know that somebody uses a copy.
  assert.deepEqual([await first.add([item(4)]), await second.add([item(5)])], [SAVED, SAVED]);
  await first.close();
  await second.close();
});

test("many callers at once cost one flush of each file, and the notes go first", async (t) => {
  const { data } = await newPlace(t);
  const calls: string[] = [];
  const disk = between(DISK, (call) => {
    calls.push(call);
    return null;
  });
  const store = await open(data, { create: true, disk });
  calls.length = 0;
  const some = items(1, 5000, 3000);
  const start = performance.now();
  const answers = await Promise.all(some.map((each) => store.add([each])));
  t.diagnostic(`5,000 items of 3 kB: ${Math.round(performance.now() - start)} ms`);
  assert.ok(answers.every(({ outcome }) => outcome === "saved"));
  assert.deepEqual([calls.filter((call) => call === "sync").length, store.items.size], [1, 5000]);
  calls.length = 0;
  await Promise.all(items(5001, 100).map((each, i) => store.add([each], [{ name: `note ${i}`, value: each.id }])));
  assert.deepEqual(calls.filter((call) => call === "sync").length, 2);
  await store.close();
});

test("notes that don't count any more are left out at a start", async (t) => {
  const { data, folder } = await newGroup(t);
  const path = join(folder, "notes");
  const store = await open(data);
  for (let round = 0; round < 12; round += 1) {
    await store.note([{ name: "large", value: `${round} ${"x".repeat(30_000)}` }, { name: `small ${round}`, value: round }]);
  }
  await store.note([{ name: "large", value: "small now" }, { name: "small 3", value: null }]);
  const notes = [...store.notes];
  assert.equal(notes.length, 13);
  await store.close();
  const before = (await stat(path)).size;
  assert.ok(before > 350_000);
  const again = await open(data);
  assert.deepEqual([...again.notes], notes);
  const after = (await stat(path)).size;
  assert.ok(after < 2000, `${after} bytes`);
  assert.deepEqual((await readdir(folder)).filter((name) => name !== "lock").sort(), ["items", "key", "notes"]);
  if (isStopped) assert.equal((await stat(path)).mode & 0o777, 0o600);
  assert.deepEqual(await again.note([{ name: "large", value: 1 }]), SAVED);
  await again.close();
  // The next start has nothing to do.
  const next = await open(data);
  assert.deepEqual([...next.notes].map(([name]) => name), notes.map(([name]) => name));
  assert.ok((await stat(path)).size > after);
  // However many notes there are: where most of them count, they stay as they are.
  await next.note(Array.from({ length: 10 }, (_, i) => ({ name: `large ${i}`, value: "y".repeat(30_000) })));
  await next.close();
  const calls: string[] = [];
  const last = await open(data, { disk: between(DISK, (call) => (calls.push(call), null)) });
  assert.deepEqual([last.notes.size, calls.includes("rename")], [23, false]);
  await last.close();
});

test("a full disk: it's said, what was there stays, and it goes on once there's room", { skip: isWindows }, async (t) => {
  const { data, folder } = await newPlace(t);
  // So many blocks of 512 or 1,024 bytes may a file of this process have, and then writing fails.
  const script = 'ulimit -S -f 64; exec "$0" "$@"';
  const program = fileURLToPath(new URL("./store/full.ts", import.meta.url));
  const { stdout, stderr } = spawnSync("sh", ["-c", script, process.execPath, program, data, GROUP], { encoding: "utf8" });
  assert.equal(stderr, "");
  const { saved, full, roomy, after } = JSON.parse(stdout);
  assert.ok(saved >= 6, `${saved} items`);
  assert.deepEqual([full.reason, full.file, full.code], ["disk.full", "items", "EFBIG"]);
  // Only Linux takes the limit away from a program that runs. Elsewhere it's the next start that has room.
  if (roomy) assert.deepEqual(after, SAVED);
  t.diagnostic(`${saved} items of 5 kB went in${roomy ? ", and the next one when there was room" : ""}`);
  const count = saved + (roomy ? 1 : 0);
  const store = await open(data);
  assert.deepEqual([textsIn(store), store.damage], [items(1, count, 5000).map(({ text }) => text), []]);
  assert.equal(store.notes.get("last"), count);
  assert.equal((await stat(join(folder, "items"))).size, count * 5001);
  assert.deepEqual(await store.add([item(count + 1, 5000)]), SAVED);
  await store.close();
});

test("the store asks the system only for files, the lock, random numbers, sums and a pause", () => {
  const folder = new URL("../src/store/", import.meta.url);
  const found: string[] = [];
  for (const file of readdirSync(folder)) {
    if (!file.endsWith(".ts")) continue;
    const text = readFileSync(new URL(file, folder), "utf8").replace(/^\s*(\/\/|\/?\*).*$/gm, "");
    for (const [, names, from] of text.matchAll(/^import ([^;]*?) from "([^."][^"]*)";$/gm)) found.push(`${file}: ${names} from ${from}`);
    for (const [use] of text.matchAll(/\b(?:fetch|WebSocket|EventSource|import|require|eval|Function|console)\b\s*[(.]/g)) found.push(`${file}: ${use}`);
    for (const [use] of text.matchAll(/\b(?:process|globalThis)\b[.\w]*/g)) found.push(`${file}: ${use}`);
  }
  assert.deepEqual([...new Set(found)].sort(), [
    "disk.ts: type { BigIntStats } from node:fs",
    "disk.ts: { lstat, mkdir, open, readdir, rename, unlink } from node:fs/promises",
    "folder.ts: process.getuid",
    "folder.ts: process.platform",
    "folder.ts: { constants, type BigIntStats } from node:fs",
    "folder.ts: { dirname, join, resolve } from node:path",
    "key.ts: { constants } from node:fs",
    "key.ts: { join } from node:path",
    "key.ts: { randomBytes } from node:crypto",
    "lines.ts: { constants } from node:fs",
    "lines.ts: { isUtf8 } from node:buffer",
    "lines.ts: { setImmediate as nextTurn } from node:timers/promises",
    "lock.ts: process.platform",
    "lock.ts: { closeSync, constants, openSync } from node:fs",
    "lock.ts: { createServer } from node:net",
    "lock.ts: { join } from node:path",
    "notes.ts: { createHash } from node:crypto",
    "run.ts: { constants } from node:fs",
    "run.ts: { join } from node:path",
    "store.ts: { join } from node:path",
  ]);
});
