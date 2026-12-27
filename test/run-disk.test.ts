// A disk that's full, or a folder that nothing can be written into. What isn't on the disk was never said: nobody gets it,
// nothing is sent, and the page gets the reason. Once there's room again, everything goes on.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { read } from "../src/engine/index.ts";
import { nodesWith } from "../src/program/outside.ts";
import { runGroup, type Running } from "../src/program/run.ts";
import { DISK } from "../src/store/index.ts";
import { PAYEE, addressOf, groupOf } from "./chain.ts";
import { Chain, type MockNode } from "./chain/node.ts";
import { ROOMY, closeAll } from "./chain/servers.ts";
import { money, two } from "./chain/story.ts";
import { ask, clocksWith, good, peopleOf, placeFor, requestIn, seen, signByFile, told, type Person } from "./run/people.ts";
import { between, failure, flushing, type Call } from "./store/disk.ts";

after(closeAll);

const settings = groupOf();
const sends = (...nodes: MockNode[]): number =>
  nodes.flatMap(({ came }) => came).flatMap(({ calls }) => calls).filter(({ method }) => method === "send_transaction").length;
const reasons = ({ program }: Running): string[] => program.facts().troubles.map(({ about, reason }) => `${about} ${reason}`);

test("a full disk: what can't be saved is never sent and never called done, and goes on when there's room", async (t) => {
  const chain = new Chain().land(money([1000], settings.lock)).mine(30);
  const { one, other, nodes } = await two(chain);
  /** Where there's no room now. */
  let full: RegExp | null = null;
  const isFull = (call: Call, path: string) =>
    call === "write" && full?.test(path) ? { error: failure("ENOSPC"), part: 0.5 } : null;
  const { people, all } = await peopleOf(t, chain, nodes, settings, (seat) => (seat === 0 ? between(DISK, isFull) : undefined));
  const [ada, ben, cleo] = people as [Person, Person, Person];
  const [first, second, third] = (await all()) as [Running, Running, Running];
  const look = async (...who: Running[]): Promise<void> => {
    for (const each of who) await each.look();
  };
  await look(first, second, third);
  const nothing = seen(first.program);

  full = /items|notes/;
  const { program } = first;
  const can = program.before({ payee: addressOf(PAYEE), amount: 100_00000000n, link: null, corrects: null });
  assert.equal(can.outcome, "can ask", told(can));
  const made = program.write("request", { rules: 1, payee: addressOf(PAYEE), amount: 100_00000000n, purpose: "Seeds", first: (can as any).first, earlier: [] });
  assert.ok(made.outcome === "written");
  const kept = await program.add(made);
  assert.ok(kept.outcome === "can't" && kept.reason === "disk.full", told(kept));
  await look(second, third);
  assert.equal(seen(program), nothing, "it doesn't count here");
  assert.equal(seen(second.program), nothing, "and nobody else has heard of it");

  full = null;
  const id = await ask(program);
  await look(second, third);
  full = /items|notes/;
  await signByFile(ben, id);
  await look(first);
  assert.equal(requestIn(program, id).signing, null, "Ben's signature isn't on this disk, so it doesn't count here");
  assert.deepEqual(reasons(first), ["files disk.full"]);
  const signed = placeFor(ada, id);
  await assert.rejects(signed, /disk\.full/, "Neuron doesn't get a file for which no note is kept");
  assert.ok(!existsSync(ada.signHere), "not even for a moment: the note comes first");

  full = null;
  await look(first);
  assert.deepEqual(reasons(first), []);
  assert.equal(requestIn(program, id).signing?.signed.length, 1);
  await signByFile(cleo, id);
  // Only the finished payment finds no room. Neither of the two others looks, so whatever is sent comes from Ada.
  full = /payments/;
  const before = sends(one, other);
  await look(first);
  await look(first);
  assert.equal(requestIn(program, id).missing, 0, "all signatures are here");
  assert.equal(sends(one, other), before, "what isn't saved isn't sent");
  assert.deepEqual(reasons(first), ["files payment.not-saved"]);
  full = null;
  await look(first);
  assert.equal(sends(one, other), before + 2, "to both nodes");
  assert.deepEqual(reasons(first), []);
  chain.mine(27);
  await look(first, second, third);
  for (const each of [first, second, third]) assert.equal(requestIn(each.program, id).state, "landed");
});

test("a slow disk: the next look comes while a finished payment is still being saved, and it's saved and sent once", async (t) => {
  const chain = new Chain().land(money([1000], settings.lock)).mine(30);
  const { one, other, nodes } = await two(chain);
  let [saved, looks] = [0, 0];
  let goOn = (): void => {};
  const held = new Promise<void>((done) => (goOn = done));
  const slow = flushing(DISK, (path, sync) => {
    if (!path.includes("payments")) return sync();
    saved += 1;
    return held.then(sync);
  });
  const { people, group, start } = await peopleOf(t, chain, nodes, settings, (seat) => (seat === 1 ? slow : undefined));
  const [ada, ben] = people as [Person, Person];
  const first = await start(ada);
  const second = await start(ben, (outside) => ({
    ...outside,
    nodes: { ...outside.nodes, historyAt: (...asked) => outside.nodes.historyAt(...asked).finally(() => (looks += 1)) },
  }));
  await first.look();
  const id = await ask(first.program);
  await signByFile(ada, id);
  await second.look();
  // Ben's is the last signature, so the payment is saved and sent at once. The disk takes its time.
  const { payment } = await signByFile(ben, id);
  while (saved === 0) await sleep(5);
  const before = looks;
  const looking = second.look();
  while (looks === before) await sleep(5);
  // The look has seen the chain, and comes to what's to be sent.
  await sleep(300);
  goOn();
  await looking;
  assert.deepEqual(reasons(second), [], "nobody is told that it can't be saved");
  assert.equal(saved, 1, "one file, written once");
  assert.equal(sends(one, other), 2, "and once to each node");
  assert.deepEqual([...second.program.facts().sent.keys()], [payment]);
  const file = read(readFileSync(join(ben.data, group, "payments", `${payment}.json`)));
  assert.ok(file.outcome === "accepted" && file.payment.transactionHash === payment, "the file is whole");
});

test("a folder that nothing can be written into: the program says so and doesn't start", async (t) => {
  const chain = new Chain().land(money([1000], settings.lock)).mine(30);
  const { nodes } = await two(chain);
  const { people, group } = await peopleOf(t, chain, nodes, settings);
  const [ada] = people as [Person];
  const disk = between(DISK, (call, path) => (call === "open" && /items|notes/.test(path) ? { error: failure("EROFS") } : null));
  const outside = {
    nodes: nodesWith({ nodes, limits: ROOMY }),
    others: { give: async () => {}, ask: async () => null },
    clocks: clocksWith(chain),
    signHere: ada.signHere,
    usual: async () => [],
    disk,
  };
  const answer = await runGroup({ data: ada.data, group }, outside);
  assert.ok(answer.outcome === "can't", told(answer));
  t.diagnostic(`${answer.reason}: ${answer.sentence}`);
  assert.match(answer.reason, /^disk\./);
  const again = good(await runGroup({ data: ada.data, group }, { ...outside, disk: DISK }));
  assert.equal(again.outcome, "running", "and it left nothing behind that keeps the next one out");
  if (again.outcome === "running") await again.close();
});
