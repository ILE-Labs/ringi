// Who can sign for the group, and when there are enough of them: by the engine's own rule, so that nobody is told that a
// payment is complete when the lock wouldn't take it, or that it isn't when it would.

import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

import { chosenOf, isUsable } from "../engine/finish.ts";
import type { SignedGroup } from "../engine/reader.ts";
import { groupOf, type GroupSettings } from "../engine/request.ts";
import type { Hex } from "../engine/sheet.ts";
import { remembered } from "./remember.ts";

export interface Signers {
  /** The key hashes of everybody whose signature the lock takes, in the order of the group's settings. */
  readonly usable: readonly Hex[];
  /** Those of them who have to sign in any case. */
  readonly required: ReadonlySet<Hex>;
  /** How many signatures it takes. */
  readonly threshold: number;
  readonly isEnough: (signed: ReadonlySet<Hex>) => boolean;
  /** How many more it takes with these. */
  readonly missingWith: (signed: ReadonlySet<Hex>) => number;
  /**
   * In which order they're asked to sign a request, by its id: those who have to, then the others in an order of its
   * own, so that it isn't always the same people. Everybody's program comes to the same one.
   */
  readonly orderFor: (request: string) => readonly Hex[];
}

const NO_TEMPLATE = { lock: null, input_type: null, output_type: null };

/** The group in a payment that spends so many of its cells and nothing else, as the engine would find it in a file. */
export function groupIn(settings: GroupSettings, cells: number): SignedGroup {
  const { kind, lock, rule } = groupOf(settings);
  const inputs = Array.from({ length: cells }, (_, i) => i);
  // Nobody asks for its hash here: there's only this one group.
  return { kind, lock, rule, lockHash: "0x", inputs, first: 0, template: NO_TEMPLATE };
}

/** For the same settings it's the same answer: they never change while the group is the same. */
export const signersOf: (settings: GroupSettings) => Signers = remembered((settings) => {
  const group = groupIn(settings, 1);
  const { members, first, threshold } = group.rule;
  const usable = [...members].filter(([, position]) => isUsable(group, position)).map(([key]) => key);
  const required = new Set([...members].filter(([, position]) => position < first).map(([key]) => key));
  const orders = new Map<string, readonly Hex[]>();
  const positionsOf = (signed: ReadonlySet<Hex>): number[] =>
    [...signed].flatMap((key) => members.get(key) ?? []);
  return {
    usable,
    required,
    threshold,
    isEnough: (signed) => chosenOf(group, positionsOf(signed)) !== null,
    missingWith: (signed) => {
      const count = usable.filter((key) => signed.has(key)).length;
      const requiredLeft = [...required].filter((key) => !signed.has(key)).length;
      return Math.max(requiredLeft, threshold - count, 0);
    },
    orderFor: (request) => {
      const before = orders.get(request);
      if (before !== undefined) return before;
      const rank = new Map(usable.map((key) => [key, bytesToHex(sha256(utf8ToBytes(request + key)))]));
      const others = usable.filter((key) => !required.has(key));
      others.sort((a, b) => ((rank.get(a) as string) < (rank.get(b) as string) ? -1 : 1));
      const order = [...usable.filter((key) => required.has(key)), ...others];
      orders.set(request, order);
      return order;
    },
  };
});
