// A test that hangs is ended and named, and the others still run: `limit.ts`.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** Runs these files as the workflow does, and gives back what it says and how it ends. Nothing of it outlives the test. */
function run(files: readonly string[], more: Record<string, string>, signal: AbortSignal): Promise<{ readonly code: number | null; readonly text: string }> {
  // This test has a mark of its own from the runner, and the new one mustn't take itself for a test file.
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  const args = ["--disable-warning=ExperimentalWarning", "--import", "./test/limit.ts", "--test", "--test-reporter=spec", ...files.map((each) => `test/hanging/${each}.ts`)];
  const child = spawn(process.execPath, args, { cwd: ROOT, env: { ...env, ...more }, signal });
  let text = "";
  for (const each of [child.stdout, child.stderr]) each.setEncoding("utf8").on("data", (part: string) => (text += part));
  return new Promise((resolve, reject) => child.on("error", reject).on("close", (code) => resolve({ code, text })));
}

test("a loop, an answer that never comes and something left open: each is ended and named, and the next one still runs", { timeout: 900_000 }, async ({ signal }) => {
  const names = ["loop", "never", "open"];
  const { code, text } = await run(names, { RINGI_TEST_SECONDS: "3" }, signal);
  assert.equal(code, 1, text);
  for (const name of names) assert.ok(text.includes(`test/hanging/${name}.ts still runs after 3 seconds`), `${name}: ${text}`);
});

test("a file that's soon over isn't held up by its limit", { timeout: 900_000 }, async ({ signal }) => {
  const { code, text } = await run(["fine"], {}, signal);
  assert.equal(code, 0, text);
  assert.match(text, /soon over/);
});

test("everybody's tests have the limit, and the computers that check every change a shorter one, well within the job's own", () => {
  const read = (name: string) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
  assert.equal(JSON.parse(read("package.json")).scripts.test, 'node --import ./test/limit.ts --test "test/*.test.ts" "test/attacks/*.test.ts"');
  const checks = read(".github/workflows/checks.yml");
  assert.match(checks, /^ +run: npm test$/m);
  const [, seconds] = /RINGI_TEST_SECONDS: (\d+)/.exec(checks) ?? [];
  const [, minutes] = /timeout-minutes: (\d+)/.exec(checks) ?? [];
  // All of it takes about eight minutes, and the file that hangs may be the last one.
  assert.ok(Number(seconds) >= 300 && Number(minutes) * 60 >= 12 * 60 + Number(seconds), `${minutes} minutes, ${seconds} seconds`);
});
