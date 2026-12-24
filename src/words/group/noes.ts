// What Ringi says when something doesn't work: what happened, and what to do. After a press this is all that the page
// says, so each of them tells whether anything was sent or written.

import { LIMITS } from "../../group/limits.ts";
import type { No, Words } from "../../program/calls.ts";
import type { Cannot, Trouble } from "../../program/group.ts";
import { grouped } from "../numbers.ts";
import { fileWords } from "./neuron.ts";
import { say } from "./text.ts";
import { hindranceText, type Reasoned } from "./waits.ts";

export const no = (text: Words): No => ({ outcome: "no", text });

// The whole group.

/** No node has answered since the start. */
export function starting(troubles: readonly Trouble[]): No {
  const trouble = troubles.find(({ about }) => about === "nodes");
  if (trouble === undefined) return no(["Ringi has just started and is still looking. That takes a few seconds."]);
  return no([`Ringi can't say yet where the payments stand. ${trouble.sentence} Ringi keeps looking.`]);
}

export const noAnswer = ({ reason, sentence }: Reasoned): No =>
  no([
    reason === "group.absent"
      ? "Ringi doesn't know yet what this group is. Leave it open, and ask whoever set up the group to open theirs."
      : `Ringi can't say where everything stands. ${sentence} Nothing was sent or changed.`,
  ]);

// Asking.

const ASK: Readonly<Record<string, string>> = {
  "ask.no-money": "The group has no money yet, and a request has to start from some of it. Ask once some has come in. Nothing was sent.",
  "ask.no-seat": "This Ringi isn't in the group, so nobody would see what it asks for. Whoever set up the group can let it in. Nothing was sent.",
  "ask.nodes": "Not right now: Ringi needs both public nodes to say which of the group's money comes first, and not both answer. Try again in a minute. Nothing was sent.",
  "ask.not-own": "Only the Ringi that asked for this can correct it, and that's another one. Take this request back, and ask anew. Nothing was sent.",
  "ask.elsewhere": "This can't be corrected any more: its versions start from different money, so two of them could be paid. Take it back, and ask anew. Nothing was sent.",
  "ask.paid": "This is on the chain already, so there's nothing to correct any more. Nothing was sent.",
  "me.full": `This Ringi has written ${grouped(LIMITS.itemsOfKey)} messages, the most that one can. Whoever set up the group can let it in once more. Nothing was sent.`,
};

export const cantAsk = (why: Reasoned): No => no([ASK[why.reason] ?? `This can't be asked for right now. ${hindranceText(why)} Nothing was sent.`]);

export const DRAFT_GONE = no(["This was put together too long ago. Go back, look at it once more, and ask then. Nothing was sent."]);

// What a press did not do.

/** Nobody gets what isn't on the disk first. */
export const notKept = ({ sentence }: Cannot): No => no([`Ringi couldn't save this on your computer, so nothing was sent. ${sentence}`]);
export const byHandNotKept = ({ sentence }: Cannot): No => no([`Ringi couldn't save this on your computer, so nothing has changed. ${sentence}`]);
export const notMade = ({ sentence }: Cannot): No => no([`Ringi can't put this payment together now, so there's no file for Neuron. ${sentence}`]);
export const notPlaced = ({ sentence }: Cannot): No => no([`Ringi couldn't put the file into “Sign here”. ${sentence}`]);

export const notLoaded = ({ reason, sentence }: Cannot): No => no(say`${fileWords(null, reason, sentence)} Nothing was signed.`);

export const ABSENT = no(["This request isn't here any more. Nothing was sent."]);
export const NOT_NOW = no(["Something has changed in the meantime, and this isn't possible any more. The page shows how it stands now. Nothing was sent."]);

// What nobody has thought of. After a press, what was done before it happened is done.

export const FAILED = no(["Something went wrong in Ringi, and it can't say whether this was done. Look at the page once more before you press anything again."]);
export const LATE = no(["Ringi is taking too long with this, and can't say yet whether it was done. Look at the page once more before you press anything again."]);
export const CANT_SHOW = no(["Something went wrong in Ringi, so it can't show this right now. Nothing was sent or changed."]);
/** For a payment that's being put together. */
export const SLOW: Cannot = { outcome: "can't", reason: "program.time", sentence: "It takes too long this time." };
