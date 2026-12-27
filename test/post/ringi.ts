// One member's delivery part as a program of its own, with a file and real connections, for tests that end it at any
// moment. Whoever started it says what to write, and hears what's on the disk and what was shown as sent.

import assert from "node:assert/strict";

import { publicKeyOf } from "../../src/nostr/event.ts";
import { Post } from "../../src/post/index.ts";
import { SOCKET } from "../../src/post/limits.ts";
import { dialWith } from "../../src/post/socket.ts";
import { openFile } from "./file.ts";
import { Rules, readItem, writeItem, type Content, type Known } from "./rules.ts";

/** The first message to it. */
export interface Orders {
  readonly group: string;
  /** In small hex digits. */
  readonly secret: string;
  readonly relays: readonly string[];
  readonly file: string;
}
/** All the others. */
export type Wish = { readonly write: Content } | { readonly close: true };

/** What it says. */
export interface Said {
  /** Items that are on its disk. */
  readonly holds?: readonly string[];
  /** One that it has just written itself. */
  readonly wrote?: string;
  /** To whom its own items were shown as sent, by their ids. The first time, it's what a screen shows right after a start. */
  readonly shown?: Readonly<Record<string, readonly string[]>>;
  /** The most memory that it had, in bytes, and the time that it kept a processor busy, in milliseconds: as it closes. */
  readonly cost?: { readonly memory: number; readonly work: number };
}

const say = (said: Said): void => void process.send!(said);

async function run({ group, secret, relays, file }: Orders): Promise<void> {
  const store = await openFile(file);
  const key = Buffer.from(secret, "hex");
  const me = publicKeyOf(key);
  const rules = new Rules(group, [...store.items.values()].map((text) => readItem(text)!));
  const mine = [...rules.items.values()].filter((item) => item.key === me).map(({ id }) => id);
  let post: Post | undefined;
  let before = "";
  const show = (): void => {
    if (post === undefined) return;
    const shown = Object.fromEntries(mine.map((id) => [id, post!.shown(id).sent]));
    const now = JSON.stringify(shown);
    if (now !== before) say({ shown });
    before = now;
  };
  post = new Post({
    secret: key,
    group,
    relays,
    store,
    items: rules.items.values(),
    read: (text) => {
      const item = readItem(text);
      return item === undefined ? { outcome: "refused" } : { item };
    },
    takes: (item) => rules.takes(item),
    itemsOfKey: 2_000,
    keys: () => rules.keys(),
    time: () => Math.floor(Date.now() / 1_000),
    isOpen: () => rules.open.length > 0,
    arrived: (items) => {
      for (const { id } of items) assert.ok(!rules.items.has(id), "an item that's known already was told once more");
      rules.learn(...(items as readonly Known[]));
      say({ holds: items.map(({ id }) => id) });
    },
    changed: show,
    // The usual connections, and also ones to relays on this computer.
    dial: dialWith(SOCKET, true),
  });
  say({ holds: [...rules.items.keys()] });
  post.start();
  show();
  process.on("message", (wish: Wish) => {
    void (async () => {
      if ("close" in wish) {
        await post.stop();
        await store.close();
        const { maxRSS, userCPUTime, systemCPUTime } = process.resourceUsage();
        say({ cost: { memory: maxRSS * 1_024, work: (userCPUTime + systemCPUTime) / 1_000 } });
        // Nothing may be left that keeps it from ending by itself.
        process.off("disconnect", orphaned);
        return process.disconnect();
      }
      const item = writeItem(wish.write, group, key, Date.now());
      await store.add([{ id: item.id, text: item.text }]);
      rules.learn(item);
      mine.push(item.id);
      say({ wrote: item.id });
      post.send(item);
    })();
  });
}

/** Whoever started it has ended without a word. */
const orphaned = (): void => process.exit(1);
process.on("disconnect", orphaned);
process.once("message", (orders: Orders) => void run(orders));
