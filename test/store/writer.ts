// Run by store-kill.test.ts as a program of its own, and killed at some moment. It adds items, with many calls at once,
// and after each answer it says how far it has come. It gets the folder, the group, and how large an item may be.

import { writeSync } from "node:fs";

import { openStore } from "../../src/store/index.ts";
import { numbered, read } from "./items.ts";
import { notesOf } from "./told.ts";

const [data = "", group = "", size = ""] = process.argv.slice(2);
const upTo = (most: number): number => 1 + Math.floor(Math.random() * most);
const say = (text: string): unknown => writeSync(1, `${text}\n`);

const store = await openStore(data, group, read, { create: true });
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
