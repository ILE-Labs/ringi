// What every screen of a group is made from, and what several of them say alike.

import type { Answer, PaidBefore, Request, Since } from "../../group/answer.ts";
import { LIMITS } from "../../group/limits.ts";
import type { Seal, Words } from "../../program/calls.ts";
import type { Facts } from "../../program/group.ts";
import type { People } from "./people.ts";
import { listed, say, theirs } from "./text.ts";
import type { When } from "./when.ts";

export interface Scene {
  readonly answer: Answer;
  readonly facts: Facts;
  readonly people: People;
  readonly when: When;
  /** What the group has paid an address, the newest first. */
  readonly paidBefore: (address: string) => readonly PaidBefore[];
  /** What the group's chat calls each request, by its first version. Empty if the group has no chat. */
  readonly codes: ReadonlyMap<string, string>;
}

/** Of a request with several versions, the one that counts: the one that was paid, otherwise the latest. */
export const isCurrent = ({ id, paid, correctedBy }: Request): boolean =>
  paid === null ? correctedBy.length === 0 : paid.version === id;

/**
 * So many of them, taken from each asker in turn: whoever asks for a thousand things can't push out what the others have
 * asked for. They stay in their order.
 */
export function fairly(all: readonly Request[], most: number): readonly Request[] {
  if (all.length <= most) return all;
  const asked = new Map<number, number>();
  const turns = all.map((request) => {
    const turn = asked.get(request.seat) ?? 0;
    asked.set(request.seat, turn + 1);
    return { request, turn };
  });
  const taken = new Set(turns.toSorted((a, b) => a.turn - b.turn).slice(0, most).map(({ request }) => request));
  return all.filter((request) => taken.has(request));
}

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
  // What anybody has said is over once it's paid. Somebody can say no twice.
  const said = paid === null ? refusals : [];
  const noes = new Map(said.filter(({ counts }) => counts).map((no) => [no.seat, no]));
  // Beside a signature it doesn't count. It's told all the same: nobody can say which of the two came first (`noesOf`).
  const also = (seat: number) => (said.some((no) => no.seat === seat) ? ", and said no" : "");
  return [
    ...signed.map(({ seat, time }) => seal("signed", seat, say`${people.Who(seat)} signed, ${when.day(time)}${also(seat)}`)),
    ...[...noes.values()].map(({ seat, time }) => seal("refused", seat, say`${people.Who(seat)} said no, ${when.day(time)}`)),
    // Nobody is told how long they've been waited for while they can't do anything.
    ...(turn?.asked ?? []).map(({ seat, since }) => seal("asked", seat, isStopped(request) ? say`Next: ${people.who(seat)}` : turnText(seat, since, scene))),
  ];
}

/**
 * "Rui asked for the same: “Paint”. One payment ends both." Null if no other open request is for the same address and
 * the same amount, from the same money. For the list, without what each of them is for: they stand there themselves.
 */
export function sameText(request: Request, { answer, people }: Scene, isForList = false): Words | null {
  const { sameAs = [] } = request as Request & { readonly sameAs?: readonly string[] };
  const others = answer.requests.filter(({ id }) => sameAs.includes(id));
  const [first = -1, ...more] = new Set(others.map(({ seat }) => seat));
  if (others.length === 0) return null;
  const who = more.length === 0 ? people.Who(first) : people.all([first, ...more]);
  const what = isForList ? "" : say`: ${listed(others.slice(0, 5).map((other) => say`“${purposeOf(other)}”`))}`;
  return say`${who} asked for the same${what}. One payment ends ${others.length === 1 ? "both" : "all of them"}.`;
}

/** The other requests that its payment on the chain was for as well. */
export const paidWith = ({ id, story, paid }: Request, { answer }: Scene): readonly Request[] =>
  paid?.version === id ? answer.requests.filter((other) => other.story !== story && paid.together.includes(other.id)) : [];

/** Who can sign instead of those who are asked. Once enough have signed, nobody has to any more. */
export const backupsOf = ({ turn, signing }: Request): readonly number[] =>
  signing?.isComplete === true ? [] : (turn?.backup ?? []).map(({ seat }) => seat);

/** "Sam is the backup" */
export function backupText(request: Request, { people }: Scene): Words | null {
  const seats = backupsOf(request);
  const [first] = seats;
  if (first === undefined) return null;
  if (seats.length === 1) return people.isMe(first) ? ["You're the backup"] : say`${people.name(first)} is the backup`;
  return say`${people.all(seats)} are the backup`;
}

/** "In a block, 3 of 24". Once it's deep enough, only a node that's silent or behind keeps it from having landed. */
export const blockText = (depth: bigint): string => (depth < 24n ? `In a block, ${depth} of 24` : "In a block");

/**
 * "Landed 3 Dec, 09:12", or "In a block since 14:01 today, 3 of 24". It takes both nodes to say "landed". So while one
 * of them is silent, what landed long ago is "In a block since 3 Dec, 09:12, seen by one node so far".
 */
export function paidText({ block: { time }, depth, byBoth, isSettled }: NonNullable<Request["paid"]>, { when }: Scene): string {
  if (isSettled) return `Landed ${when.moment(time)}`;
  const since = when.days(time) === 0 ? `${when.clock(time)} today` : when.moment(time);
  return `In a block since ${since}${depth < 24n ? `, ${depth} of 24` : ""}${byBoth ? "" : ", seen by one node so far"}`;
}

/** The file for Neuron that lies there for this request, and whether it's for the payment that's to be signed now. */
export function neuronFor(request: Request, { facts }: Scene) {
  const { id, offer, signing } = request;
  const file = facts.atNeuron.find(({ request }) => request === id);
  if (file === undefined) return { file: null, isRight: false } as const;
  // Of a payment that nobody has signed yet, only the program can say whether it's still the same.
  const payment = offer?.do === "sign" ? offer.payment : (signing?.payment ?? file.payment);
  return { file, isRight: isOffered(request) && payment === file.payment } as const;
}
