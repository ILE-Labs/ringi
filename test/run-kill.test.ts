// A member's program is killed in the middle of anything that it asks of its disk or of the nodes, from the moment when
// this member's signature comes in until the payment has landed. Then it's started again.

import assert from "node:assert/strict";
import { after, test } from "node:test";

import { transactionHash } from "../src/engine/hash.ts";
import { nodesWith } from "../src/program/outside.ts";
import type { Running } from "../src/program/run.ts";
import { PAYEE, groupOf } from "./chain.ts";
import { Chain } from "./chain/node.ts";
import { ROOMY, closeAll } from "./chain/servers.ts";
import { money, two } from "./chain/story.ts";
import { Random } from "./random.ts";
import { Life } from "./run/life.ts";
import { ask, peopleOf, requestIn, seen, signedFile, signByFile, type Person } from "./run/people.ts";
import { MemoryDisk } from "./store/disk.ts";

after(closeAll);

/** Few, for slow computers. Before a change of the program is published, all moments should pass: RINGI_MOMENTS=1000. */
const MOMENTS = Number(process.env["RINGI_MOMENTS"] ?? 20);

const settings = groupOf();
type Context = Parameters<typeof peopleOf>[0];

/** The whole way once. Ben's program is killed in the middle of the call with this number. It gives all of his calls. */
async function play(t: Context, last: number): Promise<{ readonly calls: readonly string[]; readonly wasSigned: boolean }> {
  const chain = new Chain().land(money([1000], settings.lock)).mine(30);
  const { one, nodes } = await two(chain);
  const { people, start } = await peopleOf(t, chain, nodes, settings, () => new MemoryDisk(new Random(last)));
  const [ada, ben, cleo] = people as [Person, Person, Person];
  const running: Running[] = [await start(ada), await start(cleo)];
  const asked = running[1] as Running;
  await asked.look();
  const id = await ask(asked.program);
  await running[0]!.look();
  const { payment } = await signByFile(ada, id);

  const onlyThis = (program: Running["program"]): void => {
    const { offer } = requestIn(program, id);
    const isRight = offer?.do === "sign" ? offer.payment === payment : offer?.do !== "build";
    assert.ok(isRight, "no second payment is offered while the first one may still land");
  };
  const everybodyLooks = async (): Promise<void> => {
    for (const each of running) {
      await each.look();
      onlyThis(each.program);
    }
  };

  const life = new Life(last);
  const first = nodesWith({ nodes: [one.url, "http://127.0.0.1:1"], limits: ROOMY }).send;
  const memory = ben.disk as MemoryDisk;
  // The start itself has a test of its own (`store-kill.test.ts`).
  let isAlive = false;
  const quiet = new Life();
  const program = await start(ben, (outside) => {
    const [before, during] = [quiet.nodes(outside.nodes, first), life.nodes(outside.nodes, first)];
    const nodes = Object.fromEntries(Object.keys(before).map((name) => [name, (...all: unknown[]) => ((isAlive ? during : before) as any)[name](...all)]));
    const [disk, killed] = [memory, life.disk(memory)];
    const either = Object.fromEntries(Object.getOwnPropertyNames(MemoryDisk.prototype).filter((name) => name in killed).map((name) => [name, (...all: unknown[]) => ((isAlive ? killed : disk) as any)[name](...all)]));
    return { ...outside, nodes: nodes as unknown as typeof outside.nodes, disk: either as unknown as MemoryDisk };
  });
  await program.look();
  const { offer } = requestIn(program.program, id);
  assert.ok(offer?.do === "sign");
  const made = await program.program.make(offer);
  assert.ok(made.outcome === "made");

  // From here on it can end at any moment.
  isAlive = true;
  let wasSigned = false;
  const ending = (async () => {
    wasSigned = (await program.program.load(id, signedFile(made, ben.signer))).outcome === "signed";
    for (const blocks of [1, 2, 24]) {
      await program.look();
      onlyThis(program.program);
      chain.mine(blocks);
    }
    await program.look();
  })();
  const over = new Promise<void>((resolve) => {
    const timer = setInterval(() => {
      if (!life.isOver) return;
      clearInterval(timer);
      // What was half done is done by then.
      setTimeout(resolve, 50);
    }, 5);
    void ending.then(() => {
      clearInterval(timer);
      resolve();
    });
  });
  await over;

  ben.disk = memory.afterKill();
  ben.running = null;
  const again = await start(ben);
  running.push(again);
  await again.look();
  onlyThis(again.program);
  if (wasSigned) assert.ok(again.texts().some((text) => text.includes("signature") && text.includes(payment) && JSON.parse(text).pubkey !== undefined), "what was said to be signed is there");
  // Nobody has told this member that it's signed. So they do it once more, if they're still asked.
  if (requestIn(again.program, id).offer?.do === "sign") await signByFile(ben, id);
  for (const blocks of [0, 3, 24]) {
    chain.mine(blocks);
    await everybodyLooks();
    await everybodyLooks();
  }
  const landed = chain.blocks.flatMap(({ txs }) => txs).filter(({ outputs }) => outputs.some(({ lock }) => lock.args === PAYEE.args));
  assert.deepEqual(landed.map(transactionHash), [payment], "it has landed, once");
  assert.equal(new Set(running.map((each) => seen(each.program))).size, 1, "all three see the same");
  assert.equal(requestIn(again.program, id).state, "landed");
  assert.deepEqual(requestIn(again.program, id).paid?.signed.map(({ seat }) => seat).toSorted(), [0, 1]);
  await Promise.all(running.map((each) => each.close()));
  return { calls: life.calls, wasSigned };
}

test(`a program killed at ${MOMENTS} different moments: the payment lands once, and nobody is offered a second one`, async (t) => {
  const { calls } = await play(t, Infinity);
  const every = Math.max(1, calls.length / MOMENTS);
  const moments = Array.from({ length: Math.min(MOMENTS, calls.length) }, (_, i) => 1 + Math.floor(i * every));
  const count = { signed: 0, unsigned: 0 };
  for (const moment of moments) {
    const { calls: until, wasSigned } = await play(t, moment);
    count[wasSigned ? "signed" : "unsigned"] += 1;
    assert.equal(until.length, moment, `it was killed in the middle of "${until.at(-1)}"`);
  }
  t.diagnostic(`${calls.length} calls in all, killed in the middle of: ${moments.map((moment) => calls[moment - 1]).join(", ")}`);
  t.diagnostic(`${count.signed} times after the member was told "signed", ${count.unsigned} times before`);
});
