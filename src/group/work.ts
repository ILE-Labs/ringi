// The whole answer: from the same items and the same chain, the same one on every member's computer, down to its order.

import { encodeAddress } from "../engine/address.ts";
import type { LiveCell } from "../engine/cells.ts";
import { isPlain, sumOf } from "../engine/choose.ts";
import { NETWORK } from "../engine/request.ts";
import type { Hex, Script } from "../engine/sheet.ts";
import type { Answer, Group, Ignored, Known, Missing, NoAnswer, Paid, Request, State } from "./answer.ts";
import { unexplained } from "./explain.ts";
import { nameOf, type Past } from "./path.ts";
import { because, whyOf } from "./reasons.ts";
import { remembered } from "./remember.ts";
import { sceneOf, type Scene } from "./scene.ts";
import { earlierFor } from "./signatures.ts";
import { storyOf, type Story } from "./story.ts";

/** The order in which they're told: what still needs somebody comes first. */
const ORDER: readonly State[] = ["open", "refused", "over", "landed", "taken back", "corrected"];

function byRank(a: Request, b: Request): number {
  const signatures = ({ signing }: Request): number => signing?.signed.length ?? 0;
  const block = ({ paid }: Request): bigint => paid?.block.number ?? 0n;
  return (
    ORDER.indexOf(a.state) - ORDER.indexOf(b.state) ||
    (a.state === "open" ? signatures(b) - signatures(a) : 0) ||
    (a.state === "landed" ? Number(block(b) - block(a)) : 0) ||
    (a.id < b.id ? -1 : 1)
  );
}

/** Each request with the others that the same payment has ended, or would end. */
function withOthers(stories: readonly Story[]): Request[] {
  const all = stories.flatMap(({ requests }) => requests);
  const own = new Map(stories.flatMap((story) => story.requests.map(({ id }) => [id, story])));
  const ended = Map.groupBy(all, ({ paid }) => paid?.payment);
  const standing = new Map(stories.flatMap((story) => [...story.standing]));
  // From another cell on, there may be another payment. One lock has one address only: the engine reads no other.
  const nextOf = ({ id, state, content: { payee, amount } }: Request): string | null =>
    state === "open" && standing.has(id) ? `${standing.get(id)} ${amount} ${payee}` : null;
  const next = Map.groupBy(all, nextOf);
  return all.map((request): Request => {
    const { id, paid } = request;
    const key = nextOf(request);
    const same = key === null ? [] : (next.get(key) ?? []).filter((other) => own.get(other.id) !== own.get(id));
    const sameAs = same.map((other) => other.id).sort();
    if (paid === null) return { ...request, sameAs };
    const versions = new Set(ended.get(paid.payment)?.map((other) => (other.paid as Paid).version));
    versions.delete(paid.version);
    return { ...request, sameAs, paid: { ...paid, together: [...versions].sort() } };
  });
}

const addressOf = remembered((lock: Script) => encodeAddress(lock, NETWORK));

function shownGroup({ group: { group, creator, chatSince, members, removed, full } }: Scene, id: string): Group {
  const { name, lock, config, relays, chat = null } = group;
  return { id, name, address: addressOf(lock), lock, config, relays, chat, chatSince, creator, members, removed, full };
}

/** What every node that answers lists of the group's money, by the one that says less of the same cells. */
function balanceOf({ group: { group }, chain: { views } }: Scene): bigint | null {
  const isEverywhere = ({ out_point }: LiveCell): boolean => views.every(({ listed }) => listed.has(nameOf(out_point)));
  const sums = views.map(({ says }) => sumOf(says.cells.filter((cell) => isPlain(cell, group.lock) && isEverywhere(cell))));
  return sums.toSorted((a, b) => Number(a - b))[0] ?? null;
}

function ignoredOf({ group, requests, noesTo }: Scene): Ignored[] {
  const noKey = [...noesTo.values()].flat().filter(({ key, content }) => {
    const seat = group.seats.get(key) as number;
    const asked = group.all.get(content.request);
    // Whoever asked can take the request back without a key, from any of their programs.
    return group.members[seat]?.signer === null && (asked === undefined || group.seats.get(asked.key) !== seat);
  });
  return [
    ...[...group.ignored].map(([id, reason]) => {
      const item = group.all.get(id);
      const no = reason === "counts.removed" && item?.type === "refused" ? { no: { seat: group.seats.get(item.key) as number, request: item.content.request } } : {};
      return { ...because(reason), id, ...no };
    }),
    ...[...requests.ignored].map(([id, why]) => ({ ...why, id })),
    ...noKey.map(({ id }) => ({ ...because("counts.no-key"), id })),
  ].sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** The transactions that aren't here, though a payment that's offered or complete can't be made without them. */
function absentFor({ requests, send }: Pick<Answer, "requests" | "send">, { transactions }: Known, { chain }: Scene): Hex[] {
  const offered = requests.flatMap(({ offer }) => {
    if (offer?.do === "build") return offer.cells.map(({ out_point }) => out_point);
    return offer?.do === "sign" ? offer.cells : [];
  });
  const cells = [...offered, ...send.flatMap((each) => each.cells)];
  const here = earlierFor(cells, transactions, chain.views);
  return cells.map(({ tx_hash }) => tx_hash).filter((hash) => !here.has(hash));
}

/** Nobody who gets the answer can change it for somebody else. */
export function frozen<T>(value: T): T {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) return value;
  for (const each of Object.values(value)) frozen(each);
  return Object.freeze(value);
}

function answerOf(known: Known, scene: Scene): Answer {
  const { group, chain, me, signatures } = scene;
  const stories = scene.requests.families.map((family) => storyOf(family, scene));
  const requests = withOthers(stories).sort(byRank);
  const send = stories.flatMap((story) => story.send).sort((a, b) => (a.payment + a.version < b.payment + b.version ? -1 : 1));

  // One payment can stop several requests: it's told once.
  const strange = new Map<Hex, { readonly past: Past; readonly stops: string[] }>();
  for (const story of stories) {
    const waiting = story.requests.filter(({ state }) => state === "open" || state === "refused").map(({ id }) => id);
    for (const past of story.unexplained) {
      const entry = strange.get(past.hash) ?? { past, stops: [] };
      entry.stops.push(...waiting);
      strange.set(past.hash, entry);
    }
  }
  const told = [...strange.values()].map(({ past, stops }) => unexplained(past, stops, scene));
  const remember = new Map<string, Missing>(
    stories.flatMap((story) => story.remember).map((each) => [nameOf(each.cell), each]),
  );
  return {
    outcome: "worked out",
    group: shownGroup(scene, known.group),
    me: { seat: group.seats.get(known.me.key) ?? null, isRemoved: me.isRemoved, canSign: me.canSign },
    nodes: { answered: chain.views.length as 0 | 1 | 2, tip: chain.views.length === 0 ? null : chain.tip },
    balance: balanceOf(scene),
    requests,
    unexplained: told.sort((a, b) => Number(a.block.number - b.block.number) || (a.payment < b.payment ? -1 : 1)),
    send,
    wanted: [...new Set([...signatures.wanted, ...absentFor({ requests, send }, known, scene)])].sort(),
    remember: [...remember.keys()].sort().map((name) => remember.get(name) as Missing),
    ignored: ignoredOf(scene),
  };
}

/** Where everything stands, and what's to be done. Whatever is handed in, this doesn't throw. */
export function workOut(known: Known): Answer | NoAnswer {
  try {
    const scene = sceneOf(known);
    if (scene === null) return Object.freeze({ outcome: "can't", ...because("group.absent") });
    return frozen(answerOf(known, scene));
  } catch (error) {
    return Object.freeze({ outcome: "can't", ...whyOf(error) });
  }
}
