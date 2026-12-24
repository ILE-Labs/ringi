// Files that aren't any more what they were: cut off, changed, put together wrongly. Whatever is still whole comes back,
// and for everything else it's said.

import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { test } from "node:test";

import { openStore, type Store } from "../src/store/index.ts";
import { lineOf } from "../src/store/notes.ts";
import { Random } from "./random.ts";
import { MemoryDisk } from "./store/disk.ts";
import { item, items, read } from "./store/items.ts";
import { notesOf, textsIn } from "./store/told.ts";

const DATA = resolve("/home/member/Ringi/data");
const GROUP = "0f".repeat(32);
const LONGEST = 40_960;

type Name = "items" | "notes";
const pathOf = (name: Name): string => join(DATA, GROUP, name);

/** A group with ten items, and as many notes. */
async function newGroup(): Promise<{ disk: MemoryDisk; files: Record<Name, Buffer> }> {
  const disk = new MemoryDisk(new Random(1));
  const store = await openStore(DATA, GROUP, read, { create: true, disk });
  assert.ok(store.outcome === "opened");
  for (const some of [items(1, 4, 110), items(5, 6, 110)]) {
    await store.add(some, [...notesOf(some), ...some.map(({ id }, i) => ({ name: `relay ${i}`, value: `漢字 ${id.slice(0, 8)}` }))]);
  }
  await store.close();
  return { disk, files: { items: disk.bytesOf(pathOf("items")), notes: disk.bytesOf(pathOf("notes")) } };
}

/** What should come of a file: worked out here in the simplest way, from the lines that it once had. */
function expected(bytes: Buffer, whole: ReadonlySet<string>, name: Name) {
  // As latin1, each byte is one character: nothing is mended or lost on the way.
  const lines = bytes.toString("latin1").split("\n");
  const rest = lines.pop() ?? "";
  const good: string[] = [];
  const bad: number[] = [];
  const isGood = (line: string): boolean => whole.has(line) && (name === "notes" || !good.includes(line));
  lines.forEach((line, i) => (isGood(line) ? good.push(line) : bad.push(i + 1)));
  let cut = 0;
  if (isGood(rest)) {
    good.push(rest);
  } else if (rest.replace(/\0+$/, "").length > LONGEST) {
    bad.push(lines.length + 1);
  } else {
    cut = rest.length;
  }
  const left = bytes.subarray(0, bytes.length - cut);
  const isEnded = left.length === 0 || left.at(-1) === 0x0a;
  return {
    texts: good.map((line) => Buffer.from(line, "latin1").toString()),
    damage: bad.length + cut === 0 ? [] : [{ file: name, cut, bad: bad.length, lines: bad.slice(0, 100) }],
    bytes: isEnded ? left : Buffer.concat([left, Buffer.from("\n")]),
  };
}

/** Puts these bytes in place of a file, and checks what a start makes of them, and also the one after it. */
async function check(
  disk: MemoryDisk,
  name: Name,
  bytes: Buffer,
  whole: ReadonlySet<string>,
  isTwice = true,
): Promise<number> {
  disk.put(pathOf(name), bytes);
  const now = expected(bytes, whole, name);
  const open = async (): Promise<Store> => {
    const store = await openStore(DATA, GROUP, read, { disk });
    assert.ok(store.outcome === "opened", JSON.stringify(store));
    return store;
  };
  const checkTexts = (store: Store, more: readonly string[]) => {
    if (name === "items") return assert.deepEqual(textsIn(store), [...now.texts, ...more]);
    const notes = new Map<string, unknown>(now.texts.map((text) => JSON.parse(text)).map((note) => [note.name, note.value]));
    assert.deepEqual(new Map([...store.notes].filter(([key]) => key !== "after")), notes);
  };
  const first = await open();
  checkTexts(first, []);
  assert.deepEqual(first.damage, now.damage);
  assert.ok(disk.bytesOf(pathOf(name)).equals(now.bytes), "nothing else in the file was touched");
  if (!isTwice) {
    await first.close();
    return now.damage.length;
  }
  const after = item(99);
  assert.equal((await first.add([after], [{ name: "after", value: 1 }])).outcome, "saved");
  await first.close();
  const second = await open();
  checkTexts(second, [after.text]);
  // What was cut off is gone, and what's bad is still there and still told.
  assert.deepEqual(second.damage, now.damage.filter(({ bad }) => bad > 0).map((each) => ({ ...each, cut: 0 })));
  await second.close();
  return now.damage.length;
}

const linesOf = (bytes: Buffer): string[] => bytes.toString("latin1").split("\n").slice(0, -1);

test("files of ten lines and more, cut off at every place: the whole lines before it come back", async (t) => {
  const { disk, files } = await newGroup();
  for (const name of ["items", "notes"] as const) {
    const whole = new Set(linesOf(files[name]));
    assert.ok(whole.size >= 10);
    let told = 0;
    for (let size = 0; size <= files[name].length; size += 1) {
      told += await check(disk, name, files[name].subarray(0, size), whole, size % 10 === 0);
    }
    t.diagnostic(`${name}: ${files[name].length + 1} places, at ${told} of them half a line`);
    // At the end of each line, with its line feed or without, nothing is lost.
    assert.equal(files[name].length + 1 - told, 2 * linesOf(files[name]).length + 1);
    disk.put(pathOf(name), files[name]);
  }
});

const BYTES = {
  zeros: (count: number) => Buffer.alloc(count),
  /** None of them can be a part of UTF-8 where they stand: a wrong byte, half a character, one too long, half a pair. */
  notUtf8: [[0xff], [0xc3], [0xc0, 0x80], [0xed, 0xa0, 0x80], [0x80]].map((bytes) => Buffer.from(bytes)),
};

/** The ways in which files get damaged. Each gets the file and gives back what's left of it. */
const DAMAGES: Readonly<Record<string, (bytes: Buffer, random: Random) => Buffer>> = {
  "a byte flipped": (bytes, random) => {
    const copy = Buffer.from(bytes);
    const at = random.int(0, copy.length - 1);
    copy[at] = (copy[at] ?? 0) ^ (1 << random.int(0, 7));
    return copy;
  },
  "a line doubled": (bytes, random) => {
    const lines = linesOf(bytes);
    const line = random.pick(lines);
    lines.splice(random.int(0, lines.length), 0, line);
    return Buffer.from(lines.map((each) => `${each}\n`).join(""), "latin1");
  },
  "two lines joined": (bytes, random) => {
    const ends = [...bytes.entries()].filter(([, byte]) => byte === 0x0a).map(([at]) => at);
    const at = random.pick(ends);
    return Buffer.concat([bytes.subarray(0, at), bytes.subarray(at + 1)]);
  },
  "empty lines": (bytes, random) => {
    const lines = linesOf(bytes);
    for (let i = random.pick([1, 5, 300]); i > 0; i -= 1) lines.splice(random.int(0, lines.length), 0, "");
    return Buffer.from(lines.map((each) => `${each}\n`).join(""), "latin1");
  },
  "a line of 5 MB": (bytes, random) => {
    const lines = linesOf(bytes);
    const long = Buffer.alloc(5_000_000, random.pick(["x", "\0", '{"id":'])).toString("latin1");
    lines.splice(random.int(0, lines.length), 0, long);
    return Buffer.from(lines.join("\n") + random.pick(["", "\n"]), "latin1");
  },
  "a line a little too long": (bytes, random) =>
    Buffer.concat([bytes, Buffer.from("y".repeat(LONGEST + random.int(-1, 2)) + random.pick(["", "\n"]))]),
  "CRLF": (bytes) => Buffer.from(bytes.toString("latin1").replaceAll("\n", "\r\n"), "latin1"),
  "a byte order mark": (bytes) => Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), bytes]),
  "zeros at the end": (bytes, random) => Buffer.concat([bytes, BYTES.zeros(random.pick([1, 511, 4096, 100_000]))]),
  "zeros after half a line": (bytes, random) =>
    Buffer.concat([bytes.subarray(0, random.int(0, bytes.length)), BYTES.zeros(random.pick([1, 4096, 100_000]))]),
  "zeros in the middle": (bytes, random) => {
    const from = random.int(0, bytes.length);
    return Buffer.from(bytes).fill(0, from, Math.min(bytes.length, from + random.pick([1, 64, 512])));
  },
  "bytes that aren't text": (bytes, random) => {
    const at = random.int(0, bytes.length);
    return Buffer.concat([bytes.subarray(0, at), random.pick(BYTES.notUtf8), bytes.subarray(at)]);
  },
  "a piece missing": (bytes, random) => {
    const from = random.int(0, bytes.length - 1);
    return Buffer.concat([bytes.subarray(0, from), bytes.subarray(random.int(from + 1, bytes.length))]);
  },
  "another file": (_, random) => Buffer.from(Array.from({ length: random.int(1, 3000) }, () => random.int(0, 255))),
};

test("500 damaged files: what's whole comes back, all else is told and stays, and it goes on", async (t) => {
  const random = new Random(5);
  const { disk, files } = await newGroup();
  const kinds = Object.entries(DAMAGES);
  let told = 0;
  for (let count = 0; count < 500; count += 1) {
    const name = random.pick(["items", "notes"] as const);
    const [kind, damage] = kinds[count % kinds.length]!;
    // One kind alone, and now and then another on top.
    let bytes = damage(files[name], random);
    if (random.chance(0.2)) bytes = (DAMAGES["a byte flipped"]!)(bytes, random);
    told += await check(disk, name, bytes, new Set(linesOf(files[name]))).catch((error: unknown) => {
      throw new Error(`number ${count}, ${kind}, ${name}`, { cause: error });
    });
    disk.put(pathOf(name), files[name]);
  }
  t.diagnostic(`${told} of them had to be told`);
  assert.ok(told > 400);
});

test("a line that's one byte too long is a bad line, though nothing else is wrong with it", async () => {
  const { disk, files } = await newGroup();
  const [longest, longer] = [item(20, LONGEST), item(21, LONGEST + 1)];
  const noteOf = (value: string): string => lineOf({ name: "long", value });
  const value = "x".repeat(LONGEST - noteOf("").length);
  const more = (name: Name, lines: string[]) =>
    disk.put(pathOf(name), Buffer.concat([files[name], ...lines.map((line) => Buffer.from(`${line}\n`))]));
  more("items", [longer.text, longest.text]);
  more("notes", [noteOf(value), noteOf(`${value}y`)]);
  const store = await openStore(DATA, GROUP, read, { disk });
  assert.ok(store.outcome === "opened");
  const numbers = [linesOf(files.items).length + 1, linesOf(files.notes).length + 2];
  assert.deepEqual(store.damage, [
    { file: "items", cut: 0, bad: 1, lines: [numbers[0]] },
    { file: "notes", cut: 0, bad: 1, lines: [numbers[1]] },
  ]);
  assert.deepEqual([store.items.has(longest.id), store.items.size, store.notes.get("long")], [true, 11, value]);
  await store.close();
});

test("a line with bytes that aren't text is a bad line, also when the caller's reader wouldn't notice", async () => {
  for (const wrong of BYTES.notUtf8) {
    const { disk, files } = await newGroup();
    wrong.copy(files.items, files.items.indexOf("xxxx"));
    disk.put(pathOf("items"), files.items);
    const store = await openStore(DATA, GROUP, (text) => JSON.parse(text).id, { disk });
    assert.ok(store.outcome === "opened");
    assert.deepEqual([store.damage, store.items.size], [[{ file: "items", cut: 0, bad: 1, lines: [1] }], 9]);
    await store.close();
  }
});

test("a line that the caller's reader fails on is a bad line, and the rest is still read", async () => {
  const { disk } = await newGroup();
  const strange = (text: string): string | null => {
    if (text === item(3, 110).text) throw new TypeError("no such thing");
    return read(text);
  };
  const store = await openStore(DATA, GROUP, strange, { disk });
  assert.ok(store.outcome === "opened");
  assert.deepEqual(store.damage, [{ file: "items", cut: 0, bad: 1, lines: [3] }]);
  assert.equal(store.items.size, 9);
  await store.close();
});
