// What comes in from others: damaged, for another group, from a stranger, twice, in any order, and very much at once.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";

import { LIMITS, type Item } from "../src/group/index.ts";
import { ENGINE } from "../src/group/signatures.ts";
import { publicKeyOf } from "../src/nostr/event.ts";
import { Memory } from "../src/program/memory.ts";
import { nodesWith, type Others, type Outside } from "../src/program/outside.ts";
import { runGroup } from "../src/program/run.ts";
import { openStore } from "../src/store/index.ts";
import { groupOf } from "./chain.ts";
import { Chain } from "./chain/node.ts";
import { ROOMY, closeAll } from "./chain/servers.ts";
import { money, two } from "./chain/story.ts";
import { AT } from "./group/items.ts";
import { Random } from "./random.ts";
import { ask, clocksWith, itemBy, madeUp, peopleOf, requestIn, seen, signByFile, told, type Person } from "./run/people.ts";

after(closeAll);

const settings = groupOf();
const quiet = (node: string) => ({ ok: false, node, trouble: "unreachable" }) as const;
/** Nobody else is there. */
const ALONE: Others = { give: async () => {}, ask: async () => null };

test("damaged items, those of another group and a stranger's change nothing, and whoever was taken out says nothing new", async (t) => {
  const chain = new Chain().land(money([1000, 500], settings.lock)).mine(30);
  const { nodes } = await two(chain);
  const { people, start, group } = await peopleOf(t, chain, nodes, settings);
  const [ada, ben, cleo] = people as [Person, Person, Person];
  const [one, other] = [await start(ada), await start(ben)];
  await one.look();
  const id = await ask(one.program);
  await signByFile(ada, id);
  await other.look();
  const before = seen(other.program);
  const count = other.texts().length;
  const good = one.texts().find((text) => text.includes("Hall for the meeting"))!;
  const signature = one.texts().find((text) => text.includes('\\"signature\\"'))!;

  const damaged = [
    "",
    "?",
    "{}",
    "null",
    good.slice(0, -1),
    ` ${good}`,
    good.replace("meeting", "party!!"),
    good.replace(/"sig":"../, (start) => `${start.slice(0, -2)}${start.endsWith("00") ? "11" : "00"}`),
    good.replace('"kind":', '"kind":1'),
    signature.replace(/"pubkey":"[0-9a-f]{64}"/, `"pubkey":"${publicKeyOf(cleo.key)}"`),
    JSON.stringify(JSON.parse(good), null, 1),
  ];
  const elsewhere = itemBy(ada, { type: "refused", group: "ab".repeat(32), content: { request: id } });
  await other.take([...damaged, elsewhere]);
  assert.equal(other.texts().length, count, "none of them is kept");
  assert.equal(seen(other.program), before);

  const stranger = { ...cleo, key: new Uint8Array(32).fill(99) };
  await other.take([
    itemBy(stranger, { type: "refused", group, content: { request: id } }),
    // A stranger lets themselves in, and takes Ada out.
    itemBy(stranger, { type: "joined", group, content: { seat: 2, key: publicKeyOf(stranger.key) } }),
    itemBy(stranger, { type: "removed", group, content: { key: publicKeyOf(ada.key), items: [] } }),
  ]);
  assert.equal(seen(other.program), before, "nobody has let them in");

  // Ada set up the group, and takes Cleo's program out. What it says from now on counts for nothing.
  await other.take([itemBy(ada, { type: "removed", group, content: { key: publicKeyOf(cleo.key), items: [] } })]);
  await other.take([itemBy(cleo, { type: "refused", group, content: { request: id, why: "I'm still here" } }, AT + 120_000)]);
  assert.deepEqual(requestIn(other.program, id).refusals, []);
  await other.take([itemBy(ben, { type: "refused", group, content: { request: id, why: "We paid that in May" } }, AT + 120_000)]);
  assert.equal(requestIn(other.program, id).refusals.length, 1, "somebody who's still in is heard");
});

test("the same items in any order, some twice, some alone and some together, come to the same", async (t) => {
  const chain = new Chain().land(money([1000, 500], settings.lock)).mine(30);
  const { nodes } = await two(chain);
  const { people, start, group } = await peopleOf(t, chain, nodes, settings);
  const [ada, , cleo] = people as [Person, Person, Person];
  const one = await start(ada);
  await one.look();
  const id = await ask(one.program);
  await signByFile(ada, id);
  await ask(one.program, { corrects: id, amount: 120_00000000n });
  const second = await ask(one.program, { amount: 80_00000000n }, "Seeds");
  await signByFile(ada, second);
  await one.take([
    itemBy(cleo, { type: "refused", group, content: { request: second, why: "Too many" } }),
    ...madeUp(cleo, group, second, 20, [requestIn(one.program, second).content.first]),
  ]);
  const [all, expected] = [one.texts(), seen(one.program)];
  await one.close();
  ada.running = null;

  const home = await mkdtemp(join(tmpdir(), "ringi-order-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const random = new Random(7);
  for (let round = 0; round < 5; round += 1) {
    // A computer that has just joined has an empty folder.
    const outside = { nodes: nodesWith({ nodes, limits: ROOMY }), others: ALONE, clocks: clocksWith(chain), signHere: home, usual: async () => [] };
    const other = await runGroup({ data: join(home, `${round}`), group, create: true }, outside);
    assert.ok(other.outcome === "running", told(other));
    const mixed = random.shuffled([...all, ...all.slice(0, 9)]);
    while (mixed.length > 0) await other.take(mixed.splice(0, random.int(1, 6)));
    await other.look();
    assert.equal(seen(other.program), expected, `round ${round}`);
    await other.close();
  }
});

test("many at once are read and checked in small steps, and everything else has its turn in between", async (t) => {
  const chain = new Chain().land(money([1000, 500], settings.lock)).mine(30);
  const { nodes } = await two(chain);
  const { people, start, group } = await peopleOf(t, chain, nodes, settings);
  const [ada, ben] = people as [Person, Person];
  let [checked, most] = [0, 0];
  const engine = {
    ...ENGINE,
    signerOf: (...asked: Parameters<typeof ENGINE.signerOf>) => {
      most = Math.max(most, (checked += 1));
      return ENGINE.signerOf(...asked);
    },
  };
  let isDone = false;
  let [lines, longest] = [0, 0];
  const turns = (async () => {
    for (; !isDone; [checked, lines] = [0, 0]) await nextTurn();
  })();
  t.after(() => (isDone = true));
  const one = await start(ada);
  await one.look();
  const id = await ask(one.program);
  await signByFile(ada, id);
  let other = await start(ben, (outside) => ({ ...outside, engine }));
  await other.look();
  await other.take(madeUp(ada, group, id, 120, [requestIn(one.program, id).content.first]));
  assert.ok(most > 1 && most <= 16, `${most} signatures in one go while they came in`);
  assert.equal(requestIn(other.program, id).signing?.signed.length, 1);
  const expected = seen(other.program);
  await other.close();
  most = 0;
  other = await start(ben, (outside) => ({ ...outside, engine }));
  await other.look();
  assert.ok(most > 1 && most <= 16, `${most} signatures in one go at the start`);
  assert.equal(seen(other.program), expected);
  await other.close();
  most = 0;
  let isSilent = true;
  const silent = (outside: Outside): Outside["nodes"] => ({
    ...outside.nodes,
    historyAt: async (...asked) => {
      const answers = await outside.nodes.historyAt(...asked);
      return isSilent ? [quiet(answers[0].node), quiet(answers[1].node)] : answers;
    },
  });
  other = await start(ben, (outside) => ({ ...outside, engine, nodes: silent(outside) }));
  await other.look();
  isSilent = false;
  await other.look();
  assert.ok(most > 1 && most <= 16, `${most} signatures in one go once the nodes answered`);
  assert.equal(seen(other.program), expected);

  // The same goes for the lines of a long file, each of which takes a while too.
  await other.close();
  ben.running = null;
  const count = (text: string): string | null => {
    longest = Math.max(longest, (lines += 1));
    return JSON.parse(text).id;
  };
  const store = await openStore(ben.data, group, count);
  assert.ok(store.outcome === "opened" && store.items.size > 120, told(store.outcome));
  assert.ok(longest > 1 && longest <= 30, `${longest} lines in one go, of ${store.items.size}`);
  await store.close();
  isDone = true;
  await turns;
});

test("what there's no room for is neither kept nor counted, and it can come again", async (t) => {
  const chain = new Chain().land(money([1000], settings.lock)).mine(30);
  const { nodes } = await two(chain);
  const { people, start, group } = await peopleOf(t, chain, nodes, settings);
  const [ada, ben, cleo] = people as [Person, Person, Person];
  const one = await start(ada);
  await one.look();
  const id = await ask(one.program);
  const noes = [ben, cleo].map((person) => itemBy(person, { type: "refused", group, content: { request: id } }));
  const count = one.texts().length;
  const full = t.mock.method(Memory.prototype, "room", (fresh: readonly unknown[]) => fresh.slice(0, 1));
  await one.take(noes);
  assert.deepEqual([one.texts().length, requestIn(one.program, id).refusals.length], [count + 1, 1]);
  full.mock.restore();
  await one.take(noes);
  assert.deepEqual([one.texts().length, requestIn(one.program, id).refusals.length], [count + 2, 2]);
});

test("items that came in while the rules failed are on the disk, and count at the next look", async (t) => {
  const chain = new Chain().land(money([1000], settings.lock)).mine(30);
  const { nodes } = await two(chain);
  const { people, start, group } = await peopleOf(t, chain, nodes, settings);
  const [ada, ben] = people as [Person, Person];
  const one = await start(ada);
  await one.look();
  const id = await ask(one.program);
  const no = itemBy(ben, { type: "refused", group, content: { request: id, why: "We paid that in May" } });
  const failing = t.mock.method(Memory.prototype, "prepare", async () => assert.fail("a fault"));
  await assert.rejects(one.take([no]), /a fault/);
  failing.mock.restore();
  assert.ok(one.texts().includes(no));
  assert.deepEqual(requestIn(one.program, id).refusals, []);
  await one.take([no]);
  assert.equal(requestIn(one.program, id).refusals.length, 1);
});

test("one program can write 2,000 items, and all strangers together as many: more isn't kept", () => {
  const [group, creator, ben] = ["01", "02", "03"].map((each) => each.repeat(32)) as [string, string, string];
  let made = 0;
  const item = (key: string, type: string, content: object = {}): { item: Item } => {
    const id = made === 0 ? group : (made + 10).toString(16).padStart(64, "0");
    made += 1;
    return { item: { id, key, time: AT, group, type, content } as unknown as Item };
  };
  const many = (count: number, key: (i: number) => string) => Array.from({ length: count }, (_, i) => item(key(i), "refused"));
  const memory = new Memory(group, ben);
  const start = [item(creator, "group"), item(creator, "joined", { seat: 1, key: ben }), ...many(LIMITS.itemsOfKey - 10, () => ben)];
  assert.equal(memory.room(start).length, start.length);
  for (const { item: each } of start) memory.items.set(each.id, each);
  const [own, others, some] = [many(30, () => ben), many(LIMITS.itemsOfKey + 50, (i) => `${i + 5000}`.padStart(64, "0")), many(5, () => creator)];
  const forged = item("44".repeat(32), "joined", { seat: 2, key: "44".repeat(32) });
  const kept = memory.room([...own, forged, ...others, ...some]);
  const of = (all: readonly { item: Item }[]): number => all.filter((each) => kept.includes(each)).length;
  assert.deepEqual([of(own), of(others) + of([forged]), of(some)], [10, LIMITS.itemsOfKey, 5]);
});
