// All groups on one computer: each has its own program and its own answers, whatever happens to the others.

import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, test, type TestContext } from "node:test";

import { readItem, writeItem } from "../src/group/index.ts";
import { publicKeyOf } from "../src/nostr/event.ts";
import type { Calls, View } from "../src/program/calls.ts";
import { deskOf } from "../src/program/desk.ts";
import { openGroups, type GroupsOptions } from "../src/program/groups.ts";
import { nodesWith, type Outside } from "../src/program/outside.ts";
import { runGroup } from "../src/program/run.ts";
import { setupOf } from "../src/program/setup.ts";
import { createStore, openStore } from "../src/store/index.ts";
import { plain } from "../src/words/group/text.ts";
import { PAYEE, addressOf, groupOf } from "./chain.ts";
import { Chain } from "./chain/node.ts";
import { ROOMY, closeAll as closeNodes } from "./chain/servers.ts";
import { money, two } from "./chain/story.ts";
import { AT, groupContent } from "./group/items.ts";
import { FILE, ask, closeAll, launch, type Launched } from "./program/browser.ts";
import { Random } from "./random.ts";
import { clocksWith } from "./run/people.ts";
import { quickCheck } from "./screens/stage.ts";

afterEach(closeAll);
after(closeNodes);

const idOf = (text: string): string | null => {
  const read = readItem(text);
  return read.outcome === "refused" ? null : read.item.id;
};

/** A computer on which somebody has set up a group with each of these names, and sits in its first place. */
async function computer(t: TestContext, names: readonly string[]) {
  const home = await mkdtemp(join(tmpdir(), "ringi-groups-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const data = join(home, "data");
  const all = names.map((name, i) => ({ name, settings: groupOf("multisig-v2", 0, 1, [21 + i, 41 + i]) }));
  const chain = new Chain().land(...all.map(({ settings }) => money([500], settings.lock))).mine(30);
  const groups: string[] = [];
  for (const { name, settings } of all) {
    let key: Uint8Array = new Uint8Array();
    const store = await createStore(data, idOf, (its) => {
      key = its;
      const made = writeItem({ type: "group", group: null, content: groupContent(settings, { name }) }, its, AT);
      assert(made.outcome === "written");
      return { id: made.item.id, text: made.text };
    });
    assert(store.outcome === "opened");
    const [group = ""] = store.items.keys();
    const joined = writeItem({ type: "joined", group, content: { seat: 0, key: publicKeyOf(key) } }, key, AT);
    assert(joined.outcome === "written");
    await store.add([{ id: joined.item.id, text: joined.text }]);
    await store.close();
    groups.push(group);
  }
  const { nodes } = await two(chain);
  const clocks = clocksWith(chain);
  const outside: Outside = {
    nodes: nodesWith({ nodes, limits: ROOMY }),
    others: { give: async () => {}, ask: async () => null },
    clocks,
    signHere: join(home, "Sign here"),
    usual: async () => [],
    filePause: 20,
  };
  const options: GroupsOptions = {
    data,
    run: (where) => runGroup(where, outside),
    keep: (running) => running.look(),
    desk: ({ program }) => deskOf(program, { check: quickCheck, zone: "UTC", now: clocks.now, patience: 60_000 }),
  };
  return { data, groups, options };
}

/** Everything that a card says, in one string. */
const cardsIn = (groups: Awaited<ReturnType<typeof openGroups>>): string[] => {
  const cards = groups.cards();
  assert.ok(!("outcome" in cards));
  return cards.map(({ name, me, says }) => [name, me, ...says.map(({ text }) => text)].map(plain).join(" | "));
};
/** Asks until the answer is this one. The programs need a moment, and nobody says how long. */
async function until(what: string, isSo: () => boolean | Promise<boolean>): Promise<void> {
  const end = Date.now() + 240_000;
  while (!(await isSo())) {
    assert.ok(Date.now() < end, what);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

const call = async ({ ringi, headers }: Launched, name: keyof Calls, group: string, question: unknown) => {
  const { status, body } = await ask(ringi.port, { method: "POST", path: `/api/${name}?group=${group}`, headers: headers({ ...FILE, Origin: ringi.origin }), body: JSON.stringify(question) });
  assert.equal(status, 200);
  return JSON.parse(body);
};

test("two pages for two groups, pressed at the same moment: each gets its own group's answers, and each request lands in its own", { timeout: 600_000 }, async (t) => {
  const { data, groups: ids, options } = await computer(t, ["Treasury", "Garden club"]);
  const [treasury, garden] = ids as [string, string];
  const groups = await openGroups(options);
  const its = await launch({ desks: { setup: setupOf(groups), of: groups.of } });
  const nameOf = async (group: string) => {
    const view = (await call(its, "view", group, { open: null })) as View;
    return view.outcome === "view" ? plain(view.group) : "";
  };
  await until("both have looked", async () => (await nameOf(treasury)) === "Treasury" && (await nameOf(garden)) === "Garden club");

  const random = new Random(7);
  const wanted = new Map(ids.map((id): [string, string[]] => [id, []]));
  const asks = async (group: string, purpose: string) => {
    const form = { purpose, recipient: "", link: "", payee: addressOf(PAYEE), amount: `${100 + (wanted.get(group)?.length ?? 0)}`, due: "", note: "" };
    wanted.get(group)?.push(purpose);
    const looked = await call(its, "look", group, { form, corrects: null, isOneMore: false });
    assert.equal(looked.outcome, "look", JSON.stringify(looked));
    // What one group's page has looked at can't be sent on the other one's.
    const elsewhere = await call(its, "ask", group === treasury ? garden : treasury, { draft: looked.draft });
    assert.equal(elsewhere.outcome, "no");
    const sent = await call(its, "ask", group, { draft: looked.draft });
    assert.equal(sent.outcome, "asked", JSON.stringify(sent));
  };
  // Within one group they come one after another, as one person presses. The two groups have nothing to do with each other.
  await Promise.all(ids.map(async (group) => {
    for (let i = 0; i < 3; i += 1) {
      if (random.chance(0.5)) assert.equal(await nameOf(group), group === treasury ? "Treasury" : "Garden club");
      await asks(group, `${group === treasury ? "Treasury" : "Garden club"} ${i}`);
    }
  }));
  await groups.close();
  for (const group of ids) {
    const store = await openStore(data, group, idOf);
    assert(store.outcome === "opened");
    const purposes = Array.from(store.items, ([, text]) => readItem(text)).flatMap((read) => (read.outcome === "item" && read.item.type === "request" ? [read.item.content.purpose] : []));
    await store.close();
    assert.deepEqual(purposes.sort(), wanted.get(group));
  }
});

test("a group that's in use, one that isn't a folder and one that's still being read say so, and the others work meanwhile", { timeout: 600_000 }, async (t) => {
  const { data, groups: ids, options } = await computer(t, ["Treasury", "Garden club", "Orchard", "Choir"]);
  const [used, slow, broken, fine] = ids as [string, string, string, string];
  const other = await openStore(data, used, idOf);
  assert(other.outcome === "opened");
  // Nobody can delete a folder with files in it by hand so easily, but somebody can put a file there.
  await rm(join(data, broken), { recursive: true });
  writeFileSync(join(data, broken), "x");
  let now = 0;
  let goOn = () => {};
  const waits = new Promise<void>((resolve) => (goOn = resolve));
  const logged: string[] = [];
  const groups = await openGroups({
    ...options,
    passed: () => now,
    log: (line) => void logged.push(line),
    run: async (where) => {
      if (where.group === slow) await waits;
      return options.run(where);
    },
  });
  const say = async (group: string) => {
    const answer = await groups.of(group)?.view({ open: null });
    return answer?.outcome === "view" ? plain(answer.group) : answer === undefined ? "not here" : plain(answer.text);
  };
  await until("the last one works", async () => (await say(fine)) === "Choir");
  const card = (group: string) => cardsIn(groups)[[...ids].sort().indexOf(group)];
  assert.equal(card(fine), "Choir | You are Member 1");
  assert.equal(card(used), `A group that Ringi can't open | Its folder begins with ${used.slice(0, 8)}. | Another Ringi on this computer is using this group's folder.`);
  assert.equal(card(broken), `A group that Ringi can't open | Its folder begins with ${broken.slice(0, 8)}. | In place of this group's folder there's a link or a file, so Ringi doesn't use it.`);
  assert.equal(card(slow), "A group | Ringi is still reading it from your disk.");
  assert.equal(await say(used), "Ringi can't open this group. Another Ringi on this computer is using this group's folder.");
  assert.equal(await say(slow), "Ringi is still reading this group from your disk. That takes a moment.");
  assert.equal(await say("c3".repeat(32)), "not here");

  // The other Ringi ends. It's tried once more when somebody asks for it, and not each time.
  await other.close();
  now = 9_999;
  groups.cards();
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.match(card(used) ?? "", /can't open/);
  now = 10_000;
  await until("it's open now", async () => (await say(used)) === "Treasury");
  goOn();
  await until("the slow one is read", async () => (await say(slow)) === "Garden club");
  await groups.close();
  assert.deepEqual(logged, []);
});

test("a group that fails at its end keeps none of the others from theirs", { timeout: 600_000 }, async (t) => {
  const { data, groups: ids, options } = await computer(t, ["Treasury", "Garden club"]);
  const logged: string[] = [];
  const groups = await openGroups({
    ...options,
    log: (line) => void logged.push(line),
    run: async (where) => {
      const running = await options.run(where);
      if (running.outcome === "can't") return running;
      const isFirst = where.group === [...ids].sort()[0];
      return { ...running, close: async () => { if (!isFirst) await new Promise((resolve) => setTimeout(resolve, 200)); await running.close(); if (isFirst) throw new Error("the reason"); } };
    },
  });
  await until("both are open", async () => (await Promise.all(ids.map((group) => groups.of(group)!.view({ open: null })))).every(({ outcome }) => outcome === "view"));
  await groups.close();
  assert.ok(logged.length === 1 && !logged[0]?.includes("the reason"), logged.join());
  for (const group of ids) {
    const store = await openStore(data, group, idOf);
    assert.equal(store.outcome, "opened", "its folder is free again");
    if (store.outcome === "opened") await store.close();
  }
});

test("a fault while a group is opened stays inside, and a computer without groups has an empty list and a form", async (t) => {
  const { groups: ids, options } = await computer(t, ["Treasury"]);
  const logged: string[] = [];
  const groups = await openGroups({ ...options, run: async () => Promise.reject(new Error("the reason")), log: (line) => void logged.push(line) });
  await until("it has failed", () => cardsIn(groups)[0]?.includes("can't open") ?? false);
  assert.equal(cardsIn(groups)[0], `A group that Ringi can't open | Its folder begins with ${ids[0]?.slice(0, 8)}. | Something went wrong while Ringi opened it. It tries again.`);
  assert.ok(logged.length === 1 && /^a fault in Ringi: Error, groups\.test\.ts:\d+/.test(logged[0] ?? "") && !logged[0]?.includes("the reason"), logged[0]);
  await groups.close();

  const none = await openGroups({ ...options, data: join(options.data, "nothing") });
  const answer = await setupOf(none).groups({});
  assert.ok(answer.outcome === "groups" && answer.groups.length === 0 && answer.form.relays.split("\n").length === 3);
  await none.close();
  await mkdir(join(options.data, "..", "wrong"));
  writeFileSync(join(options.data, "..", "wrong", "data"), "x");
  const wrong = await openGroups({ ...options, data: join(options.data, "..", "wrong", "data") });
  assert.equal((await setupOf(wrong).groups({})).outcome, "no");
  await wrong.close();
});
