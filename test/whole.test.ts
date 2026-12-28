// All of Ringi, three times: Rui, who has no key, Lin and Kai. Each one is a program of its own with its own folder, used
// over the calls of its page, and Lin and Kai sign in a scripted Neuron with test keys. Nodes, relays and the chat are on
// this computer. `npm run test:packed` does the same with the packed file.
// For more kills than usual: KILLS=50 SEED=2 node --test test/whole.test.ts

import assert from "node:assert/strict";
import { fork, type ChildProcess } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { join } from "node:path";
import { after, before, test, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import type { Card, View } from "../src/program/calls.ts";
import type { Running } from "../src/program/run.ts";
import { plain } from "../src/words/group/text.ts";
import { PAYEE, addressOf } from "./chain.ts";
import type { Chain } from "./chain/node.ts";
import { closeAll } from "./chain/servers.ts";
import { closeAll as closeChats } from "./chat/mock.ts";
import { FILE, ask as askFor, enter, type Headers } from "./program/browser.ts";
import { PROGRAM, startChrome, type Chrome } from "./program/chrome.ts";
import { Random } from "./random.ts";
import { mine, together, type Around, type Village } from "./run/around.ts";
import { openFor, type Person } from "./run/people.ts";
import type { Word } from "./run/whole.ts";
import type { Loose } from "./vectors.ts";

const KILLS = Number(process.env["KILLS"] ?? 8);
const SEED = Number(process.env["SEED"] ?? 1);
/** If nothing has changed for so long, nothing will. */
const LONG = 5 * 60_000;
const WINDOWS = process.platform === "win32";

let chrome: Chrome | undefined;
before(async () => {
  if (PROGRAM !== undefined) chrome = await startChrome(PROGRAM);
});
after(async () => {
  await chrome?.close();
  await closeAll();
  await closeChats();
});

/** One of the three: their program can be started and ended again and again. */
class Member {
  readonly person: Person;
  readonly around: Around;
  readonly group: string;
  readonly logged: string[] = [];
  #child: ChildProcess | undefined;
  #page: { readonly port: number; readonly origin: string; readonly headers: Headers } | undefined;
  #link: ((link: string) => void) | undefined;

  constructor(person: Person, around: Around, group: string) {
    [this.person, this.around, this.group] = [person, around, group];
  }

  get isThere(): boolean {
    return this.#child !== undefined;
  }

  /** It's there once a browser has come in with its link. */
  async start(): Promise<void> {
    const child = fork(new URL("./run/whole.ts", import.meta.url), { execArgv: process.execArgv.filter((each) => each.includes("packed")) });
    this.#child = child;
    const link = this.nextLink();
    child.on("message", (word: Word) => {
      if ("link" in word) this.#link?.(word.link);
      if ("logged" in word && !word.logged.startsWith("refused")) this.logged.push(word.logged);
    });
    child.send(this.around);
    const [first, { origin, port }] = await link.then((one) => [one, new URL(one)] as const);
    this.#page = { origin, port: Number(port), headers: (await enter(first)).headers };
  }

  nextLink(): Promise<string> {
    return new Promise((resolve) => (this.#link = resolve));
  }

  /** Whoever starts Ringi a second time gets its page again. */
  async again(): Promise<string> {
    const link = this.nextLink();
    const { port } = this.#page!;
    await askFor(port, { method: "POST", path: "/.well-known/ringi/again", headers: { Host: `127.0.0.1:${port}`, "x-ringi-again": "1" } });
    return link;
  }

  /** What the page asks. Null if the program is gone before it has answered. */
  async call(name: string, question: unknown): Promise<Loose | null> {
    const { origin, port, headers } = this.#page!;
    const answer = await askFor(port, { method: "POST", path: `/api/${name}?group=${this.group}`, headers: headers({ ...FILE, Origin: origin }), body: JSON.stringify(question) }).catch(() => null);
    if (answer === null) return null;
    assert.equal(answer.status, 200, answer.body);
    return JSON.parse(answer.body);
  }

  async view(open: string | null = null): Promise<View | null> {
    const view = await this.call("view", { open });
    return view?.outcome === "view" ? view : null;
  }

  /** How the program ended. "close": as with Ctrl+C. */
  async end(how: "close" | "kill"): Promise<string> {
    const child = this.#child;
    if (child === undefined) return "";
    this.#child = undefined;
    const over = new Promise<string>((resolve) => child.once("exit", (code, signal) => resolve(String(signal ?? code))));
    if (how === "close" && WINDOWS) child.send("end");
    else child.kill(how === "close" ? "SIGINT" : "SIGKILL");
    return over;
  }
}

async function until<T>(what: string | (() => string), look: () => Promise<T | null | undefined | false>): Promise<T> {
  for (const end = Date.now() + LONG; ; await sleep(100)) {
    const seen = await look();
    if (seen !== null && seen !== undefined && seen !== false) return seen;
    assert.ok(Date.now() < end, `it never came: ${typeof what === "string" ? what : what()}`);
  }
}

interface Together extends Village {
  readonly lin: Member;
  readonly kai: Member;
  readonly rui: Member;
  readonly all: readonly Member[];
}

/** The three of them, whose programs don't run yet. */
async function membersOf(t: TestContext): Promise<Together> {
  const village = await together(t);
  const { people, aroundOf, group } = village;
  const [lin, kai, rui] = [people.lin, people.kai, people.rui].map((person) => new Member(person, aroundOf(person), group)) as [Member, Member, Member];
  const all = [lin, kai, rui];
  t.after(async () => {
    await Promise.all(all.map((member) => member.end("kill")));
    for (const { person, logged } of all) assert.deepEqual(logged, [], `${person.name}'s program has noted no fault`);
  });
  return { ...village, lin, kai, rui, all };
}

const cardIn = (view: View | null, request: string): { readonly kind: string; readonly card: Card } | undefined =>
  view?.blocks.flatMap(({ kind, cards }) => cards.map((card) => ({ kind, card }))).find(({ card }) => card.request === request);

/** Asks as the page does: the form, a look at what will be sent, and the press. */
async function asks({ call }: { readonly call: Member["call"] }, purpose: string, amount: number): Promise<string | null> {
  const form = { purpose, recipient: "", link: "", payee: addressOf(PAYEE), amount: `${amount}`, due: "", note: "" };
  const looked = await call("look", { form, corrects: null, isOneMore: false });
  if (looked?.outcome === "same") return (await sendsIt({ call }, await call("look", { form, corrects: null, isOneMore: true }))) ?? null;
  return sendsIt({ call }, looked);
}
const sendsIt = async ({ call }: { readonly call: Member["call"] }, looked: Loose | null): Promise<string | null> => {
  if (looked?.outcome !== "look") return null;
  const asked = await call("ask", { draft: looked.draft });
  return asked?.outcome === "asked" ? asked.request : null;
};

/** Presses "Sign in Neuron", and does the rest in Neuron: whoever is last sends the payment there. False: it can't be signed now. */
async function signs(member: Member, request: string, { chain, settings }: Together): Promise<boolean> {
  const call = member.call.bind(member);
  const before = (await member.view(request))?.opened;
  if (before?.can.sign !== true || before.payment === null) return false;
  if ((await call("sign", { request, shown: before.payment.shown }))?.outcome !== "done") return false;
  const file = (await member.view(request))?.opened?.neuron?.file;
  if (file === undefined) return false;
  const { person } = member;
  const lies = { program: { facts: () => ({ atNeuron: [{ request, file }] }) } } as unknown as Running;
  const neuron = openFor({ ...person, running: lies }, request, settings, chain);
  if (neuron.button === "Sign & Broadcast") return "result" in chain.send(neuron.confirm() as Parameters<Chain["send"]>[0]);
  // Neuron names its files so (services/offline-sign.ts), and its window may open in "Sign here".
  writeFileSync(join(person.signHere, `transaction_${Date.now()}.json`), neuron.signAndExport());
  return true;
}

/** What a page says of a payment that nobody reads differently: whoever signed reads "You signed", and the others a name. */
async function storyOn(member: Member, request: string): Promise<unknown> {
  const view = await member.view(request);
  const { kind, card } = cardIn(view, request) ?? {};
  if (card === undefined || view?.opened == null) return null;
  const { title, amount, to, notes, isLanded } = card;
  const { heading, paid, story, asked } = view.opened;
  return JSON.stringify({ kind, title, amount, to, notes, isLanded, heading, paid, story: story.map(({ kind, letter, when }) => [kind, letter, when]), rows: asked.rows, balance: view.balance });
}
const signedOn = async (member: Member, request: string, letter: string): Promise<boolean> =>
  (await member.view(request))?.opened?.seals.some((seal) => seal.kind === "signed" && seal.letter === letter) ?? false;
const isLandedOn = async (member: Member, request: string): Promise<boolean> => cardIn(await member.view(), request)?.card.isLanded === true;

test("Rui asks, Lin and Kai sign in Neuron, it lands: all three pages and the chat say the same, and each thing once", { timeout: 1_200_000 }, async (t) => {
  const all = await membersOf(t);
  const { chain, chat, lin, kai, rui } = all;
  await Promise.all(all.all.map((member) => member.start()));
  const request = await until("the group's money is there, and Rui can ask", () => asks({ call: rui.call.bind(rui) }, "Hall for the meeting", 100));
  // Whose turn it is depends on a hash: it can be Sam's, who isn't there. Then one of the two is the backup.
  for (const member of [lin, kai]) await until("they can sign it", async () => (await member.view(request))?.opened?.can.sign);
  await until("the chat hears whose turn it is", async () => chat.shown.length === 1);
  await until("Lin can sign", () => signs(lin, request, all));
  for (const member of all.all) await until("all see that Lin signed", () => signedOn(member, request, "L"));
  await until("the chat hears who signed, and whose turn it is now", async () => chat.shown.length === 2);
  await until("Kai can sign, and Neuron sends it", () => signs(kai, request, all));
  mine(chain, 3);
  for (const member of all.all) await until("it's in a block", async () => cardIn(await member.view(), request)?.kind === "landed");
  mine(chain, 30);
  for (const member of all.all) await until("it has landed", () => isLandedOn(member, request));
  await until("the chat hears that it has landed", async () => chat.shown.some(({ content }) => /landed/i.test(content)));
  const stories = await until("all say the same", async () => {
    const said = await Promise.all(all.all.map((member) => storyOn(member, request)));
    return said.every((each) => each !== null && each === said[0]) && said;
  });
  t.diagnostic(`every page: ${String(stories[0])}`);
  for (const { content, mentions } of chat.shown) t.diagnostic(`the chat: ${content} (${mentions.length} called)`);
  // Three programs that all have the same to tell, and the chat hears each thing once. Later nothing more comes.
  await sleep(3_000);
  const texts = chat.shown.map(({ content }) => content);
  assert.equal(texts.length, 3, texts.join("\n"));
  for (const text of texts) assert.doesNotMatch(text, /https?:|0x|ckt1|\b100\b/, "no link, no address and no amount");
  if (chrome !== undefined) {
    for (const member of all.all) {
      const tab = await chrome.open(await member.again());
      await tab.until(`document.querySelector("main a") !== null`);
      await tab.run(`document.querySelector("main a").click()`);
      for (const word of ["Landed", "Hall for the meeting", "100 CKB", "Orchard"]) await tab.until(`document.body.innerText.includes(${JSON.stringify(word)})`);
      assert.deepEqual([...tab.problems], []);
    }
  }
  for (const member of all.all) assert.equal(await member.end("close"), WINDOWS ? "0" : "SIGINT");
});

test("one of them is closed at every step, and starts again after it: each payment lands once, and all say the same", { timeout: 1_800_000 }, async (t) => {
  const all = await membersOf(t);
  const { chain, chat, lin, kai, rui } = all;
  await Promise.all(all.all.map((member) => member.start()));
  for (const [i, who] of all.all.entries()) {
    const others = all.all.filter((member) => member !== who);
    const amount = 101 + i;
    let request = "";
    /** Somebody does something, while `who` is closed. If it's `who`, they have just started again. */
    const step = async (by: Member | null, what: string, act: () => Promise<unknown>, isSo: (member: Member) => Promise<boolean>): Promise<void> => {
      assert.equal(await who.end("close"), WINDOWS ? "0" : "SIGINT");
      if (by === who) await who.start();
      await until(what, async () => (await act()) || null);
      for (const member of by === who ? all.all : others) await until(what, () => isSo(member));
      if (by === who) await who.end("close");
      await who.start();
      await until(`${what}, after a start`, () => isSo(who));
    };
    await step(rui, "asked", async () => (request = (await asks({ call: rui.call.bind(rui) }, `Payment ${amount}`, amount)) ?? ""), async (member) => cardIn(await member.view(), request) !== undefined);
    await step(lin, "Lin signs", () => signs(lin, request, all), (member) => signedOn(member, request, "L"));
    await step(kai, "Kai signs", () => signs(kai, request, all), async (member) => {
      const { opened } = (await member.view(request)) ?? {};
      return opened != null && (opened.paid !== null || plain(opened.heading) === "Sent" || (await signedOn(member, request, "K")));
    });
    await step(null, "it lands", async () => (mine(chain, 30), true), (member) => isLandedOn(member, request));
    const amounts = chain.blocks.flatMap(({ txs }) => txs.flatMap(({ outputs }) => outputs)).filter(({ capacity }) => BigInt(capacity) === BigInt(amount) * 100_000_000n);
    assert.equal(amounts.length, 1, "it was paid once");
    const heard = () => chat.shown.map(({ content }) => content).filter((text) => /landed/i.test(text));
    await until(() => `the chat hears that it has landed: ${heard().join(" | ")}`, async () => heard().length > i);
    await until("all say the same", async () => new Set(await Promise.all(all.all.map((member) => storyOn(member, request)))).size === 1);
  }
  await sleep(3_000);
  const texts = chat.shown.map(({ content }) => content);
  t.diagnostic(`the chat heard ${texts.length} messages`);
  assert.equal(new Set(texts).size, texts.length, `whoever is closed well has written down what the chat was told: ${texts.join("\n")}`);
});

test(`${KILLS} times kill -9 at any moment: nothing that was asked is lost, nothing is paid twice, and in the end all say the same`, { timeout: 3_000_000 }, async (t) => {
  const random = new Random(SEED);
  const all = await membersOf(t);
  const { chain, chat, relays } = all;
  const written = new Map<string, number>();
  let count = 0;
  /** Something that this member's page offers. What the program can't do now, or because it's killed, it does later. */
  const act = async (member: Member): Promise<void> => {
    const view = await member.view();
    const cards = view?.blocks.flatMap((block) => (block.kind === "yours" || block.kind === "others" ? block.cards : [])) ?? [];
    if (cards.length > 0 && member !== all.rui && random.chance(0.8)) {
      await signs(member, random.pick(cards).request, all).catch((error: unknown) => {
        // The file can go while Neuron is about to open it: another payment came first.
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      });
    } else if (view !== null && cards.length < 3) {
      const amount = 101 + (count += 1);
      const request = await asks({ call: member.call.bind(member) }, `Payment ${amount}`, amount);
      if (request !== null) written.set(request, amount);
    }
  };
  await Promise.all(all.all.map((member) => member.start()));
  for (let kills = 0; kills < KILLS; kills += 1) {
    const one = random.pick(all.all);
    for (const member of all.all) if (!member.isThere && (member === one || random.chance(0.6))) await member.start();
    const busy = all.all.filter(({ isThere }) => isThere).map(act);
    const relay = random.pick(relays);
    const dice = random.next();
    if (dice < 0.1) relay.forget();
    else if (dice < 0.2) relay.hangUp();
    else if (dice < 0.3) relay.isDown = !relay.isDown;
    await sleep(random.next() * 2_500);
    assert.equal(await one.end("kill"), "SIGKILL");
    await Promise.all(busy);
    mine(chain, random.int(1, 9));
  }
  for (const relay of relays) relay.isDown = false;
  for (const member of all.all) await member.end("kill");
  await Promise.all(all.all.map((member) => member.start()));
  const signers = [all.lin, all.kai];
  const last = await until("nothing is open any more, and all say the same", async () => {
    for (const member of signers) {
      const open = (await member.view())?.blocks.flatMap(({ kind, cards }) => (kind === "yours" || kind === "others" ? cards : [])) ?? [];
      for (const { request } of open) await signs(member, request, all).catch(() => {});
    }
    mine(chain, 9);
    const views = await Promise.all(all.all.map((member) => member.view()));
    const isOver = views.every((view) => view !== null && view.blocks.every(({ kind, cards }) => cards.length === 0 || (kind === "landed" && cards.every(({ isLanded }) => isLanded))));
    const lists = views.map((view) => JSON.stringify([view?.balance, view?.blocks.flatMap(({ cards }) => cards.map(({ request, title, amount, notes }) => [request, title, amount, notes]))]));
    return isOver && new Set(lists).size === 1 && views[0];
  });
  const landed = last.blocks.flatMap(({ kind, cards }) => (kind === "landed" ? cards : []));
  const outputs = chain.blocks.flatMap(({ txs }) => txs.flatMap(({ outputs }) => outputs));
  for (const [request, amount] of written) {
    assert.ok(landed.some((card) => card.request === request), "what the page called asked is there, and has landed");
    assert.equal(outputs.filter(({ capacity }) => BigInt(capacity) === BigInt(amount) * 100_000_000n).length, 1, `${amount} CKB was paid once`);
  }
  // A kill after a request was written, and before the page could say so.
  assert.ok(landed.length >= written.size && landed.length > 0);
  await until("the chat has heard that each of them landed", async () => new Set(chat.shown.map(({ content }) => content).filter((text) => /landed/i.test(text))).size >= landed.length);
  const texts = chat.shown.map(({ content }) => content);
  const twice = texts.length - new Set(texts).size;
  t.diagnostic(`${KILLS} kills: ${landed.length} payments landed; the chat heard ${texts.length} messages, ${twice} of them a second time`);
  assert.ok(twice <= KILLS + 3, "only a kill between a message and its note tells it again");
  for (const member of all.all) assert.equal(await member.end("close"), WINDOWS ? "0" : "SIGINT");
});

test("before any node or relay has answered, the page shows what's on this computer's disk, and says whose turn it is of nothing", { timeout: 600_000 }, async (t) => {
  const all = await membersOf(t);
  const { rui, lin } = all;
  await rui.start();
  await lin.start();
  const request = await until("Rui can ask", () => asks({ call: rui.call.bind(rui) }, "Hall for the meeting", 100));
  await until("Lin has it", async () => cardIn(await lin.view(), request));
  await rui.end("close");
  await lin.end("close");
  // They take every connection, and never say a word.
  const silent = createServer((socket) => void socket.on("error", () => {}).resume());
  await new Promise<void>((resolve) => silent.listen(0, "127.0.0.1", resolve));
  t.after(() => silent.close());
  const { port } = silent.address() as AddressInfo;
  const later = new Member(lin.person, { ...lin.around, nodes: [`http://127.0.0.1:${port}/`, `http://127.0.0.1:${port}/`], ways: Object.fromEntries(Object.keys(lin.around.ways).map((name) => [name, `ws://127.0.0.1:${port}/`])) }, lin.group);
  t.after(() => later.end("kill"));
  await later.start();
  const view = await until("the page has the group", () => later.view());
  assert.deepEqual([view.group, view.me, view.balance].map((each) => (typeof each === "string" ? each : plain(each))), ["Orchard", "You are Lin", "Ringi can't say yet how much is in the wallet"]);
  assert.equal(view.fresh.text, "Not up to date: Ringi hasn't reached both public nodes since it was started.");
  const { kind, card } = cardIn(view, request)!;
  assert.deepEqual([kind, plain(card.title), card.amount, card.seals, card.button], ["unknown", "Hall for the meeting", "100 CKB", [], "Open"]);
  assert.equal(view.blocks.find((block) => block.kind === "unknown")?.note, "Ringi has just started and is still looking.");
  assert.equal(await later.end("close"), WINDOWS ? "0" : "SIGINT", "it ends in time, though nobody answers");
});
