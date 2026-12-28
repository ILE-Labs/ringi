// The program that runs a group, for several members at once, each with a folder of their own, on mock nodes.

import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";

import { transactionHash } from "../src/engine/hash.ts";
import { groupOf } from "./chain.ts";
import { Chain } from "./chain/node.ts";
import { closeAll } from "./chain/servers.ts";
import { coin, money, pay, two } from "./chain/story.ts";
import { ask, good, openFor, peopleOf, placeFor, requestIn, seen, signByFile, told, type Person } from "./run/people.ts";

after(closeAll);

const settings = groupOf();

test("a request, two signatures, and it has landed: nobody presses 'send', and all three see the same", async (t) => {
  const chain = new Chain().land(money([1000], settings.lock)).mine(30);
  const { nodes } = await two(chain);
  const { people, all, group } = await peopleOf(t, chain, nodes, settings);
  const [ada, ben, cleo] = await all();
  assert(ada && ben && cleo);
  const everybody = [ada, ben, cleo];
  const look = async (): Promise<void> => {
    for (const each of everybody) await each.look();
  };
  // What's on the disk is there before the first look, and nothing is said of the chain.
  const { answer: atStart } = ada.program.facts();
  assert.ok(atStart?.outcome === "worked out" && atStart.group.name === "Orchard" && atStart.balance === null && atStart.nodes.answered === 0);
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
  assert.deepEqual(ada.program.facts().troubles, []);
});

const answerOf = ({ running }: Person) => {
  const answer = running?.program.facts().answer;
  assert(answer?.outcome === "worked out");
  return answer;
};

test("one of two signs two requests in Neuron, which sends them itself: no alarm at the other member, and the list says who signed", async (t) => {
  const pair = groupOf("multisig-v2", 0, 1, [11, 12]);
  const chain = new Chain().land(money([1000], pair.lock)).mine(30);
  const { nodes } = await two(chain);
  const { people, all } = await peopleOf(t, chain, nodes, pair);
  const [ada, ben] = people as [Person, Person];
  const [one, other] = await all();
  assert(one && other);
  const look = async (): Promise<void> => {
    await one.look();
    await other.look();
    assert.deepEqual([answerOf(ada).unexplained, answerOf(ben).unexplained], [[], []], "nothing needs an explanation");
  };
  await look();
  const ids = [await ask(other.program), await ask(one.program, { amount: 150_00000000n }, "Paint")];
  await look();
  await look();
  for (const id of ids) {
    const made = await placeFor(ada, id);
    assert.ok(made.neuron.outcome === "written" && made.neuron.last);
    assert.deepEqual(one.program.facts().atNeuron.map(({ request, isLast }) => [request, isLast]), [[id, true]]);
    const opened = openFor(ada, id, pair, chain);
    assert.equal(opened.button, "Sign & Broadcast");
    assert.ok("result" in chain.send(opened.confirm()), "a node takes what Neuron sends");
    await look();
    assert.deepEqual(one.program.facts().atNeuron, [], "the signature is in");
    assert.deepEqual(readdirSync(ada.signHere), [], "and the file is gone");
    assert.deepEqual([...one.program.facts().sent.keys()], [made.payment]);
    chain.mine(3);
    await look();
    chain.mine(24);
    await look();
    for (const person of [ada, ben]) {
      const { state, paid } = answerOf(person).requests.find((each) => each.id === id)!;
      assert.equal(state, "landed");
      assert.deepEqual(paid?.signed.map(({ seat }) => seat), [0], "the list says who signed");
    }
  }
});

test("Ringi was closed right after Neuron had sent the payment: at the next start it finds the signature on the chain", async (t) => {
  const pair = groupOf("multisig-v2", 0, 1, [11, 12]);
  const chain = new Chain().land(money([1000], pair.lock)).mine(30);
  const { nodes } = await two(chain);
  const { people, all, start } = await peopleOf(t, chain, nodes, pair);
  const [ada, ben] = people as [Person, Person];
  const [one, other] = await all();
  assert(one && other);
  await one.look();
  const id = await ask(one.program);
  const next = await ask(one.program, { amount: 150_00000000n }, "Paint");
  await other.look();
  await placeFor(ada, id);
  const sent = openFor(ada, id, pair, chain).confirm();
  await one.close();
  ada.running = null;
  chain.send(sent);
  chain.mine(27);
  await other.look();
  assert.equal(answerOf(ben).unexplained.length, 1, "nobody has told the other one yet");
  const again = await start(ada);
  await again.look();
  await other.look();
  assert.deepEqual(answerOf(ben).unexplained, [], "the signature explains it");
  assert.equal(requestIn(other.program, id).state, "landed");
  assert.equal(requestIn(other.program, next).offer?.do, "build", "and the next request goes on");
  assert.deepEqual(again.program.facts().atNeuron, []);
});

test("a request is taken back while its file waits in 'Sign here': the file goes, and a signature made all the same is found", async (t) => {
  const pair = groupOf("multisig-v2", 0, 1, [11, 12]);
  const chain = new Chain().land(money([1000], pair.lock)).mine(30);
  const { nodes } = await two(chain);
  const { people, all, start } = await peopleOf(t, chain, nodes, pair);
  const [ada, ben] = people as [Person, Person];
  const [one, other] = await all();
  assert(one && other);
  await other.look();
  const id = await ask(other.program);
  await one.look();
  await placeFor(ada, id);
  const opened = openFor(ada, id, pair, chain);
  const no = other.program.write("refused", { request: id });
  assert(no.outcome === "written");
  await other.program.add(no);
  await one.look();
  assert.equal(requestIn(one.program, id).state, "taken back");
  assert.deepEqual([one.program.facts().atNeuron, readdirSync(ada.signHere)], [[], []], "nobody is asked to sign it any more");
  assert.equal((await one.program.load(id, new Uint8Array())).outcome, "can't");

  // Neuron had it open already. Ringi starts once more before the member presses the button.
  await one.close();
  const again = await start(ada);
  await again.look();
  chain.send(opened.confirm());
  chain.mine(3);
  await again.look();
  await other.look();
  const { paid } = requestIn(other.program, id);
  assert.deepEqual(paid?.signed.map(({ seat }) => seat), [0], "everybody sees who signed it after all");
  assert.deepEqual(answerOf(ben).unexplained, []);
});

test("while a node is silent, what has landed stays landed, and nothing is asked, signed or sent anew", async (t) => {
  const chain = new Chain().land(money([1000], settings.lock)).mine(30);
  const { one, other, nodes } = await two(chain);
  const { people, start } = await peopleOf(t, chain, nodes, settings);
  const [ada, ben] = people as [Person, Person];
  let skipped = 0;
  const running = [await start(ada), await start(ben, (outside) => ({ ...outside, clocks: { ...outside.clocks, passed: () => performance.now() + skipped } }))];
  const look = async (): Promise<void> => {
    for (const each of running) await each.look();
  };
  await look();
  const id = await ask(running[0]!.program);
  await look();
  await signByFile(ada, id);
  await look();
  const { payment } = await signByFile(ben, id);
  await look();
  const sent = () => [...running[1]!.program.facts().sent];
  const first = sent();
  assert.deepEqual(first.map(([hash]) => hash), [payment]);
  one.how = other.how = (socket) => socket.destroy();
  await look();
  assert.deepEqual(running[1]!.program.facts().troubles.map(({ reason }) => reason), ["nodes.silent"]);
  assert.deepEqual(sent(), first, "nobody knows more than before");
  one.how = other.how = null;
  chain.pool.clear();
  await look();
  assert.deepEqual(sent(), [], "both have dropped it");
  skipped += 61_000;
  await look();
  assert.deepEqual(sent().map(([hash]) => hash), [payment], "it was sent again, and that's told at once");
  chain.mine(27);
  await look();
  assert.deepEqual(sent(), [], "it isn't on its way any more");
  assert.equal(requestIn(running[0]!.program, id).state, "landed");
  const before = answerOf(ada).requests;
  one.how = (socket) => socket.destroy();
  await look();
  assert.deepEqual(answerOf(ada).requests, before, "the page shows the same");
  const { troubles, looked } = running[0]!.program.facts();
  chain.mine();
  await look();
  assert.equal(running[0]!.program.facts().looked, looked, "and since when it's the same");
  assert.deepEqual(troubles.map(({ about, reason }) => [about, reason]), [["nodes", "nodes.one"]]);
  assert.equal(chain.pool.size, 0);
  one.how = null;
  await look();
  assert.ok(running[0]!.program.facts().looked! > looked!);
  assert.deepEqual(answerOf(ada).requests.map(({ id: each, state }) => [each, state]), [[id, "landed"]]);
  assert.deepEqual(running[0]!.program.facts().troubles, []);
});

test("a request's money goes with its block: 24 blocks later it's over, also with a new start in between", async (t) => {
  const chain = new Chain().mine(30).land(money([200], settings.lock)).mine(2);
  const { nodes } = await two(chain);
  const { people, start } = await peopleOf(t, chain, nodes, settings);
  const ada = people[0] as Person;
  const one = await start(ada);
  await one.look();
  const id = await ask(one.program);
  chain.undo(chain.height - 3, [[], [], [], []]);
  await one.look();
  const { offer } = requestIn(one.program, id);
  assert.ok(offer?.do === "wait" && offer.reason === "wait.gone", told(offer));
  assert.equal(offer.block, BigInt(chain.height + 24));
  chain.mine(12);
  await one.look();
  await one.close();
  const again = await start(ada);
  chain.mine(11);
  await again.look();
  assert.equal(requestIn(again.program, id).state, "open");
  chain.mine();
  await again.look();
  assert.equal(requestIn(again.program, id).state, "over");
});

test("a payment by hand is asked about until this member has explained it, and never again, also after a new start", async (t) => {
  const first = money([1000], settings.lock);
  const chain = new Chain().land(first).mine(30);
  const { nodes } = await two(chain);
  const { people, start } = await peopleOf(t, chain, nodes, settings);
  const [ada, ben] = people as [Person, Person];
  const [one, other] = [await start(ada), await start(ben)];
  const askedOf = (person: Person): readonly string[] => answerOf(person).unexplained.map(({ payment }) => payment);
  await one.look();
  const id = await ask(one.program);
  const byHand = pay([coin(first, 0)], 100);
  chain.land(byHand).mine(24);
  await one.look();
  await other.look();
  const payment = transactionHash(byHand);
  assert.deepEqual([askedOf(ada), askedOf(ben)], [[payment], [payment]]);
  assert.equal(requestIn(one.program, id).offer?.do, "explain");
  good(await one.program.byHand(payment));
  assert.deepEqual(askedOf(ada), [], "at once, without a new look");
  await other.look();
  assert.deepEqual(askedOf(ben), [payment], "only Ada has said so");
  await one.close();
  const again = await start(ada);
  await again.look();
  assert.deepEqual(askedOf(ada), []);
  assert.equal(requestIn(again.program, id).offer?.do, "build", "and the request goes on with the money that's left");
});

test("a clock that's an hour slow or fast is told, by both nodes' newest blocks and not by one", async (t) => {
  const chain = new Chain().land(money([1000], settings.lock)).mine(30);
  const { one, nodes } = await two(chain);
  const { people, start } = await peopleOf(t, chain, nodes, settings);
  let [off, passed] = [0, 0];
  const right = () => Number(chain.blocks.at(-1)!.header.timestamp) + 4000;
  const running = await start(people[0]!, (outside) => ({ ...outside, clocks: { now: () => right() + off, passed: () => passed } }));
  const troubles = async (): Promise<string[]> => {
    await running.look();
    return running.program.facts().troubles.filter(({ about }) => about === "clock").map(({ reason }) => reason);
  };
  assert.deepEqual(await troubles(), []);
  off = -3_600_000;
  assert.deepEqual(await troubles(), ["clock.slow"], "it has jumped, so it's looked at once");
  off = 3_600_000;
  one.how = (socket) => socket.destroy();
  assert.deepEqual(await troubles(), ["clock.slow"], "one node's word isn't enough for anything new");
  one.how = null;
  assert.deepEqual(await troubles(), ["clock.fast"]);
  off = 0;
  passed += 11 * 60_000;
  assert.deepEqual(await troubles(), []);
});

test("the clock jumps by a day, there and back, while a payment is on its way: it's told, and nothing goes wrong", async (t) => {
  const DAY = 86_400_000;
  const chain = new Chain().land(money([1000], settings.lock)).mine(30);
  const { one, nodes } = await two(chain);
  let sends = 0;
  one.lie = (call, answer) => {
    if (call.method === "send_transaction") sends += 1;
    return answer;
  };
  const { people, start } = await peopleOf(t, chain, nodes, settings);
  const [ada, ben] = people as [Person, Person];
  let [off, passed] = [0, 0];
  const right = () => Number(chain.blocks.at(-1)!.header.timestamp) + 4000;
  const [first, second] = [await start(ada, (outside) => ({ ...outside, clocks: { now: () => right() + off, passed: () => passed } })), await start(ben)];
  for (const jump of [DAY, -DAY]) {
    await second.look();
    const id = await ask(second.program, { amount: jump > 0 ? 100_00000000n : 90_00000000n });
    await first.look();
    await signByFile(ada, id);
    off = jump;
    await first.look();
    assert.deepEqual(first.program.facts().troubles.map(({ reason }) => reason), [jump > 0 ? "clock.fast" : "clock.slow"]);
    // What Ada writes now has a wrong time, and it counts all the same.
    good(await first.program.add(first.program.write("refused", { request: id, why: "Wait" }) as any));
    await second.look();
    assert.equal(requestIn(second.program, id).refusals.length, 1);
    await signByFile(ben, id);
    // The payment is dropped once. It's sent again a minute later, by the clock that never jumps.
    await first.look();
    chain.pool.clear();
    sends = 0;
    await first.look();
    assert.equal(sends, 0, "not twice within a minute, whatever the other clock says");
    off = 0;
    passed += 61_000;
    await first.look();
    assert.equal(sends, 1);
    passed += 61_000;
    await first.look();
    assert.equal(sends, 1, "a node has it: there's nothing to send again");
    chain.mine(27);
    passed += 11 * 60_000;
    await first.look();
    await second.look();
    assert.deepEqual(first.program.facts().troubles, []);
    assert.equal(requestIn(first.program, id).state, "landed");
    assert.equal(seen(first.program), seen(second.program));
  }
});
