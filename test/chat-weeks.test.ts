// A group for weeks, with Ringis that open and close, and everything around them that can fail. The chat has to hear of
// whatever somebody could tell it for ten minutes. More of them: RINGI_WEEKS=1000 RINGI_SEED=1, and RINGI_POSTED=100 for
// those over the real delivery. What they came to stands in the test's own lines.

import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";

import { quick } from "./chat/between.ts";
import { MINUTE, SECOND } from "./chat/play.ts";
import { posted } from "./chat/posted.ts";
import { Weeks, type Told } from "./chat/weeks.ts";
import { Random } from "./random.ts";

const WEEKS = Number(process.env["RINGI_WEEKS"] ?? 12);
const POSTED = Number(process.env["RINGI_POSTED"] ?? 0.15);
const FIRST = Number(process.env["RINGI_SEED"] ?? 1);

/** Plays groups until they've had so many weeks together. */
async function plays(t: TestContext, all: number, between: typeof quick): Promise<void> {
  const groups: Told[] = [];
  const troubles: string[] = [];
  for (let [seed, left] = [FIRST, all]; left > 0; seed += 1) {
    // Reminders need more than one week.
    const weeks = Math.min(left, seed % 4 === 0 ? 3 : 1);
    left -= weeks;
    const told = await new Weeks(new Random(seed), weeks, between).lives();
    groups.push(told);
    troubles.push(...told.troubles.map((trouble) => `${seed}: ${trouble}`));
  }
  const sum = (what: (told: Told) => number): number => groups.reduce((so, told) => so + what(told), 0);
  const messages = sum((told) => told.messages);
  const [crash, unknown, other] = [sum(({ twice }) => twice.crash), sum(({ twice }) => twice.unknown), sum(({ twice }) => twice.other)];
  const waits = groups.flatMap((told) => told.waits).toSorted((a, b) => a - b);
  const at = (part: number) => `${Math.round((waits[Math.floor(part * (waits.length - 1))] ?? 0) / SECOND)} s`;
  const counts = new Map<string, number>();
  for (const told of groups) for (const [what, times] of told.counts) counts.set(what, (counts.get(what) ?? 0) + times);
  t.diagnostic(`${all} weeks from ${FIRST}: ${messages} messages. Twice: ${crash} after a crash, ${unknown} because nobody heard that it's there, ${other} otherwise`);
  t.diagnostic(`of the time in which somebody could, half took ${at(0.5)}, 95 of 100 at most ${at(0.95)}, the longest ${at(1)}, over ten minutes ${waits.filter((wait) => wait > 10 * MINUTE).length}`);
  t.diagnostic([...counts].sort().map(([what, times]) => `${what}: ${times}`).join("; "));
  assert.deepEqual(troubles, []);
  assert.ok(messages > 5 * all, "it says something at all");
  // Where relays lose a third of everything, now and then somebody doesn't hear that it was told.
  assert.ok(other <= 0.1 * messages + 2, `${other} of ${messages} came twice`);
}

test("whatever somebody could tell the chat for ten minutes, it knows, and hardly anything twice", (t) => plays(t, WEEKS, quick));

test("the same over the real delivery, with relays that do what strfry does and lose things", (t) => plays(t, POSTED, posted));
