// The program that runs a group, for several members at once, each with a folder of their own, on mock nodes.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";

import { transactionHash } from "../src/engine/hash.ts";
import { groupOf } from "./chain.ts";
import { Chain } from "./chain/node.ts";
import { closeAll } from "./chain/servers.ts";
import { money, two } from "./chain/story.ts";
import { ask, peopleOf, requestIn, seen, signByFile } from "./run/people.ts";

after(closeAll);

const settings = groupOf();

test("a request, two signatures, and it has landed: nobody presses 'send', and all three see the same", async (t) => {
  const chain = new Chain().land(money([1000], settings.lock)).mine(30);
  const { nodes } = await two(chain);
  const { people, all, group } = await peopleOf(t, nodes, settings);
  const [ada, ben, cleo] = await all();
  assert(ada && ben && cleo);
  const everybody = [ada, ben, cleo];
  const look = async (): Promise<void> => {
    for (const each of everybody) await each.look();
  };
  assert.equal(ada.program.facts().answer, null, "nothing is said before the first look");
  await look();

  const id = await ask(cleo.program);
  assert.deepEqual([...cleo.program.facts().own], [id]);
  assert.deepEqual([...cleo.program.facts().onlyHere], [id], "nobody else has shown to have it");
  await look();
  await look();
  assert.deepEqual([...cleo.program.facts().onlyHere], [], "it came back from the others");
  assert.equal(requestIn(ada.program, id).missing, 2);

  const first = await signByFile(people[0]!, id);
  assert.equal(chain.pool.size, 0, "one signature isn't enough");
  await look();
  assert.equal(requestIn(ben.program, id).missing, 1);
  const second = await signByFile(people[1]!, id);
  assert.equal(second.payment, first.payment, "both signed the same payment");
  await look();
  assert.deepEqual([...chain.pool.keys()], [first.payment], "it was sent, once");
  assert.ok(everybody.every(({ program }) => program.facts().sent.has(first.payment)), "everybody sees that it's on its way");
  assert.ok(existsSync(join(people[1]!.data, group, "payments", `${first.payment}.json`)), "the finished file is on the disk");

  chain.mine(3);
  await look();
  const landed = requestIn(cleo.program, id);
  assert.equal(landed.paid?.payment, first.payment);
  assert.equal(landed.state, "open", "three blocks aren't enough to rely on");
  assert.ok(landed.offer?.do === "wait" && landed.offer.reason === "wait.in-block");
  assert.equal(cleo.program.facts().sent.size, 0, "what's in a block isn't on its way any more");
  chain.mine(24);
  await look();
  assert.deepEqual(everybody.map(({ program }) => requestIn(program, id).state), ["landed", "landed", "landed"]);
  assert.equal(new Set(everybody.map(({ program }) => seen(program))).size, 1, "all three see the same");
  const payment = chain.blocks.flatMap(({ txs }) => txs).find((tx) => transactionHash(tx) === first.payment);
  assert.equal(payment?.outputs[0]?.capacity, `0x${(100_00000000n).toString(16)}`);
});
