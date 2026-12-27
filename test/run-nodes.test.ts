// One of the two nodes is wrong the whole way, in every way that `run/world.ts` knows. Where that stops the program, it says
// why, nothing wrong is said meanwhile, and it goes on as soon as the node is right again.

import assert from "node:assert/strict";
import { after, test } from "node:test";

import type { Hex } from "../src/engine/sheet.ts";
import { repeat } from "./build.ts";
import { PAYEE, addressOf, groupOf } from "./chain.ts";
import { Chain, hex, idOf } from "./chain/node.ts";
import { ROOMY, closeAll } from "./chain/servers.ts";
import { CKB, money, two } from "./chain/story.ts";
import { nodesWith } from "../src/program/outside.ts";
import { Random } from "./random.ts";
import { ask, good, peopleOf, requestIn, seen, signByFile, signedFile, told, type Person } from "./run/people.ts";
import { MOODS, become } from "./run/world.ts";

after(closeAll);

const settings = groupOf();
const WISH = { payee: addressOf(PAYEE), amount: 100n * CKB, link: null, corrects: null };

test("with one node that's wrong the whole way, a payment goes on or says why not, and lands once", async (t) => {
  const table: Record<string, readonly string[]> = {};
  for (const mood of Object.keys(MOODS)) {
    const random = new Random(5);
    const chain = new Chain().land(money([1000, 500], settings.lock)).mine(60);
    const { other, nodes } = await two(chain);
    const { people, all } = await peopleOf(t, chain, nodes, settings);
    const [ada, ben] = people as [Person, Person, Person];
    const programs = await all();
    const look = async (): Promise<void> => {
      for (const each of programs) await each.look();
    };
    const stops: string[] = [];
    /** Tries it with the wrong node. If that's no good, it says why, and it's done with a right one. */
    const step = async (name: string, why: () => Promise<string | null>): Promise<void> => {
      become(other, mood, random);
      await look();
      const reason = await why();
      if (reason === null) return;
      stops.push(`${name}: ${reason}`);
      become(other, "right", random);
      await look();
      assert.equal(await why(), null, `${mood}, ${name}`);
    };
    const [first, second] = [programs[0]!.program, programs[1]!.program];
    await step("asking", async () => {
      const can = first.before(WISH);
      return can.outcome === "can ask" ? null : can.reason;
    });
    const id = await ask(first);
    for (const [person, program] of [[ada, first], [ben, second]] as const) {
      await step("signing", async () => {
        const { offer } = requestIn(program, id);
        if (offer?.do !== "sign" && offer?.do !== "build") return `${offer?.do} ${offer?.do === "wait" ? offer.reason : ""}`;
        const made = await program.make(offer);
        return made.outcome === "can't" ? made.reason : null;
      });
      await signByFile(person, id);
    }
    become(other, mood, random);
    for (let i = 0; i < 12; i += 1) {
      await look();
      chain.mine(6);
      for (const { program } of programs) {
        const { offer, state, signing, paid } = requestIn(program, id);
        assert.ok(offer === null || offer.do === "wait", `${mood}: nobody is asked for anything more`);
        assert.ok(state === "open" || state === "landed", mood);
        assert.ok(signing !== null || paid !== null, `${mood}: the payment that was signed is never forgotten`);
        assert.deepEqual(program.facts().answer?.outcome === "worked out" && (program.facts().answer as any).unexplained, [], `${mood}: no false alarm`);
      }
    }
    const { state } = requestIn(first, id);
    stops.push(`in the end: ${state}, ${first.facts().troubles.map(({ reason }) => reason).join() || "nothing to say"}`);
    become(other, "right", random);
    await look();
    await look();
    const landed = chain.blocks.flatMap(({ txs }) => txs).filter(({ outputs }) => outputs.some(({ lock }) => lock.args === PAYEE.args));
    assert.equal(landed.length, 1, `${mood}: it was paid once`);
    assert.equal(requestIn(first, id).state, "landed", mood);
    assert.equal(new Set(programs.map(({ program }) => seen(program))).size, 1, mood);
    table[mood] = stops;
    await Promise.all(programs.map((each) => each.close()));
    for (const person of people) person.running = null;
  }
  const lands = ["in the end: landed, nothing to say"];
  assert.deepEqual(table, {
    right: lands,
    // Without both nodes nobody asks or signs. What both had signed before is sent through the other one, and lands.
    silent: ["asking: ask.nodes", "signing: nodes.silent", "signing: nodes.silent", "in the end: open, nodes.one"],
    // This one is 40 blocks behind, so for it, the money that the other one shows has only just come.
    behind: ["signing: wait money.too-new", ...lands],
    "behind with its lists": lands,
    "without what waits": lands,
    "hides cells": lands,
    // Its list doesn't fit its cells once something was paid. So it isn't believed any more.
    "hides what was paid": ["in the end: open, nodes.one"],
    "takes nothing": lands,
    "says it has it, and hasn't": lands,
  });
});

test("a node starts anew with nothing and gets its blocks bit by bit: it's told, and nobody signs or pays anything twice", async (t) => {
  const chain = new Chain().land(money([1000, 400, 300], settings.lock)).mine(30);
  const { one, other, nodes } = await two(chain);
  const { people, start } = await peopleOf(t, chain, nodes, settings);
  const [ada, ben, cleo] = people as [Person, Person, Person];
  const running = [await start(ada), await start(ben), await start(cleo)];
  const look = async (): Promise<void> => {
    for (const each of running) await each.look();
  };
  await look();
  const paid = await ask(running[0]!.program);
  await look();
  await signByFile(ada, paid);
  await look();
  await signByFile(ben, paid);
  await look();
  chain.mine(30);
  await look();
  const open = await ask(running[0]!.program, {}, "Lamp");
  await look();
  const { payment } = await signByFile(cleo, open);
  await look();
  const before = running.map(({ program }) => seen(program));
  const reasons = () => running.map(({ program }) => program.facts().troubles.map(({ reason }) => reason).join());
  assert.deepEqual(reasons(), ["", "", ""]);

  // Blocks that it lacks: all but the first, then fewer and fewer. The last ones are nothing unusual.
  for (const behind of [chain.height, 60, 40, 30, 24, 23, 3]) {
    other.eyes.behind = behind;
    await look();
    assert.deepEqual(reasons(), Array(3).fill(behind >= 24 ? "nodes.behind" : ""), `${behind} blocks behind`);
    for (const { program } of running) {
      assert.equal(requestIn(program, paid).offer?.do ?? "wait", "wait", `${behind}: what's paid isn't signed again`);
      const { state, offer } = requestIn(program, open);
      assert.equal(state, "open");
      // What Cleo has signed can go on as soon as both list its cells. Another payment for the same request can't.
      assert.ok(offer === null || offer.do === "wait" || (offer.do === "sign" && offer.payment === payment), `${behind}: ${told(offer)}`);
    }
    assert.equal(chain.pool.size, 0, `${behind}: nothing is sent`);
  }
  // Which of the two it is doesn't matter.
  [other.eyes.behind, one.eyes.behind] = [0, 50];
  await look();
  assert.deepEqual(reasons(), Array(3).fill("nodes.behind"));
  one.eyes.behind = 0;
  await look();
  assert.deepEqual(running.map(({ program }) => seen(program)), before, "word for word what they said before");
  assert.deepEqual(reasons(), ["", "", ""]);
});

test("cells from huge transactions are left out until the file can be read, but never the one where the path stands", async (t) => {
  /** Money for the group from a transaction with so many bytes of somebody else's data. */
  const huge = (ckb: number, bytes: number) => {
    const { outputs, outputs_data, ...rest } = money([ckb], settings.lock);
    const data: Hex = repeat("00", bytes);
    return { ...rest, outputs: [...outputs, { capacity: hex(600_000n * CKB), lock: PAYEE, type: null }], outputs_data: [...outputs_data, data] };
  };
  // Five times a million characters don't fit into a file of 4 MiB. The first cell's transaction is the largest one.
  const own = huge(200, 510_000);
  const others = [1000, 1000, 1000, 1000].map((ckb) => huge(ckb, 500_000));
  const small = money([300, 300, 300, 300], settings.lock);
  const chain = new Chain().land(own).land(...others).land(small).mine(30);
  const { nodes } = await two(chain);
  const { people, start } = await peopleOf(t, chain, nodes, settings);
  const ada = people[0] as Person;
  const roomy = nodesWith({ nodes, limits: { ...ROOMY, bytes: 8 * 1024 * 1024 } });
  const one = await start(ada, (outside) => ({ ...outside, nodes: roomy }));
  await one.look();
  const id = await ask(one.program, { amount: 3500n * CKB });
  const { offer } = requestIn(one.program, id);
  assert.ok(offer?.do === "build");
  assert.equal(offer.cells.length, 5, "the rules know nothing of the sizes");
  const made = good(await one.program.make(offer));
  assert.ok(made.outcome === "made");
  const inputs = JSON.parse(new TextDecoder().decode(made.file)).transaction.inputs.map((input: any) => input.previous_output.tx_hash);
  assert.equal(inputs[0], idOf(own));
  assert.equal(others.filter((tx) => inputs.includes(idOf(tx))).length, 3);
  assert.ok(inputs.includes(idOf(small)));
  good(await one.program.load(id, signedFile(made, ada.signer)));
  assert.equal(requestIn(one.program, id).signing?.payment, made.payment);
});
