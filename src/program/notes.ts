// What only this computer knows, as it's kept in the group's folder: the name of each note, and its form. A note that
// can't be read as what it should be is as good as none.

import type { Hex, OutPoint } from "../engine/sheet.ts";
import type { Missing } from "../group/index.ts";
import type { Placed } from "../neuron/index.ts";
import type { Damage, Json, Note } from "../store/index.ts";

/** A payment that this member got for signing. Their signature may come from a file, or from the chain. */
export interface Given {
  readonly payment: Hex;
  /** The version of the request that it's for, and what it spends: that's enough to make it again. */
  readonly request: string;
  readonly cells: readonly OutPoint[];
  /** The file that was written into "Sign here". Null if there was none. */
  readonly placed: Placed | null;
  /**
   * The request has ended, so nobody is to sign this any more, and the file was taken away. But Neuron may have had it
   * open already. So the signature is looked for all the same, for as long as the payment can still land.
   */
  readonly isOver: boolean;
  /** This member is the last one: Neuron sends the payment itself. */
  readonly isLast: boolean;
}

const BY_HAND = "by hand ";
const GIVEN = "given ";
const BACK = "came back ";
const MISSING = "missing";
const DAMAGE = "damage";

export const byHandNote = (payment: Hex): Note => ({ name: BY_HAND + payment, value: true });
/** Somebody else has shown that they have this item. */
export const backNote = (item: string): Note => ({ name: BACK + item, value: true });
export const givenNote = (given: Given): Note => ({ name: GIVEN + given.payment, value: { ...given } as unknown as Json });
export const givenDone = (payment: Hex): Note => ({ name: GIVEN + payment, value: null });
export const missingNote = (missing: readonly Missing[]): Note => ({
  name: MISSING,
  value: missing.map(({ cell, since }) => ({ cell: { ...cell }, since: `${since}` })),
});

/** The bad lines of each file, as text. A half line at the end is what every crash can leave, and nobody has lost anything. */
const badIn = (damage: readonly Damage[]): Record<string, string> =>
  Object.fromEntries(damage.filter(({ bad }) => bad > 0).map(({ file, bad, lines }) => [file, `${bad}: ${lines.join(" ")}`]));
/** Somebody has been told of these. They stay in the files, so they're found again at every start. */
export const damageNote = (damage: readonly Damage[]): Note => ({ name: DAMAGE, value: badIn(damage) });
/** The files with bad lines of which nobody has been told yet. */
export function newlyBad(damage: readonly Damage[], notes: ReadonlyMap<string, Json>): Damage["file"][] {
  const told = notes.get(DAMAGE) as Record<string, unknown> | null | undefined;
  return Object.entries(badIn(damage)).flatMap(([file, lines]) => (told?.[file] === lines ? [] : [file as Damage["file"]]));
}

const isHash = (value: unknown): value is Hex => typeof value === "string" && /^0x[0-9a-f]{64}$/.test(value);
const isPoint = (value: any): value is OutPoint => isHash(value?.tx_hash) && /^0x(?:0|[1-9a-f][0-9a-f]{0,7})$/.test(value.index);

function missingIn(value: any): Missing[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((each) => isPoint(each?.cell) && /^\d{1,19}$/.test(each.since))
    .map(({ cell, since }) => ({ cell, since: BigInt(since) }));
}

function givenIn(payment: string, value: any): Given | null {
  const isRight = isHash(payment) && value?.payment === payment && /^[0-9a-f]{64}$/.test(value.request);
  return isRight && Array.isArray(value.cells) && value.cells.every(isPoint) ? (value as Given) : null;
}

export interface Notes {
  readonly byHand: readonly Hex[];
  readonly given: readonly Given[];
  readonly back: readonly string[];
  readonly missing: readonly Missing[];
}

export function readNotes(notes: ReadonlyMap<string, Json>): Notes {
  const named = (start: string) => [...notes].flatMap(([name, value]) => (name.startsWith(start) ? [[name.slice(start.length), value] as const] : []));
  return {
    byHand: named(BY_HAND).flatMap(([payment]) => (isHash(payment) ? [payment] : [])),
    given: named(GIVEN).flatMap(([payment, value]) => givenIn(payment, value) ?? []),
    back: named(BACK).map(([item]) => item),
    missing: missingIn(notes.get(MISSING)),
  };
}
