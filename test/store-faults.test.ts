// What was once said to be saved stays, whatever happens to the computer: any call to its disk can fail, and at any
// call the program can be killed or the power can go.

import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test, type TestContext } from "node:test";

import {
  DISK,
  createStore,
  openStore,
  type Cannot,
  type Disk,
  type File,
  type Item,
  type Note,
  type Store,
} from "../src/store/index.ts";
import { Random } from "./random.ts";
import { MemoryDisk, between, failure, type Call, type Fault } from "./store/disk.ts";
import { item, items, read } from "./store/items.ts";
import { Told, notesOf, textsIn } from "./store/told.ts";

const LIVES = Number(process.env["RINGI_LIVES"] ?? 400);

const DATA = resolve("/home/member/Ringi/data");
const GROUP = "0f".repeat(32);

const REASONS: Readonly<Record<string, string>> = {
  ENOSPC: "disk.full",
  EFBIG: "disk.full",
  EROFS: "disk.closed",
  EIO: "disk.failed",
};
const CODES = Object.keys(REASONS);

function checkReason({ reason, code, file }: Cannot, codes = CODES): void {
  assert.ok(code !== null && codes.includes(code), `${reason}, ${file}, ${code}`);
  assert.equal(reason, REASONS[code]);
}

/** A few lives of one program, one after the other on the same disk. Each ends at some call. */
async function live(seed: number): Promise<void> {
  const random = new Random(seed);
  const told = new Told();
  let disk = new MemoryDisk(random);
  let numbers = 0;
  const someItems = (): Item[] => {
    // Now and then some that were there before, or that were tried before.
    const isNew = numbers === 0 || random.chance(0.8);
    const from = isNew ? numbers + 1 : random.int(1, numbers);
    const some = items(from, random.int(1, 5), random.pick([90, 200, 700]));
    if (isNew) numbers += some.length;
    return random.chance(0.1) ? [...some, ...some] : some;
  };
  const someNotes = (): Note[] =>
    Array.from({ length: random.int(1, 3) }, () => ({
      name: random.pick(["by hand", "missing since", "relay"]),
      value: random.pick([null, true, random.int(1, 1e9), { many: "y".repeat(random.int(1, 300)) }]),
    }));

  for (let life = random.int(1, 5); life >= 0; life -= 1) {
    // The last one has no trouble.
    let left = life === 0 ? Infinity : random.int(1, 90);
    const chance = life === 0 ? 0 : random.pick([0, 0.03, 0.2]);
    // Anything can fail, or only what's done with one of the files.
    const aim = random.pick(["", "items", "notes"]);
    let hasEnded = false;
    let isOpen = false;
    const ask = (call: Call, path: string): Fault | null => {
      if (hasEnded) throw failure("ENDED");
      left -= 1;
      if (left <= 0) {
        hasEnded = true;
        if (random.chance(0.5)) throw failure("ENDED");
        return { error: failure("ENDED"), part: call === "write" ? random.next() : 1 };
      }
      if (!path.endsWith(aim) || !random.chance(chance)) return null;
      // Often the end is near then.
      if (random.chance(0.3)) left = Math.min(left, random.int(1, 15));
      // A folder further up in which Ringi has just made something isn't closed or read-only.
      const error = failure(path.startsWith(join(DATA, GROUP)) ? random.pick(CODES) : "EIO");
      // Nothing is done at all; or it's done, and only said to have failed; or a flush gives up what it hasn't written.
      if (!isOpen || call === "lock" || random.chance(0.5)) throw error;
      return { error, part: random.pick([0, random.next(), 1]) };
    };
    const front = between(disk, ask);

    do {
      const store = await openStore(DATA, GROUP, read, { create: true, disk: front });
      if (hasEnded) break;
      if (store.outcome === "can't") {
        checkReason(store);
        continue;
      }
      told.check(store);
      isOpen = true;
      for (let round = random.int(1, 6); round > 0 && !hasEnded; round -= 1) {
        const answers = Array.from({ length: random.int(1, 4) }, async () => {
          const some = random.chance(0.7) ? someItems() : [];
          const notes = [...notesOf(some), ...(some.length === 0 || random.chance(0.2) ? someNotes() : [])];
          const asked = told.asks(some, notes);
          const answer = await (some.length === 0 ? store.note(notes) : store.add(some, notes));
          // Nobody hears an answer that comes after the end.
          if (hasEnded) return;
          told.hears(asked, answer, store);
          if (answer.outcome === "can't") return checkReason(answer);
          for (const { id, text } of some) assert.equal(store.items.get(id), text);
          for (const { name } of notesOf(some)) assert.ok(store.notes.has(name));
        });
        await Promise.all(answers);
      }
      if (!hasEnded) await store.close();
      isOpen = false;
      if (life === 0) return;
    } while (!hasEnded);

    if (random.chance(0.5)) {
      disk = disk.afterKill();
    } else {
      disk = disk.afterPowerCut();
      told.hasPieces = true;
    }
  }
}

async function lives(first: number, count: number): Promise<void> {
  for (let seed = first; seed < first + count; seed += 1) {
    await live(seed).catch((error: unknown) => {
      throw new Error(`seed ${seed}`, { cause: error });
    });
  }
}

test("random lives: failing calls, kills and power cuts, and nothing that was told is lost", () => lives(1, LIVES));

test("the same as on Windows, where no program can flush a folder", async (t) => {
  const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
  t.after(() => Object.defineProperty(process, "platform", platform));
  Object.defineProperty(process, "platform", { ...platform, value: "win32" });
  await lives(1_000_001, Math.ceil(LIVES / 4));
});

/** One short story. Everything that can't be done is tried a second time, and then it has to work. */
async function story(data: string, disk: Disk, told: Told, checkFailure: (cannot: Cannot) => void): Promise<void> {
  const twice = async <T extends { readonly outcome: string }>(work: () => Promise<T | Cannot>): Promise<T> => {
    const first = await work();
    if (!("reason" in first)) return first;
    checkFailure(first);
    const second = await work();
    assert.ok(!("reason" in second), `the second time: ${JSON.stringify(second)}`);
    return second;
  };
  for (const from of [1, 11]) {
    const store = await twice<Store>(() => openStore(data, GROUP, read, { create: true, disk }));
    told.check(store);
    for (const some of [items(from, 3), items(from + 3, 1, 5000), items(from, 6)]) {
      const asked = told.asks(some, notesOf(some));
      told.hears(asked, await twice(() => store.add(some, notesOf(some))), store);
    }
    const notes = [{ name: "relay", value: from }, { name: "x".repeat(300), value: from }];
    const asked = told.asks([], notes);
    told.hears(asked, await twice(() => store.note(notes)), store);
    await store.close();
  }
}

/** Counts the calls of the story, then plays it once for each of them, and that one fails in each of these ways. */
async function eachCallFails(
  newDisk: () => Promise<{ data: string; disk: Disk; after: () => Disk }>,
  faults: (call: Call, isEarly: boolean) => Fault[],
) {
  const calls: Call[] = [];
  const first = await newDisk();
  const count = between(first.disk, (call) => {
    calls.push(call);
    return null;
  });
  await story(first.data, count, new Told(), () => assert.fail("without a fault everything works"));
  let failed = 0;
  for (const [at, call] of calls.entries()) {
    const isEarly = calls.slice(0, at).filter((each) => each === call).length < 2;
    for (const fault of faults(call, isEarly)) {
      const { data, disk, after } = await newDisk();
      const told = new Told();
      let number = -1;
      const front = between(disk, () => {
        number += 1;
        return number === at ? fault : null;
      });
      const code = (fault.error as NodeJS.ErrnoException).code ?? "";
      await story(data, front, told, (cannot) => {
        failed += 1;
        checkReason(cannot, [code]);
      });
      // And another start, after the power went.
      const store = await openStore(data, GROUP, read, { disk: after() });
      assert.ok(store.outcome === "opened", JSON.stringify(store));
      assert.deepEqual(store.damage, [], `${call}, number ${at}`);
      told.check(store);
      assert.equal(told.texts.length, 14);
      await store.close();
    }
  }
  return { calls: calls.length, failed };
}

test("each call to the disk fails once: it's said why, nothing is lost or doubled, and the next try works", async (t) => {
  const random = new Random(7);
  const { calls, failed } = await eachCallFails(
    async () => {
      const disk = new MemoryDisk(random);
      return { data: DATA, disk, after: () => disk.afterPowerCut() };
    },
    (call) =>
      (call === "write" ? [0, 0.4, 1] : call === "lock" ? [0] : [0, 1]).map((part) => ({
        error: failure(random.pick(["ENOSPC", "EIO"])),
        part,
      })),
  );
  t.diagnostic(`${calls} calls, ${failed} answers of "can't"`);
  assert.ok(calls > 60 && failed > 100, `${calls} calls, ${failed} failures`);
});

async function newFolder(t: TestContext): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "ringi-store-"));
  t.after(() => rm(folder, { recursive: true }));
  return folder;
}

test("the same with real files, for the first calls of each kind", async (t) => {
  const folder = await newFolder(t);
  let count = 0;
  const { failed } = await eachCallFails(
    // Each time another folder. Real flushes take their time, so it's done for two calls of each kind.
    async () => ({ data: join(folder, String((count += 1)), "data"), disk: DISK, after: () => DISK }),
    (call, isEarly) =>
      call === "lock" || !isEarly ? [] : [{ error: failure("ENOSPC"), part: call === "write" ? 0.4 : 0 }],
  );
  t.diagnostic(`${count} runs, ${failed} answers of "can't"`);
  assert.ok(count > 10 && failed > 5, `${count} runs, ${failed} failures`);
});

async function open(data: string, disk: Disk, create = true): Promise<Store> {
  const store = await openStore(data, GROUP, read, { create, disk });
  assert.ok(store.outcome === "opened", JSON.stringify(store));
  return store;
}

test("a write breaks off in the middle, and cutting that off fails too: the next one cleans up first", async (t) => {
  const data = await newFolder(t);
  const path = join(data, GROUP, "items");
  let faults: Partial<Record<Call, Fault>> = {};
  const store = await open(data, between(DISK, (call) => faults[call] ?? null));
  assert.equal((await store.add(items(1, 3))).outcome, "saved");
  const before = await readFile(path, "utf8");
  faults = { write: { error: failure("ENOSPC"), part: 0.7 }, truncate: { error: failure("EIO") } };
  const answer = await store.add([item(4, 5000)]);
  assert.ok(answer.outcome === "can't" && answer.reason === "disk.full");
  const half = await readFile(path, "utf8");
  assert.ok(half.length > before.length + 3000 && half.startsWith(before), "half of it is there");
  // As long as it can't be cut off, nothing is written behind it.
  faults = { truncate: { error: failure("EIO") } };
  const next = await store.add([item(5)]);
  assert.ok(next.outcome === "can't" && next.reason === "disk.failed");
  assert.equal(await readFile(path, "utf8"), half);
  // If another program has changed the file in the meantime, it isn't cut either: that would fill it up with zeros.
  faults = {};
  const shorter = before.slice(0, -5);
  await writeFile(path, shorter);
  const last = await store.add([item(5)]);
  assert.ok(last.outcome === "can't" && last.reason === "file.changed");
  assert.equal(await readFile(path, "utf8"), shorter);
  await writeFile(path, half);
  assert.equal((await store.add([item(5)])).outcome, "saved");
  assert.equal(await readFile(path, "utf8"), `${before}${item(5).text}\n`);
  await store.close();
});

test("a full disk keeps nobody from looking at a group, if it can write over what it has", async () => {
  const disk = new MemoryDisk(new Random(1));
  const first = await open(DATA, disk);
  await first.add(items(1, 3), [{ name: "n", value: 1 }]);
  await first.close();
  const full = (canWriteOver: boolean): Disk => ({
    ...between(disk, () => null),
    open: async (path, flags) => {
      const file = await disk.open(path, flags);
      const write: File["write"] = async (from, offset, length, at) => {
        if (!canWriteOver || at + length > disk.bytesOf(path).length) throw failure("ENOSPC");
        return file.write(from, offset, length, at);
      };
      return { ...file, write };
    },
  });
  const store = await open(DATA, full(true));
  assert.deepEqual([textsIn(store), [...store.notes]], [items(1, 3).map(({ text }) => text), [["n", 1]]]);
  const answer = await store.add([item(4)]);
  assert.ok(answer.outcome === "can't" && answer.reason === "disk.full");
  // What's there already is saved, full or not.
  assert.equal((await store.add([item(3)], [{ name: "n", value: 1 }])).outcome, "saved");
  await store.close();
  // Some file systems take a new place for every write.
  const other = await openStore(DATA, GROUP, read, { disk: full(false) });
  assert.ok(other.outcome === "can't" && other.reason === "disk.full");
});

test("what's only in the system's memory isn't given back at a start before it's on the disk", async () => {
  const random = new Random(5);
  for (const name of ["items", "notes", "key"] as const) {
    for (let round = 0; round < 30; round += 1) {
      const disk = new MemoryDisk(random);
      // The flush of this file fails, and the program ends before it can cut anything off. The system won't try again,
      // but goes on showing what should be there.
      let isFailing = name === "key";
      let hasEnded = false;
      const front = between(disk, (call, path) => {
        if (hasEnded) throw failure("ENDED");
        if (!isFailing || call !== "sync" || !path.endsWith(name)) return null;
        hasEnded = true;
        return { error: failure("EIO"), part: random.pick([0, 0.5]) };
      });
      const first = await openStore(DATA, GROUP, read, { create: true, disk: front });
      isFailing = true;
      if (first.outcome === "opened") await first.add([item(1)], [{ name: "n", value: 1 }]);
      assert.ok(hasEnded);

      const next = disk.afterKill();
      // Where it can't be written again, it isn't shown.
      const broken = between(next, (call) => (call === "write" ? { error: failure("EIO") } : null));
      const closed = await openStore(DATA, GROUP, read, { create: true, disk: broken });
      assert.ok(closed.outcome === "can't" && closed.reason === "disk.failed", name);
      const store = await open(DATA, next);
      // The power goes right after the start, or after something new was saved.
      if (round % 2 === 1) assert.equal((await store.add([item(2)], [{ name: "m", value: 2 }])).outcome, "saved");
      const last = await open(DATA, next.afterPowerCut(), false);
      const [seen, left] = [store, last].map((from) => [[...from.items], [...from.notes], from.key(), from.damage]);
      assert.deepEqual(left, seen, name);
    }
  }
});

test("what a start doesn't show doesn't come back after it either", async () => {
  const disk = new MemoryDisk(new Random(1));
  const first = await open(DATA, disk);
  await first.add([item(1)]);
  await first.close();
  let flushes = 0;
  const front = between(disk, (call, path) => {
    if (call !== "sync" || !path.endsWith("items")) return null;
    flushes += 1;
    // The first one is the start's own. The next one puts the item on the disk, but says that it failed. And the one
    // after that is for cutting the item off: it's given up, so only the system's memory shows the file without it.
    return flushes === 1 ? null : { error: failure("EIO"), part: flushes === 2 ? 1 : 0 };
  });
  assert.equal((await (await open(DATA, front)).add([item(2)])).outcome, "can't");
  assert.equal(flushes, 3);
  const next = disk.afterKill();
  assert.deepEqual(textsIn(await open(DATA, next)), [item(1).text]);
  const last = await open(DATA, next.afterPowerCut());
  assert.deepEqual([textsIn(last), last.damage], [[item(1).text], []]);
});

test("a disk that takes only a few bytes at a time gets all of them, and one that takes none is said to fail", async () => {
  const disk = new MemoryDisk(new Random(1));
  let most = 7;
  const slow: Disk = {
    ...between(disk, () => null),
    open: async (path, flags) => {
      const file = await disk.open(path, flags);
      return { ...file, write: (from, offset, length, at) => file.write(from, offset, Math.min(most, length), at) };
    },
  };
  const store = await open(DATA, slow);
  assert.equal((await store.add(items(1, 3), [{ name: "slow", value: true }])).outcome, "saved");
  most = 0;
  const answer = await store.add([item(4)]);
  assert.ok(answer.outcome === "can't" && answer.reason === "disk.failed");
  await store.close();
  const again = await open(DATA, disk);
  assert.deepEqual([textsIn(again), again.notes.get("slow"), again.damage], [items(1, 3).map(({ text }) => text), true, []]);
  await again.close();
});

/**
 * A group in which adding an item with a note fails: the note's line is on the disk, and then this call for the items
 * fails. Afterwards the caller does something, and then the power goes. That's played often, each time differently.
 */
async function afterFailure(call: Call, then: (store: Store) => Promise<void>, check: (store: Store) => void): Promise<void> {
  const random = new Random(11);
  for (let round = 0; round < 100; round += 1) {
    const disk = new MemoryDisk(random);
    let fault: Fault | null = null;
    const front = between(disk, (each, path) => (each === call && path.endsWith("items") ? fault : null));
    const store = await open(DATA, front);
    assert.equal((await store.add([item(1)], [{ name: "n", value: "first" }])).outcome, "saved");
    fault = { error: failure("ENOSPC"), part: random.pick([0, 0.5, 1]) };
    const answer = await store.add([item(2)], [{ name: "n", value: "failed" }, { name: "about 2", value: true }]);
    assert.ok(answer.outcome === "can't" && answer.reason === "disk.full");
    fault = null;
    await then(store);
    const again = await open(DATA, disk.afterPowerCut());
    check(again);
    await again.close();
  }
}

test("a note whose items failed is gone for good once something else is saved, also when nothing had to be written", async () => {
  for (const call of ["open", "write", "sync"] as const) {
    await afterFailure(
      call,
      // For the store this changes nothing: that's what the note was before.
      async (store) => assert.deepEqual(await store.note([{ name: "n", value: "first" }]), { outcome: "saved" }),
      (store) => assert.deepEqual([textsIn(store), [...store.notes]], [[item(1).text], [["n", "first"]]]),
    );
  }
});

test("where the disk works again at once, nothing is left of what failed", async () => {
  // The write fails, but cutting off and flushing don't.
  await afterFailure("write", async () => {}, (store) => {
    assert.deepEqual([textsIn(store), [...store.notes], store.damage], [[item(1).text], [["n", "first"]], []]);
  });
});

test("an item that failed is never found without its notes", async () => {
  for (const call of ["write", "sync"] as const) {
    await afterFailure(call, async () => {}, (store) => {
      if (store.items.has(item(2).id)) assert.deepEqual([...store.notes], [["n", "failed"], ["about 2", true]]);
    });
  }
});

const FLUSHES_FOLDERS = { skip: process.platform === "win32" ? "there no program can flush a folder" : false };

test("a folder further up may be closed to this user, but the group's own must be flushed", FLUSHES_FOLDERS, async () => {
  const folder = join(DATA, GROUP);
  const tryWith = (call: Call, path: string, code: string) => {
    const disk = between(new MemoryDisk(new Random(1)), (each, at) => (each === call && at === path ? { error: failure(code) } : null));
    return openStore(DATA, GROUP, read, { create: true, disk });
  };
  const above = dirname(dirname(dirname(DATA)));
  for (const [call, path, code, outcome] of [
    ["open", above, "EACCES", "opened"],
    ["open", above, "EPERM", "opened"],
    ["sync", above, "EROFS", "opened"],
    ["open", above, "EIO", "disk.failed"],
    ["sync", above, "EIO", "disk.failed"],
    ["open", folder, "EACCES", "disk.closed"],
    ["sync", folder, "EACCES", "disk.closed"],
    ["sync", folder, "EIO", "disk.failed"],
    ["sync", folder, "EROFS", "disk.closed"],
    // Some network drives can't do it at all.
    ["sync", folder, "EINVAL", "opened"],
    ["sync", folder, "ENOTSUP", "opened"],
  ] as const) {
    const answer = await tryWith(call, path, code);
    assert.equal(answer.outcome === "opened" ? answer.outcome : answer.reason, outcome, `${call} ${path} ${code}`);
  }
});

test("notes are written anew, and at every call it can fail or end: none is lost, and the store opens", async (t) => {
  const random = new Random(3);
  const first = new MemoryDisk(random);
  const told = new Told();
  const store = await open(DATA, first);
  for (let round = 0; round < 12; round += 1) {
    await store.note([{ name: "large", value: `${round} ${"x".repeat(30_000)}` }, { name: `small ${round}`, value: round }]);
  }
  await store.note([{ name: "large", value: "small now" }, { name: "small 3", value: null }]);
  await store.close();
  // Everything is flushed, so after a power cut it's all there: that way each run gets a disk of its own.
  const newDisk = (): MemoryDisk => first.afterPowerCut();
  const path = join(DATA, GROUP, "notes");
  told.asks([], [...store.notes].map(([name, value]) => ({ name, value }))).answer = "saved";

  /** Opens the folder once more. The notes must be right, now and after the next one. */
  const checkAll = async (disk: Disk): Promise<void> => {
    const now = await open(DATA, disk);
    told.check(now);
    assert.deepEqual(now.damage, []);
    await now.close();
  };
  const calls: [call: Call, path: string][] = [];
  const whole = newDisk();
  await (await open(DATA, between(whole, (...asked) => (calls.push(asked), null)), false)).close();
  assert.ok(whole.bytesOf(path).length < 2000 && first.bytesOf(path).length > 350_000);
  const callsForNew = calls.filter(([, each]) => each === `${path}.new`).map(([call]) => call);
  assert.deepEqual(callsForNew, ["open", "write", "sync", "close", "rename"]);

  let opened = 0;
  for (const [at, [call, where]] of calls.entries()) {
    if (call === "lock") continue;
    for (const part of call === "write" ? [0, 0.4, 1] : [0, 1]) {
      // The call fails.
      const disk = newDisk();
      let number = -1;
      const front = between(disk, () => ((number += 1), number === at ? { error: failure("ENOSPC"), part } : null));
      const answer = await openStore(DATA, GROUP, read, { disk: front });
      if (answer.outcome === "opened") {
        opened += 1;
        told.check(answer);
        assert.deepEqual((await disk.readdir(join(DATA, GROUP))).toSorted(), ["items", "key", "notes"]);
        assert.equal((await answer.note([{ name: "after", value: at }])).outcome, "saved", `${call}, number ${at}`);
        await answer.close();
        const after = await open(DATA, disk.afterPowerCut());
        assert.equal(after.notes.get("after"), at, `${call}, number ${at}`);
        assert.equal(after.notes.size, told.notes.size + 1);
      } else {
        // Writing them anew isn't needed, so the folder opens all the same if only that fails.
        assert.notEqual(where, `${path}.new`);
        checkReason(answer, ["ENOSPC"]);
        await checkAll(disk);
      }
      // Or everything ends with it.
      for (const isPower of [true, false]) {
        const last = newDisk();
        let left = at + 1;
        const ending = between(last, () => {
          left -= 1;
          if (left === 0) return { error: failure("ENDED"), part };
          if (left < 0) throw failure("ENDED");
          return null;
        });
        await openStore(DATA, GROUP, read, { disk: ending });
        for (let i = 0; i < 2; i += 1) await checkAll(isPower ? last.afterPowerCut() : last.afterKill());
      }
    }
  }
  t.diagnostic(`${calls.length} calls; with one of them failing, the store opened ${opened} times all the same`);
});

test("a new group is made, and at every call it can fail or end: it's there with its first item, or it's said", async (t) => {
  const random = new Random(9);
  const make = async (disk: Disk) => {
    let key: Uint8Array | null = null;
    const store = await createStore(DATA, read, (given) => ((key = given), item(1)), { disk });
    return { store, key };
  };
  const calls: Call[] = [];
  const first = await make(between(new MemoryDisk(random), (call) => (calls.push(call), null)));
  assert.equal(first.store.outcome, "opened");
  const seen = { opened: 0, "can't": 0, "nothing there": 0, "no item yet": 0, whole: 0 };
  for (const [at, call] of calls.entries()) {
    for (const part of call === "write" ? [0, 0.4, 1] : call === "lock" ? [0] : [0, 1]) {
      for (const isEnd of [false, true]) {
        const disk = new MemoryDisk(random);
        let left = at + 1;
        const front = between(disk, () => {
          left -= 1;
          if (left === 0) return { error: failure(isEnd ? "ENDED" : "ENOSPC"), part };
          if (left < 0 && isEnd) throw failure("ENDED");
          return null;
        });
        const { store, key } = await make(front);
        const isOpened = !isEnd && store.outcome === "opened";
        if (!isEnd) seen[store.outcome] += 1;
        if (!isEnd && store.outcome === "can't") {
          checkReason(store, ["ENOSPC"]);
          // The next program gets in, or finds nothing.
          const other = await openStore(DATA, item(1).id, read, { disk });
          if (other.outcome === "opened") await other.close();
          else assert.equal(other.reason, "folder.missing");
        }
        const next = await openStore(DATA, item(1).id, read, { disk: disk.afterPowerCut() });
        if (next.outcome === "opened") {
          assert.deepEqual([next.key(), next.damage.filter(({ bad }) => bad > 0)], [key, []]);
          if (next.items.size === 0) seen["no item yet"] += 1;
          else seen.whole += 1;
          if (isOpened) assert.deepEqual(textsIn(next), [item(1).text]);
        } else {
          assert.ok(!isOpened, `${call}, number ${at}: ${JSON.stringify(next)}`);
          assert.equal(next.reason, "folder.missing");
          seen["nothing there"] += 1;
        }
      }
    }
  }
  t.diagnostic(JSON.stringify(seen));
  assert.ok(Object.values(seen).every((count) => count > 0));
});
