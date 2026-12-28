// What Ringi says while a group is set up, joined and changed: every sentence in full, whose words are whose, and what's
// wrong in a form.

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

import { sentencesIn } from "./screens/sentences.ts";
import { setupText } from "./setup/text.ts";

const WANTED = readFileSync(new URL("./setup/words.txt", import.meta.url), "utf8");

test("every sentence about setting a group up is exactly the one that was read", () => {
  const all = (text: string) => new Map(text.split(/^=== /m).slice(1).map((part) => {
    const end = part.indexOf("\n");
    return [part.slice(0, end), part.slice(end + 1).trimEnd()] as const;
  }));
  const [wanted, found] = [all(WANTED), all(setupText())];
  for (const [name, text] of found) assert.equal(text, wanted.get(name), name);
  assert.deepEqual([...found.keys()], [...wanted.keys()]);
  assert.ok(found.size > 60, `${found.size}`);
});

test("the text that was read leaves out no sentence that's in the source", () => {
  const folder = new URL("../src/words/setup/", import.meta.url);
  const pieces = readdirSync(folder)
    .filter((name) => name.endsWith(".ts"))
    .flatMap((name) => sentencesIn(readFileSync(new URL(name, folder), "utf8")).filter((piece) => !/^[a-z]+\.[a-z-]+$/.test(piece)).map((piece) => [name, piece] as const));
  assert.ok(pieces.length > 100, `${pieces.length}`);
  assert.deepEqual(pieces.filter(([, piece]) => !WANTED.includes(piece)), []);
});
