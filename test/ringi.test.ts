// All of Ringi in this same process, when something in it or around it goes wrong: whatever it is, the rest goes on, and
// what's written down of it gives nothing away.

import assert from "node:assert/strict";
import { createServer, type AddressInfo } from "node:net";
import { after, test, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import type { View } from "../src/program/calls.ts";
import { startRingi, type World } from "../src/program/ringi.ts";
import type { Started } from "../src/program/server.ts";
import { plain } from "../src/words/group/text.ts";
import { PAYEE, addressOf } from "./chain.ts";
import { closeAll } from "./chain/servers.ts";
import { money } from "./chain/story.ts";
import { closeAll as closeChats, says as answers } from "./chat/mock.ts";
import { FILE, ask, enter } from "./program/browser.ts";
import { TOKEN, WEBHOOK, mine, together, worldOf, type Village } from "./run/around.ts";
import type { Person } from "./run/people.ts";
import type { Loose } from "./vectors.ts";

after(async () => {
  await closeAll();
  await closeChats();
});

interface Home {
  readonly ringi: Started;
  readonly opened: string[];
  readonly logged: string[];
  readonly call: (name: string, question: unknown) => Promise<Loose>;
  /** Asks for so many CKB. */
  readonly asks: (amount: number) => Promise<string>;
  /** Every line on top of the group's page. */
  readonly says: () => Promise<string[]>;
}

async function until<T>(what: string, look: () => Promise<T | null | undefined | false>): Promise<T> {
  for (const end = Date.now() + 240_000; ; await sleep(50)) {
    const seen = await look();
    if (seen !== null && seen !== undefined && seen !== false) return seen;
    assert.ok(Date.now() < end, `it never came: ${what}`);
  }
}

async function start(t: TestContext, { aroundOf, group }: Village, person: Person, change: (world: World) => World = (world) => world): Promise<Home> {
  const [opened, logged]: [string[], string[]] = [[], []];
  const log = (line: string): void => void (line.startsWith("refused") || logged.push(line));
  const ringi = await startRingi(change(worldOf(aroundOf(person), (link) => opened.push(link), log)));
  assert.ok(ringi.isNew);
  t.after(() => ringi.close());
  const { headers } = await enter(ringi.launchLink());
  const call = async (name: string, question: unknown): Promise<Loose> => {
    const { status, body } = await ask(ringi.port, { method: "POST", path: `/api/${name}?group=${group}`, headers: headers({ ...FILE, Origin: ringi.origin }), body: JSON.stringify(question) });
    assert.equal(status, 200, body);
    return JSON.parse(body);
  };
  const form = (amount: number) => ({ purpose: `Payment ${amount}`, recipient: "", link: "", payee: addressOf(PAYEE), amount: `${amount}`, due: "", note: "" });
  return {
    ...{ ringi, opened, logged, call },
    asks: async (amount) => {
      const looked = await until("it can be asked for", async () => {
        const said = await call("look", { form: form(amount), corrects: null, isOneMore: false });
        return said.outcome === "look" && said;
      });
      const asked = await call("ask", { draft: looked.draft });
      assert.equal(asked.outcome, "asked", JSON.stringify(asked));
      return asked.request;
    },
    says: async () => {
      const view = (await call("view", { open: null })) as View;
      return view.outcome === "view" ? view.says.map(({ text }) => plain(text)) : [];
    },
  };
}

test("whoever starts Ringi a second time gets the page of the first one, and no group is touched by the second", async (t) => {
  const village = await together(t);
  const { lin, kai } = village.people;
  const free = createServer();
  await new Promise<void>((resolve) => free.listen(0, "127.0.0.1", resolve));
  const { port } = free.address() as AddressInfo;
  await new Promise((resolve) => free.close(resolve));
  const own = (world: World): World => ({ ...world, own: { ...world.own, port, owner: "Lin" } });
  const first = await start(t, village, lin, own);
  let asked = 0;
  const nodes = new Proxy({}, { get: () => () => ((asked += 1), Promise.reject(new Error("nobody may be asked"))) }) as World["nodes"];
  const second = await startRingi(own({ ...worldOf(village.aroundOf(kai), () => {}, () => {}), nodes }));
  assert.ok(!second.isNew && second.port === port);
  await sleep(500);
  assert.deepEqual([asked, first.opened.length], [0, 1]);
  // Kai's own folder is still free: so the second one hasn't opened it.
  const other = await start(t, village, kai);
  await until("it runs", async () => (await other.call("view", { open: null })).outcome === "view");
  assert.deepEqual([first.logged, other.logged], [[], []]);
});

test("a chat that fails in a way that nobody has thought of: the page and the payments go on, and the log doesn't say where the chat is", async (t) => {
  const village = await together(t);
  const { rui, lin } = village.people;
  const address = `https://discord.com/api/webhooks/${WEBHOOK}/${TOKEN}`;
  const home = await start(t, village, rui, (world) => ({ ...world, send: () => { throw new Error(`no way to ${address}`); } }));
  const other = await start(t, village, lin);
  const request = await home.asks(101);
  await until("Lin has it", async () => (await other.call("view", { open: null })).blocks?.some(({ cards }: Loose) => cards.some((card: Loose) => card.request === request)));
  await until("it's written down", async () => home.logged.some((line) => line.startsWith("a fault with the chat: Error, ")));
  // Whoever else is there tells the chat instead.
  await until("the chat hears of it", async () => village.chat.shown.length === 1);
  await home.asks(102);
  assert.doesNotMatch(home.logged.join("\n"), new RegExp(`${WEBHOOK}|${TOKEN}|discord|Payment`));
});

test("a fault in what the chat says of itself: the page shows all the rest", async (t) => {
  const village = await together(t);
  let isBroken = false;
  const address = `https://discord.com/api/webhooks/${WEBHOOK}/${TOKEN}`;
  const broken = (clock: () => number) => () => {
    if (isBroken) throw new Error(address);
    return clock();
  };
  const home = await start(t, village, village.people.rui, (world) => {
    const { now, passed } = world.own!.chatClocks!;
    return { ...world, own: { ...world.own, chatClocks: { now: broken(now), passed: broken(passed) } } };
  });
  village.chat.next.push(answers(429, { "Retry-After": "600" }));
  await home.asks(101);
  await until("the page says that the chat is full", async () => (await home.says()).some((text) => text.startsWith("Discord takes nothing more from Ringi before ")));
  isBroken = true;
  const before = home.logged.length;
  await until("the page says nothing of the chat, and all the rest", async () => {
    const view = (await home.call("view", { open: null })) as View;
    assert.equal(view.outcome, "view");
    return view.outcome === "view" && view.says.length === 0;
  });
  await until("it's written down", async () => home.logged.length > before);
  // Before each of the next looks the chat is asked whether it's time for one.
  await sleep(2_000);
  assert.ok(home.logged.every((line) => line.startsWith("a fault with the chat: Error, ") && !line.includes(TOKEN)), home.logged.join("\n"));
});

test("closed while a message to the chat is on its way: it's written down that it was told, and the next start doesn't tell it again", async (t) => {
  const village = await together(t);
  const { chat } = village;
  let home = await start(t, village, village.people.rui);
  let reached = (): void => {};
  const isThere = new Promise<void>((resolve) => (reached = resolve));
  chat.next.push((response, came) => {
    reached();
    // It's in the chat, and the answer takes a second.
    setTimeout(() => answers(200, {}, { id: "1", content: JSON.parse(came.body).content })(response, came), 1_000);
  });
  await home.asks(101);
  await isThere;
  await home.ringi.close();
  home = await start(t, village, village.people.rui);
  await until("it has looked", async () => (await home.call("view", { open: null })).fresh?.isNow);
  await sleep(2_000);
  assert.equal(chat.came.length, 1);
});

test("a webhook that's gone gets one message and no more, also after a start, and the page says what to do", async (t) => {
  const village = await together(t);
  village.webhooks.clear();
  let home = await start(t, village, village.people.rui);
  await home.asks(101);
  const gone = (says: readonly string[]): boolean => says.some((text) => text.startsWith("Discord doesn't know the group's webhook any more, the one whose address ends with “-Zq9”."));
  await until("the page says so", async () => gone(await home.says()));
  await home.ringi.close();
  home = await start(t, village, village.people.rui);
  await until("it says so at once", async () => gone(await home.says()));
  await home.asks(102);
  await sleep(2_000);
  assert.equal(village.chat.came.length, 1);
  assert.deepEqual(home.logged, []);
});

test("a fault between two looks: Ringi goes on looking", async (t) => {
  const village = await together(t);
  let faults = 0;
  const home = await start(t, village, village.people.rui, (world) => ({
    ...world,
    clocks: {
      now: world.clocks.now,
      passed: () => {
        // Only for the part that says when the next look is.
        if (faults > 0 && new Error().stack?.includes("keepLooking") === true) {
          faults -= 1;
          throw new RangeError("x");
        }
        return world.clocks.passed();
      },
    },
  }));
  await home.asks(101);
  faults = 3;
  await until("it's written down", async () => home.logged.some((line) => line.includes("RangeError")));
  await until("no more of them", async () => faults === 0);
  // Money that comes in: only a look at the chain finds it.
  const before = (await home.call("view", { open: null })).balance;
  village.chain.land(money([250], village.settings.lock));
  mine(village.chain, 30);
  await until("it sees what's new", async () => (await home.call("view", { open: null })).balance !== before);
});
