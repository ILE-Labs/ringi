// Why nothing can be signed at this moment, and what happens next.

import type { Request } from "../../group/answer.ts";
import { LIMITS } from "../../group/limits.ts";
import type { Why } from "../../group/reasons.ts";
import type { Words } from "../../program/calls.ts";
import { ckb, grouped } from "../numbers.ts";
import type { Scene } from "./scene.ts";
import { say } from "./text.ts";

/** A reason of the rules, or of the engine. One that isn't known here is told in its own sentence. */
export type Reasoned = Omit<Why, "reason"> & { readonly reason: string };

const ON = "Ringi goes on by itself";

/** Each in two parts: what's so, for the list, and what comes next, for the payment's own page. */
const WAITS: Readonly<Record<string, readonly [now: string, next: string]>> = {
  "wait.no-node": ["Neither of the two public nodes answers", "So nobody knows where the group's money is now. Ringi keeps asking."],
  "wait.one-node": ["Only one of the two public nodes answers", "Ringi believes neither of them alone, and keeps asking."],
  "wait.node-wrong": ["What one of the two public nodes says can't be right", "Ringi keeps asking."],
  "wait.nodes-apart": ["The two public nodes don't say the same", "One of them may be behind. Ringi waits until they agree."],
  "nodes.oldest": ["The two public nodes don't say the same", "One of them may be behind. Ringi waits until they agree."],
  "nodes.cells": ["The two public nodes don't say the same", "One of them may be behind. Ringi waits until they agree."],
  "wait.on-its-way": ["Another payment is on its way first", `It spends the same money. ${ON} once that one has landed.`],
  "wait.ended": ["Another payment has used up the money for this", "If that stays so, this request is over in a few minutes, and has to be asked anew."],
  "wait.gone": ["The money for this isn't there right now", "The chain has taken back its newest blocks, and the money can still come back. Ringi waits a few minutes."],
  "wait.elsewhere": ["Another version of this can still be paid", "It spends other money, so both could land. Ringi waits until that's over."],
  "wait.version": ["An earlier version of this hasn't come here yet", "Ringi waits for it."],
  "wait.version-newer": ["An earlier version of this was made by a newer Ringi", "This one can't read it. Get the newest one to go on."],
  "wait.version-removed": ["An earlier version of this doesn't count any more", "The Ringi that wrote it was taken out of the group."],
  "wait.transactions": ["Ringi is still checking the signatures", "That takes a moment."],
  "me.full": ["This Ringi has said as much as it can", `The others take no more than ${grouped(LIMITS.itemsOfKey)} messages from it. Whoever set up the group can let it in once more.`],
  "money.too-new": ["Some of the group's money came in just now", `${ON} in a few minutes, when it's safe to spend.`],
  "money.not-enough": ["The group doesn't have enough money for this", `${ON} when there's more.`],
  "money.left-over": ["This would leave too little to keep", "The chain keeps no such small amount."],
  "money.many-cells": ["The group's money lies in too many small pieces for this", `One payment can take ${LIMITS.cells} of them at most.`],
  "money.large-file": ["The group's money lies in pieces that are too large for this", "The payment's file would be too large to check."],
};

/** What only whoever asked can end, and from when on. */
const ANEW: Readonly<Record<string, string>> = { "wait.elsewhere": "If it stays like this, ", "wait.version": "If it never comes, ", "wait.version-removed": "" };

/** Nothing goes on by itself any more: whoever asked has to take the request back and ask anew. */
export const isStuck = ({ offer }: Request): boolean => offer?.do === "wait" && ANEW[offer.reason] === "";

const ABOUT_AMOUNT = ["money.not-enough", "money.left-over", "money.many-cells", "money.large-file"];

/** "The group has 45,000 CKB to spend now. One payment can pay at most 44,938 CKB of it, or exactly …" */
function amountsText({ reason, amounts }: Reasoned): string {
  if (amounts?.has === undefined || !ABOUT_AMOUNT.includes(reason)) return "";
  const { has, most = null, exactly = null } = amounts;
  const some = [...(most === null ? [] : [`at most ${ckb(most)} of it`]), ...(exactly === null ? [] : [`exactly ${ckb(exactly)}, which leaves nothing`])];
  return ` The group has ${ckb(has)} to spend now.${some.length === 0 ? "" : ` One payment can pay ${some.join(", or ")}.`}`;
}

/** For the list: "The group doesn't have enough money for this". */
export const waitText = ({ reason, sentence }: Reasoned): string => WAITS[reason]?.[0] ?? sentence;

/** For whoever is about to ask: what's in the way, and which amounts would work. */
export function hindranceText(why: Reasoned): string {
  const known = WAITS[why.reason];
  return known === undefined ? why.sentence : `${known[0]}.${amountsText(why)}`;
}

/** For the payment's own page: what's so, what comes next, and who can do something about it. */
export function waitWords(why: Reasoned, { seat }: Request, { people }: Scene): Words {
  const known = WAITS[why.reason];
  if (known === undefined) return [why.sentence];
  const amounts = amountsText(why);
  const from = ANEW[why.reason];
  const isMine = people.isMe(seat);
  const anew = from === undefined ? "" : isMine ? `${from === "" ? "Take" : `${from}take`} it back and ask anew.` : say`${from}${from === "" ? people.Who(seat) : people.who(seat)} has to take it back and ask anew.`;
  const correct = amounts === "" ? "" : say` ${people.Who(seat)} can correct the amount.`;
  return say`${known[0]}. ${known[1]}${amounts}${correct}${anew === "" ? "" : say` ${anew}`}`;
}
