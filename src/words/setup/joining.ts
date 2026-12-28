// What Ringi says while somebody joins a group with a line, and when they compare it with their Neuron.

import { LIMITS } from "../../group/limits.ts";
import type { Mistakes, No, Say, Words } from "../../program/calls.ts";
import type { Cannot } from "../../program/group.ts";
import type { Compared, GroupCard, Proof, Waiting } from "../../program/setup-calls.ts";
import { no } from "../group/noes.ts";
import { say, theirs } from "../group/text.ts";

const mistake = <Field extends string>(field: Field, text: string): Mistakes<Field> =>
  ({ outcome: "mistakes", fields: { [field]: text } }) as unknown as Mistakes<Field>;

// The line.

const LINES = {
  "line.empty": "Paste the line that you've got. It starts with ringi1",
  "line.form": "This isn't a line from Ringi: that starts with ringi1",
  "line.broken": "Something in this line is wrong or missing. Copy it once more, all of it.",
  "line.newer": "This line comes from a newer Ringi, and this one can't read it. Get the newest one too.",
} as const;
export type LineReason = keyof typeof LINES;
export const badLine = (reason: LineReason): Mistakes<"line"> => mistake("line", LINES[reason]);

export const OWN_LINE = no(["This line comes from this very Ringi. Send it to the person that it's for: they paste it into their own."]);
export const otherSeat = (name: Words): No =>
  no(say`This Ringi is in this group already, as ${name}, and the line is for somebody else. They need a Ringi of their own, on their own computer.`);

/** What the Ringi that set the group up has said about a line. */
export type Turned = "used" | "old" | "replaced";

export interface Joining {
  /** Whoever made the line, as it says itself. */
  readonly from: string;
  /** Why the line doesn't work, once that's known. */
  readonly turned: Turned | null;
  /** None of the relays can be reached. */
  readonly isAlone: boolean;
}

const TURNED: Readonly<Record<Turned, (from: Words) => Say>> = {
  used: (from) => ({
    tone: "stop",
    text: say`Another Ringi has used this line before yours. Was that you, on another computer? Then ask ${from} for one more line. If it wasn't, tell ${from} at once: somebody else has your place in the group, and ${from} can take them out.`,
  }),
  old: (from) => ({ tone: "careful", text: say`This line is too old: each works for one day. Ask ${from} for a new one, and paste it here.` }),
  replaced: (from) => ({ tone: "careful", text: say`${from} has made a newer line for you, so this one doesn't work any more. Paste the newer one here.` }),
};

export function waitingWords({ from: name, turned, isAlone }: Joining): Waiting {
  const from: Words = [theirs(name, LIMITS.name)];
  if (turned !== null) return { outcome: "waiting", says: [TURNED[turned](from)], needsLine: true };
  return {
    outcome: "waiting",
    says: [
      { tone: "note", text: say`Waiting for ${from}'s Ringi. It has to be open once.` },
      { tone: "careful", text: say`The line says that it's from ${from}, and anybody can write that. If it didn't come the way you usually talk to each other, ask ${from} first.` },
      ...(isAlone ? [{ tone: "careful", text: ["None of the group's relays can be reached, so nothing gets there right now. Ringi keeps trying."] } as const] : []),
      { tone: "note", text: say`Then the group appears here by itself. You can close Ringi meanwhile, and open it later. If ${from}'s is open and nothing happens for some minutes, ask for a new line.` },
    ],
    needsLine: false,
  };
}

export const waitingCard = (group: string, { from: name, turned }: Joining): GroupCard => {
  const from: Words = [theirs(name, LIMITS.name)];
  return {
    group,
    name: say`A group that ${from} has set up`,
    me: turned === null ? say`Waiting for ${from}'s Ringi` : ["Your line doesn't work any more"],
    isIn: false,
    says: [],
  };
};

// Comparing with Neuron.

const NOT_ADDRESS = "This isn't a whole CKB address: a character is wrong or missing. Copy it once more.";
const MAINNET = "This address is for mainnet, and the group is on testnet. In Neuron, change to testnet first.";
export const badAddress = (isMainnet: boolean): Mistakes<"address"> => mistake("address", isMainnet ? MAINNET : NOT_ADDRESS);

export const BAD_CODE = mistake("address", "This isn't a whole code: it has 16 letters and digits.");

const SAME = {
  own: "The same: the group has your key, and you can sign.",
  group: "The same: Neuron and Ringi have the same group.",
  code: "The same: you're both in the same group.",
} as const;
/** `creator`: whoever set the group up, and null if that's whoever reads this. */
export function comparedWords(what: Proof["what"], isSame: boolean, creator: Words | null): Compared {
  if (isSame) return { outcome: "compared", isSame, text: [SAME[what]] };
  if (what === "code") {
    const again = "Not the same. Read it out to each other once more: one wrong character is enough.";
    const other = creator === null ? "If it stays another one, theirs is another group that only looks like yours. Tell everybody: nobody should sign there." : say`If it stays another one, one of you is in another group that only looks like yours. Then sign nothing here, and call ${creator} and the others.`;
    return { outcome: "compared", isSame, text: say`${again} ${other}` };
  }
  const own =
    creator === null
      ? "Not the same: you've put in another address for yourself. If you have several in Neuron, look for that one. If it isn't yours, set the group up anew, with the right one."
      : say`Not the same: the group has another address for you. If you have several in Neuron, look for the one that you gave to ${creator}. If the group's isn't yours at all, tell ${creator} and the others: without your key in the group you can't sign.`;
  const group =
    creator === null
      ? "Not the same: Neuron shows another group. If you have several there, look for this one. Otherwise don't use it, and set it up anew with the settings file from Neuron."
      : say`Not the same: Neuron shows another group. If you have several there, look for this one. Otherwise don't sign anything here, and send no money there: ask ${creator} and the others first.`;
  return { outcome: "compared", isSame, text: say`${what === "own" ? own : group}` };
}

// What a press did not do.

export const NOT_HERE = no(["This group isn't on this computer."]);
export const NO_PLACE = no(["There's no such place in the group. Nothing was changed."]);
/** Only the Ringi that set the group up can do this. */
export const NOT_YOURS = no(["Only the Ringi that set the group up can do this, and that's another one. Nothing was changed."]);
export const notSetUp = ({ sentence }: Cannot): No => no([`Ringi couldn't save the group on your computer, so nothing was set up. ${sentence}`]);
export const notJoined = ({ sentence }: Cannot): No => no([`Ringi couldn't save this on your computer, so nobody was asked to let you in. ${sentence}`]);
export const notChanged = ({ sentence }: Cannot): No => no([`Ringi couldn't save this on your computer, so nothing has changed. ${sentence}`]);
export const PLAN_GONE = no(["This was put together too long ago. Go back, look at it once more, and set the group up then. Nothing was made."]);

const SETTINGS = {
  "settings.large": "This file is too large to hold a group's settings.",
  "settings.form": "There are no settings of a group in this file. In Neuron, choose “Tools”, then “Multisig Addresses”, tick your group, and press the arrow that points down.",
  "settings.none": "There's no group in this file. In Neuron, tick your group before you press the arrow that points down.",
  "settings.too-many": "There are more than 100 groups in this file. Export yours alone: tick it in Neuron, and press the arrow that points down.",
} as const;
export type SettingsReason = keyof typeof SETTINGS;
export const badSettings = (reason: SettingsReason): No => no([SETTINGS[reason]]);
