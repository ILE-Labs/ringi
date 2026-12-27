// npm, as it came with the Node that runs the tests.

import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

/** npm's own program, whichever way this test was started. It comes with Node, and lies beside it. */
export const NPM = [
  process.env["npm_execpath"] ?? "",
  join(dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js"),
  join(dirname(process.execPath), "..", "lib", "node_modules", "npm", "bin", "npm-cli.js"),
].find((path) => path.endsWith("npm-cli.js") && existsSync(path)) ?? "";

export interface Ended {
  readonly code: number | null;
  readonly text: string;
}

/** What a program writes, and how it ends. */
export function endOf(child: ChildProcess): Promise<Ended> {
  let text = "";
  for (const each of [child.stdout, child.stderr]) each?.setEncoding("utf8").on("data", (part: string) => (text += part));
  return new Promise((resolve, reject) => child.on("error", reject).on("close", (code) => resolve({ code, text })));
}

export const npm = (args: readonly string[], options: { readonly cwd: string; readonly env?: NodeJS.ProcessEnv }): Promise<Ended> =>
  endOf(spawn(process.execPath, [NPM, ...args], { ...options, stdio: ["ignore", "pipe", "pipe"] }));
