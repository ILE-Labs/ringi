// What the rules say of the same requests while one node is silent, or both. They keep nothing from before: that's up to
// `src/program/known.ts`.

import type { Answer, Request } from "../../src/group/answer.ts";
import { KAI, LIN, SAM, turn, waiting } from "./answers.ts";

/** "Landed" and "over" take both nodes. Without them it's what the members have said of it. */
const saidOf = ({ takenBack, correctedBy, refusals }: Request): Request["state"] =>
  takenBack !== null ? "taken back" : correctedBy.length > 0 ? "corrected" : new Set(refusals.map(({ seat }) => seat)).size > 1 ? "refused" : "open";

export function silenced(answer: Answer, answered: 0 | 1): Answer {
  const { me } = answer;
  const has = (all: readonly { readonly seat: number }[]): boolean => all.some(({ seat }) => seat === me.seat);
  const since = (each: Request) => {
    const free = [KAI, LIN, SAM].filter((seat) => !each.refusals.some((no) => no.seat === seat));
    const its = turn(free.slice(0, 2).map((seat) => [seat, each.time]), free.slice(2));
    return { ...its, me: !me.canSign ? null : has(its.asked) ? "asked" : has(its.backup) ? "backup" : null } as const;
  };
  const byOne = (each: Request): Request => {
    const { state, paid } = each;
    if (paid === null && state !== "over") return each;
    const now = saidOf(each);
    const offer = now !== "open" ? null : waiting(paid !== null && paid.depth < 24n ? "wait.in-block" : "wait.one-node");
    return { ...each, state: now, paid: paid === null ? null : { ...paid, byBoth: false, isSettled: false }, turn: paid === null && now === "open" ? since(each) : null, offer };
  };
  const byNone = (each: Request): Request => {
    const state = saidOf(each);
    const mayAct = state === "open" || (state === "refused" && has(each.refusals));
    return {
      ...each,
      state,
      refusals: each.refusals.map((no) => ({ ...no, counts: true })),
      ...{ signing: null, missing: 2, paid: null, canStillLand: false, cameFirst: null },
      turn: state === "open" ? since(each) : null,
      offer: mayAct && !me.isRemoved ? waiting("wait.no-node") : null,
    };
  };
  if (answered === 1) return { ...answer, nodes: { ...answer.nodes, answered }, requests: answer.requests.map(byOne) };
  return { ...answer, nodes: { answered, tip: null }, balance: null, unexplained: [], requests: answer.requests.map(byNone) };
}
