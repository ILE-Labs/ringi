// Run by store-kill.test.ts as a program of its own, and killed at some moment. It adds items, with many calls at once,
// and after each answer it says how far it has come. It gets the folder, the group, how large an item may be, and how many
// bytes its disk takes at a time.

import { writeSync } from "node:fs";

import { DISK, openStore, type Disk } from "../../src/store/index.ts";
import { numbered, read } from "./items.ts";
import { notesOf } from "./told.ts";

const [data = "", group = "", size = "", piece = ""] = process.argv.slice(2);
const upTo = (most: number): number => 1 + Math.floor(Math.random() * most);
const say = (text: string): unknown => writeSync(1, `${text}\n`);

const disk: Disk = {
  ...DISK,
  open: async (path, flags) => {
    const file = await DISK.open(path, flags);
    return {
      read: (into, offset, length, at) => file.read(into, offset, length, at),
      write: (from, offset, length, at) => file.write(from, offset, Math.min(Number(piece), length), at),
      truncate: (to) => file.truncate(to),
      sync: () => file.sync(),
      close: () => file.close(),
    };
  },
};

const store = await openStore(data, group, read, { create: true, disk });
if (store.outcome === "can't") {
  say(store.reason);
  process.exit(1);
}
let last = store.items.size;
say(`saved ${last}`);
const most = upTo(40);
const calls = new Set<Promise<unknown>>();
for (;;) {
  const some = Array.from({ length: upTo(4) }, () => numbered((last += 1), Number(size)));
  const to = last;
  const call = store.add(some, notesOf(some)).then(({ outcome }) => {
    calls.delete(call);
    say(`${outcome} ${to}`);
  });
  calls.add(call);
  if (calls.size >= most) await Promise.race(calls);
}
