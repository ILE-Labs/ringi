// Checks each payment file in a new process of its own. Whatever a file does to it, Ringi goes on: the process gets a
// limit of memory and of time, and Node lets it read Ringi's own code but nothing else on this computer. It can't write
// a file, start a program or use the network. What Node has no wall for are signals to this user's other programs.

import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

import { FAILED, TOO_SLOW, type RefusalWords } from "../words/refusals.ts";
import { CODE, WORKER } from "./code.ts";

export interface CheckerOptions {
  readonly worker?: URL;
  /** The largest honest files take 3 seconds on a slow computer. A crowded one can need ten times as long. */
  readonly seconds?: number;
  /** Of memory for the process, and of its answer. */
  readonly megabytes?: number;
  readonly answerMegabytes?: number;
}

// Node's walls have two gaps, and its documentation names them (permissions.md): SQLite, which reads and writes files on
// its own, and V8's settings, some of which make V8 write files. So there's no SQLite, and the settings stay as they are.
const WALLS = ["--permission", "--no-experimental-sqlite", "--freeze-flags-after-init"];

/** A file's words, as the JSON text for the page. */
export type Check = (file: Uint8Array, signal: AbortSignal) => Promise<Uint8Array>;

const jsonOf = (words: RefusalWords): Uint8Array => new TextEncoder().encode(JSON.stringify(words));

export function createChecker(options: CheckerOptions = {}): Check {
  // Of all files that the engine reads, the words of the worst come to 25 MB.
  const { worker, seconds = 30, megabytes = 512, answerMegabytes = 64 } = options;
  const [file, ...rest] = worker === undefined ? WORKER : [worker];
  const reads = worker === undefined ? CODE : [...CODE, new URL(".", worker)];
  const walls = [...WALLS, ...reads.map((each) => `--allow-fs-read=${fileURLToPath(each)}`)];
  const args = [...walls, `--max-old-space-size=${megabytes}`, fileURLToPath(file), ...rest];

  return (file, signal) =>
    new Promise((resolve) => {
      // Nothing of this user's environment, which can hold passwords. On Windows, Node adds the few names that no
      // program runs without, such as SystemRoot, PATH and USERNAME. macOS adds the user's number and text encoding.
      const child = spawn(process.execPath, args, { env: {}, stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
      const parts: Buffer[] = [];
      let size = 0;
      let failure: RefusalWords | null = null;
      const stop = (why: RefusalWords) => {
        failure ??= why;
        child.kill("SIGKILL");
      };
      const timer = setTimeout(stop, seconds * 1000, TOO_SLOW);
      const abandon = () => stop(FAILED);
      signal.addEventListener("abort", abandon);
      if (signal.aborted) abandon();

      const finish = (isWhole: boolean) => {
        clearTimeout(timer);
        signal.removeEventListener("abort", abandon);
        resolve(isWhole && failure === null ? Buffer.concat(parts) : jsonOf(failure ?? FAILED));
      };
      child.on("error", () => finish(false));
      child.on("close", (code) => finish(code === 0 && size > 0));
      child.stdout.on("data", (part: Buffer) => {
        parts.push(part);
        size += part.length;
        if (size > answerMegabytes * 1024 * 1024) stop(FAILED);
      });
      // A process that's stopped doesn't read on.
      child.stdin.on("error", () => {});
      child.stdin.end(file);
    });
}
