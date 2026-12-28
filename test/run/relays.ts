// The way between the members' programs: relays for tests (`test/post/keeper.ts`), and the whole delivery in each program.
// Time passes only when a test says so, and never while a program waits for a node: so nothing here depends on how quick a
// computer is.

import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";

import type { GroupSettings } from "../../src/engine/index.ts";
import type { Transaction } from "../../src/engine/sheet.ts";
import type { Clock } from "../../src/post/clock.ts";
import type { Own } from "../../src/program/others.ts";
import { nodesWith, type Clocks, type Nodes, type Outside } from "../../src/program/outside.ts";
import type { Running } from "../../src/program/run.ts";
import { groupOf } from "../chain.ts";
import { Chain, type MockNode } from "../chain/node.ts";
import { ROOMY } from "../chain/servers.ts";
import { money, two } from "../chain/story.ts";
import { AT, groupContent } from "../group/items.ts";
import { Keeper } from "../post/keeper.ts";
import { chance } from "../post/member.ts";
import { Time } from "../post/time.ts";
import { Random } from "../random.ts";
import { MemoryDisk } from "../store/disk.ts";
import { peopleOf, type People, type Person } from "./people.ts";

export const SECOND = 1_000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** Nobody answers there. */
const NOWHERE = nodesWith({ nodes: ["http://127.0.0.1:1", "http://127.0.0.1:1"], limits: ROOMY });

/** Whose computer it is. */
export type Somebody = Pick<Person, "name">;

export class Relays {
  readonly time = new Time();
  readonly random: () => number;
  readonly keepers: readonly Keeper[];
  /** Whose computers have no network now. */
  readonly #offline = new Set<Somebody>();
  /** So far somebody's date is off, in milliseconds. */
  readonly off = new Map<Somebody, number>();
  /** What's looked at whenever anything may have happened. */
  readonly watches: (() => void)[] = [];
  /** How a program's own part of all this ends, and its connections alone. */
  readonly #ends = new Map<Somebody, () => void>();
  readonly #cuts = new Map<Somebody, () => void>();
  readonly #sleepers = new Map<Somebody, { since: number | null; lost: number; readonly waiting: (() => void)[] }>();
  readonly #chain: Chain;
  /** Calls to the nodes that haven't come back yet. */
  #calls = 0;
  #last = { date: 0, at: 0 };

  constructor(chain: Chain, seed = 1) {
    this.#chain = chain;
    this.random = chance(seed);
    this.keepers = [0, 1, 2].map(
      (i) => new Keeper(`wss://${i}.relay.example/`, this.time, () => Math.floor(this.date() / SECOND), () => 50 + this.random() * 100),
    );
  }

  /** The date, in milliseconds: it goes on as time passes, and is always some seconds after the newest block. */
  readonly date = (): number => {
    const at = this.time.now();
    const newest = Number(this.#chain.blocks.at(-1)!.header.timestamp) + 4 * SECOND;
    this.#last = { date: Math.max(newest, this.#last.date + at - this.#last.at), at };
    return this.#last.date;
  };

  /** What one program has of all this from its start on, until it's killed. */
  readonly own = (person: Somebody): Own => {
    let isDead = false;
    let lines: { readonly cut: () => void }[] = [];
    const cut = (): void => {
      for (const line of lines) line.cut();
      lines = [];
    };
    this.#cuts.set(person, cut);
    this.#ends.set(person, () => {
      isDead = true;
      cut();
    });
    return {
      random: this.random,
      clock: this.#clockOf(person),
      dial: (address, ears) => {
        if (isDead || this.#offline.has(person)) {
          this.time.after(5, ears.closed);
          return { send: () => {}, ping: () => {}, hold: () => {}, release: () => {}, cut: () => {} };
        }
        const line = this.keepers.find((keeper) => keeper.address === address)!.dial(address, ears);
        lines.push(line);
        return line;
      },
    };
  };

  /** The clock that this person's timers go by. While their computer sleeps it stands still, or the timers wait at least. */
  #clockOf(person: Somebody): Clock {
    const sleeper = this.#sleepers.get(person) ?? { since: null, lost: 0, waiting: [] };
    this.#sleepers.set(person, sleeper);
    const now = (): number => (sleeper.since ?? this.time.now()) - sleeper.lost;
    return {
      now,
      after: (milliseconds, what) => {
        const due = now() + milliseconds;
        let isOff = false;
        const run = (): void => {
          if (isOff) return;
          if (sleeper.since !== null) sleeper.waiting.push(run);
          // Sums of such numbers are a little off, and with nothing in between time wouldn't go on.
          else if (due - now() > 0.001) this.time.after(due - now(), run);
          else what();
        };
        this.time.after(milliseconds, run);
        return () => void (isOff = true);
      },
    };
  }

  clocks(person: Somebody): Clocks {
    const { now } = this.#clockOf(person);
    return { now: () => this.date() + (this.off.get(person) ?? 0), passed: now };
  }

  /** Their computer sleeps: nothing runs there, and its connections end without a word. */
  sleep(person: Somebody): void {
    this.#sleepers.get(person)!.since = this.time.now();
    this.#cuts.get(person)!();
  }

  /** It wakes up. On Linux the clock for timers stood still meanwhile, on Windows it went on. */
  wake(person: Somebody, stoodStill: boolean): void {
    const sleeper = this.#sleepers.get(person)!;
    if (stoodStill) sleeper.lost += this.time.now() - sleeper.since!;
    sleeper.since = null;
    for (const run of sleeper.waiting.splice(0)) run();
  }

  /** Their network goes, and the connections with it, or it comes back. */
  network(person: Somebody, isThere: boolean): void {
    if (isThere) return void this.#offline.delete(person);
    this.#offline.add(person);
    for (const keeper of this.keepers) keeper.hangUp();
  }

  /** The nodes for one program. */
  nodes(person: Somebody, nodes: Nodes): Nodes {
    const counted = Object.keys(nodes).map((name) => [
      name,
      async (...asked: unknown[]): Promise<unknown> => {
        this.#calls += 1;
        try {
          return await Reflect.apply((this.#offline.has(person) ? NOWHERE : nodes)[name as keyof Nodes], undefined, asked);
        } finally {
          this.#calls -= 1;
        }
      },
    ]);
    return Object.fromEntries(counted) as Nodes;
  }

  /** The program that runs now never reaches anybody again. Its disk and its nodes are another matter (`life.ts`). */
  kill(person: Somebody): void {
    this.#ends.get(person)?.();
  }

  /** Lets time pass, with everything that's due in it. It stands still while a node is asked. */
  async pass(milliseconds: number, until: () => boolean = () => false): Promise<void> {
    const end = this.time.now() + milliseconds;
    for (;;) {
      do await nextTurn();
      while (this.#calls > 0);
      for (const watch of this.watches) watch();
      if (this.time.now() >= end || until()) return;
      await this.time.pass(end - this.time.now(), () => this.#calls > 0 || until());
    }
  }

  /** Comes back so much later. Time has to pass meanwhile. */
  wait(milliseconds: number): Promise<void> {
    return new Promise((resolve) => void this.time.after(milliseconds, resolve));
  }

  /** Lets time pass until this is done. */
  async during<T>(work: Promise<T>): Promise<T> {
    let isDone = false;
    const done = work.finally(() => (isDone = true));
    done.catch(() => {});
    while (!isDone) await this.pass(20, () => isDone);
    return done;
  }
}

/** A group whose members have the delivery in their programs. */
export interface Village extends People {
  readonly chain: Chain;
  /** The group's money at the beginning: one cell for each amount. */
  readonly cash: Transaction;
  readonly nodes: readonly [MockNode, MockNode];
  readonly relays: Relays;
  /** Faults that nobody has thought of: each program's log. */
  readonly faults: string[];
  /** Each of them looks, all at the same time. */
  readonly look: (...who: readonly Person[]) => Promise<void>;
  /** Their programs go on as they do by themselves: they look every minute, and there are new blocks. */
  readonly goOn: (minutes: number, who: readonly Person[], until?: () => boolean) => Promise<void>;
  /** Their programs end as somebody ends them, all at the same time. */
  readonly close: (...who: readonly Person[]) => Promise<void>;
}

export async function villageOf(
  t: TestContext,
  { settings = groupOf(), amounts = [1000], seed = 1 }: { readonly settings?: GroupSettings; readonly amounts?: readonly number[]; readonly seed?: number } = {},
): Promise<Village> {
  const chain = new Chain();
  // The group was made a month ago, so its first items are nothing new.
  chain.late = AT + 30 * DAY - Number(chain.blocks[0]!.header.timestamp);
  const cash = money(amounts, settings.lock);
  chain.land(cash).mine(30);
  const { one, other, nodes } = await two(chain);
  const relays = new Relays(chain, seed);
  const faults: string[] = [];
  const content = groupContent(settings, { relays: relays.keepers.map(({ address }) => address) });
  const all: Person[] = [];
  // Whatever still runs at the end is closed while time passes: a slow disk needs it.
  t.after(() => relays.during(Promise.all(all.map(({ running }) => running?.close()))));
  const people = await peopleOf(t, chain, nodes, settings, (seat) => new MemoryDisk(new Random(seed * 10 + seat)), content, relays.own);
  all.push(...people.people);
  const running = (who: readonly Person[]): Running[] =>
    who.map(({ name, running }) => {
      assert.ok(running !== null, `${name}'s program runs`);
      return running;
    });
  t.after(() => assert.deepEqual(faults, []));
  const look = async (...who: readonly Person[]): Promise<void> => void (await relays.during(Promise.all(running(who).map((each) => each.look()))));
  return {
    ...people,
    chain,
    cash,
    nodes: [one, other],
    relays,
    faults,
    start: (person, change = (outside: Outside) => outside) =>
      relays.during(
        people.start(person, (outside) =>
          change({
            ...outside,
            nodes: relays.nodes(person, outside.nodes),
            clocks: relays.clocks(person),
            log: (line) => faults.push(`${person.name}: ${line}`),
          }),
        ),
      ),
    look,
    goOn: async (minutes, who, until = () => false) => {
      for (let i = 0; i < minutes && !until(); i += 1) {
        chain.mine(7);
        await relays.pass(MINUTE, until);
        await look(...who);
      }
    },
    close: async (...who) => {
      await relays.during(Promise.all(running(who).map((each) => each.close())));
      for (const person of who) person.running = null;
    },
  };
}
