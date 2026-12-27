// Ends a test file that takes too long and says which one it was, so that a test that hangs has a name and all the others
// still run. Node's own runner waits without an end: `--test-timeout` ends a test, but neither one that never gives its
// turn back nor whatever is still open after the last one. `npm test` loads this into every test file's process.

import { relative } from "node:path";
import { Worker, isMainThread } from "node:worker_threads";

/**
 * For one file, and so long that no slow or busy computer reaches it. The computers that check every change have a
 * shorter one (`.github/workflows/checks.yml`).
 */
const SECONDS = 1800;

/** A thread of its own has its turn also while a test keeps the main one. */
const CLOCK = `
  const { writeSync } = require("node:fs");
  const { seconds, text } = require("node:worker_threads").workerData;
  setTimeout(() => {
    // It ends also when the words can't be written.
    try {
      writeSync(2, text);
    } finally {
      process.kill(process.pid, "SIGKILL");
    }
  }, seconds * 1000);
`;

// Node starts a process for each file and marks it so. The runner itself loads this too, and so does every thread.
if (process.env.NODE_TEST_CONTEXT !== undefined && isMainThread) {
  const seconds = Number(process.env.RINGI_TEST_SECONDS ?? SECONDS);
  const file = relative("", process.argv[1] ?? "").replaceAll("\\", "/");
  const text = `\n${file} still runs after ${seconds} seconds, so it's ended here. What hangs comes after the last of its tests that has a result.\n`;
  new Worker(CLOCK, { eval: true, execArgv: [], workerData: { seconds, text } }).unref();
}
