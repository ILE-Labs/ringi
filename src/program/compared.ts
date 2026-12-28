// What this member has compared, once and for all: their own address and the group's with Neuron, and the group's code with
// somebody else in it. Each is a note in the group's folder that holds what it was. So if the group has something else by
// now, it counts as not compared.

import type { Hex, Script } from "../engine/sheet.ts";
import type { Json, Note } from "../store/index.ts";
import { codeOf } from "../setup/code.ts";
import type { Proof } from "./setup-calls.ts";

const ALL: readonly Proof["what"][] = ["own", "group", "code"];
const COMPARED = "compared ";

/** What there is to compare in a group. */
export interface Its {
  readonly id: string;
  readonly lock: Script;
  /** The key of whoever compares. Null for somebody without one. */
  readonly signer: Hex | null;
}

/** What Neuron, or somebody else in the group, has to show too. */
export const toCompare = (what: Proof["what"], { id, lock, signer }: Its): string | null => (what === "group" ? lock.args : what === "own" ? signer : codeOf(id));

export const comparedNote = (what: Proof["what"], value: string): Note => ({ name: COMPARED + what, value });

/** Whatever has no note isn't worked out at all: the code takes a moment. */
export const comparedIn = (notes: ReadonlyMap<string, Json>, its: Its): ReadonlySet<Proof["what"]> =>
  new Set(ALL.filter((what) => typeof notes.get(COMPARED + what) === "string" && notes.get(COMPARED + what) === toCompare(what, its)));
