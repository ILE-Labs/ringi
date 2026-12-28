// What the group's chat hears. Each message says where a request stands now, so none of them can come too late. There's
// never an amount, an address, a link, a reason or a note in one: a false message has nothing to copy, and nothing to press.

import type { Request } from "../../group/answer.ts";
import { LIMITS } from "../../group/limits.ts";
import type { Theirs, Words } from "../../program/calls.ts";
import { count } from "../numbers.ts";
import type { People } from "./people.ts";
import { listed, plain, say, theirs } from "./text.ts";
import type { When } from "./when.ts";

/** Somebody whom the chat knows by a number: with it, it calls them. */
export interface Called extends Theirs {
  readonly number: string;
}

/**
 * What the chat calls each request, by its first version: the first four characters of its id, or more, so that no two
 * have the same. The ones that have ended count too: otherwise "3f2a: landed" could mean the wrong one.
 */
export function codesOf(requests: readonly Pick<Request, "story">[]): ReadonlyMap<string, string> {
  const all = [...new Set(requests.map(({ story }) => story))].sort();
  const alike = (a: string, b = ""): number => {
    let at = 0;
    while (at < a.length && a[at] === b[at]) at += 1;
    return at;
  };
  // In this order, whichever is most like another one stands beside it.
  return new Map(all.map((story, i) => [story, story.slice(0, Math.max(4, 1 + alike(story, all[i - 1]), 1 + alike(story, all[i + 1])))]));
}

export interface ChatScene {
  readonly people: People;
  readonly when: When;
  readonly code: string;
  /** The chat hasn't heard of this request yet: it's told what it's for, and who asked. */
  readonly isNew: boolean;
  /** The number by which the chat calls somebody. Null if nobody has said it. */
  readonly numberOf: (seat: number) => string | null;
  /** The most people who are called at once. */
  readonly most: number;
}

/** "Kai, Lin and 3 others" */
function first(seats: readonly number[], most: number, one: (seat: number) => Words): Words {
  const more = seats.length - most;
  return listed([...seats.slice(0, most).map(one), ...(more > 0 ? [[count(more, "other", "others")]] : [])]);
}

/** Those that a sentence is about. */
const some = (seats: readonly number[], { people }: ChatScene): Words => first([...new Set(seats)], 5, people.name);

/** Those who can do something now: "@Kai @Lin", or "Kai and Lin" if the chat has no number for one of them. */
function call(seats: readonly number[], { people, numberOf, most }: ChatScene): Words {
  const one = (seat: number): Words => {
    const [name, number] = [people.name(seat), numberOf(seat)];
    const called = (number: string): Called => ({ theirs: plain(name), number });
    return number === null ? name : [called(number)];
  };
  const isAll = seats.length <= most && seats.every((seat) => numberOf(seat) !== null);
  return isAll ? seats.flatMap((seat, i) => (i === 0 ? one(seat) : [" ", ...one(seat)])) : first(seats, most, one);
}

/** Whatever looks like the end of a quotation, and small marks that do when there are two of them. */
const QUOTES = /[\p{Quotation_Mark}`\u00b4\u02b9-\u02bd\u02c8\u02ca\u02cb\u02dd\u02ee\u02f4-\u02f6\u030b\u030e\u030f\u05f3\u05f4\u2032-\u2037\u2057\u275b-\u2760\u276e\u276f\u3003\u{1f676}-\u{1f678}]+/gu;

/** "3f2a, “Lantern wallet, milestone 2”". The chat shows no difference between what the asker wrote and Ringi's words. So nothing in there can end the quotation. */
function titled({ content }: Request, { code }: ChatScene): Words {
  const title = theirs(content.purpose, LIMITS.purpose).theirs.normalize("NFC").replace(QUOTES, "'");
  return say`${code}, “${{ theirs: title }}”`;
}
const headed = (request: Request, scene: ChatScene): Words => say`${scene.isNew ? titled(request, scene) : scene.code}: `;

function dueText({ content: { due } }: Request, { when }: ChatScene): string {
  if (due === undefined) return "";
  const { text, isOver } = when.date(due);
  return isOver ? ` It was needed by ${text}.` : ` Needed by ${text}.`;
}

/** Those who said no, and how many of them gave a reason. */
function noesOf({ refusals }: Request) {
  const noes = refusals.filter(({ counts }) => counts);
  return { seats: noes.map(({ seat }) => seat), reasons: new Set(noes.filter(({ why }) => why !== null).map(({ seat }) => seat)).size };
}
const reasonsText = (reasons: number): string => (reasons === 1 ? "reason is" : "reasons are");

/** What the chat hasn't heard yet of how it came to this. */
export interface Before {
  readonly isCorrected: boolean;
  /** Somebody had signed, and then another payment came first. */
  readonly isAgain: boolean;
  /** The last that it heard was that nobody can sign. */
  readonly wasStuck: boolean;
}

/** It can be signed: what happened, and whose turn it is. */
export function openWords(request: Request, { isCorrected, isAgain, wasStuck }: Before, scene: ChatScene): Words {
  const { people, code, isNew } = scene;
  const asker = people.name(request.seat);
  const again = "has to be signed again, because another payment came first.";
  const start = isNew
    ? say`${headed(request, scene)}${asker} asked.${isAgain ? ` It ${again}` : ""}`
    : isAgain
      ? `${code} ${again}`
      : wasStuck
        ? `${code} can be signed now.`
        : say`${code}:${isCorrected ? say` ${asker} corrected it, so it needs new signatures.` : ""}`;
  const signers = (request.signing?.signed ?? []).map(({ seat }) => seat);
  const signed = signers.length === 0 ? "" : say` ${some(signers, scene)} signed.`;
  const { seats, reasons } = noesOf(request);
  const no = seats.length === 0 ? "" : say` ${some(seats, scene)} won't sign${reasons === 0 ? ", and gave no reason." : `. The ${reasonsText(reasons)} in Ringi.`}`;
  const asked = (request.turn?.asked ?? []).map(({ seat }) => seat);
  return say`${start}${signed}${no} ${call(asked, scene)}, your turn.${isNew ? dueText(request, scene) : ""}`;
}

/** Nobody can sign it, and that stays so until somebody does something about it. */
export const stuckWords = (request: Request, scene: ChatScene): Words =>
  say`${headed(request, scene)}${scene.people.name(request.seat)} asked. It can't be signed yet, and Ringi says why.`;

export function refusedWords(request: Request, scene: ChatScene): Words {
  const { reasons } = noesOf(request);
  const [start, asker] = [headed(request, scene), call([request.seat], scene)];
  return reasons === 0
    ? say`${start}refused, and nobody gave a reason. ${asker}, you can correct it or take it back.`
    : say`${start}refused. ${asker}, the ${reasonsText(reasons)} in Ringi.`;
}

export const takenBackWords = (request: Request, scene: ChatScene): Words =>
  say`${headed(request, scene)}${scene.people.name(request.seat)} took it back${request.canStillLand ? ", but enough had signed it before, so it can still land." : ". Nobody has to sign it any more."}`;

export const overWords = (request: Request, scene: ChatScene): Words =>
  say`${headed(request, scene)}over, because the money that it started from is spent. ${call([request.seat], scene)}, ask for it anew if it's still needed.`;

/** `isOdd`: not what was asked last, or not only that. Ringi's page says more. */
export const landedWords = (request: Request, isOdd: boolean, scene: ChatScene): Words =>
  say`${headed(request, scene)}landed${isOdd ? say`, but not quite as it was asked. ${call([request.seat], scene)}, look into Ringi.` : ". Nothing left to do."}`;

/** Nothing new for days, and it's still somebody's turn. */
export function reminderWords(request: Request, isForBackup: boolean, scene: ChatScene): Words {
  const { asked = [], backup = [] } = request.turn ?? {};
  const seats = asked.map(({ seat }) => seat);
  const since = scene.when.day(Math.min(...asked.map(({ since }) => since.time)));
  const [start, due] = [titled(request, scene), dueText(request, scene)];
  if (!isForBackup) return say`${start}, has waited since ${since}. ${call(seats, scene)}, your turn.${due}`;
  // As many as are missing.
  const others = backup.slice(0, seats.length).map(({ seat }) => seat);
  return say`${start}, has waited for ${some(seats, scene)} since ${since}. ${call(others, scene)}, you can sign instead.${due}`;
}

export const UNEXPLAINED: Words = ["Ringi can't explain a payment of the group. Before anybody signs, somebody has to look into Ringi."];

/** What the page says when something is wrong with the chat itself. Of its address nobody sees more than the end. */
export const CHAT_TROUBLES = {
  "chat.form": () =>
    "The address of the group's chat isn't that of a webhook in Discord, so the chat hears nothing from Ringi. Whoever set up the group can put in the right one.",
  "chat.gone": ({ end }: { readonly end: string }) =>
    `Discord doesn't know the group's webhook any more, the one whose address ends with “${end}”. So the chat hears nothing from Ringi. Make a new webhook in Discord, and give its address to whoever set up the group: they can put it in.`,
  "chat.refused": () =>
    "Discord turns away what Ringi writes to the group's chat. Ringi tries again later. Until then, tell each other yourselves whose turn it is.",
  "chat.full": ({ until }: { readonly until: string }) =>
    `Discord takes nothing more from Ringi before ${until}. Then Ringi goes on by itself.`,
  "chat.silent": () =>
    "Ringi can't reach the group's chat right now, and keeps trying. Whoever else has Ringi open tells the chat instead.",
} as const;
