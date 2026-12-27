// What somebody starts, by its path in the repository: Ringi as it's written, or the packed file (`../packed.ts`).

import { fileURLToPath } from "node:url";

const { RINGI_PACKED } = process.env;
export const isPacked = RINGI_PACKED !== undefined;
export const MAIN = RINGI_PACKED ?? "src/program/main.ts";
export const ROOT = fileURLToPath(new URL("../..", import.meta.url));
/** What comes behind `node` in the terminal: `npm start`, or the packed file, which needs no more than its name. */
export const START: readonly string[] = isPacked ? [MAIN] : ["--disable-warning=ExperimentalWarning", MAIN];
