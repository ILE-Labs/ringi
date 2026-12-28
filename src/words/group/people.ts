// The people of a group, as sentences name them. Whoever reads a sentence is "you" in it.

import { LIMITS } from "../../group/limits.ts";
import { asRead, looksOf } from "../../group/text.ts";
import type { Words } from "../../program/calls.ts";
import { listed, say, theirs } from "./text.ts";

export interface People {
  /** "Kai", also for whoever reads this. */
  readonly name: (seat: number) => Words;
  /** "Kai" or "you", and "You" where a sentence begins. */
  readonly who: (seat: number) => Words;
  readonly Who: (seat: number) => Words;
  /** "Kai's" or "Your", where a sentence begins. */
  readonly Whose: (seat: number) => Words;
  /** "Kai, Lin and you" */
  readonly all: (seats: readonly number[]) => Words;
  /** The first letter of the name, for the seal. */
  readonly letter: (seat: number) => string;
  readonly isMe: (seat: number) => boolean;
}

/** A member with such a name could make "You signed" out of their own signature. */
const OURS = /^(you|your|i|me|nobody|somebody|everybody|ringi|neuron)\b/i;

export function peopleOf({ group: { members }, me }: { readonly group: { readonly members: readonly { readonly name: string; readonly before?: readonly string[] }[] }; readonly me: { readonly seat: number | null } }): People {
  const names = members.map(({ name }) => theirs(name, LIMITS.name));
  const alike = Map.groupBy(names, ({ theirs: text }) => looksOf(text));
  /**
   * Whoever set up the group can give somebody a name that was another one's before: then their signature would look like
   * the other one's. So it's said what they were called.
   */
  const calledBefore = (seat: number): string | null => {
    const { name = "", before = [] } = members[seat] ?? {};
    return members.some((other, i) => i !== seat && other.before?.some((old) => looksOf(old) === looksOf(name))) ? (before[0] ?? null) : null;
  };
  const name = (seat: number): Words => {
    const own = names[seat];
    if (own === undefined) return ["somebody"];
    const isShared = (alike.get(looksOf(own.theirs))?.length ?? 0) > 1;
    const quoted: Words = OURS.test(asRead(own.theirs)) ? say`“${own}”` : [own];
    const numbered = isShared ? say`${quoted} (number ${`${seat + 1}`} in the group)` : quoted;
    const before = calledBefore(seat);
    return before === null ? numbered : say`${numbered} (called ${theirs(before, LIMITS.name)} before)`;
  };
  const isMe = (seat: number) => seat === me.seat;
  return {
    name,
    who: (seat) => (isMe(seat) ? ["you"] : name(seat)),
    Who: (seat) => (isMe(seat) ? ["You"] : name(seat)),
    Whose: (seat) => (isMe(seat) ? ["Your"] : say`${name(seat)}'s`),
    // Whoever reads it comes last, as people say it.
    all: (seats) => listed([...seats.filter((seat) => !isMe(seat)).map(name), ...(seats.some(isMe) ? [["you"]] : [])]),
    letter: (seat) => [...(names[seat]?.theirs.trim().toUpperCase() ?? "")][0] ?? "?",
    isMe,
  };
}
