// What was once said to be saved stays, whatever happens to the computer: any call to its disk can fail, and at any
// call the program can be killed or the power can go.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { DISK, openStore, type Cannot, type Disk, type Item, type Note, type Store } from "../src/store/index.ts";
import { Random } from "./random.ts";
import { MemoryDisk, between, failure, type Call, type Fault } from "./store/disk.ts";
import { items, read } from "./store/items.ts";
import { Told, notesOf } from "./store/told.ts";

const LIVES = Number(process.env["RINGI_LIVES"] ?? 400);

const DATA = join("/", "home", "member", "Ringi", "data");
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
  let disk = new MemoryDisk();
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
    let hasEnded = false;
    let isOpen = false;
    const ask = (call: Call): Fault | null => {
      if (hasEnded) throw failure("ENDED");
      left -= 1;
      if (left <= 0) {
        hasEnded = true;
        if (random.chance(0.5)) throw failure("ENDED");
        return { error: failure("ENDED"), part: call === "write" ? random.next() : 1 };
      }
      if (!random.chance(chance)) return null;
      const error = failure(random.pick(CODES));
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
          told.tries(some);
          told.triesNotes(notes);
          const answer = await (some.length === 0 ? store.note(notes) : store.add(some, notes));
          // Nobody hears an answer that comes after the end.
          if (hasEnded) return;
          if (answer.outcome === "can't") return checkReason(answer);
          told.hears(store);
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
      disk = disk.afterPowerCut(random);
      told.hasPieces = true;
    }
  }
}

test("random lives: failing calls, kills and power cuts, and nothing that was told is lost", async () => {
  for (let seed = 1; seed <= LIVES; seed += 1) {
    await live(seed).catch((error: unknown) => {
      throw new Error(`seed ${seed}`, { cause: error });
    });
  }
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
      told.tries(some);
      told.triesNotes(notesOf(some));
      await twice(() => store.add(some, notesOf(some)));
      told.hears(store);
    }
    const notes = [{ name: "relay", value: from }, { name: "x".repeat(300), value: from }];
    told.triesNotes(notes);
    await twice(() => store.note(notes));
    told.hears(store);
    await store.close();
  }
}

/** Counts the calls of the story, then plays it once for each of them, and that one fails. */
async function eachCallFails(newDisk: () => Promise<{ data: string; disk: Disk; after: () => Disk }>, faults: (call: Call) => Fault[]) {
  const calls: Call[] = [];
  const first = await newDisk();
  const count = between(first.disk, (call) => {
    calls.push(call);
    return null;
  });
  await story(first.data, count, new Told(), () => assert.fail("without a fault everything works"));
  let failed = 0;
  for (const [at, call] of calls.entries()) {
    for (const fault of faults(call)) {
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
      const disk = new MemoryDisk();
      return { data: DATA, disk, after: () => disk.afterPowerCut(random) };
    },
    (call) =>
      ["ENOSPC", "EIO"].flatMap((code) =>
        (call === "write" ? [0, 0.4, 1] : call === "lock" ? [0] : [0, 1]).map((part) => ({ error: failure(code), part })),
      ),
  );
  t.diagnostic(`${calls} calls, ${failed} answers of "can't"`);
  assert.ok(calls > 60 && failed > 200, `${calls} calls, ${failed} failures`);
});

test("the same with real files", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "ringi-store-"));
  t.after(() => rm(folder, { recursive: true }));
  let count = 0;
  const { calls, failed } = await eachCallFails(
    async () => ({ data: join(folder, String((count += 1)), "data"), disk: DISK, after: () => DISK }),
    (call) => (call === "lock" ? [] : [{ error: failure("ENOSPC"), part: call === "write" ? 0.4 : 0 }]),
  );
  t.diagnostic(`${calls} calls, ${failed} answers of "can't"`);
  assert.ok(calls > 60 && failed > 20, `${calls} calls, ${failed} failures`);
});
