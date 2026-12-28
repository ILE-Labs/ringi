// Where the packed Ringi begins. The same file is the program, and also what checks a payment file in a process of its
// own (`src/program/checker.ts`): its first argument says which of the two it is this time.

import { WORKER } from "./code.ts";

// The tests load this file too, to get at its parts, and then nothing starts. The types for Node that this repository has
// don't know `main` yet.
const { main: isStarted } = import.meta as { readonly main?: boolean };
if (isStarted !== false) await (process.argv[2] === WORKER[1] ? import("../src/program/worker.ts") : import("../src/program/main.ts"));

export { createLauncher } from "../src/program/browser.ts";
export { createChecker } from "../src/program/checker.ts";
export { endWell } from "../src/program/end.ts";
export { PATHS, pageFiles } from "../src/program/page.ts";
export { startRingi } from "../src/program/ringi.ts";
export { DEFAULT_PORT, startServer } from "../src/program/server.ts";
export { wordsFor } from "../src/words/index.ts";
