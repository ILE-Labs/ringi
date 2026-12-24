// Random lives of a group (`chain/life.ts`). `live` throws as soon as a look at the past says anything else than the
// chain, when something is believed that a hash could have refuted, and when a lie stays.

import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { live, type Course } from "./chain/life.ts";
import { closeAll } from "./chain/servers.ts";
import { Random } from "./random.ts";

afterEach(closeAll);

test("whatever happens at an address, and whatever a look builds on: it says what's on the chain", async () => {
  const courses: Course[] = [];
  for (let seed = 0; seed < 6; seed++) courses.push(await live(new Random(seed), false));
  const sum = (count: (course: Course) => number) => courses.reduce((total, course) => total + count(course), 0);
  assert.ok(sum(({ looks }) => looks) > 150);
  assert.ok(sum(({ quick }) => quick) > 20, "some looks find nothing new");
  assert.ok(Math.max(...courses.map(({ most }) => most)) > 10);
});

test("a node that lies: the other one's answer stays right, no hash is broken, and no lie stays", async () => {
  const words = new Set<string>();
  for (let seed = 100; seed < 106; seed++) for (const word of (await live(new Random(seed), true)).liar.keys()) words.add(word);
  assert.deepEqual([...words].sort(), ["believed", "nonsense", "unsettled"]);
});

test("blocks that come and go in the middle of a look: the answer was true at one moment, or there's none", async () => {
  for (let seed = 1000; seed < 1004; seed++) await live(new Random(seed), false, true);
});
