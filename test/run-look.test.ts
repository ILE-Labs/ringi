// One look after the other: one that fails doesn't end anything, items come at any moment, and what it costs the nodes.

import assert from "node:assert/strict";
import { after, test } from "node:test";
import { setImmediate as nextTurn, setTimeout as sleep } from "node:timers/promises";

import { ENGINE } from "../src/group/signatures.ts";
import { keepLooking } from "../src/program/loop.ts";
import { CLOCKS, type Others } from "../src/program/outside.ts";
import type { Running } from "../src/program/run.ts";
import { groupOf } from "./chain.ts";
import { Chain, type MockNode } from "./chain/node.ts";
import { closeAll } from "./chain/servers.ts";
import { money, two } from "./chain/story.ts";
import { ask, good, madeUp, peopleOf, placeFor, requestIn, signByFile, type Person } from "./run/people.ts";

after(closeAll);

const settings = groupOf();
const oneCell = () => new Chain().land(money([1000], settings.lock)).mine(30);

test("the times of a look are told with the answer that comes of it, not before", async (t) => {
  const chain = oneCell();
  const { nodes } = await two(chain);
  const { people, start } = await peopleOf(t, chain, nodes, settings);
  const [ada, ben] = people as [Person, Person];
  let hold: Promise<void> | null = null;
  let isAsked = () => {};
  const { look, program } = await start(ada, (outside) => ({
    ...outside,
    nodes: {
      ...outside.nodes,
      newestBlocks: async () => {
        isAsked();
        await hold;
        return outside.nodes.newestBlocks();
      },
    },
  }));
  const other = await start(ben);
  await look();
  await other.look();
  const before = program.facts();
  assert.ok(before.answer !== null && before.looked !== null && before.heard !== null);
  // Minutes later there's a request, and more money. The others and both nodes have said so already. Then the nodes
  // take long to say what time it is.
  await ask(other.program);
  chain.land(money([100], settings.lock)).mine(30);
  let goOn = () => {};
  hold = new Promise((resolve) => (goOn = resolve));
  const reached = new Promise<void>((resolve) => (isAsked = resolve));
  const looking = look();
  await reached;
  const during = program.facts();
  goOn();
  await looking;
  const later = program.facts();
  assert.ok(during.answer === before.answer, "there's no new answer yet");
  assert.deepEqual([during.looked, during.heard], [before.looked, before.heard], "so nothing says that it's new");
  assert.ok(later.answer?.outcome === "worked out" && later.answer.requests.length === 1);
  assert.ok((later.looked ?? 0) > before.looked && (later.heard ?? 0) > before.heard, "now both times are new");
});

test("a look that fails is told, and doesn't end the looking", async (t) => {
  const chain = oneCell();
  const { nodes } = await two(chain);
  const { people, start } = await peopleOf(t, chain, nodes, settings);
  const lines: string[] = [];
  let [looks, isBroken, isRuleBroken] = [0, false, false];
  const running = await start(people[0]!, (outside) => ({
    ...outside,
    log: (line) => void lines.push(line),
    nodes: {
      ...outside.nodes,
      historyAt: async (...asked) => {
        looks += 1;
        if (isBroken) throw new Error("nobody has thought of this");
        return outside.nodes.historyAt(...asked);
      },
    },
    engine: {
      ...ENGINE,
      choose: (...asked) => {
        if (isRuleBroken) throw new Error("nor of this");
        return ENGINE.choose(...asked);
      },
    },
  }));
  const over = new AbortController();
  t.after(() => over.abort());
  const ended = keepLooking(running, CLOCKS, over.signal, { soon: 5, later: 5, seldom: 5 });
  const twice = async (): Promise<void> => {
    const until = looks + 2;
    while (looks < until) await sleep(5);
    await running.look();
  };
  // There's nobody else in this test, so the others can't be reached either.
  const troubles = () => running.program.facts().troubles.filter(({ about }) => about !== "relays");
  const reasons = () => troubles().map(({ reason, sentence }) => `${reason}: ${sentence}`);
  await twice();
  assert.deepEqual(reasons(), []);
  isBroken = true;
  await twice();
  assert.deepEqual(reasons(), ["look.failed: Something went wrong while Ringi looked. It tries again."]);
  assert.ok(running.program.facts().answer !== null, "what was known stays");
  isBroken = false;
  await twice();
  assert.deepEqual(reasons(), []);
  assert.ok(lines.length >= 1 && lines.every((line) => /^a fault in Ringi: Error, [\w.-]+:\d+/.test(line) && !line.includes("nobody")), "a line for whoever looks for the fault, without what the fault says");

  const id = await ask(running.program);
  isRuleBroken = true;
  await twice();
  const { answer } = running.program.facts();
  assert.ok(answer?.outcome === "can't" && answer.reason === "group.failed", "the rules say that they failed");
  isRuleBroken = false;
  await twice();
  assert.equal(requestIn(running.program, id).offer?.do, "build", "and at the next look it goes on");
  over.abort();
  await ended;
});

test("how soon the next look comes: often while something is on its way, seldom when nothing is open", async (t) => {
  const chain = new Chain().land(money([1000], settings.lock)).mine(30);
  const { nodes } = await two(chain);
  const { people, start } = await peopleOf(t, chain, nodes, settings);
  const [ada, ben] = people as [Person, Person];
  let skipped = 0;
  const one = await start(ada, (outside) => ({ ...outside, clocks: { ...outside.clocks, passed: () => performance.now() + skipped } }));
  const other = await start(ben);
  /** Now, and ten minutes after the last news. */
  const paces = async (): Promise<readonly string[]> => {
    await one.look();
    const now = one.pace();
    skipped += 10 * 60_000;
    return [now, one.pace()];
  };
  assert.deepEqual(await paces(), ["soon", "seldom"], "right after the start, and with nothing open");
  const id = await ask(one.program);
  assert.deepEqual(await paces(), ["soon", "later"], "it waits for people");
  await placeFor(ada, id);
  assert.deepEqual(await paces(), ["soon", "soon"], "a file lies at Neuron");
  await signByFile(ada, id);
  assert.deepEqual(await paces(), ["soon", "later"]);
  await other.look();
  await signByFile(ben, id);
  assert.deepEqual(await paces(), ["soon", "soon"], "it's on its way");
  chain.mine(3);
  assert.deepEqual(await paces(), ["soon", "soon"], "it's in a block, and not settled");
  chain.mine(24);
  assert.deepEqual((await paces())[1], "seldom");
});

test("a request is taken back when its payment has gone out: it's 'sent' as long as a node has it, and never sent again", async (t) => {
  const chain = oneCell();
  const { one, other, nodes } = await two(chain);
  const { people, start } = await peopleOf(t, chain, nodes, settings);
  const [ada, ben, cleo] = people as [Person, Person, Person];
  let skipped = 0;
  let isHalfSilent = false;
  const begin = (person: Person) =>
    start(person, (outside) => ({
      ...outside,
      clocks: { ...outside.clocks, passed: () => performance.now() + skipped },
      nodes: {
        ...outside.nodes,
        signedCopies: async (hash) =>
          isHalfSilent
            ? [{ ok: true, node: "one", transaction: null }, { ok: false, node: "other", trouble: "unreachable" }]
            : outside.nodes.signedCopies(hash),
      },
    }));
  const sentBy = ({ program }: Running) => [...program.facts().sent.keys()];
  const asked = (method: string) => [one, other].flatMap(({ came }) => came).flatMap(({ calls }) => calls).filter((each) => each.method === method).length;

  const [first, second] = [await begin(ada), await begin(ben)];
  await first.look();
  const id = await ask(first.program);
  await signByFile(ada, id);
  await second.look();
  const { payment } = await signByFile(ben, id);
  await first.look();
  const since = first.program.facts().sent.get(payment);
  assert.ok(since !== undefined);
  const { tx } = chain.pool.get(payment)!;
  good(await first.program.add(first.program.write("refused", { request: id }) as any));
  await first.look();
  const { state, canStillLand } = requestIn(first.program, id);
  assert.deepEqual([state, canStillLand], ["taken back", true]);
  assert.equal(first.program.facts().sent.get(payment), since, "a node still has it");
  const sends = asked("send_transaction");
  skipped += 10 * 60_000;
  assert.equal(first.pace(), "soon");

  // Cleo's program comes only now, and Ada's starts anew: neither was ever told to send this payment.
  const third = await begin(cleo);
  await third.look();
  await first.close();
  const again = await begin(ada);
  isHalfSilent = true;
  await again.look();
  assert.deepEqual(sentBy(again), []);
  isHalfSilent = false;
  await again.look();
  assert.deepEqual([sentBy(third), sentBy(again)], [[payment], [payment]], "the silent one had it, so both are asked again");

  chain.pool.clear();
  await again.look();
  assert.deepEqual(sentBy(again), [], "no node has it any more");
  const questions = asked("get_transaction");
  await again.look();
  assert.equal(asked("get_transaction"), questions, "so nobody asks for it any more");
  skipped += 10 * 60_000;
  assert.equal(again.pace(), "seldom", "nothing is on its way");
  assert.equal(asked("send_transaction"), sends, "it wasn't sent again");

  // Somebody sends it all the same. Cleo's program hasn't looked since.
  chain.send(tx);
  chain.mine(3);
  await third.look();
  assert.deepEqual(sentBy(third), [], "it's in a block");
  assert.ok(requestIn(third.program, id).paid);
  chain.mine(24);
  await third.look();
  skipped += 10 * 60_000;
  assert.equal(third.pace(), "seldom");
  // Without the other node, or with one that starts anew, nothing counts as settled. That can take days.
  chain.mine(30);
  one.how = (socket) => socket.destroy();
  await third.look();
  assert.equal(third.pace(), "seldom", "silent");
  one.how = null;
  one.eyes.behind = chain.height;
  await third.look();
  assert.deepEqual([requestIn(third.program, id).paid?.isSettled, third.pace()], [false, "seldom"], "it starts anew");
});

test("the others don't answer, or asking them fails: the chain is looked at all the same", async (t) => {
  const chain = new Chain().land(money([1000], settings.lock)).mine(30);
  const { nodes } = await two(chain);
  const { people, start } = await peopleOf(t, chain, nodes, settings);
  const lines: string[] = [];
  let hasAnswered = false;
  let ask: Others["ask"] = async () => {
    await sleep(60_000, null, { ref: false });
    hasAnswered = true;
    return null;
  };
  const others: Others = { give: async () => {}, ask: () => ask() };
  const one = await start(people[0] as Person, (outside) => ({ ...outside, others, patience: 50, log: (line) => lines.push(line) }));
  for (const [how, count] of [["silent", 0], ["failing", 1]] as const) {
    await one.look();
    assert.ok(!hasAnswered, "nobody has waited for them");
    const { answer, troubles } = one.program.facts();
    assert.ok(answer?.outcome === "worked out" && answer.balance === 1000_00000000n, how);
    assert.deepEqual(troubles.map(({ reason }) => reason), ["relays.silent"], how);
    assert.equal(lines.length, count, how);
    ask = async () => assert.fail("a fault in the delivery");
  }
  ask = async () => ({ texts: [], isAll: true });
  await one.look();
  assert.deepEqual(one.program.facts().troubles, []);
});

test("the same items again and again, while the first are still being counted in", async (t) => {
  const chain = oneCell();
  const { nodes } = await two(chain);
  const { people, start, group } = await peopleOf(t, chain, nodes, settings);
  const [ada, ben] = people as [Person, Person];
  const [one, other] = [await start(ada), await start(ben)];
  await one.look();
  const id = await ask(one.program);
  await signByFile(ada, id);
  await other.look();
  // To check so many takes a few pauses, and in each of them more can come.
  const { content } = requestIn(one.program, id);
  const texts = [...one.texts(), ...madeUp(ada, group, id, 150, [content.first])];
  let isDone = false;
  const first = other.take(texts).then(() => (isDone = true));
  let more = 0;
  for (; !isDone; more += 1) {
    await nextTurn();
    await other.take(more % 2 === 0 ? texts : texts.toReversed());
  }
  await first;
  assert.ok(more > 0);
  assert.equal(requestIn(other.program, id).signing?.signed.length, 1, "only the real signature counts");
  assert.equal(other.texts().length, new Set([...one.texts(), ...texts]).size, "each is kept once");
  await one.take(other.texts());
  assert.deepEqual([...one.program.facts().onlyHere], [], "what came back is known to be with the others");
});

test("what a look costs each node: one request while nothing is new, and two while a payment is on its way", async (t) => {
  const chain = oneCell();
  const { one, other, nodes } = await two(chain);
  const { people, start } = await peopleOf(t, chain, nodes, settings);
  const [ada, ben] = people as [Person, Person];
  const running = await start(ada);
  const costOf = async (work: () => Promise<unknown>): Promise<string> => {
    const count = ({ came }: MockNode) => [came.length, came.reduce((all, { calls }) => all + calls.length, 0)] as const;
    const before = [count(one), count(other)];
    await work();
    const [a, b] = [count(one), count(other)].map(([requests, calls], i) => `${requests - before[i]![0]} requests, ${calls - before[i]![1]} questions`);
    assert.equal(a, b, "both are asked the same");
    return a as string;
  };
  const costs: Record<string, string> = { "the first look": await costOf(running.look) };
  costs["nothing open"] = await costOf(running.look);
  const id = await ask(running.program);
  await signByFile(ada, id);
  costs["waiting for people"] = await costOf(running.look);
  const second = await start(ben, (outside) => ({ ...outside, nodes: { ...outside.nodes } }));
  await second.look();
  await signByFile(ben, id);
  await second.look();
  await second.close();
  ben.running = null;
  const third = await start(ben);
  await third.look();
  costs["on its way"] = await costOf(third.look);
  chain.mine(3);
  costs["just landed"] = await costOf(third.look);
  costs["waiting for 24 blocks"] = await costOf(third.look);
  for (const [when, cost] of Object.entries(costs)) t.diagnostic(`${when}: ${cost} for each node`);
  assert.match(costs["nothing open"]!, /^1 requests/);
  assert.match(costs["waiting for people"]!, /^1 requests/);
  assert.match(costs["on its way"]!, /^2 requests/);
  assert.match(costs["waiting for 24 blocks"]!, /^1 requests/);
});
