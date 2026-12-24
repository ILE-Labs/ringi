// How much an item may hold. Whatever is over a limit is refused with the reason, and nothing is ever cut. The limits
// are the same in everybody's Ringi: otherwise one would show what another one has left out.

import { MOST_CELLS } from "../engine/rules.ts";

export const LIMITS = {
  /**
   * The bytes of one item, all of its text. It travels in one encrypted message, and many relays take none of more than
   * 65,536 bytes: that leaves room for so much (see `MOST_CELLS` in the engine's rules).
   */
  itemBytes: 40_960,
  // The texts, in characters as Unicode counts them: a letter from any script is one, a little picture often two.
  /** What a payment is for. */
  purpose: 80,
  /** Who gets it. */
  recipient: 60,
  note: 200,
  link: 300,
  /** Why somebody refuses. */
  why: 200,
  /** Of a group, or of somebody in it. */
  name: 40,
  /** How the chat knows somebody. */
  chat: 64,
  /** The relays of one group. */
  relays: 5,
  /** The cells of one payment. */
  cells: MOST_CELLS,
  /**
   * The items of one key in one group. At this number a program takes no more of them and says so, instead of dropping
   * some: which ones came first differs from one computer to the next.
   */
  itemsOfKey: 2_000,
} as const;

/**
 * The number of the rules by which the engine makes a payment from a request and a list of cells: payee first, then the
 * change, and the fee by the finished size. If they ever change, so does this number. A request with another one is
 * made by a newer Ringi, and nobody here can make its payment.
 */
export const BUILDING_RULES = 1;
