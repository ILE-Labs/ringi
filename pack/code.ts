// Takes the place of `src/program/code.ts` in the packed Ringi, which is one single file: the page's files are in it, and
// it's its own checker, which reads this file and no other.

import { TEXTS, VERSION } from "ringi:texts";

import type * as Code from "../src/program/code.ts";

const file = new URL(import.meta.url);

export const textOf: typeof Code.textOf = (path) => {
  const text = TEXTS[path];
  if (text === undefined) throw new Error(`${path} isn't in this file`);
  return text;
};
export const WORKER = [file, "--checker"] as const satisfies typeof Code.WORKER;
export const CODE: typeof Code.CODE = [file];
export { VERSION };
