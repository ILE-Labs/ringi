// What Ringi says about a file that it doesn't show: why, and what to do. Never anything from the file.

import type { CheckId, Refusal } from "../engine/index.ts";

export interface RefusalWords {
  readonly outcome: "refused";
  readonly title: string;
  readonly text: string;
  readonly advice: string;
  /** The check that the file failed, for whoever reports a problem. */
  readonly id: string;
}

/** Files that may well be right, and that this version can't read. */
const UNREAD: ReadonlySet<CheckId> = new Set([
  "schema.version",
  "schema.multisig-configs",
  "schema.signatures",
  "multisig-configs.missing",
  "signatures.carried-limit",
  "limit.file-size",
  "limit.messages",
  "limit.signatures",
  "reader.failed",
]);

const unread = (id: string, text: string): RefusalWords =>
  Object.freeze({
    outcome: "refused",
    title: "Ringi can't check this file.",
    text,
    advice: "So it shows nothing of it. Don't sign a payment that you can't check: ask whoever sent it for another file.",
    id,
  });

export const refusalWords = ({ check, sentence }: Refusal): RefusalWords =>
  UNREAD.has(check)
    ? unread(check, sentence)
    : {
        outcome: "refused",
        title: "Ringi refuses this file.",
        text: sentence,
        advice: "So it shows nothing of it. Don't sign this file in another program either: ask whoever sent it for a new one.",
        id: check,
      };

/** Not a setting: this version has no way to show a mainnet payment, or anything of it. */
export const MAINNET: RefusalWords = Object.freeze({
  outcome: "refused",
  title: "Ringi refuses this file.",
  text: "This payment is for mainnet. This version of Ringi works on testnet only.",
  advice: "",
  id: "network.mainnet",
});

// The program's own.
export const TOO_LARGE = unread("program.size", "It's larger than 5 MB, more than Ringi reads.");
export const TOO_SLOW: RefusalWords = Object.freeze({
  ...unread("program.time", "Checking it took too long, so Ringi stopped. That can happen when this computer is very busy."),
  advice: "Wait a moment, then open it once more. Don't sign a payment that you can't check.",
});
export const FAILED = unread("program.failed", "Something went wrong while Ringi checked it.");
export const BUSY = unread("program.busy", "Ringi is still checking other files. Wait a moment, then open this one again.");
export const GONE: RefusalWords = Object.freeze({
  outcome: "refused",
  title: "Ringi isn't running any more.",
  text: "Start it again on this computer, and open the file in the page that it opens.",
  advice: "",
  id: "program.gone",
});
