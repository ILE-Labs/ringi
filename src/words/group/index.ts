// Everything that Ringi says about a group and its payments, from what the rules have worked out. The page and the desk
// add no word of their own.

import type { Answer, PaidBefore } from "../../group/answer.ts";
import { LIMITS } from "../../group/limits.ts";
import type { Opened, Say, View } from "../../program/calls.ts";
import type { Facts } from "../../program/group.ts";
import { ckb } from "../numbers.ts";
import { codesOf } from "./chat.ts";
import { alarmsOf, blocksOf, freshOf, meText, noticesOf, ruleOf } from "./home.ts";
import { peopleOf } from "./people.ts";
import type { Scene } from "./scene.ts";
import { theirs } from "./text.ts";
import { whenOf } from "./when.ts";

export { addressOf } from "./address.ts";
export { beforeWords, lookWords, mistakeOf, readForm, readWhy, sameWords, shannonsIn, type Typed } from "./asking.ts";
export * from "./noes.ts";
export { canBeByHand } from "./home.ts";
export { NOT_OFFERED, canOf, openedOf, signable, type Offered } from "./opened.ts";
export type { Scene } from "./scene.ts";
export { isOffered } from "./scene.ts";
export { whenOf } from "./when.ts";

export const sceneOf = (
  answer: Answer,
  facts: Facts,
  paidBefore: (address: string) => readonly PaidBefore[],
  now: number,
  zone?: string,
): Scene => ({
  answer,
  facts,
  paidBefore,
  people: peopleOf(answer),
  when: whenOf(now, zone),
  codes: answer.group.chat === null ? new Map() : codesOf(answer.requests),
});

export function viewOf(scene: Scene, opened: Opened | null): View {
  const { answer, facts } = scene;
  // That a node is silent stands on top of the page already, beside the time.
  const troubles = facts.troubles.filter(({ about }) => about !== "nodes" || answer.nodes.answered === 2);
  const says = troubles.slice(0, 5).map(({ sentence }): Say => ({ tone: "careful", text: [sentence] }));
  return {
    outcome: "view",
    group: [theirs(answer.group.name, LIMITS.name)],
    rule: ruleOf(scene),
    me: meText(scene),
    fresh: freshOf(scene),
    says: [...noticesOf(scene), ...says],
    alarms: alarmsOf(scene),
    blocks: blocksOf(scene),
    balance: answer.balance === null ? "Ringi can't say yet how much is in the wallet" : `In the wallet: ${ckb(answer.balance)}`,
    canAsk: answer.me.seat !== null && !answer.me.isRemoved,
    opened,
  };
}
