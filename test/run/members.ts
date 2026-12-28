// Rui, who has no key, Lin and Kai, each with a program of their own on this computer (`whole.ts`) and nothing of Ringi's on
// it yet. Nodes, relays and the chat are here too (`around.ts`), and Neuron is a scripted one with test keys.

import assert from "node:assert/strict";
import { fork, type ChildProcess } from "node:child_process";
import { writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import type { View } from "../../src/program/calls.ts";
import type { Running } from "../../src/program/run.ts";
import type { SetupCalls } from "../../src/program/setup-calls.ts";
import type { Chain } from "../chain/node.ts";
import type { MockChat } from "../chat/mock.ts";
import type { Opened } from "../neuron/scripted.ts";
import { FILE, ask as askFor, enter, type Headers } from "../program/browser.ts";
import { isPacked } from "../program/started.ts";
import type { Loose } from "../vectors.ts";
import { strangers, type Around, type Place } from "./around.ts";
import { openFor, type Person } from "./people.ts";
import type { Word } from "./whole.ts";

/** If nothing has changed for so long, nothing will. */
const LONG = 5 * 60_000;
export const WINDOWS = process.platform === "win32";

/** One of the three: their program can be started and ended again and again. */
export class Member {
  readonly person: Person;
  readonly around: Around;
  /** Empty until they've set it up, or have pasted a line. */
  group = "";
  readonly logged: string[] = [];
  #child: ChildProcess | undefined;
  #page: { readonly port: number; readonly origin: string; readonly headers: Headers } | undefined;
  #link: ((link: string) => void) | undefined;

  constructor(person: Person, around: Around) {
    [this.person, this.around] = [person, around];
  }

  get isThere(): boolean {
    return this.#child !== undefined;
  }

  /** It's there once a browser has come in with its link. */
  async start(): Promise<void> {
    const child = fork(new URL("./whole.ts", import.meta.url), { execArgv: isPacked ? [`--import=${new URL("../packed.ts", import.meta.url).href}`] : [] });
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

  /** What the pages for groups ask, for setting up and joining one. */
  async setup<Name extends keyof SetupCalls>(name: Name, question: Parameters<SetupCalls[Name]>[0], file?: Uint8Array): Promise<Loose> {
    const { origin, port, headers } = this.#page!;
    const answer = await askFor(port, { method: "POST", path: `/api/${name}`, headers: headers({ ...FILE, Origin: origin }), body: file ?? JSON.stringify(question) });
    assert.equal(answer.status, 200, answer.body);
    return JSON.parse(answer.body);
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

export async function until<T>(what: string | (() => string), look: () => Promise<T | null | undefined | false>): Promise<T> {
  for (const end = Date.now() + LONG; ; await sleep(100)) {
    const seen = await look();
    if (seen !== null && seen !== undefined && seen !== false) return seen;
    assert.ok(Date.now() < end, `it never came: ${typeof what === "string" ? what : what()}`);
  }
}

/**
 * What the chat heard, each message once. Whoever is closed well has written down what they told it, so nobody's program
 * says the same thing twice. Two programs can, if the turn of the second comes before it has heard of the first. That
 * takes a minute in life and three seconds here, and only on Linux is GitHub's machine quick enough for it.
 */
export function heardBy({ shown }: MockChat, isQuick = process.platform === "linux"): readonly string[] {
  const said = shown.map(({ by = assert.fail(), content }) => `${by}: ${content}`);
  assert.equal(new Set(said).size, said.length, said.join("\n"));
  const texts = [...new Set(shown.map(({ content }) => content))];
  if (isQuick) assert.equal(texts.length, shown.length, said.join("\n"));
  return texts;
}

export interface Together extends Place {
  readonly lin: Member;
  readonly kai: Member;
  readonly rui: Member;
  readonly all: readonly Member[];
}

/** The three of them. Their programs don't run yet, and they have no group. */
export async function membersOf(t: TestContext): Promise<Together> {
  const { home, people, ...place } = await strangers(t);
  const [lin, kai, rui] = [people.lin, people.kai, people.rui].map((person) => new Member(person, place.aroundOf(person))) as [Member, Member, Member];
  const all = [lin, kai, rui];
  t.after(async () => {
    await Promise.all(all.map((member) => member.end("kill")));
    await rm(home, { recursive: true, force: true, maxRetries: 5 });
    for (const { person, logged } of all) assert.deepEqual(logged, [], `${person.name}'s program has noted no fault`);
  });
  return { ...place, lin, kai, rui, all };
}

/** The payment's file, opened in this member's Neuron. */
export function inNeuron({ person }: Member, request: string, file: string, { chain, settings }: Together): Opened {
  const lies = { program: { facts: () => ({ atNeuron: [{ request, file }] }) } } as unknown as Running;
  return openFor({ ...person, running: lies }, request, settings, chain);
}
/** Signs in Neuron's window. Whoever is last sends the payment there. */
export function confirms({ person: { signHere } }: Member, neuron: Opened, { chain }: Together): boolean {
  if (neuron.button === "Sign & Broadcast") return "result" in chain.send(neuron.confirm() as Parameters<Chain["send"]>[0]);
  // Neuron names its files so (services/offline-sign.ts), and its window may open in "Sign here".
  writeFileSync(join(signHere, `transaction_${Date.now()}.json`), neuron.signAndExport());
  return true;
}
