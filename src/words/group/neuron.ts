// Signing in Neuron, in the words that stand on Neuron's own buttons (v0.210).

import type { AtNeuron, Say } from "../../program/calls.ts";
import type { AtNeuron as Placed } from "../../program/group.ts";
import type { Scene } from "./scene.ts";
import { say, theirs } from "./text.ts";

/** A file name can be anything, also one that somebody else gave to a file in that folder. */
const NAME = 100;

/** What was wrong with a file that Neuron saved, and what to do. The reasons are those of `src/neuron/reasons.ts`. */
const FILES: Readonly<Record<string, string>> = {
  "file.unsigned": "has no signature in it. In Neuron, press “Sign & export” and not “Export Tx”.",
  "file.nothing-new": "doesn't have your signature in it. In Neuron, press “Sign & export” and not “Export Tx”.",
  "file.other-payment": "is for another payment. Choose this one's file in Neuron, and sign that.",
  "file.other-group": "is for a payment of another group. Choose this one's file in Neuron, and sign that.",
  "file.foreign": "isn't a payment that Neuron has saved.",
  "file.incomplete": "isn't complete. If Neuron has finished with it, save it in Neuron once more.",
  "file.damaged": "was changed or damaged. Save it in Neuron once more.",
  "file.wrong-signature": "has a signature that isn't a member's, so it doesn't count. Sign once more, with the wallet that belongs to this group.",
  "file.large": "is too large to be a payment.",
  "file.unreadable": "can't be read right now. If it stays like this, save it in Neuron once more.",
};

/** "The file x.json has no signature in it. …" */
export const fileWords = (file: string, reason: string, sentence?: string) => {
  const known = FILES[reason];
  return known === undefined ? [sentence ?? "Ringi found no signature in that file."] : say`The file ${theirs(file, NAME)} ${known}`;
};

/** What to press, one line each. Neuron shows a group by the two ends of its address. */
function stepsOf({ file, folder, isLast }: Placed, address: string): string[] {
  return [
    "Open Neuron. In its menu, choose “Tools”, then “Multisig Addresses”.",
    `Find the line with your group's address, which ends in ${address.slice(-5)}. There, press “More”, then “Approve”.`,
    `Choose the file ${theirs(file, NAME).theirs} in the folder “${theirs(folder, NAME).theirs}”.`,
    ...(isLast
      ? ["Press “Sign & Broadcast”, type your password, and press “Confirm”. Neuron sends the payment."]
      : ["Press “Sign & Export”, type your password, and press “Sign & export”. Not “Export Tx”: that one saves no signature.", "Press “Save”, then “Confirm”. It doesn't matter where: Ringi finds the file."]),
  ];
}

export function neuronWords(placed: Placed, { answer }: Scene): AtNeuron {
  const { file, folder, isLast, notes } = placed;
  const waits: Say = {
    tone: "note",
    text: [isLast ? "Ringi is waiting for the payment, and says so as soon as it sees it." : "Ringi is waiting for your signature, and says so as soon as it finds it."],
  };
  return {
    file,
    folder,
    steps: stepsOf(placed, answer.group.address),
    says: [...notes.slice(0, 5).map((note): Say => ({ tone: "careful", text: fileWords(note.file, note.reason) })), waits],
  };
}
