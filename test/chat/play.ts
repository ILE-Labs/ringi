// Members whose Ringis tell the chat, each opened and closed on its own, and one chat that writes down what it hears.
// No time passes but when a test says so.

import assert from "node:assert/strict";

import { Chat } from "../../src/chat/chat.ts";
import { postsFor, type Known, type Post } from "../../src/chat/posts.ts";
import type { Webhook } from "../../src/chat/discord.ts";
import type { Message, Sent } from "../../src/chat/send.ts";
import type { Item, Written } from "../../src/group/items.ts";
import type { Answer } from "../../src/group/answer.ts";
import { PAUSES, type Pace } from "../../src/program/loop.ts";
import { whenOf } from "../../src/words/group/when.ts";
import type { Ringi } from "../group/stage.ts";
import { Heard } from "./heard.ts";

export const [SECOND, MINUTE, HOUR, DAY] = [1_000, 60_000, 3_600_000, 86_400_000];

export const POSTED: Sent = { outcome: "posted", rest: 0 };

/** Comes back when everything has gone on that doesn't wait for time to pass. */
const settled = () => new Promise<void>((resolve) => void setImmediate(resolve));

/** One message that was sent, and what became of it. */
export interface Said extends Message {
  readonly by: Home;
  readonly at: number;
  readonly webhook: Webhook;
  readonly outcome: Sent["outcome"];
}

/** One member's computer: what's on its disk, and the part for the chat while Ringi is open. */
export class Home {
  readonly play: Play;
  readonly ringi: Ringi;
  chat: Chat | null = null;
  /** What its disk holds about a webhook that's gone, and whether anything new goes onto it. */
  gone: unknown = null;
  canSave = true;
  /** Whether it has written as much as one can. */
  isFull = false;
  /** Whether the relays answer. */
  hasRelays = true;
  /** Its clock is wrong by so much, and shows the time of this place. */
  off = 0;
  zone = "UTC";
  /** What becomes of its messages, one after the other. After the last of these it's what `sends` says. */
  readonly answers: (Sent | Promise<Sent>)[] = [];
  sends: (webhook: Webhook, message: Message) => Promise<Sent> = async () => POSTED;
  /** So long it takes until its program hears what became of a message. Everything else goes on meanwhile. */
  takes = 0;
  /** Its computer goes off after the next message, before anything is written down. */
  isCrashing = false;
  #heard: number | null = null;
  #isDeaf = false;
  #looked = -Infinity;
  #seen = "";
  #answer: Answer | null = null;

  constructor(play: Play, ringi: Ringi) {
    this.play = play;
    this.ringi = ringi;
  }

  /** What its program knows by its last look. */
  get known(): Known {
    const silent = { about: "relays", reason: "relays.silent", sentence: "" } as const;
    const answer = this.#answer === null || !this.isFull ? this.#answer : { ...this.#answer, group: { ...this.#answer.group, full: [this.ringi.key] } };
    return { answer, heard: this.#heard, isAllHere: true, onlyHere: this.onlyHere, troubles: this.#isDeaf ? [silent] : [] };
  }

  /** What it would tell the chat by what it knows, if nobody else did. */
  get posts(): readonly Post[] {
    return postsFor(this.known, this.ringi.items.values(), whenOf(this.play.now + this.off, this.zone));
  }

  // What's between it and the others. Here there's one relay, which has everything at once.

  protected hears(): boolean {
    if (this.hasRelays) this.ringi.hears(...this.play.stage.items.values());
    return this.hasRelays;
  }

  gives(item: Item): void {
    this.play.stage.items.set(item.id, item);
  }

  get onlyHere(): ReadonlySet<string> {
    return new Set();
  }

  /** By the clock that never jumps. */
  protected get passed(): number {
    return this.play.now;
  }

  protected get pace(): Pace {
    return this.chat?.isDue() ? "soon" : "later";
  }

  open(): this {
    const { play, ringi } = this;
    this.#heard = null;
    this.#answer = null;
    this.#seen = "";
    this.#looked = -Infinity;
    this.chat = new Chat({
      facts: () => this.known,
      items: () => ringi.items.values(),
      key: ringi.key,
      write: (content): Written => {
        if (this.isCrashing) throw new Error("the computer went off");
        const item = play.stage.tools.write({ type: "told", group: play.stage.id, content }, ringi.person, play.now + this.off);
        return { outcome: "written", item, text: "" };
      },
      add: async ({ item }) => {
        if (!this.canSave) return { outcome: "can't", reason: "disk.full", sentence: "" };
        ringi.hears(item);
        this.gives(item);
        return { outcome: "kept" };
      },
      clocks: { now: () => play.now + this.off, passed: () => this.passed },
      send: async (webhook, message) => {
        const at = play.now;
        assert(play.said.at(-500)?.at !== at, "it never stops sending");
        const sent = await (this.answers.shift() ?? this.sends(webhook, message));
        play.said.push({ ...message, by: this, at, webhook, outcome: sent.outcome });
        if (this.takes > 0) await play.after(this.takes);
        return sent;
      },
      gone: this.gone,
      note: async (gone) => void (this.gone = this.canSave ? gone : this.gone),
      zone: this.zone,
    });
    return this;
  }

  /** One look, as the program does it: first the others are asked, and the nodes, and then it's the chat's turn. */
  async look(): Promise<void> {
    const { play, ringi, chat } = this;
    assert(chat !== null, "it's open");
    this.#isDeaf = !this.hears();
    if (!this.#isDeaf) this.#heard = play.now + this.off;
    // Nothing else changes the answer here.
    const seen = `${ringi.items.size} ${play.stage.chain.tip} ${ringi.nodes().map((node) => node?.tip)} ${ringi.byHand.length}`;
    if (seen !== this.#seen) this.#answer = ringi.look();
    this.#seen = seen;
    this.#looked = play.now;
    try {
      const looks = chat.look();
      await (this.takes > 0 ? Promise.race([looks, settled()]) : looks);
    } catch (error) {
      if (!this.isCrashing) throw error;
      this.isCrashing = false;
      this.chat = null;
    }
  }

  /** Every ten seconds the program asks itself whether it's time for a look. */
  async asksItself(): Promise<void> {
    if (this.chat !== null && this.play.now - this.#looked >= PAUSES[this.pace]) await this.look();
  }
}

export class Play extends Heard {
  readonly homes: readonly Home[];
  readonly said: Said[] = [];

  constructor(staging: ConstructorParameters<typeof Heard>[0] = {}) {
    super(staging);
    this.homes = this.stage.ringis.map((ringi) => this.homeOf(ringi));
  }

  protected homeOf(ringi: Ringi): Home {
    return new Home(this, ringi);
  }

  get now(): number {
    return this.stage.now;
  }

  /** The homes of Kai, Lin, Sam and Rui. */
  get four(): readonly [Home, Home, Home, Home] {
    return this.homes as unknown as readonly [Home, Home, Home, Home];
  }

  readonly #later = new Set<{ readonly at: number; readonly what: () => void }>();
  /** Comes back once so much time has passed. */
  after(time: number): Promise<void> {
    return new Promise((what) => void this.#later.add({ at: this.now + time, what }));
  }

  /** So much time passes. Whoever has Ringi open has it look now and then. */
  async passes(time: number): Promise<void> {
    for (const end = this.now + time; ; this.stage.now += PAUSES.soon) {
      for (const due of this.#later) if (due.at <= this.now && this.#later.delete(due)) due.what();
      await settled();
      for (const home of this.homes) await home.asksItself();
      if (this.now >= end) return;
    }
  }

  /** What the chat has taken since the last time that somebody asked for this. */
  #read = 0;
  hears(): Said[] {
    const all = this.said.slice(this.#read).filter(({ outcome }) => outcome === "posted");
    this.#read = this.said.length;
    return all;
  }
}
