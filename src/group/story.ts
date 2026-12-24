// One request with all its versions: what state each of them is in, who has signed and who said no, whose turn it is.
// The chain comes first: whatever anybody says, a request that's paid is paid, by whichever version and whoever did it.

import type { Hex } from "../engine/sheet.ts";
import type { Missing, No, Paid, Refusal, Request, Signing, Since, State, ToSend, Turn } from "./answer.ts";
import type { Item } from "./items.ts";
import { elsewhere, goneSince, hasEnded, lookAt } from "./look.ts";
import { offerFor } from "./offer.ts";
import { nameOf, type Past, type Path } from "./path.ts";
import { paymentRequestOf, type Version } from "./requests.ts";
import { signedBy, type Scene } from "./scene.ts";
import { candidatesFor, type Candidate, type Candidates } from "./signing.ts";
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
  const { group, signers, noesTo, me } = scene;
  const look = lookAt(family, scene);
  const { route, paid, unexplained, isUnjudged, gap } = look;
  const story = firstOf(family);
  const isAllOver = gap === null && family.every((version) => hasEnded(version, look, scene));
  const candidatesOf = new Map(
    family.map((version) => [version.id, candidatesFor(version, route.paths.get(version.id) ?? [], scene)]),
  );
  const complete = [...candidatesOf.values()].flatMap(({ all }) => all.filter(({ isComplete }) => isComplete));
  const send: ToSend[] = [];
  const remember: Missing[] = [];
  const requests = family.map((version): Request => {
    const { id, item, seat, isCorrected } = version;
    const paths = route.paths.get(id) ?? [];
    const candidates = candidatesOf.get(id) as Candidates;
    const [best] = candidates.all;
    const signing = best === undefined ? null : signingOf(best, paid, complete, scene);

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

    const since = goneSince(version, scene);
    if (since !== null && !route.isLanded) remember.push({ cell: item.content.first, since });
    const state: State = route.isLanded
      ? "landed"
      : own !== undefined
        ? "taken back"
        : isCorrected
          ? "corrected"
          : !canBeEnough
            ? "refused"
            : isAllOver
              ? "over"
              : "open";

    const standing = {
      version,
      paths,
      paid,
      gap,
      isApart: route.isApart,
      unexplained: unexplained.map(({ hash }) => hash),
      isUnjudged,
      goneSince: since,
      hasEnded: hasEnded(version, look, scene),
      elsewhere: elsewhere(standsAt(paths), family, look, scene),
      isHeld: signing !== null && signing.heldBy !== null,
      candidates,
    };
    // Whoever said no can think again. For the others, a refused request has nothing left to do.
    const mayAct = state === "open" || (state === "refused" && !isAllOver && me.signer !== null && refused.has(me.signer));
    const offer = mayAct && !me.isRemoved ? offerFor(standing, scene) : null;

    const ready = candidates.all.filter(({ isComplete }) => isComplete);
    if (state === "open" && paid === null) {
      const free = ready.filter((each) => rivalOf(each, complete) === null);
      send.push(...free.map((each) => toSend(version, each, scene)));
    }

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
      signing,
      missing: paid === null ? signers.missingWith(signed) : 0,
      turn: state === "open" && paid === null ? turnFor(version, best, counted, cameFirst, scene) : null,
      paid,
      canStillLand: state !== "open" && ready.length > 0,
      cameFirst,
      offer,
    };
  });
  const isWaited = requests.some(({ state }) => state === "open" || state === "refused");
  const standing = new Map<string, string>();
  for (const [id, paths] of route.isApart ? [] : route.paths) {
    const at = standsAt(paths);
    if (at !== null && paths[0]?.isThere === true) standing.set(id, at);
  }
  return { requests, send, remember, unexplained: isWaited ? unexplained : [], standing };
}

/** The cell where a path stands, if the nodes don't have it at different places. */
const standsAt = ([path]: readonly Path[]): string | null =>
  path === undefined || path.at === null ? null : nameOf(path.at);

/**
 * Another payment for the same request that has enough signatures and shares no cell with this one, so that both would
 * land. That takes a version that starts from other money, and people who didn't know of each other's.
 */
function rivalOf({ cells }: Candidate, complete: readonly Candidate[]): Candidate | null {
  const spent = new Set(cells.map(nameOf));
  return complete.find((other) => !other.cells.some((cell) => spent.has(nameOf(cell)))) ?? null;
}

/** The versions that name this one, the latest last: that's the one that names the most. */
const laterThan = (id: string, family: readonly Version[]): readonly string[] =>
  family
    .filter(({ item }) => item.content.earlier.includes(id))
    .sort((a, b) => a.item.content.earlier.length - b.item.content.earlier.length || (a.id < b.id ? -1 : 1))
    .map((version) => version.id);

function signingOf(best: Candidate, paid: Paid | null, complete: readonly Candidate[], scene: Scene): Signing {
  const { payment, cells, items, isComplete } = best;
  // A payment on the chain isn't among those that can still land.
  const holding = paid === null ? rivalOf(best, complete) : paid;
  return { payment, cells, signed: signedBy(items, scene), isComplete, heldBy: isComplete ? (holding?.payment ?? null) : null };
}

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
