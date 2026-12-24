// One request with all its versions: what state each of them is in, who has signed and who said no, whose turn it is.
// The chain comes first: whatever anybody says, a request that's paid is paid, by whichever version and whoever did it.

import { DEPTH } from "../engine/rules.ts";
import type { Hex } from "../engine/sheet.ts";
import type { Missing, No, Paid, Refusal, Request, Signing, Since, State, ToSend, Turn } from "./answer.ts";
import { explained } from "./explain.ts";
import type { Item } from "./items.ts";
import { offerFor } from "./offer.ts";
import { nameOf, sightingOf, type Chain, type Past } from "./path.ts";
import { paymentRequestOf, type Version } from "./requests.ts";
import { pays, routeOf, type Route } from "./route.ts";
import { genuineOn, signedBy, type Scene } from "./scene.ts";
import { candidatesFor, type Candidate } from "./signing.ts";
import { turnOf } from "./turns.ts";

export interface Story {
  readonly requests: readonly Request[];
  readonly send: readonly ToSend[];
  readonly remember: readonly Missing[];
  /** The payments that nothing explains, if one of the versions waits for that. */
  readonly unexplained: readonly Past[];
  /** By the version's id: the cell that its next payment has to spend, if every node that answers has it there. */
  readonly standing: ReadonlyMap<string, string>;
}

/** By time, and those of one moment in an order that has nothing to do with how they came. */
const byTime = (a: Item, b: Item): number => a.time - b.time || (a.id < b.id ? -1 : 1);

/** Of versions that a payment pays alike: the one that was signed for, then the latest, then the lower id. */
function versionPaid(past: Past, family: readonly Version[], scene: Scene): string {
  const signedFor = new Set(genuineOn(past, scene).map(({ content }) => content.request));
  const [first] = family
    .filter((version) => pays(past, version))
    .sort(
      (a, b) =>
        Number(signedFor.has(b.id)) - Number(signedFor.has(a.id)) ||
        Number(a.isCorrected) - Number(b.isCorrected) ||
        (a.id < b.id ? -1 : 1),
    );
  return (first as Version).id;
}

function paidBy({ payer, isLanded }: Route, family: readonly Version[], scene: Scene): Paid | null {
  if (payer === null) return null;
  const { past, block, depth, byBoth } = payer;
  return {
    payment: past.hash,
    block,
    depth,
    byBoth,
    isSettled: isLanded,
    version: versionPaid(past, family, scene),
    together: [],
    signed: signedBy(genuineOn(past, scene), scene),
  };
}

/**
 * Since which block a request's first cell has been missing, though nothing on the chain has spent it: its block may
 * have been dropped, and come back. It takes both nodes to say so for the first time, and any of them to deny it. While
 * one is silent, what was known stays as it is.
 */
function goneSince({ item }: Version, { views, tip }: Chain, missing: ReadonlyMap<string, bigint>): bigint | null {
  const name = nameOf(item.content.first);
  if (views.some(({ there, spentBy }) => there.has(name) || spentBy.has(name))) return null;
  return missing.get(name) ?? (views.length === 2 ? tip : null);
}

/** What the chain says of a request, whatever state it's in. */
export interface Look {
  readonly route: Route;
  readonly paid: Paid | null;
  /** The payments on its paths that nothing here explains. */
  readonly unexplained: readonly Past[];
  /** Whether there's one that nobody can judge yet, because transactions are missing. */
  readonly isUnjudged: boolean;
}

/**
 * What the list can't explain, a person decides, also if it's on an earlier version's path: it may have been for a
 * version that hasn't come yet. Not while the nodes disagree, because then one of them may have made it up.
 */
export function lookAt(family: readonly Version[], scene: Scene): Look {
  const route = routeOf(family, scene);
  const paid = paidBy(route, family, scene);
  if (paid !== null || route.isApart) return { route, paid, unexplained: [], isUnjudged: false };
  const others = new Map([...route.before.values()].flat().map(({ past }) => [past.hash, past]));
  const judged = [...others.values()].map((past) => ({ past, answer: explained(past, scene) }));
  return {
    route,
    paid,
    unexplained: judged.filter(({ answer }) => answer === "no").map(({ past }) => past),
    isUnjudged: judged.some(({ answer }) => answer === "missing"),
  };
}

/**
 * Whether the money that a version started from is gone for good, and nothing of it came back to the group: then no
 * payment for it can ever be made. Never as long as something on the way there needs explaining. Whoever asks anew
 * after "over" gets another path, and couldn't see there that it was this request that was paid.
 */
export function hasEnded(version: Version, { route, paid, unexplained, isUnjudged }: Look, scene: Scene): boolean {
  const { chain, missing } = scene;
  const [path] = route.paths.get(version.id) ?? [];
  if (path === undefined || chain.views.length < 2 || paid !== null || route.isApart) return false;
  if (unexplained.length > 0 || isUnjudged) return false;
  const last = path.payments.at(-1);
  if (last !== undefined) return path.at === null && sightingOf(last.hash, chain)?.isSettled === true;
  const since = goneSince(version, chain, missing);
  return !path.isThere && since !== null && chain.tip - since >= DEPTH;
}

/** The id of the first version, which every later one names. */
function firstOf(family: readonly Version[]): string {
  const first = family.find(({ item }) => item.content.earlier.length === 0);
  if (first !== undefined) return first.id;
  // It isn't here. What all of them name comes before what only some of them do.
  const named = family.flatMap(({ item }) => item.content.earlier).sort();
  return named.find((id) => family.every(({ item }) => item.content.earlier.includes(id))) ?? (named[0] as string);
}

const noOf = ({ time, content }: Item<"refused">, seat: number): No => ({ seat, time, why: content.why ?? null });

export function storyOf(family: readonly Version[], scene: Scene): Story {
  const { group, chain, signers, noesTo, missing, me } = scene;
  const look = lookAt(family, scene);
  const { route, paid, unexplained, isUnjudged } = look;
  const story = firstOf(family);
  const send: ToSend[] = [];
  const remember: Missing[] = [];
  const requests = family.map((version): Request => {
    const { id, item, seat, isCorrected } = version;
    const paths = route.paths.get(id) ?? [];
    const candidates = candidatesFor(version, paths, scene);
    const [best] = candidates.all;

    const noes = (noesTo.get(id) ?? []).toSorted(byTime).map((no) => ({ no, by: group.seats.get(no.key) as number }));
    const own = noes.find(({ by }) => by === seat);
    const signedAlive = new Set(candidates.all.flatMap(({ signed }) => [...signed]));
    const refusals = noes.flatMap(({ no, by }): Refusal[] => {
      const signer = group.members[by]?.signer ?? null;
      if (by === seat || signer === null) return [];
      return [{ ...noOf(no, by), signer, counts: !signedAlive.has(signer) }];
    });
    const counted = refusals.filter(({ counts }) => counts);
    const refused = new Set<Hex>(counted.map(({ signer }) => signer));
    const canBeEnough = signers.isEnough(new Set(signers.usable.filter((key) => !refused.has(key))));

    const isOver = hasEnded(version, look, scene);
    const since = goneSince(version, chain, missing);
    if (since !== null && !route.isLanded) remember.push({ cell: item.content.first, since });
    const state: State = route.isLanded
      ? "landed"
      : own !== undefined
        ? "taken back"
        : isCorrected
          ? "corrected"
          : !canBeEnough
            ? "refused"
            : isOver
              ? "over"
              : "open";

    const standing = {
      version,
      paths,
      paid,
      isApart: route.isApart,
      unexplained: unexplained.map(({ hash }) => hash),
      isUnjudged,
      goneSince: since,
      candidates,
    };
    // Whoever said no can think again. For the others, a refused request has nothing left to do.
    const mayAct = state === "open" || (state === "refused" && !isOver && me.signer !== null && refused.has(me.signer));
    const offer = mayAct && !me.isRemoved ? offerFor(standing, scene) : null;

    const complete = candidates.all.filter(({ isComplete }) => isComplete);
    if (state === "open" && paid === null) send.push(...complete.map((each) => toSend(version, each, scene)));

    const last = route.before.get(id)?.at(-1);
    const cameFirst = last === undefined ? null : { payment: last.past.hash, block: last.block };
    const signed = best?.signed ?? new Set<Hex>();
    return {
      id,
      content: item.content,
      seat,
      time: item.time,
      key: item.key,
      story,
      correctedBy: laterThan(id, family),
      sameAs: [],
      state,
      takenBack: own === undefined ? null : noOf(own.no, own.by),
      refusals,
      signing: best === undefined ? null : signingOf(best, paid, scene),
      missing: paid === null ? signers.missingWith(signed) : 0,
      turn: state === "open" && paid === null ? turnFor(version, best, counted, cameFirst, scene) : null,
      paid,
      canStillLand: state !== "open" && complete.length > 0,
      cameFirst,
      offer,
    };
  });
  const isWaited = requests.some(({ state }) => state === "open" || state === "refused");
  const standing = new Map<string, string>();
  for (const [id, [path]] of route.isApart ? [] : route.paths) {
    if (path !== undefined && path.at !== null && path.isThere) standing.set(id, nameOf(path.at));
  }
  return { requests, send, remember, unexplained: isWaited ? unexplained : [], standing };
}

/** The versions that name this one, the latest last: that's the one that names the most. */
const laterThan = (id: string, family: readonly Version[]): readonly string[] =>
  family
    .filter(({ item }) => item.content.earlier.includes(id))
    .sort((a, b) => a.item.content.earlier.length - b.item.content.earlier.length || (a.id < b.id ? -1 : 1))
    .map((version) => version.id);

const signingOf = ({ payment, cells, items, isComplete }: Candidate, paid: Paid | null, scene: Scene): Signing => ({
  payment,
  cells,
  signed: signedBy(items, scene),
  isComplete,
  heldBy: isComplete && paid !== null && paid.payment !== payment ? paid.payment : null,
});

function toSend({ id, item }: Version, { payment, cells, first, items, signed }: Candidate, { group, signers }: Scene): ToSend {
  const signatures = signers.usable
    .filter((key) => signed.has(key))
    .map((signer) => {
      const [first] = items.filter(({ content }) => content.signer === signer).toSorted(byTime);
      return { signer, signature: (first as Item<"signature">).content.signature };
    });
  return { payment, version: id, request: paymentRequestOf(item, group, first), cells, signatures };
}

function turnFor(
  { id, item, seat }: Version,
  best: Candidate | undefined,
  refusals: readonly Refusal[],
  cameFirst: Request["cameFirst"],
  scene: Scene,
): Turn {
  const { signers, seatOf, me } = scene;
  const moved = cameFirst?.block.time ?? 0;
  const start: Since =
    moved > item.time ? { time: moved, from: "block", seat: null } : { time: item.time, from: "request", seat };
  const acts = [
    ...signedBy(best?.items ?? [], scene).map((each) => ({ ...each, isNo: false })),
    // The oldest comes first, so somebody's second no changes nothing.
    ...refusals.map(({ signer, seat, time }) => ({ signer, seat, time, isNo: true })),
  ];
  const { asked, backup } = turnOf(signers.orderFor(id), signers, acts, start);
  const seated = <T extends { readonly signer: Hex }>(each: T) => ({ seat: seatOf.get(each.signer) as number, ...each });
  const isMe = ({ signer }: { readonly signer: Hex }): boolean => signer === me.signer && !me.isRemoved;
  const [askedToo, backupToo] = [asked.map(seated), backup.map((signer) => seated({ signer }))];
  return {
    asked: askedToo,
    backup: backupToo,
    me: askedToo.some(isMe) ? "asked" : backupToo.some(isMe) ? "backup" : null,
  };
}
