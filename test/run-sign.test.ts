// What the running program refuses to hand to anybody for signing, and what it gives to the others until they have it.

import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { after, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import type { Hex } from "../src/engine/sheet.ts";
import type { Made } from "../src/program/group.ts";
import { readNotes } from "../src/program/notes.ts";
import { DISK, openStore } from "../src/store/index.ts";
import { groupOf } from "./chain.ts";
import { Chain } from "./chain/node.ts";
import { closeAll } from "./chain/servers.ts";
import { coin, money, pay, two, type Coin } from "./chain/story.ts";
import { AT } from "./group/items.ts";
import { ask, good, itemBy, openFor, peopleOf, placeFor, requestIn, signByFile, signedFile, told, type Person } from "./run/people.ts";
import { flushing } from "./store/disk.ts";

after(closeAll);

const settings = groupOf();

test("a payment is made only while its money is untouched, and only the one that was offered", async (t) => {
  const start = money([1000, 500], settings.lock);
  const chain = new Chain().land(start).mine(30);
  const other = chain.copy();
  const { nodes } = await two(chain, other);
  const { people, all } = await peopleOf(t, chain, nodes, settings);
  const [ada, ben] = people as [Person, Person, Person];
  const [one, later] = await all();
  await one!.look();
  const id = await ask(one!.program);
  await signByFile(ada, id);
  await later!.look();
  const { program } = later!;
  const { offer } = requestIn(program, id);
  assert.ok(offer?.do === "sign");
  const why = async (wish = offer): Promise<string> => {
    const made = await program.make(wish);
    return made.outcome === "made" ? "made" : made.reason;
  };
  assert.equal(await why(), "made");
  const wrong: Hex = `0x${"ab".repeat(32)}`;
  assert.equal(await why({ ...offer, payment: wrong }), "payment.other");

  // Somebody pays by hand with the same money, in a wallet that knows nothing of this group's requests.
  const rival = pay([coin(start, 0)], 100, 5000n);
  chain.send(rival);
  assert.equal(await why(), "money.on-its-way");
  chain.pool.clear();
  assert.equal(await why(), "made");
  chain.land(rival);
  assert.equal(await why(), "nodes.apart", "only one node has it in a block");
  other.land(rival);
  assert.equal(await why(), "money.spent");
  assert.equal(ben.running, later);
});

test("a file goes to Neuron only for what's still offered, and only with the payment that was shown", async (t) => {
  const chain = new Chain().land(money([1000, 500], settings.lock)).mine(30);
  const { one: node, nodes } = await two(chain);
  const { people, start, group } = await peopleOf(t, chain, nodes, settings);
  const [ada, ben] = people as [Person, Person];
  const one = await start(ada);
  await one.look();
  const [id, second] = [await ask(one.program), await ask(one.program, { amount: 90_00000000n }, "Seeds")];
  const makeFor = async (request: string): Promise<Made> => {
    const { offer } = requestIn(one.program, request);
    assert.ok(offer?.do === "build");
    return good(await one.program.make(offer)) as Made;
  };
  const [made, others] = [await makeFor(id), await makeFor(second)];
  assert.notEqual(made.payment, others.payment);
  const why = async (what: Made): Promise<string> => {
    const placed = await one.program.place(id, what);
    return placed.outcome === "placed" ? "placed" : placed.reason;
  };
  assert.equal(await why({ ...made, file: others.file }), "payment.failed");
  assert.equal(await why(others), "payment.other", "it's what another request is paid with");
  await one.take([itemBy(ben, { type: "refused", group, content: { request: id } })]);
  assert.equal(await why(made), "placed", "a no of somebody else doesn't end it");
  good(await one.program.add(one.program.write("refused", { request: id }) as any));
  assert.equal(await why(made), "request.ended", "it was taken back");
  const count = one.texts().length;
  const loaded = await one.program.load(id, signedFile(made, ada.signer));
  assert.ok(loaded.outcome === "can't" && loaded.reason === "request.ended", "and a file that was signed before isn't taken either");
  assert.equal(one.texts().length, count);

  // The file goes at the next look. After a new start nobody is told that it's still there, whoever answers.
  assert.equal(one.program.facts().atNeuron.length, 1);
  await one.look();
  assert.deepEqual([one.program.facts().atNeuron, readdirSync(ada.signHere)], [[], []]);
  await one.close();
  node.how = (socket) => socket.destroy();
  const again = await start(ada);
  await again.look();
  assert.deepEqual(again.program.facts().atNeuron, []);
});

test("a file at Neuron goes when somebody else has signed another payment for the same request", async (t) => {
  const start = money([100, 500, 600], settings.lock);
  const chain = new Chain().land(start).mine(30);
  const { nodes } = await two(chain);
  const { people, start: begin } = await peopleOf(t, chain, nodes, settings);
  const [ada, ben] = people as [Person, Person];
  const one = await begin(ada);
  // Ben's nodes don't list one of the cells at this moment.
  const hidden = coin(start, 1).out_point;
  const without = <T extends { readonly ok: boolean }>(said: T): T => {
    const { cells } = said as unknown as { readonly cells?: readonly Coin[] };
    return { ...said, ...(cells === undefined ? {} : { cells: cells.filter(({ out_point }) => out_point.index !== hidden.index) }) };
  };
  const other = await begin(ben, (outside) => ({
    ...outside,
    nodes: {
      ...outside.nodes,
      historyAt: async (lock) => {
        const [a, b] = await outside.nodes.historyAt(lock);
        return [without(a), without(b)];
      },
    },
  }));
  await one.look();
  const id = await ask(one.program, { amount: 300_00000000n });
  const own = await placeFor(ada, id);
  assert.equal(one.program.facts().atNeuron.length, 1);
  await other.look();
  const rival = await signByFile(ben, id);
  assert.notEqual(rival.payment, own.payment);
  await one.look();
  const { offer } = requestIn(one.program, id);
  assert.ok(offer?.do === "sign" && offer.payment === rival.payment, "Ada is asked to sign the same as Ben");
  assert.deepEqual(one.program.facts().atNeuron, []);
  assert.deepEqual(readdirSync(ada.signHere), []);
});

test("somebody hands in a file that another member's Neuron has saved: nothing in it counts as theirs", async (t) => {
  const three = groupOf("multisig-v2", 0, 3);
  const chain = new Chain().land(money([1000], three.lock)).mine(30);
  const { nodes } = await two(chain);
  const { people, start } = await peopleOf(t, chain, nodes, three);
  const [ada, ben, cleo] = people as [Person, Person, Person];
  const [one, other, third] = [await start(ada), await start(ben), await start(cleo)];
  await one.look();
  const id = await ask(one.program);
  await signByFile(ada, id);
  await other.look();
  await placeFor(ben, id);
  const { button, signAndExport } = openFor(ben, id, three, chain);
  assert.equal(button, "Sign & Export");
  const file = signAndExport();
  await third.look();
  await placeFor(cleo, id);
  const count = third.texts().length;
  const loaded = await third.program.load(id, file);
  assert.ok(loaded.outcome === "can't" && loaded.reason === "file.other-member", told(loaded));
  assert.equal(third.texts().length, count);

  // Ben's own program takes it, though Ada's signature is in there as well.
  good(await other.program.load(id, file));
  await one.look();
  assert.deepEqual(requestIn(one.program, id).signing?.signed.map(({ seat }) => seat), [0, 1]);
});

test("a file at Neuron goes when the signature comes another way, or when it isn't needed any more", async (t) => {
  const chain = new Chain().land(money([1000, 500], settings.lock)).mine(30);
  const { other: node, nodes } = await two(chain);
  const { people, start, group } = await peopleOf(t, chain, nodes, settings);
  const [ada, ben, cleo] = people as [Person, Person, Person];
  let skipped = 0;
  const one = await start(ada, (outside) => ({ ...outside, clocks: { ...outside.clocks, passed: () => performance.now() + skipped } }));
  const others = [await start(ben), await start(cleo)];
  const waits = (): number => {
    const { atNeuron } = one.program.facts();
    assert.equal(readdirSync(ada.signHere).length, atNeuron.length, "the folder shows the same");
    return atNeuron.length;
  };
  await one.look();
  const id = await ask(one.program);
  const made = await placeFor(ada, id);
  assert.equal(waits(), 1);

  // Ada's own signature, from another computer of theirs.
  const signature = Object.values<any>(JSON.parse(new TextDecoder().decode(signedFile(made, ada.signer))).signatures)[0][ada.signer];
  const cells = JSON.parse(new TextDecoder().decode(made.file)).transaction.inputs.map((input: any) => input.previous_output);
  await one.take([itemBy(ada, { type: "signature", group, content: { request: id, cells, payment: made.payment, signer: ada.signer, signature } })]);
  await one.look();
  assert.equal(waits(), 0, "it's signed");
  assert.deepEqual(requestIn(one.program, id).signing?.signed.map(({ seat }) => seat), [0]);

  // For this one, the two others are quicker.
  const second = await ask(one.program, { amount: 90_00000000n }, "Seeds");
  await placeFor(ada, second);
  assert.equal(waits(), 1);
  for (const [i, person] of [ben, cleo].entries()) {
    await others[i]!.look();
    await signByFile(person, second);
  }
  await one.look();
  chain.mine(3);
  node.how = (socket) => socket.destroy();
  await one.look();
  assert.equal(waits(), 1, "one node alone doesn't take it away");
  node.how = null;
  await one.look();
  assert.equal(waits(), 0, "it has been paid");
  good(await one.program.add(one.program.write("refused", { request: id }) as any));
  chain.mine(27);
  await one.look();
  skipped += 10 * 60_000;
  assert.equal(one.pace(), "seldom", "nothing is waited for any more");
  await one.close();
  ada.running = null;
  const store = await openStore(ada.data, group, (text) => JSON.parse(text).id);
  assert.ok(store.outcome === "opened");
  assert.deepEqual(readNotes(store.notes).given, [], "also not after the next start");
  await store.close();
});

test("a signature that nobody's key has made changes nothing, whoever's name is on it", async (t) => {
  const chain = new Chain().land(money([1000], settings.lock)).mine(30);
  const { nodes } = await two(chain);
  const { people, start, group } = await peopleOf(t, chain, nodes, settings);
  const [ada, ben, cleo] = people as [Person, Person, Person];
  const one = await start(ada);
  await one.look();
  const id = await ask(one.program);
  const made = await placeFor(ada, id);
  const cells = JSON.parse(new TextDecoder().decode(made.file)).transaction.inputs.map((input: any) => input.previous_output);
  const signature: Hex = `0x${"7".repeat(128)}00`;
  const wrong = ({ signer }: Person, time: number): string =>
    itemBy(ben, { type: "signature", group, content: { request: id, cells, payment: made.payment, signer, signature } }, time);
  await one.take([wrong(ada, AT), wrong(cleo, AT)]);
  await one.look();
  const { atNeuron } = one.program.facts();
  assert.deepEqual([atNeuron.length, readdirSync(ada.signHere).length], [1, 1], "Ada hasn't signed, so the file stays");
  assert.deepEqual(requestIn(one.program, id).signing?.signed ?? [], []);
  await signByFile(ada, id);
  assert.deepEqual(requestIn(one.program, id).signing?.signed.map(({ seat }) => seat), [0]);

  // One more comes after Ada's own. It doesn't push that one out of Ben's file.
  const other = await start(ben);
  await other.take([...one.texts(), wrong(ada, AT + 1000)]);
  await other.look();
  const { neuron } = await placeFor(ben, id);
  assert.ok(neuron.outcome !== "can't" && neuron.last, "with Ada's in it, Ben is the last one");
  assert.equal(openFor(ben, id, settings, chain).button, "Sign & Broadcast");
});

test("with the last signature the payment goes out at once, not at the next look", async (t) => {
  const chain = new Chain().land(money([1000], settings.lock)).mine(30);
  const { nodes } = await two(chain);
  const { people, start } = await peopleOf(t, chain, nodes, settings);
  const [ada, ben] = people as [Person, Person];
  const [one, other] = [await start(ada), await start(ben)];
  await one.look();
  const id = await ask(one.program);
  await signByFile(ada, id);
  await other.look();
  const isSent = async (): Promise<boolean> => {
    for (let i = 0; i < 2400 && chain.pool.size === 0; i += 1) await sleep(25);
    return chain.pool.size === 1;
  };
  assert.equal(chain.pool.size, 0);
  await signByFile(ben, id);
  assert.ok(await isSent(), "from Ben's computer, who signed it last");
  chain.pool.clear();
  await one.take(other.texts());
  assert.ok(await isSent(), "and from Ada's, when Ben's signature comes in");
});

test("what Neuron has sent is shown as on its way after the same look, however long the rest of it takes", async (t) => {
  const pair = groupOf("multisig-v2", 0, 2, [11, 12]);
  const chain = new Chain().land(money([1000], pair.lock)).mine(30);
  const { nodes } = await two(chain);
  const { people, start } = await peopleOf(t, chain, nodes, pair);
  const [ada, ben] = people as [Person, Person];
  const other = await start(ben);
  await other.look();
  const ids = [await ask(other.program), await ask(other.program, { amount: 90_00000000n }, "Seeds")] as const;
  for (const id of ids) await signByFile(ben, id);
  let slow: Hex | null = null;
  const one = await start(ada, (outside) => ({
    ...outside,
    nodes: {
      ...outside.nodes,
      signedCopies: async (payment) => {
        if (payment === slow) await sleep(300);
        return outside.nodes.signedCopies(payment);
      },
    },
  }));
  await one.look();
  const [first, second] = [await placeFor(ada, ids[0]), await placeFor(ada, ids[1])];
  slow = second.payment;
  assert.ok("result" in chain.send(openFor(ada, ids[0], pair, chain).confirm()));
  await one.look();
  assert.deepEqual([...one.program.facts().sent.keys()], [first.payment]);
});

test("what this program wrote is given to the others at every look, until one of them shows it", async (t) => {
  const chain = new Chain().land(money([1000], settings.lock)).mine(30);
  const { nodes } = await two(chain);
  const { people, start } = await peopleOf(t, chain, nodes, settings);
  const [ada] = people as [Person];
  let given: string[] = [];
  let shown: string[] | null = [];
  const others = { give: async (text: string) => void given.push(text), ask: async () => (shown === null ? null : { texts: shown, isAll: true }) };
  const begin = () => start(ada, (outside) => ({ ...outside, others }));
  let one = await begin();
  await one.look();
  const id = await ask(one.program);
  const text = one.texts().find((each) => each.includes(`"id":"${id}"`)) as string;
  assert.deepEqual(given.filter((each) => each === text).length, 1, "at once");
  const count = async (): Promise<number> => {
    given = [];
    await one.look();
    return given.filter((each) => each === text).length;
  };
  assert.equal(await count(), 1);
  assert.ok(one.program.facts().onlyHere.has(id));
  shown = null;
  assert.equal(await count(), 0, "nobody is there");
  assert.deepEqual(one.program.facts().troubles.map(({ reason }) => reason), ["relays.silent"]);
  shown = [text];
  assert.equal(await count(), 0, "somebody has it");
  assert.ok(!one.program.facts().onlyHere.has(id));
  assert.deepEqual(one.program.facts().troubles, []);
  shown = [];
  assert.equal(await count(), 0, "and that stays so");
  await one.close();
  one = await begin();
  assert.equal(await count(), 0, "also after a new start");
  assert.ok(!one.program.facts().onlyHere.has(id));
});

test("signing is pressed in two windows at the same moment: one file, and it goes once it's signed", async (t) => {
  const chain = new Chain().land(money([1000], settings.lock)).mine(30);
  const { nodes } = await two(chain);
  // The notes are on this disk at once, so both presses come to the file at the same moment.
  const quick = flushing(DISK, async () => {});
  const { people, start } = await peopleOf(t, chain, nodes, settings, () => quick);
  const [ada] = people as [Person];
  const { look, program } = await start(ada);
  await look();
  const id = await ask(program);
  const { offer } = requestIn(program, id);
  assert.ok(offer?.do === "build");
  const { neuron, ...rest } = good(await program.make(offer)) as Made;
  assert.ok(neuron.outcome !== "can't");
  // Writing it takes a while, so the second press comes when there's half a file.
  const made: Made = { ...rest, neuron: { ...neuron, file: Buffer.concat([neuron.file, Buffer.alloc(5_000_000, " ")]) } };
  const placed = await Promise.all([program.place(id, made), program.place(id, made)]);
  assert.deepEqual(placed.map(({ outcome }) => outcome), ["placed", "placed"]);
  assert.deepEqual([program.facts().atNeuron.length, readdirSync(ada.signHere).length], [1, 1]);
  good(await program.load(id, signedFile(made, ada.signer)));
  assert.deepEqual([program.facts().atNeuron.length, readdirSync(ada.signHere).length], [0, 0]);
});

test("a file is put there once more after somebody else has signed: only the new one stays, and it goes as well", async (t) => {
  const chain = new Chain().land(money([1000], settings.lock)).mine(30);
  const { nodes } = await two(chain);
  const { people, start } = await peopleOf(t, chain, nodes, settings);
  const [ada, ben] = people as [Person, Person];
  const [one, other] = [await start(ada), await start(ben)];
  await one.look();
  const id = await ask(one.program);
  await placeFor(ada, id);
  await other.look();
  await signByFile(ben, id);
  await one.look();
  const { neuron } = await placeFor(ada, id);
  assert.ok(neuron.outcome !== "can't" && neuron.last, "Ben's signature is in the new one");
  const files = readdirSync(ada.signHere);
  assert.deepEqual(files, one.program.facts().atNeuron.map(({ file }) => file));
  assert.equal(openFor(ada, id, settings, chain).button, "Sign & Broadcast");
  await signByFile(ada, id);
  assert.deepEqual(readdirSync(ada.signHere), []);
});
