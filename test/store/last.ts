// Run by store-kill.test.ts as a program of its own. It saves an item with its note, and kills itself right before one of
// the calls to the disk that this takes, or right before it would hear the answer. It says what came next.

import { writeSync } from "node:fs";
import { basename } from "node:path";

import { DISK, openStore } from "../../src/store/index.ts";
import { between } from "./disk.ts";
import { item, read } from "./items.ts";

const [data = "", group = "", number = "", calls = ""] = process.argv.slice(2);

function end(next: string): never {
  writeSync(1, next);
  process.kill(process.pid, "SIGKILL");
  // The system may take a moment. Nothing more happens in it.
  for (;;);
}

let left = Infinity;
const disk = between(DISK, (call, path) => {
  if (left === 0) end(`${call} ${basename(path)}`);
  left -= 1;
  return null;
});
const store = await openStore(data, group, read, { create: true, disk });
if (store.outcome === "can't") throw new Error(store.reason);
left = Number(calls);
await store.add([item(Number(number))], [{ name: `about ${number}`, value: Number(number) }]);
end("the answer");
