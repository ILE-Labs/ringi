// What this part gets from the rest of the program. It doesn't know what an item means, nor how one is kept.

import type { Clock } from "./clock.ts";
import type { Dial } from "./socket.ts";

/** An item, as far as it matters for bringing it to somebody. */
export interface Item {
  /** The hash of what it says: nobody can change one. */
  readonly id: string;
  /** The message key that signed it. */
  readonly key: string;
  /** When it was made, in milliseconds, as whoever made it says. */
  readonly time: number;
  /** The ids of the items that it names: whoever made it holds those too. */
  readonly names?: readonly string[];
}

export type Json = null | boolean | number | string | readonly Json[] | { readonly [name: string]: Json };

/** Whether something is on the disk now: only `saved` says that it is. */
export interface Outcome {
  readonly outcome: string;
}

/** Where items are kept, and notes that are for this computer only. What was added is there at the next start. */
export interface Store {
  /** The texts of the items by their ids. Only what's on the disk. */
  readonly items: { readonly get: (id: string) => string | undefined };
  /** The newest note of each name. */
  readonly notes: { readonly get: (name: string) => Json | undefined };
  readonly add: (items: readonly { readonly id: string; readonly text: string }[]) => Promise<Outcome>;
  /** Null takes a note away. */
  readonly note: (notes: readonly { readonly name: string; readonly value: Json }[]) => Promise<Outcome>;
}

export interface Outside {
  /** This computer's message key for the group. */
  readonly secret: Uint8Array;
  /** The group's id. */
  readonly group: string;
  /** The group's relays, `wss:` only. More than five aren't used. */
  readonly relays: readonly string[];
  readonly store: Store;
  /** Every item on the disk, in the order in which they were written. */
  readonly items: Iterable<Item>;
  /** Some of what was on the disk is lost. Then all that the relays have is read once more, not only what's new. */
  readonly isDamaged?: boolean;
  /**
   * Reads a text that anybody may have sent: an item, checked with its signature, or anything else. Whatever it gets, it
   * must not throw: the relays bring the same text again, and the program would end at it at every start.
   */
  readonly read: (text: string) => { readonly item: Item } | { readonly outcome: "refused" };
  /**
   * Whether an item is taken now: not by its content, but by whose it is, and only if it's this group's. `later`: its key
   * may still join.
   */
  readonly takes: (item: Item) => "yes" | "later" | "no";
  /** The most items that one key can have. More of them aren't taken. */
  readonly itemsOfKey: number;
  /**
   * The message keys that count now. Mine may be among them. Whoever is joining has at least the key of the one who lets
   * them in: they'd hear nobody's list otherwise, and nobody theirs, should all that was sent to them get lost.
   */
  readonly keys: () => readonly string[];
  /**
   * The time in the outside world, in seconds, once a node has said it: the newest block's, and what has passed since it
   * was asked for. When this is some minutes behind, relays refuse the lists.
   */
  readonly time: () => number | undefined;
  /** Whether something is open in the group. */
  readonly isOpen: () => boolean;
  /** These came, and are on the disk. `keys` and `takes` may answer otherwise from now on. */
  readonly arrived: (items: readonly Item[]) => void;
  /** What a screen shows of this part may be different now. */
  readonly changed: () => void;
  /**
   * A text that's no item, from anybody: somebody would like to join, maybe. Says whether it was of use. It can come once
   * more after a start.
   */
  readonly other?: (text: string) => boolean;

  /** For tests. */
  readonly dial?: Dial;
  readonly clock?: Clock;
  /** This computer's date, in seconds. */
  readonly date?: () => number;
  /** Between 0 and 1. With one that begins at the same place, everything happens in the same order again. */
  readonly random?: () => number;
}

export const isSaved = (outcome: Outcome): boolean => outcome.outcome === "saved";
