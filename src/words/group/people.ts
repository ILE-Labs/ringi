// The people of a group, as sentences name them. Whoever reads a sentence is "you" in it.

import type { Answer } from "../../group/answer.ts";
import { LIMITS } from "../../group/limits.ts";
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

export function peopleOf({ group: { members }, me }: Pick<Answer, "group" | "me">): People {
  const names = members.map(({ name }) => theirs(name, LIMITS.name));
  const alike = Map.groupBy(names, ({ theirs: text }) => text.normalize("NFKC").trim().toLowerCase());
  const name = (seat: number): Words => {
    const own = names[seat];
    if (own === undefined) return ["somebody"];
    const text = own.theirs.normalize("NFKC").trim();
    const isShared = (alike.get(text.toLowerCase())?.length ?? 0) > 1;
    const quoted: Words = OURS.test(text) ? say`“${own}”` : [own];
    return isShared ? say`${quoted} (number ${`${seat + 1}`} in the group)` : quoted;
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
