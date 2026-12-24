// Before somebody asks for a payment: what the request has to name, and what whoever asks has to see first. Two requests
// for the same amount to the same payee can't be told apart on the chain, so one payment ends both. That's the safe
// side, and it's why there's a question: "The same, or one more?" One more gets another amount, by a shannon or a few.

import { decodeAddress } from "../engine/address.ts";
import { inOrder, isPlain } from "../engine/choose.ts";
import { isSameScript, termsOf, type PaymentRequest } from "../engine/request.ts";
import type { Hex, OutPoint, Script } from "../engine/sheet.ts";
import type { LiveCell } from "../engine/cells.ts";
import type { CanAsk, CantAskYet, Known, NoAnswer, PaidBefore, Wish } from "./answer.ts";
import { elsewhere, hasEnded, lookAt, placesOf, type Look } from "./look.ts";
import { untilOver } from "./offer.ts";
import { byAge, isSamePlace, nameOf, pathFrom, sightingOf, type Past, type View } from "./path.ts";
import { Stop, because, whyOf, type OwnReason } from "./reasons.ts";
import type { Version } from "./requests.ts";
import { pays, routeOf } from "./route.ts";
import { sceneOf, type Scene } from "./scene.ts";
import { frozen } from "./work.ts";

const wait = (reason: OwnReason): CantAskYet => Object.freeze({ outcome: "wait", ...because(reason) });

const byId = (a: Version, b: Version): number => (a.id < b.id ? -1 : 1);

/** The plain cells that both nodes list alike, the oldest first. */
function commonCells([one, two]: readonly View[], lock: Script): readonly LiveCell[] {
  const textOf = ({ out_point, block, place }: LiveCell): string => `${block} ${place} ${nameOf(out_point)}`;
  const others = new Set(two?.says.cells.map(textOf));
  return inOrder(one?.says.cells.filter((cell) => isPlain(cell, lock) && others.has(textOf(cell))) ?? []);
}

/** What the group has paid to a lock, the newest first. */
function paidTo(payee: Script, { chain }: Pick<Scene, "chain">): PaidBefore[] {
  const hashes = new Set(chain.views.flatMap(({ byHash }) => [...byHash.keys()]));
  const found = [...hashes].flatMap((hash) => {
    const seen = sightingOf(hash, chain);
    const outputs = seen?.past.transaction.outputs.filter(({ lock }) => isSameScript(lock, payee)) ?? [];
    if (seen === null || outputs.length === 0) return [];
    const amount = outputs.reduce((all, { capacity }) => all + BigInt(capacity), 0n);
    return [{ payment: hash, block: seen.block, depth: seen.depth, byBoth: seen.byBoth, amount }];
  });
  return found.sort((a, b) => Number(b.block.number - a.block.number) || (a.payment < b.payment ? -1 : 1));
}

/** What the group has paid this address, by which payments and when, the newest first. */
export function paidBefore(known: Known, address: string): readonly PaidBefore[] {
  try {
    const scene = sceneOf(known);
    const payee = decodeAddress(address);
    return frozen(scene === null || payee === null ? [] : paidTo(payee.script, scene));
  } catch {
    return Object.freeze([]);
  }
}

/** All versions of the request that's to be corrected. */
function ownFamily(id: string, { requests }: Scene, key: string): readonly Version[] {
  const family = requests.families.find((each) => each.some((version) => version.id === id));
  if (family === undefined || family.some(({ item }) => item.key !== key)) throw new Stop("ask.not-own");
  return family;
}

/** The cell where a correction starts: the same as before, unless that path is over, and so are those of all others. */
function startOf(family: readonly Version[], look: Look, scene: Scene): OutPoint | null {
  if (look.paid !== null) throw new Stop("ask.paid");
  const places = placesOf(family, look, scene);
  // Wherever one more version started, it would stand at another cell than one of these: nobody could ever sign for it.
  if (places.size > 1) throw new Stop("ask.elsewhere");
  const [standing] = places.values();
  // One that may be over soon isn't over yet.
  const living = standing ?? family.find((version) => !hasEnded(version, look, scene));
  return living?.item.content.first ?? null;
}

/** Why nobody could pay a request at this moment that starts from this cell. Null if somebody could. */
function hindrance(
  { first, ...request }: PaymentRequest & { readonly first: OutPoint },
  [one, two]: readonly [View, View],
  family: readonly Version[],
  look: Look,
  scene: Scene,
): CanAsk["now"] {
  const { engine } = scene;
  const { lock } = request.group;
  const not = (reason: OwnReason) => ({ ...because(reason), block: null });
  const path = pathFrom(first, one, lock);
  if (!isSamePlace(path, pathFrom(first, two, lock))) return not("wait.nodes-apart");
  const { at, isThere } = path;
  if (at === null) return not("wait.ended");
  if (!isThere) return not("wait.gone");
  const others = elsewhere(nameOf(at), family, look, scene);
  if (others !== null) {
    const { do: _, ...until } = untilOver(others, scene);
    return until;
  }
  if (!one.listed.has(nameOf(at)) || !two.listed.has(nameOf(at))) return not("wait.on-its-way");
  const chosen = engine.choose({ ...request, first: at }, [one.says, two.says]);
  if (chosen.outcome === "chosen") return null;
  const { outcome, ...why } = chosen;
  return { block: null, ...why };
}

/** What a request or a correction has to say of the group's money and of its earlier versions, and what's the same. */
export function beforeAsking(known: Known, { payee, amount, link, corrects }: Wish): CanAsk | CantAskYet | NoAnswer {
  try {
    const scene = sceneOf(known);
    if (scene === null) throw new Stop("group.absent");
    const { group, chain, requests, me } = scene;
    if (!group.seats.has(known.me.key) || me.isRemoved) throw new Stop("ask.no-seat");
    if (me.isFull) throw new Stop("me.full");
    const { lock, config } = group.group;
    const terms = termsOf({ group: { lock, config }, payee, amount, first: null });
    const family = corrects === null ? [] : ownFamily(corrects, scene, known.me.key);
    const [one, two] = chain.views;
    if (one === undefined || two === undefined) return wait("ask.nodes");

    const look = lookAt(family, scene);
    // One of them may be behind, and then nobody knows whether the path is over.
    if (look.route.isApart) return wait("wait.nodes-apart");
    // Nobody would sign for one more version before this one has come.
    if (look.gap !== null) return wait(look.gap);
    const [oldest] = commonCells(chain.views, lock);
    const start = startOf(family, look, scene);
    const first = start ?? oldest?.out_point;
    if (first === undefined) {
      if (one.says.cells.length + two.says.cells.length > 0) return wait("wait.nodes-apart");
      throw new Stop("ask.no-money");
    }

    // Everything that one payment would end together with this request, whatever amount it gets.
    const onPaths = [...look.route.paths.values()].flat().flatMap(({ payments }) => payments);
    onPaths.push(...chain.views.flatMap((view) => pathFrom(first, view, lock).payments));
    const payments = [...new Map<Hex, Past>(onPaths.map((past) => [past.hash, past])).values()].sort(byAge);
    const others = requests.families
      .filter((each) => each !== family && !routeOf(each, scene).isLanded)
      .flat()
      .filter((version) => isSameScript(version.payee, terms.payee))
      .sort(byId);
    const isTaken = (shannons: bigint): boolean =>
      others.some((version) => version.amount === shannons) ||
      payments.some((past) => pays(past, { payee: terms.payee, amount: shannons }));
    let oneMore = amount + 1n;
    while (isTaken(oneMore)) oneMore += 1n;

    const asked = requests.families
      .filter((each) => each !== family)
      .flat()
      .sort(byId)
      .map(({ id, item, payee: other }) => ({
        request: id,
        samePayee: isSameScript(other, terms.payee),
        sameLink: link !== null && item.content.link === link,
      }));
    return frozen<CanAsk>({
      outcome: "can ask",
      first: { tx_hash: first.tx_hash, index: first.index },
      earlier: [...new Set(family.flatMap(({ id, item }) => [id, ...item.content.earlier]))].sort(),
      same: [
        ...others.filter((version) => version.amount === amount).map(({ id }) => ({ request: id })),
        ...payments.filter((past) => pays(past, terms)).map(({ hash }) => ({ payment: hash })),
      ],
      oneMore,
      paidBefore: paidTo(terms.payee, scene),
      askedBefore: asked.filter(({ samePayee, sameLink }) => samePayee || sameLink),
      now: hindrance({ group: { lock, config }, payee, amount, first }, [one, two], family, look, scene),
    });
  } catch (error) {
    return Object.freeze({ outcome: "can't", ...whyOf(error) });
  }
}
