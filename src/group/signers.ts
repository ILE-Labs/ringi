// Who can sign for the group, and when there are enough of them: by the engine's own rule, so that nobody is told that a
// payment is complete when the lock wouldn't take it, or that it isn't when it would.

import { chosenOf, isUsable } from "../engine/finish.ts";
import type { SignedGroup } from "../engine/reader.ts";
import { groupOf, type GroupSettings } from "../engine/request.ts";
import type { Hex } from "../engine/sheet.ts";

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
}

const NO_TEMPLATE = { lock: null, input_type: null, output_type: null };

/** The group in a payment that spends so many of its cells and nothing else, as the engine would find it in a file. */
export function groupIn(settings: GroupSettings, cells: number): SignedGroup {
  const { kind, lock, rule } = groupOf(settings);
  const inputs = Array.from({ length: cells }, (_, i) => i);
  // Nobody asks for its hash here: there's only this one group.
  return { kind, lock, rule, lockHash: "0x", inputs, first: 0, template: NO_TEMPLATE };
}

export function signersOf(settings: GroupSettings): Signers {
  const group = groupIn(settings, 1);
  const { members, first, threshold } = group.rule;
  const usable = [...members].filter(([, position]) => isUsable(group, position)).map(([key]) => key);
  const required = new Set([...members].filter(([, position]) => position < first).map(([key]) => key));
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
  };
}
