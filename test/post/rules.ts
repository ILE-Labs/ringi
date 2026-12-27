// What items say in tests, and rules as small as they can be: who's in, what counts, and what's open.

import { isGenuine, readEvent, sign } from "../../src/nostr/event.ts";
import type { Item } from "../../src/post/outside.ts";

/**
 * What an item says. Only whoever wrote the first one lets keys in and takes them out. A request is open for whoever has
 * it, until an end comes that names it.
 */
export interface Content {
  readonly type: "group" | "joined" | "removed" | "request" | "end" | "word";
  readonly key?: string;
  /** Of a key that was taken out: the items that still count. */
  readonly items?: readonly string[];
  readonly word?: string;
  /** Items that this one is about. */
  readonly names?: readonly string[];
}
export interface Known extends Item {
  readonly group: string | null;
  readonly content: Content;
  readonly text: string;
}

const known = new Map<string, Known | undefined>();

/** Reads an item. Each text is checked once here, not once for every member: that saves tests a lot of time. */
export function readItem(text: string): Known | undefined {
  if (known.has(text)) return known.get(text);
  let item: Known | undefined;
  try {
    const event = readEvent(JSON.parse(text));
    if (event?.kind === 3_716 && isGenuine(event)) {
      const { group, time, ...content } = JSON.parse(event.content) as Content & { group: string | null; time: number };
      item = { id: event.id, key: event.pubkey, time, group, content, text, names: content.names ?? [] };
    }
  } catch {
    // Not an item.
  }
  known.set(text, item);
  return item;
}

export function writeItem(content: Content, group: string | null, secret: Uint8Array, time: number): Known {
  const event = { created_at: Math.floor(time / 1_000), kind: 3_716, tags: [], content: JSON.stringify({ group, time, ...content }) };
  return readItem(JSON.stringify(sign(event, secret)))!;
}

/** What one member holds, and what follows from that. */
export class Rules {
  readonly #group: string;
  readonly #creator: string | undefined;
  readonly items = new Map<string, Known>();
  /** Who's in, and what still counts of those who were put out. Worked out anew when one of these items comes. */
  #who: { readonly keys: ReadonlySet<string>; readonly removed: ReadonlyMap<string, ReadonlySet<string>> } | undefined;
  /** The requests that are known, and the ones that an end names. */
  readonly #requests = new Set<string>();
  readonly #ended = new Set<string>();

  /** `creator`: whoever joins has that key from the one who lets them in, before any item is there. */
  constructor(group: string, items: Iterable<Known> = [], creator?: string) {
    this.#group = group;
    this.#creator = creator;
    this.learn(...items);
  }

  learn(...items: readonly Known[]): void {
    for (const item of items) {
      const { id, content } = item;
      this.items.set(id, item);
      if (content.type === "request") this.#requests.add(id);
      if (content.type === "end") for (const name of content.names ?? []) this.#ended.add(name);
      if (["group", "joined", "removed"].includes(content.type)) this.#who = undefined;
    }
  }

  /** The requests that have no end, as far as this member knows. */
  get open(): readonly string[] {
    return [...this.#requests].filter((id) => !this.#ended.has(id));
  }

  #workOut() {
    const creator = this.items.get(this.#group)?.key ?? this.#creator;
    const keys = new Set(creator === undefined ? [] : [creator]);
    const removed = new Map<string, Set<string>>();
    for (const { key, content } of this.items.values()) {
      if (key !== creator) continue;
      if (content.type === "joined") keys.add(content.key!);
      if (content.type === "removed") removed.set(content.key!, new Set(content.items));
    }
    for (const key of removed.keys()) keys.delete(key);
    return (this.#who = { keys, removed });
  }

  keys(): readonly string[] {
    return [...(this.#who ?? this.#workOut()).keys];
  }

  takes(item: Item): "yes" | "later" | "no" {
    const { id, key, group } = item as Known;
    const { keys, removed } = this.#who ?? this.#workOut();
    if (id === this.#group) return "yes";
    if (group !== this.#group) return "no";
    const counts = removed.get(key);
    if (counts !== undefined) return counts.has(id) ? "yes" : "no";
    return keys.has(key) ? "yes" : "later";
  }
}
