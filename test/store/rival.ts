// Run twice by store-kill.test.ts. Both get the same line at once: a moment, a folder and a group. Both wait for that
// moment, try to get in, and say what came of it. An empty line means: let the other one in.

import { createInterface } from "node:readline";

import { openStore, type Store } from "../../src/store/index.ts";
import { read } from "./items.ts";

let store: Store | null = null;
for await (const line of createInterface({ input: process.stdin })) {
  if (line === "") {
    await store?.close();
    store = null;
    console.log("closed");
    continue;
  }
  const { at, data, group } = JSON.parse(line);
  while (performance.timeOrigin + performance.now() < at);
  const answer = await openStore(data, group, read, { create: true });
  if (answer.outcome === "opened") store = answer;
  console.log(answer.outcome === "opened" ? "opened" : answer.reason);
}
