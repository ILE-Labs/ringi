// Run by store.test.ts as a process of its own that may not write large files, as if the disk were full. It gets the
// folder and the group, and says what came of it.

import { spawnSync } from "node:child_process";

import { openStore } from "../../src/store/index.ts";
import { item, read } from "./items.ts";

const [data = "", group = ""] = process.argv.slice(2);
const store = await openStore(data, group, read, { create: true });
if (store.outcome === "can't") throw new Error(store.reason);
const add = (number: number) => store.add([item(number, 5000)], [{ name: "last", value: number }]);
let saved = 0;
let answer = await add(1);
while (answer.outcome === "saved") {
  saved += 1;
  answer = await add(saved + 1);
}
// Now there's room again. Only Linux has this program.
const { status } = spawnSync("prlimit", ["--fsize=unlimited", "--pid", String(process.pid)]);
const roomy = status === 0;
console.log(JSON.stringify({ saved, full: answer, roomy, after: roomy ? await add(saved + 1) : null }));
