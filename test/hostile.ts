// Run by limits.test.ts as a process of its own, with little memory: reads the file on its standard input, or joins as
// many copies of it as its argument says.

import { readFileSync } from "node:fs";

import { join, read } from "../src/engine/index.ts";

const file = new Uint8Array(readFileSync(0));
const copies = Number(process.argv[2]);
const start = performance.now();
const result =
  copies === 1 ? read(file) : join(Array(copies).fill(file) as [Uint8Array]);
const seconds = (performance.now() - start) / 1000;
const answer = result.outcome === "refused" ? result.check : result.outcome;
console.log(JSON.stringify({ answer, seconds }));
