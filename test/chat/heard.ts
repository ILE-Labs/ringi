// A group whose chat hears of everything: the people of a stage, and what's told after each thing that they do. All of
// it comes from real answers of the rules.

import assert from "node:assert/strict";

import type { Item } from "../../src/group/items.ts";
import type { Contents, Seat } from "../../src/group/types.ts";
import type { Words } from "../../src/program/calls.ts";
import { contentOf } from "../../src/chat/discord.ts";
import { postsFor, type Known, type Post } from "../../src/chat/posts.ts";
import type { Called } from "../../src/words/group/chat.ts";
import { whenOf } from "../../src/words/group/when.ts";
import { groupOf } from "../chain.ts";
import { Stage, type Ringi, type Staging } from "../group/stage.ts";

/** Nobody has such a number: it's larger than any that Discord can give. */
export const numberOf = (seat: number): string => `${99_999_999_999_999_999_900n + BigInt(seat)}`;
/** The address of a webhook that nobody has. Nothing in here ever asks for it. */
export const webhook = (token = "none-0123456789_abcdefWXYZ", host = "discord.com"): string => ["https:/", host, "api", "webhooks", numberOf(99), token].join("/");

/** Kai, Lin and Sam hold the keys, and two of them have to sign. Rui can only ask. */
export const seatsOf = (names: readonly string[] = ["Kai", "Lin", "Sam", "Rui"], { config } = groupOf()): Seat[] =>
  names.map((name, seat) => {
    const signer = config.public_key_hashes[seat];
    return { name, chat: numberOf(seat), ...(signer === undefined ? {} : { signer }) };
  });

/** As people see it in the chat: "@Kai" where it calls somebody. */
export const shown = (words: Words): string =>
  words.map((part) => (typeof part !== "string" && "number" in part ? `@${(part as Called).theirs}` : contentOf([part]))).join("");

export class Heard {
  readonly stage: Stage;
  /** All that the chat has heard, the newest last. */
  readonly lines: string[] = [];
  /** Its computers' time zone. */
  zone = "UTC";

  constructor({ group = {}, hasChat = true, ...staging }: Staging & { readonly hasChat?: boolean } = {}) {
    this.stage = new Stage({ ...staging, group: { ...(hasChat ? { chat: webhook() } : {}), seats: seatsOf(), ...group } });
    this.stage.fund(500, 300, 200);
  }

  get people(): readonly [Ringi, Ringi, Ringi, Ringi] {
    return this.stage.ringis as unknown as readonly [Ringi, Ringi, Ringi, Ringi];
  }

  /** What one of them would tell the chat now. It has just heard from the others, unless it says otherwise. */
  postsOf(ringi: Ringi, known: Partial<Known> = {}): readonly Post[] {
    const { now } = this.stage;
    return postsFor({ answer: ringi.look(), heard: now, isAllHere: true, onlyHere: new Set(), troubles: [], ...known }, ringi.items.values(), whenOf(now, this.zone));
  }

  /** Everybody comes to the same, and one of them tells the chat. */
  tells(by: Ringi = this.people[0]): readonly Post[] {
    for (const ringi of this.stage.ringis) assert.deepEqual(this.postsOf(ringi), this.postsOf(by), `${ringi.seat} comes to something else`);
    return this.tellsAlone(by);
  }

  /** The others may know more, or less. */
  tellsAlone(by: Ringi, known: Partial<Known> = {}): readonly Post[] {
    const posts = this.postsOf(by, known);
    for (const { request, state, reminder, words } of posts) {
      this.lines.push(shown(words));
      by.writes("told", { ...(request === null ? {} : { request }), state, reminder });
    }
    // Nothing is told a second time.
    assert.deepEqual(this.postsOf(by, known), []);
    return posts;
  }

  /** Rui asks, and by the hash of what they ask it's these people's turn, in this order. Nobody sees the note that it takes. */
  asks(changes: Partial<Contents["request"]> & { readonly corrects?: Item } = {}, order: readonly number[] = [0, 1, 2], by: Ringi = this.people[3]): Item<"request"> {
    const { stage } = this;
    const { now } = stage;
    for (let i = 1; ; i += 1) {
      const item = by.asks({ note: `Try ${i}`, ...changes, purpose: changes.purpose ?? "Lantern wallet, milestone 2" }, []);
      const { turn } = by.of(item);
      const found = [...(turn?.asked ?? []), ...(turn?.backup ?? [])].map(({ seat }) => seat);
      if (`${found}` === `${order}`) {
        stage.tellAll();
        return item;
      }
      assert.ok(i < 200, `${found}`);
      for (const items of [stage.items, by.items]) items.delete(item.id);
      stage.now = now;
    }
  }

  /** So many blocks, and what was sent is in the first of them. */
  lands(onTop = 24): void {
    this.people[0].sends();
    this.stage.land(onTop);
  }
}
