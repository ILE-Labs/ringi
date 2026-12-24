// Several requests start with the same cell, so only one of their payments can land there. The others follow, one by one.

import assert from "node:assert/strict";
import { after, test } from "node:test";

import { SETTLED } from "../src/chain/index.ts";
import { transactionHash } from "../src/engine/hash.ts";
import type { RawTransaction } from "../src/engine/sheet.ts";
import type { Running } from "../src/program/run.ts";
import { CKB, groupOf } from "./chain.ts";
import { Chain, type MockNode } from "./chain/node.ts";
import { closeAll } from "./chain/servers.ts";
import { money, two } from "./chain/story.ts";
import { ask, peopleOf, requestIn, seen, signByFile } from "./run/people.ts";

after(closeAll);

test("three requests for one cell, all signed at once: both nodes get the same payment first, and each is paid once", async (t) => {
  const settings = groupOf();
  const chain = new Chain().land(money([1000, 500], settings.lock)).mine(30);
  const { one, other, nodes } = await two(chain);
  const { people, start } = await peopleOf(t, chain, nodes, settings);
  let [atOnce, most] = [0, 0];
  const running: Running[] = [];
  for (const person of people) {
    const each = await start(person, (outside) => ({
      ...outside,
      nodes: {
        ...outside.nodes,
        send: async (payment) => {
          most = Math.max(most, (atOnce += 1));
          return outside.nodes.send(payment).finally(() => (atOnce -= 1));
        },
      },
    }));
    running.push(each);
  }
  const look = async (): Promise<void> => {
    for (const each of running) await each.look();
  };
  await look();
  const ids: string[] = [];
  for (const [i, { program }] of running.entries()) ids.push(await ask(program, { amount: BigInt(100 + i) * CKB }, `Purpose ${i}`));
  await look();
  await look();
  const starts = ids.map((id) => JSON.stringify(requestIn(running[0]!.program, id).content.first));
  assert.equal(new Set(starts).size, 1, "all three name the same cell");
  for (const [i, id] of ids.entries()) for (const j of [i, (i + 1) % 3]) await signByFile(people[j]!, id);
  // Everybody's program knows all signatures now, and sends.
  await look();
  await look();

  const sentTo = ({ came }: MockNode): string[] =>
    came.flatMap(({ calls }) => calls.filter(({ method }) => method === "send_transaction").map(({ params }) => transactionHash(params[0] as RawTransaction)));
  assert.equal(new Set(sentTo(one)).size, 3);
  assert.deepEqual(sentTo(one), sentTo(other), "each node gets them in the same order, so both hold the same one");
  assert.equal(most, 1, "side by side, the first of them would be another one at each node");

  const paid = (): number => ids.filter((id) => requestIn(running[0]!.program, id).paid !== null).length;
  for (let round = 1; round <= 3; round += 1) {
    // A payment is proposed in the next block, and lands two later.
    chain.mine(3);
    await look();
    assert.equal(paid(), round, "one lands, and no other");
    chain.mine(Number(SETTLED));
    await look();
    const open = ids.filter((id) => requestIn(running[0]!.program, id).paid === null);
    for (const id of open.slice(0, 1)) for (const j of [0, 1]) await signByFile(people[j]!, id);
    await look();
    await look();
  }
  const own = chain.blocks.flatMap(({ txs }) => txs).filter(({ outputs }) => outputs.some(({ lock }) => lock.args !== settings.lock.args));
  const amounts = own.map(({ outputs }) => BigInt(outputs[0]!.capacity) / CKB).filter((amount) => amount >= 100n && amount <= 102n);
  assert.deepEqual(amounts.toSorted(), [100n, 101n, 102n], "each amount left the group once");
  assert.equal(new Set(running.map(({ program }) => seen(program))).size, 1, "all three say the same");
});
