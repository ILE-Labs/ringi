// What a running program does when its own files aren't in order, or when nothing can be written.

import assert from "node:assert/strict";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";

import type { Running } from "../src/program/run.ts";
import { groupOf } from "./chain.ts";
import { Chain } from "./chain/node.ts";
import { closeAll } from "./chain/servers.ts";
import { money, two } from "./chain/story.ts";
import { ask, peopleOf, requestIn, seen, signByFile, type Person } from "./run/people.ts";

after(closeAll);

const settings = groupOf();
const aboutFiles = ({ program }: Running): string[] =>
  program.facts().troubles.flatMap(({ about, reason }) => (about === "files" ? [reason] : []));

test("damaged files are told once, and what's gone comes back from the others", async (t) => {
  const chain = new Chain().land(money([1000], settings.lock)).mine(30);
  const { nodes } = await two(chain);
  const { people, start, group } = await peopleOf(t, chain, nodes, settings);
  const [ada, ben] = people as [Person, Person];
  const [one, other] = [await start(ada), await start(ben)];
  await one.look();
  const id = await ask(one.program);
  await signByFile(ada, id);
  await other.look();
  await one.look();
  const before = seen(other.program);
  const path = (name: string, person = ada): string => join(person.data, group, name);
  /** Ends somebody's program, does something to one of its files, and starts it again. */
  const again = async (name: string, change: (path: string) => void, person = ada): Promise<Running> => {
    await person.running?.close();
    change(path(name, person));
    const running = await start(person);
    const { answer } = running.facts();
    assert.ok(answer?.outcome !== "worked out" || answer.requests.every(({ turn, paid }) => turn === null && paid === null), "nothing is said yet of any payment");
    await running.look();
    return running;
  };
  const spoil = (...which: number[]) => (name: string): void => {
    const lines = readFileSync(name, "utf8").split("\n");
    for (const i of which) lines[i] = "?".repeat(lines[i]!.length);
    writeFileSync(name, lines.join("\n"));
  };

  const all = readFileSync(path("items"), "utf8").trimEnd().split("\n").length;
  // The group itself, and the last item: Ada's own signature.
  let running = await again("items", spoil(0, all - 1));
  assert.ok(running.facts().troubles.some(({ reason }) => reason === "files.items"), "the chat asks as well, and nobody has been told by that");
  running = await again("items", () => {});
  assert.deepEqual(aboutFiles(running), ["files.items"]);
  await running.look();
  assert.deepEqual(aboutFiles(running), ["files.items"], "for as long as this program runs");
  assert.equal(seen(running.program), before, "Ben's program has given everything back");
  assert.equal(requestIn(running.program, id).offer, null, "Ada has signed, and isn't asked again");
  running = await again("items", () => {});
  assert.deepEqual(aboutFiles(running), [], "the same lines are still bad, but that was told");
  assert.equal(seen(running.program), before);

  running = await again("notes", spoil(0));
  assert.deepEqual(aboutFiles(running), ["files.notes"]);
  running = await again("notes", () => {});
  assert.deepEqual(aboutFiles(running), []);
  running = await again("items", spoil(1));
  assert.deepEqual(aboutFiles(running), ["files.items"], "another line is news");
  assert.equal(seen(running.program), before);

  running = await again("items", (name) => appendFileSync(name, '{"half":'), ben);
  assert.deepEqual(aboutFiles(running), [], "a line that was never finished is what every crash can leave");
  assert.equal(seen(running.program), before);
});
