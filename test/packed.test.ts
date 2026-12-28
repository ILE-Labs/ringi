// `npm test` tries Ringi as it's written, and `npm run test:packed` the packed file. This says which of them it was.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { MAIN, ROOT, isPacked } from "./program/started.ts";

test(`these tests run against ${MAIN}`, () => {
  for (const name of ["browser", "checker", "end", "page", "ringi", "server"]) {
    const { pathname } = new URL(import.meta.resolve(`../src/program/${name}.ts`));
    assert.ok(pathname.endsWith(isPacked ? "/dist/ringi.mjs" : `/src/program/${name}.ts`), pathname);
  }
  assert.ok(existsSync(join(ROOT, MAIN)));
});
