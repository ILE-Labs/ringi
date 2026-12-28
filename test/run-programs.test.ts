// Members whose programs are real ones, each with its own files and with real connections to nodes and relays on this
// computer. They're ended with kill -9 at any moment, and it's measured how long things take. For more of everything than
// usual: KILLS=60 SEED=2 PRESSES=30 STARTS=20 node --test test/run-programs.test.ts

import assert from "node:assert/strict";
import { fork, type ChildProcess } from "node:child_process";
import { connect, createServer, type AddressInfo, type Socket } from "node:net";
import { after, test, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { groupOf } from "./chain.ts";
import { Chain } from "./chain/node.ts";
import { closeAll } from "./chain/servers.ts";
import { money, two } from "./chain/story.ts";
import { groupContent } from "./group/items.ts";
import { openFront } from "./post/front.ts";
import { Random } from "./random.ts";
import { peopleOf, type Person } from "./run/people.ts";
import type { Orders, Said, Shown, Wish } from "./run/ringi.ts";

after(closeAll);

const KILLS = Number(process.env["KILLS"] ?? 6);
const SEED = Number(process.env["SEED"] ?? 1);
const PRESSES = Number(process.env["PRESSES"] ?? 2);
const STARTS = Number(process.env["STARTS"] ?? 1);
/** If nothing has changed for so long, nothing will. */
const LONG = 10 * 60_000;

/** One member, whose program can be started and ended again and again. */
class Member {
  readonly name: string;
  readonly #orders: Orders;
  #child: ChildProcess | undefined;
  #heard: (() => void)[] = [];
  /** What nobody has thought of, or that it ended by itself. */
  #fault: string | undefined;
  /** What their screen shows, and since when. */
  shows: Readonly<Record<string, Shown>> = {};
  since = 0;
  readonly said: Said[] = [];

  constructor(orders: Orders) {
    this.name = orders.person.name;
    this.#orders = orders;
  }

  get isThere(): boolean {
    return this.#child !== undefined;
  }

  /** Comes back with the first look. Null if it was killed before that. */
  start(): Promise<Said | null> {
    const child = fork(new URL("./run/ringi.ts", import.meta.url), { execArgv: [] });
    this.#child = child;
    this.shows = {};
    child.on("message", (said: Said) => {
      if (said.shows !== undefined) [this.shows, this.since] = [said.shows, said.at ?? Date.now()];
      this.#fault ??= said.fault;
      this.said.push(said);
      this.#wake();
    });
    child.once("exit", (code) => {
      if (this.#child === child) this.#fault ??= `it ended by itself: ${code}`;
      this.#wake();
    });
    child.send(this.#orders);
    return this.#answer("start");
  }

  #wake(): void {
    for (const wake of this.#heard.splice(0)) wake();
  }

  async #answer(to: Wish["do"] | "start"): Promise<Said | null> {
    const child = this.#child;
    if (child === undefined) return null;
    for (let i = this.said.length; ; ) {
      for (; i < this.said.length; i += 1) {
        const said = this.said[i]!;
        if (said.did === to || said.did === "can't") return said;
      }
      assert.equal(this.#fault, undefined, this.name);
      if (this.#child !== child) return null;
      await new Promise<void>((resolve) => this.#heard.push(resolve));
    }
  }

  /** Does this, one thing after the other. Null if the program was killed before it had said that it's done. */
  press(wish: Wish): Promise<Said | null> {
    const answer = this.#answer(wish.do);
    if (this.#child?.connected) this.#child.send(wish);
    return answer;
  }

  /** Until their screen is like this. It gives the time since when it is. */
  async until(is: (shows: Member["shows"]) => boolean): Promise<number> {
    while (!is(this.shows)) await new Promise<void>((resolve) => this.#heard.push(resolve));
    return this.since;
  }

  /** The end of the program, however it comes, and what it ended with. */
  async end(how: "kill" | "close"): Promise<number | null> {
    const child = this.#child;
    if (child === undefined) return null;
    this.#child = undefined;
    const over = new Promise<number | null>((resolve) => child.once("exit", resolve));
    if (how === "kill") child.kill("SIGKILL");
    else child.send({ do: "close" } satisfies Wish);
    return over;
  }
}

/** New blocks. The programs go by this computer's clock, so these do too. */
function mine(chain: Chain, blocks: number): void {
  for (let i = 0; i < blocks; i += 1) {
    chain.late += Date.now() - Number(chain.blocks.at(-1)!.header.timestamp) - 8_000;
    chain.mine();
  }
}

/** The usual three of whom two sign, their programs, two nodes, and three relays. `wayTo` puts something in between. */
async function membersOf(t: TestContext, wayTo: (port: number) => Promise<number> = async (port) => port) {
  const settings = groupOf();
  const chain = new Chain();
  chain.late = Date.now() - 3_600_000 - Number(chain.blocks[0]!.header.timestamp);
  chain.land(money(Array.from({ length: 12 }, () => 1000), settings.lock));
  mine(chain, 30);
  const { nodes } = await two(chain);
  const fronts = [await openFront(), await openFront(), await openFront()];
  t.after(() => fronts.forEach(({ close }) => close()));
  const ways: Record<string, string> = {};
  for (const [i, { keeper }] of fronts.entries()) {
    ways[`wss://${i + 1}.relay.example/`] = `ws://127.0.0.1:${await wayTo(Number(new URL(keeper.address).port))}/`;
  }
  const { people, group } = await peopleOf(t, chain, nodes, settings, undefined, groupContent(settings, { relays: Object.keys(ways) }));
  const members = people.map(({ name, seat, data, signHere, signer }: Person) => new Member({ person: { name, seat, data, signHere, signer }, group, nodes, ways }));
  t.after(() => Promise.all(members.map((member) => member.end("kill"))));
  return { chain, members, relays: fronts.map(({ keeper }) => keeper) };
}

test(`three programs, killed ${KILLS} times: nothing is lost or paid twice, and in the end all show the same`, async (t) => {
  const random = new Random(SEED);
  const { chain, members, relays } = await membersOf(t);
  /** The requests of which somebody's program said that they're on its disk. */
  const written = new Set<string>();
  const count = { asked: 0, signed: 0, refused: 0 };
  /** Something that this member's screen offers. */
  const act = async (member: Member): Promise<void> => {
    const open = Object.entries(member.shows).filter(([, { state }]) => state === "open");
    const mine = open.filter(([, { offer }]) => offer === "sign" || offer === "build");
    if (mine.length > 0 && random.chance(0.8)) {
      const [request] = random.pick(mine);
      const isNo = random.chance(0.1);
      const said = await member.press({ do: isNo ? "refuse" : "sign", request });
      if (said !== null && said.did !== "can't") count[isNo ? "refused" : "signed"] += 1;
    } else if (open.length < 3) {
      // Each has an amount of its own: so its payments can be counted on the chain.
      const amount = 100 + (count.asked += 1);
      const said = await member.press({ do: "ask", purpose: `Payment ${amount}`, amount });
      if (said?.request !== undefined) written.add(said.request);
    }
  };
  await Promise.all(members.map((member) => member.start()));
  for (let kills = 0; kills < KILLS; kills += 1) {
    const one = random.pick(members);
    if (!one.isThere) void one.start();
    // Whoever was killed is back sooner or later.
    for (const member of members) if (!member.isThere && random.chance(0.5)) await member.start();
    const busy = members.filter(({ isThere }) => isThere).map((member) => act(member).then(() => member.press({ do: "look" })));
    const relay = random.pick(relays);
    const dice = random.next();
    if (dice < 0.1) relay.forget();
    else if (dice < 0.2) relay.hangUp();
    else if (dice < 0.3) relay.refuses = () => (random.chance(0.5) ? "lie" : undefined);
    else if (dice < 0.4) relay.refuses = () => undefined;
    else if (dice < 0.5) relay.isDown = !relay.isDown;
    // It ends at any moment of what it's doing, or a little later.
    const said = one.said.length + random.int(0, 6);
    while (one.said.length < said && one.isThere && (await Promise.race([sleep(1_000, "over"), one.until(() => one.said.length >= said)])) !== "over");
    await sleep(random.next() * 50);
    await one.end("kill");
    await Promise.all(busy);
    mine(chain, random.int(1, 9));
  }
  for (const relay of relays) {
    relay.isDown = false;
    relay.refuses = () => undefined;
  }
  // Everybody starts once more, and each program tells the others what it has.
  for (const member of members) await member.end("kill");
  await Promise.all(members.map((member) => member.start()));
  let [last, since, seen] = ["", Date.now(), ""];
  for (;;) {
    for (const member of members) {
      await member.press({ do: "look" });
      for (const [request, { offer, state }] of Object.entries(member.shows)) {
        if (state === "open" && (offer === "sign" || offer === "build")) await member.press({ do: "sign", request });
      }
    }
    mine(chain, 9);
    const all = await Promise.all(members.map((member) => member.press({ do: "tell" })));
    const now = JSON.stringify(members.map(({ shows }, i) => [all[i]!.items!.length, shows]));
    if (now !== last) [last, since] = [now, Date.now()];
    const isOver = members.every(({ shows }) => Object.values(shows).every(({ state }) => state !== "open"));
    seen = all[0]!.seen!;
    if (isOver && new Set(all.map((said) => JSON.stringify([said!.seen, said!.items]))).size === 1) break;
    assert.ok(Date.now() - since < LONG, `nothing changes any more: ${now.slice(0, 3_000)}`);
    await sleep(200);
  }
  // Whatever was on somebody's disk is on everybody's. The chain has each payment once, and none that somebody said no to.
  const { requests } = JSON.parse(seen) as { readonly requests: readonly { readonly id: string; readonly state: string; readonly content: { readonly amount: string } }[] };
  for (const id of written) assert.ok(requests.some((request) => request.id === id), "a request was lost");
  const outputs = chain.blocks.flatMap(({ txs }) => txs.flatMap(({ outputs }) => outputs));
  const landed = requests.filter(({ state }) => state === "landed");
  for (const { state, content: { amount } } of requests) {
    assert.equal(outputs.filter(({ capacity }) => BigInt(capacity) === BigInt(amount)).length, state === "landed" ? 1 : 0, `${amount}: ${state}`);
  }
  assert.ok(landed.length > 0);
  for (const member of members) assert.equal(await member.end("close"), 0, `${member.name}'s program ends by itself`);
  t.diagnostic(`${requests.length} requests, ${count.signed} signatures and ${count.refused} noes: ${landed.length} payments landed`);
});

/** A way of its own to something on this computer, as long as one over the internet. "silent": it takes a connection, and that's all. */
async function farTo(t: TestContext, to: number, way: () => number, is: { silent: boolean }): Promise<number> {
  const all = new Set<Socket>();
  const pass = (from: Socket, into: Socket, before: number): void => {
    // In order, and each piece so much later. Before the first one, a real connection takes two round trips.
    let [last, free] = [Promise.resolve(), performance.now() + before];
    const later = (what: () => void): void => {
      const at = (free = Math.max(free, performance.now() + way()));
      last = last.then(() => sleep(Math.max(0, at - performance.now()))).then(what);
    };
    from.on("data", (bytes) => later(() => void into.write(bytes)));
    from.on("close", () => later(() => void into.destroy()));
    from.on("error", () => {});
  };
  const server = createServer((near) => {
    all.add(near);
    if (is.silent) return void near.on("error", () => {}).resume();
    const far = connect(to, "127.0.0.1");
    all.add(far);
    pass(near, far, 4 * way());
    pass(far, near, 0);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    for (const socket of all) socket.destroy();
    server.close();
  });
  return (server.address() as AddressInfo).port;
}

const middle = (all: readonly number[]): number => all.toSorted((a, b) => a - b)[Math.floor(all.length / 2)]!;
const told = (all: readonly number[]): string => `${Math.round(middle(all))} ms (${Math.round(Math.min(...all))} to ${Math.round(Math.max(...all))})`;

test("how long it takes, with relays that answer in 100 to 300 ms: from one member's press to the others' screens, and a start", async (t) => {
  const random = new Random(SEED);
  const silent = [0, 1, 2].map(() => ({ silent: false }));
  let made = 0;
  const { chain, members, relays } = await membersOf(t, (port) => farTo(t, port, () => 50 + 100 * random.next(), silent[made++]!));
  const [ada, ben, cleo] = members as [Member, Member, Member];
  await Promise.all(members.map((member) => member.start()));
  // The first lists have gone round.
  await sleep(3_000);
  const took = { disk: [] as number[], asked: [] as number[], signed: [] as number[] };
  for (let i = 0; i < PRESSES; i += 1) {
    const { request, pressed, done } = (await ada.press({ do: "ask", purpose: `Payment ${i}`, amount: 100 + i }))!;
    took.disk.push(done! - pressed!);
    for (const other of [ben, cleo]) took.asked.push((await other.until((shows) => request! in shows)) - pressed!);
    const signed = await ben.press({ do: "sign", request: request! });
    if (signed!.did === "sign") for (const other of [ada, cleo]) took.signed.push((await other.until((shows) => shows[request!]!.signed === 1)) - signed!.done!);
    await sleep(1_000 * random.next());
  }
  t.diagnostic(`from the press "Ask" to the disk: ${told(took.disk)}; to the others' screens: ${told(took.asked)}; a signature, from the disk to the others' screens: ${told(took.signed)}`);
  mine(chain, 5);
  const start = async (): Promise<number> => {
    await cleo.end("close");
    const said = (await cleo.start())!;
    return said.done! - said.pressed!;
  };
  const kinds: Record<string, (isOn: boolean) => void> = {
    "three relays are there": () => {},
    "one refuses the connection": (isOn) => void (relays[2]!.isDown = isOn),
    "one takes the connection and never says a word": (isOn) => void (silent[2]!.silent = isOn),
    "two never say a word": (isOn) => void (silent[1]!.silent = silent[2]!.silent = isOn),
  };
  for (const [kind, become] of Object.entries(kinds)) {
    become(true);
    const all: number[] = [];
    for (let i = 0; i < STARTS; i += 1) all.push(await start());
    become(false);
    t.diagnostic(`a start until the first look is done, when ${kind}: ${told(all)}`);
    assert.ok(middle(all) < 30_000);
  }
  for (const member of members) await member.end("close");
});
