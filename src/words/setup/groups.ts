// The groups on this computer, one after another, and what Ringi says as long as it can't open one of them.

import { LIMITS } from "../../group/limits.ts";
import type { Membership } from "../../group/members.ts";
import type { No } from "../../program/calls.ts";
import type { Cannot } from "../../program/group.ts";
import type { GroupCard } from "../../program/setup-calls.ts";
import { no, noAnswer } from "../group/noes.ts";
import { peopleOf } from "../group/people.ts";
import { say, theirs } from "../group/text.ts";

const without = (group: string, name: string, me: string, says: GroupCard["says"] = []): GroupCard => ({ group, name: [name], me: [me], isIn: true, says });

/** Nobody has thought of what went wrong. */
export const FAULT: Cannot = { outcome: "can't", reason: "group.failed", sentence: "Something went wrong while Ringi opened it. It tries again." };

const repairOf = ({ repair = null }: Cannot): string[] => (repair === null ? [] : [`This puts it right, in a terminal on this computer: ${repair}`]);

export const OPENING = no(["Ringi is still reading this group from your disk. That takes a moment."]);
export const openingCard = (group: string): GroupCard => without(group, "A group", "Ringi is still reading it from your disk.");

export const cantOpen = (why: Cannot): No => no([["Ringi can't open this group.", why.sentence, ...repairOf(why)].join(" ")]);
/** Its name stands in what can't be read. */
export const closedCard = (group: string, why: Cannot): GroupCard =>
  without(group, "A group that Ringi can't open", `Its folder begins with ${group.slice(0, 8)}.`, [
    { tone: "careful", text: [why.sentence] },
    ...repairOf(why).map((text) => ({ tone: "note", text: [text] }) as const),
  ]);
export const cantFind = (why: Cannot): No => no([["Ringi can't look for the groups on this computer.", why.sentence, ...repairOf(why)].join(" ")]);

export function openCard(group: string, { known, me, seat }: { readonly known: Membership | null; readonly me: string; readonly seat: number | null }): GroupCard {
  if (known === null || seat === null) return without(group, "A group", "Ringi doesn't know it yet.", [{ tone: "careful", text: noAnswer({ reason: "group.absent", sentence: "" }).text }]);
  const people = peopleOf({ group: known, me: { seat } });
  const isRemoved = known.removed.includes(me);
  return { group, name: [theirs(known.group.name, LIMITS.name)], me: isRemoved ? say`You were ${people.name(seat)}` : say`You are ${people.name(seat)}`, isIn: true, says: [] };
}
