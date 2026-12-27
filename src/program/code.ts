// Where Ringi's own code lies, and what's read of it while it runs: the page's files, and the program that checks a
// payment file. This is for Ringi as it's written. The packed one is a single file, and `pack/code.ts` takes the place of
// this module there. So no other module may ask where it lies, or read a file of Ringi's own.

import { readFileSync } from "node:fs";
import * as module from "node:module";

// The types for Node that this repository has don't know it yet.
const { stripTypeScriptTypes } = module as unknown as { stripTypeScriptTypes: (code: string) => string };

const at = (path: string): URL => new URL(path, import.meta.url);

/** One of the page's files, by its path in `src`. A script is as it was written, with only its types taken away. */
export function textOf(path: string): string {
  const text = readFileSync(at(`..${path}`), "utf8");
  return path.endsWith(".ts") ? stripTypeScriptTypes(text) : text;
}

/** What Node runs to check one payment file (`checker.ts`): a file, and its arguments. */
export const WORKER: readonly [URL, ...string[]] = [at("worker.ts")];

/** All that has to be read for that: folders, or files. */
export const CODE: readonly URL[] = [at(".."), at("../../node_modules/")];

export const VERSION: string = JSON.parse(readFileSync(at("../../package.json"), "utf8")).version;
