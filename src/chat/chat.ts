// Tells the group's chat what it should hear. Several members can have Ringi open, and one of them is enough. So they
// take turns, in the same order on every computer: whoever has told the chat writes down that it was told, and if
// nobody has, the next one does it.

import { createHash } from "node:crypto";

import type { Item, Newer, Refusal, Written } from "../group/items.ts";
import type { Contents } from "../group/types.ts";
import type { Cannot, Kept } from "../program/group.ts";
import type { Clocks } from "../program/outside.ts";
import { CHAT_TROUBLES } from "../words/group/chat.ts";
import { whenOf } from "../words/group/when.ts";
import { calledIn, contentOf, webhookOf, type Webhook } from "./discord.ts";
import { LIMITS } from "./limits.ts";
import { postsFor, type Known, type Post } from "./posts.ts";
import type { Message, Sent } from "./send.ts";

/** Everything that this part needs of the program and of the world. */
export interface Outside {
  /** Where everything stands by the program's last look. */
  readonly facts: () => Known;
  /** Every item that this program has. */
  readonly items: () => Iterable<Item | Newer>;
  /** This program's message key. */
  readonly key: string;
  readonly write: (told: Contents["told"]) => Written | Refusal;
  readonly add: (item: Written) => Promise<Kept | Cannot>;
  readonly clocks: Clocks;
  /** Sends one message to a webhook. It never throws, and it comes back in time (`send.ts`). */
  readonly send: (webhook: Webhook, message: Message) => Promise<Sent>;
  /** What was last noted on this computer's disk about a webhook that's gone. It doesn't give away the address. */
  readonly gone: unknown;
  readonly note: (gone: string) => Promise<unknown>;
  /** For tests. Without one it's this computer's own. */
  readonly zone?: string;
}

/** What's wrong with the chat itself, for the page. */
export interface ChatTrouble {
  readonly reason: keyof typeof CHAT_TROUBLES;
  readonly sentence: string;
}

const hashOf = (text: string): string => createHash("sha256").update(text).digest("hex");
const markOf = ({ id, token }: Webhook): string => hashOf(`${id} ${token}`).slice(0, 16);
const nameOf = ({ state, reminder }: Pick<Post, "state" | "reminder">): string => `${state} ${reminder}`;

/**
 * How long this program leaves a message to the others that come before it. The first is the one whose own item led to it:
 * that one is surely open. The others come in an order that's as good as random, and the same for everybody.
 */
export function waitFor({ request, state, from }: Pick<Post, "request" | "state" | "from">, key: string, keys: readonly string[]): number {
  const rank = (one: string): string => (one === from ? "" : hashOf(`${state} ${one}`));
  const before = keys.filter((one) => rank(one) < rank(key)).length;
  // What explains a payment may still be on its way. A false alarm is worse than one that comes a minute late.
  const turns = request === null ? before + 1 : before;
  return turns * Math.min(LIMITS.turn, LIMITS.turns / Math.max(1, keys.length - 1));
}

export class Chat {
  readonly #outside: Outside;
  /** The webhook that all of this is about, up to the next empty line. */
  #mark = "";
  /** From when on each message is this program's to tell, by the clock that never jumps. */
  #due = new Map<string, number>();
  /**
   * Before when a message isn't sent again: it may be in the chat, or Discord hasn't taken it. This stands apart, because
   * what's due is forgotten while no relay answers.
   */
  readonly #again = new Map<string, number>();
  /** Nothing is sent before this moment. */
  #until = -Infinity;
  /** How often in a row the chat couldn't be reached. */
  #tries = 0;
  #trouble: "chat.silent" | "chat.full" | null = null;
  /** The messages that Discord hasn't taken. */
  readonly #refused = new Set<string>();

  /** The last webhook that turned out to be gone. */
  #gone: unknown;
  /**
   * What this program has told since it was started. It never tells that again, even if it can't write it down. Until it
   * has, this holds what there is to write.
   */
  readonly #told = new Map<string, Contents["told"] | null>();
  /** How often it has sent each message that may be in the chat, though no answer says so. */
  readonly #unsure = new Map<string, number>();
  #looking: Promise<void> | null = null;
  #isClosed = false;

  constructor(outside: Outside) {
    this.#outside = outside;
    this.#gone = outside.gone;
  }

  /** Tells the chat whatever is this program's to tell. The program calls it after each of its own looks. */
  look(): Promise<void> {
    return (this.#looking ??= this.#lookOnce().finally(() => void (this.#looking = null)));
  }

  /** Whether it's time for a message. The program should look then, and hear first whether somebody else has told it. */
  isDue(): boolean {
    return this.#due.size > 0 && this.#outside.clocks.passed() >= Math.max(this.#until, Math.min(...this.#due.values()));
  }

  /** What's wrong with the chat, if anything is. */
  trouble(): ChatTrouble | null {
    const { facts, clocks, zone } = this.#outside;
    const { answer } = facts();
    const address = answer?.outcome === "worked out" ? answer.group.chat : null;
    if (address === null) return null;
    const webhook = webhookOf(address);
    if (webhook === null) return { reason: "chat.form", sentence: CHAT_TROUBLES["chat.form"]() };
    if (this.#gone === markOf(webhook)) return { reason: "chat.gone", sentence: CHAT_TROUBLES["chat.gone"]({ end: webhook.token.slice(-4) }) };
    const waiting = [...this.#due.keys()];
    const reason = this.#trouble ?? (waiting.some((name) => this.#refused.has(name)) ? "chat.refused" : null);
    // While there's nothing to tell, nobody knows whether it's still so.
    if (reason === null || waiting.length === 0) return null;
    if (reason !== "chat.full") return { reason, sentence: CHAT_TROUBLES[reason]() };
    const [now, left] = [clocks.now(), this.#until - clocks.passed()];
    if (left < LIMITS.turn) return null;
    const { days, clock, moment } = whenOf(now + left, zone);
    return { reason, sentence: CHAT_TROUBLES[reason]({ until: (days(now) === 0 ? clock : moment)(now + left) }) };
  }

  /** Begins nothing more. If a message is on its way, this waits until it's written down that it was told. */
  async close(): Promise<void> {
    this.#isClosed = true;
    await this.#looking;
  }

  async #lookOnce(): Promise<void> {
    if (this.#isClosed) return;
    for (const [name, told] of this.#told) if (told !== null) await this.#write(name, told);
    for (let next = this.#next(); next !== null; next = this.#next()) await this.#tell(next);
  }

  /** The next message that's this program's to tell now, by where everything stands at this moment. */
  #next(): { readonly webhook: Webhook; readonly post: Post } | null {
    const { facts, items, key, clocks, zone } = this.#outside;
    const known = facts();
    const group = known.answer?.outcome === "worked out" ? known.answer.group : null;
    const webhook = webhookOf(group?.chat ?? "");
    const mark = webhook === null ? "" : markOf(webhook);
    if (mark !== this.#mark) {
      this.#mark = mark;
      this.#due.clear();
      this.#again.clear();
      [this.#until, this.#tries, this.#trouble] = [-Infinity, 0, null];
    }
    const keys = group?.members.flatMap(({ keys }) => keys) ?? [];
    // What a program writes counts for nobody if it isn't in the group, or if it has written too much.
    const counts = keys.includes(key) && group?.full.includes(key) === false;
    const isOpen = !this.#isClosed && counts && webhook !== null && mark !== this.#gone;
    const posts = isOpen ? postsFor(known, items(), whenOf(clocks.now(), zone)).filter((post) => !this.#told.has(nameOf(post))) : [];
    const passed = clocks.passed();
    const dueAt = (post: Post): number => Math.max(this.#due.get(nameOf(post)) ?? passed + waitFor(post, key, keys), this.#again.get(nameOf(post)) ?? -Infinity);
    this.#due = new Map(posts.map((post) => [nameOf(post), dueAt(post)]));
    if (webhook === null || passed < this.#until) return null;
    const post = posts.find((each) => passed >= (this.#due.get(nameOf(each)) as number));
    return post === undefined ? null : { webhook, post };
  }

  async #tell({ webhook, post }: { readonly webhook: Webhook; readonly post: Post }): Promise<void> {
    const { send, clocks, note } = this.#outside;
    const { request, state, reminder, words } = post;
    const name = nameOf(post);
    const told = { ...(request === null ? {} : { request }), state, reminder };
    const sent = await send(webhook, { content: contentOf(words), calls: calledIn(words) });
    const passed = clocks.passed();
    switch (sent.outcome) {
      case "posted":
        [this.#until, this.#tries, this.#trouble] = [passed + sent.rest, 0, null];
        return this.#write(name, told);
      case "wait":
        [this.#until, this.#tries, this.#trouble] = [passed + sent.rest, 0, "chat.full"];
        return;
      case "gone":
        this.#gone = markOf(webhook);
        await note(markOf(webhook));
        return;
      case "refused":
        // It may be this message only, and the next one is taken.
        this.#again.set(name, passed + LIMITS.refused);
        this.#refused.add(name);
        [this.#tries, this.#trouble] = [0, null];
        return;
      case "silent":
        this.#until = passed + Math.min(LIMITS.retry.most, LIMITS.retry.first * 2 ** this.#tries);
        this.#tries += 1;
        this.#trouble = "chat.silent";
        return;
      case "unsure": {
        const times = this.#unsure.get(name) ?? 0;
        const pause = LIMITS.unsure[times];
        // It may have called people often enough. Now it counts as told, so that the others don't begin anew.
        if (pause === undefined) return this.#write(name, told);
        this.#unsure.set(name, times + 1);
        this.#again.set(name, passed + pause);
        this.#trouble = "chat.silent";
      }
    }
  }

  /** First the chat hears of it, and only then this is written. A crash in between tells it twice, and never not at all. */
  async #write(name: string, told: Contents["told"]): Promise<void> {
    this.#told.set(name, told);
    const written = this.#outside.write(told);
    if (written.outcome === "refused" || (await this.#outside.add(written)).outcome === "kept") this.#told.set(name, null);
  }
}
