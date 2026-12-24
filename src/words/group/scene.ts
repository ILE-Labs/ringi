// What every screen of a group is made from, and what several of them say alike.

import type { Answer, PaidBefore, Request, Since } from "../../group/answer.ts";
import { LIMITS } from "../../group/limits.ts";
import type { Seal, Words } from "../../program/calls.ts";
import type { Facts } from "../../program/group.ts";
import type { People } from "./people.ts";
import { say, theirs } from "./text.ts";
import type { When } from "./when.ts";

export interface Scene {
  readonly answer: Answer;
  readonly facts: Facts;
  readonly people: People;
  readonly when: When;
  /** What the group has paid an address, the newest first. */
  readonly paidBefore: (address: string) => readonly PaidBefore[];
}

/** Of a request with several versions, the one that counts: the one that was paid, otherwise the latest. */
export const isCurrent = ({ id, paid, correctedBy }: Request): boolean =>
  paid === null ? correctedBy.length === 0 : paid.version === id;

export const purposeOf = ({ content }: Request): Words => [theirs(content.purpose, LIMITS.purpose)];

/** "1 day", "4 days". */
const days = (number: number): string => `${number} ${number === 1 ? "day" : "days"}`;

/** "Sam's turn: 4 days (since 8 Dec)" */
export function turnText(seat: number, { time }: Since, { people, when }: Scene): Words {
  const passed = when.days(time);
  const since = passed === 0 ? ` (since ${when.clock(time)} today)` : `: ${days(passed)} (since ${when.day(time)})`;
  return say`${people.Whose(seat)} turn${since}`;
}

/** There's a payment that this member can sign now. */
export const isOffered = ({ offer }: Request): boolean => offer?.do === "sign" || offer?.do === "build";

/** Nobody can sign it at this moment, or nobody may. */
export const isStopped = ({ offer }: Request): boolean => offer?.do === "wait" || offer?.do === "explain";

/** Everybody's place on the sheet: those who have signed, those who are asked, and those who said no. */
export function sealsOf(request: Request, scene: Scene): Seal[] {
  const { paid, signing, turn, refusals } = request;
  const { people, when } = scene;
  const signed = paid?.signed ?? signing?.signed ?? [];
  const seal = (kind: Seal["kind"], seat: number, text: Words): Seal => ({ kind, letter: people.letter(seat), text });
  // Somebody can say no twice, and can sign after all. The last word counts.
  const noes = new Map(paid === null ? refusals.map((no) => [no.seat, no]) : []);
  for (const { seat } of signed) noes.delete(seat);
  return [
    ...signed.map(({ seat, time }) => seal("signed", seat, say`${people.Who(seat)} signed, ${when.day(time)}`)),
    ...[...noes.values()].map(({ seat, time }) => seal("refused", seat, say`${people.Who(seat)} said no, ${when.day(time)}`)),
    // Nobody is told how long they've been waited for while they can't do anything.
    ...(turn?.asked ?? []).map(({ seat, since }) => seal("asked", seat, isStopped(request) ? say`Next: ${people.who(seat)}` : turnText(seat, since, scene))),
  ];
}

/** "Sam is the backup" */
export function backupText({ turn }: Request, { people }: Scene): Words | null {
  const seats = (turn?.backup ?? []).map(({ seat }) => seat);
  const [first] = seats;
  if (first === undefined) return null;
  if (seats.length === 1) return people.isMe(first) ? ["You're the backup"] : say`${people.name(first)} is the backup`;
  return say`${people.all(seats)} are the backup`;
}

/** "In a block, 3 of 24" */
export const blockText = (depth: bigint): string => `In a block, ${depth} of 24`;

/** The file for Neuron that lies there for this request, and whether it's for the payment that's to be signed now. */
export function neuronFor(request: Request, { facts }: Scene) {
  const { id, offer, signing } = request;
  const file = facts.atNeuron.find(({ request }) => request === id);
  if (file === undefined) return { file: null, isRight: false } as const;
  // Of a payment that nobody has signed yet, only the program can say whether it's still the same.
  const payment = offer?.do === "sign" ? offer.payment : (signing?.payment ?? file.payment);
  return { file, isRight: isOffered(request) && payment === file.payment } as const;
}
