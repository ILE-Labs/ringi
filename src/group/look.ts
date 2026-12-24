// What the chain says of a request with all its versions, whatever anybody here says of it: what has paid it, which
// payments nothing explains, whose path has ended, and whether the versions' paths stand at the same cell.

import { DEPTH } from "../engine/rules.ts";
import type { Paid } from "./answer.ts";
import { explained } from "./explain.ts";
import { nameOf, sightingOf, type Past, type Path } from "./path.ts";
import type { OwnReason } from "./reasons.ts";
import type { Version } from "./requests.ts";
import { pays, routeOf, type Route } from "./route.ts";
import { genuineOn, signedBy, type Scene } from "./scene.ts";

export interface Look {
  readonly route: Route;
  readonly paid: Paid | null;
  /** The payments on its paths that nothing here explains. */
  readonly unexplained: readonly Past[];
  /** Whether there's one that nobody can judge yet, because transactions are missing. */
  readonly isUnjudged: boolean;
  /** Why an earlier version that's named isn't among these. Null if all of them are here. */
  readonly gap: OwnReason | null;
}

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
 * Every version names all the earlier ones. If one of those isn't here, nobody knows from which money it starts, and
 * somebody may be signing for it at this moment. If it's here and nobody could ever make a payment for it, that's no gap.
 */
function gapIn(family: readonly Version[], { group, versions, requests }: Scene): OwnReason | null {
  const named = family.flatMap(({ item }) => item.content.earlier);
  const others = named.filter((id) => !versions.has(id) && !requests.ignored.has(id));
  const isAny = (reason: OwnReason): boolean => others.some((id) => group.ignored.get(id) === reason);
  if (isAny("counts.newer")) return "wait.version-newer";
  if (isAny("counts.removed")) return "wait.version-removed";
  return others.some((id) => !group.all.has(id)) ? "wait.version" : null;
}

/**
 * What the list can't explain, a person decides, also if it's on an earlier version's path: it may have been for a
 * version that hasn't come yet. Not while the nodes disagree, because then one of them may have made it up.
 */
export function lookAt(family: readonly Version[], scene: Scene): Look {
  const route = routeOf(family, scene);
  const paid = paidBy(route, family, scene);
  const gap = gapIn(family, scene);
  if (paid !== null || route.isApart) return { route, paid, unexplained: [], isUnjudged: false, gap };
  const others = new Map([...route.before.values()].flat().map(({ past }) => [past.hash, past]));
  const judged = [...others.values()].map((past) => ({ past, answer: explained(past, scene) }));
  return {
    route,
    paid,
    unexplained: judged.filter(({ answer }) => answer === "no").map(({ past }) => past),
    isUnjudged: judged.some(({ answer }) => answer === "missing"),
    gap,
  };
}

/**
 * Since which block a request's first cell has been missing, though nothing on the chain has spent it: its block may
 * have been dropped, and come back. It takes both nodes to say so for the first time, and any of them to deny it. While
 * one is silent, what was known stays as it is.
 */
export function goneSince({ item }: Version, { chain: { views, tip }, missing }: Scene): bigint | null {
  const name = nameOf(item.content.first);
  if (views.some(({ there, spentBy }) => there.has(name) || spentBy.has(name))) return null;
  return missing.get(name) ?? (views.length === 2 ? tip : null);
}

/** A version's path, as the first node has it that answers: if they don't have it alike, nothing here is asked of it. */
const pathOf = ({ id }: Version, { route }: Look): Path | undefined => route.paths.get(id)?.[0];

/** The block with which a version's path came to an end: nothing came back, or its first cell went. Null if it goes on. */
function endOf(version: Version, look: Look, scene: Scene): bigint | null {
  const path = pathOf(version, look);
  const last = path?.payments.at(-1);
  if (path === undefined || path.isThere) return null;
  if (last === undefined) return goneSince(version, scene);
  return path.at === null ? (sightingOf(last.hash, scene.chain)?.block.number ?? null) : null;
}

/**
 * Whether the money that a version started from is gone for good, and nothing of it came back to the group: then no
 * payment for it can ever be made. Never as long as something on the way there needs explaining. Whoever asks anew
 * after "over" gets another path, and couldn't see there that it was this request that was paid.
 */
export function hasEnded(version: Version, look: Look, scene: Scene): boolean {
  const { chain } = scene;
  const { route, paid, unexplained, isUnjudged } = look;
  if (chain.views.length < 2 || paid !== null || route.isApart || unexplained.length > 0 || isUnjudged) return false;
  const end = endOf(version, look, scene);
  if (end === null || chain.tip - end < DEPTH) return false;
  const last = pathOf(version, look)?.payments.at(-1);
  return last === undefined || sightingOf(last.hash, chain)?.isSettled === true;
}

/** Other versions of a request, whose paths stand at another cell and may still go on. */
export interface Elsewhere {
  /** The block with which the last of these paths came to an end: they're over once it's settled. Null if one goes on. */
  readonly end: bigint | null;
}

/**
 * Every Ringi starts a correction where the version before stands, or from other money once that path is over. But who
 * asks can write what they like, and an old folder has forgotten a version. Then there are two paths, and a payment on
 * each of them: they share no cell, so both would land. So nothing is signed for a version while another one's path
 * stands elsewhere and hasn't ended. That a payment is on its way there needn't be known here: what somebody signs in
 * Neuron is seen only once it's sent.
 */
export function elsewhere(at: string | null, family: readonly Version[], look: Look, scene: Scene): Elsewhere | null {
  const others = family.filter((version) => {
    const there = pathOf(version, look)?.at ?? null;
    return (there === null || nameOf(there) !== at) && !hasEnded(version, look, scene);
  });
  if (others.length === 0) return null;
  const ends = others.map((version) => endOf(version, look, scene));
  return { end: ends.reduce((a, b) => (a === null || b === null ? null : a > b ? a : b)) };
}

/** The cells where the paths of a request's versions go on, each once. An honest program keeps them all at one. */
export function placesOf(family: readonly Version[], look: Look, scene: Scene): ReadonlyMap<string, Version> {
  const places = new Map<string, Version>();
  for (const version of family) {
    const at = pathOf(version, look)?.at ?? null;
    if (at === null || endOf(version, look, scene) !== null || places.has(nameOf(at))) continue;
    places.set(nameOf(at), version);
  }
  return places;
}
