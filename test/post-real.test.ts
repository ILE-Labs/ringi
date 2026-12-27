// The relay in these tests, held against a real one: both get the same messages, and have to answer the same. For that,
// a real relay has to run on this computer: strfry 1.1.3 or 1.1.4 with its usual settings and nothing in it yet.
// REAL=ws://127.0.0.1:7777/ node --test test/post-real.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";
import { WebSocket } from "ws";

import { publicKeyOf, sign, type NostrEvent } from "../src/nostr/event.ts";
import { KEPT, PASSING } from "../src/post/wrap.ts";
import { openFront } from "./post/front.ts";

const REAL = process.env["REAL"];

const secret = new Uint8Array(32).fill(7);
const [reader, stranger] = [new Uint8Array(32).fill(8), new Uint8Array(32).fill(9)].map(publicKeyOf) as [string, string];
const now = (): number => Math.floor(Date.now() / 1_000);

interface More {
  readonly kind?: number;
  readonly to?: string;
  readonly content?: string;
}
/** An event for somebody that says it's so many seconds old. */
const made = (age: number, { kind = KEPT, to = reader, content = "x" }: More = {}): NostrEvent =>
  sign({ created_at: now() - age, kind, tags: [["p", to]], content }, secret);

/** What makes one that has exactly so many bytes. */
const ofSize = (bytes: number): More => ({ content: "y".repeat(bytes - JSON.stringify(made(5, { content: "" })).length) });

type Message = readonly unknown[];

/** A connection that keeps what comes until somebody asks for it. */
class Line {
  readonly #socket: WebSocket;
  #came: Message[] = [];
  #look = (): void => {};

  constructor(address: string) {
    this.#socket = new WebSocket(address, { perMessageDeflate: false });
    this.#socket.on("message", (data) => {
      this.#came.push(JSON.parse(String(data)) as Message);
      this.#look();
    });
  }

  async opened(): Promise<this> {
    await new Promise<void>((resolve, reject) => this.#socket.once("open", () => resolve()).once("error", reject));
    return this;
  }

  /** Says something, and gives back all that comes, up to the first one that ends it. */
  async say(message: Message | undefined, isLast: (message: Message) => boolean): Promise<readonly Message[]> {
    if (message !== undefined) this.#socket.send(JSON.stringify(message));
    for (;;) {
      const at = this.#came.findIndex(isLast);
      if (at >= 0) return this.#came.splice(0, at + 1);
      await new Promise<void>((resolve) => (this.#look = resolve));
    }
  }

  hand(what: NostrEvent): Promise<readonly Message[]> {
    return this.say(["EVENT", what], ([type, id]) => type === "OK" && id === what.id);
  }

  ask(name: string, filter: object): Promise<readonly Message[]> {
    return this.say(["REQ", name, filter], ([type, about]) => (type === "EOSE" || type === "CLOSED") && about === name);
  }

  close(): void {
    this.#socket.terminate();
  }
}

/** Everything that a relay says to the same messages, with names instead of events. */
async function talk(address: string): Promise<readonly string[]> {
  const names = new Map<string, string>();
  const event = (name: string, age: number, more?: More): NostrEvent => {
    const one = made(age, more);
    names.set(one.id, name);
    return one;
  };
  const log: string[] = [];
  const write = (what: string, came: readonly Message[]): void => {
    for (const [type, ...rest] of came) {
      const said = rest.map((part) => names.get((part as NostrEvent)?.id ?? part) ?? (type === "NOTICE" ? "..." : JSON.stringify(part)));
      log.push(`${what} -> ${String(type)} ${said.join(" ")}`);
    }
  };
  const line = await new Line(address).opened();
  const start = now();
  const first = event("the first", 60);
  write("the first", await line.hand(first));
  const others: Readonly<Record<string, readonly [age: number, more?: More]>> = {
    "890 seconds ahead": [-890],
    "2,000 seconds ahead": [-2_000],
    "nearly three years old": [94_600_000],
    "more than three years old": [94_609_000],
    passing: [0, { kind: PASSING }],
    "passing, 5 minutes ahead": [-300, { kind: PASSING }],
    "passing, 70 seconds old": [70, { kind: PASSING }],
    "65,536 bytes": [5, ofSize(65_536)],
    "65,537 bytes": [5, ofSize(65_537)],
    "for a stranger": [50, { to: stranger }],
  };
  for (const [name, [age, more]] of Object.entries(others)) write(name, await line.hand(event(name, age, more)));
  write("the first once more", await line.hand(first));

  const mine = { kinds: [KEPT], "#p": [reader] };
  const passing = { kinds: [PASSING], "#p": [reader] };
  write("passing ones, a little later", await line.ask("page", { ...passing, since: start - 600, limit: 500 }));

  // More than a relay gives at once: five for each second.
  for (let i = 0; i < 520; i += 1) {
    await line.hand(event(`one of many, ${i}`, now() - start + 1_000 + Math.floor(i / 5), { content: `${i}` }));
  }
  const pages = {
    "by its id": { ids: [first.id] },
    "by two ids, one of them unknown": { ids: ["ab".repeat(32), first.id] },
    "the newest": { ...mine, limit: 1 },
    "without a limit": { ...mine, until: start - 1_000 },
    "five hundred": { ...mine, until: start - 1_000, limit: 500 },
    "a thousand": { ...mine, until: start - 1_000, limit: 1_000 },
    "up to a second in between": { ...mine, until: start - 1_050, limit: 12 },
    "from a second on": { ...mine, since: start - 1_002, until: start - 1_000 },
    "nothing that old": { ...mine, until: start - 95_000_000, limit: 500 },
    "of nobody": { kinds: [KEPT], "#p": ["cd".repeat(32)], limit: 500 },
  };
  for (const [name, filter] of Object.entries(pages)) write(name, await line.ask("page", filter));

  // Somebody else listens, to what's kept and to what passes, and hears nothing of a stranger's.
  const listener = await new Line(address).opened();
  await listener.ask("kept", { ...mine, limit: 1 });
  await listener.ask("passing", { ...passing, limit: 1 });
  await line.hand(event("a new one", 40));
  await line.hand(event("a new one for a stranger", 39, { to: stranger }));
  const last = event("a new passing one", 1, { kind: PASSING });
  await line.hand(last);
  const heard = await listener.say(undefined, ([type, , what]) => type === "EVENT" && (what as NostrEvent).id === last.id);
  write("heard, in some order", [...heard].sort((a, b) => String(a[1]).localeCompare(String(b[1]))));
  line.close();
  listener.close();
  return log;
}

test("the relay in the tests answers as a real one does", { skip: REAL === undefined && "no real relay was named" }, async (t) => {
  const front = await openFront();
  t.after(front.close);
  const real = await talk(REAL!);
  assert.deepEqual(await talk(front.keeper.address), real);
  t.diagnostic(`${real.length} answers, all the same`);
  for (const answer of real.slice(0, 16)) t.diagnostic(answer);
});
