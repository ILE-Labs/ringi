// The payments that members have signed for one version of a request, and that can still land.

import type { Hex, OutPoint } from "../engine/sheet.ts";
import type { Item } from "./items.ts";
import { nameOf, type Path, type View } from "./path.ts";
import type { Version } from "./requests.ts";
import type { Scene } from "./scene.ts";

export interface Candidate {
  readonly payment: Hex;
  readonly cells: readonly OutPoint[];
  /** The one of them where the request's path stands. */
  readonly first: OutPoint;
  /** The items whose signatures were checked and that the group's lock takes. */
  readonly items: readonly Item<"signature">[];
  readonly signed: ReadonlySet<Hex>;
  readonly isComplete: boolean;
  /**
   * Whether every node that answers has all of its cells. If only one of two does, it can still land, so it's shown and
   * sent: a node can't hold it back by leaving a cell out. But it isn't offered for signing: a node could have made a
   * cell up, and then everybody would sign what never lands.
   */
  readonly isSure: boolean;
}

export interface Candidates {
  /** The one with the most signatures first, then the lower hash. Before all others, those that are sure. */
  readonly all: readonly Candidate[];
  /** Whether there's one that nobody can judge yet, because transactions are missing to check its signatures. */
  readonly isWaiting: boolean;
}

/** Whether this cell is where a request's path stands. */
const isStanding = (cell: OutPoint, { at, isThere }: Path): boolean =>
  at !== null && isThere && nameOf(cell) === nameOf(at);

/** Whether all of these cells are there by this node, and one of them is where the path stands. */
const isAlive = (cells: readonly OutPoint[], { there }: View, path: Path): boolean =>
  cells.some((cell) => isStanding(cell, path)) && cells.every((cell) => there.has(nameOf(cell)));

export function candidatesFor(
  version: Version,
  paths: readonly Path[],
  { chain: { views }, signatures, signaturesFor, signers }: Scene,
): Candidates {
  const all: Candidate[] = [];
  let isWaiting = false;
  const named = signaturesFor.get(version.id) ?? [];
  const nameFor = ({ payment, cells }: Item<"signature">["content"]) => `${payment} ${cells.map(nameOf).join(" ")}`;
  for (const items of Map.groupBy(named, ({ content }) => nameFor(content)).values()) {
    const [{ content: { payment, cells } }] = items as [Item<"signature">];
    // What can't land isn't even looked at: a member could name cells that never come.
    const alive = paths.filter((path, node) => isAlive(cells, views[node] as View, path));
    const first = cells.find((cell) => alive.some((path) => isStanding(cell, path)));
    if (first === undefined) continue;
    const isSure = alive.length === views.length;
    const verdicts = items.map((item) => signatures.isRight(item, version.item));
    if (isSure && verdicts.includes(null)) isWaiting = true;
    const right = items.filter((_, i) => verdicts[i] === true);
    const usable = right.filter(({ content }) => signers.usable.includes(content.signer));
    const signed = new Set(usable.map(({ content }) => content.signer));
    if (signed.size > 0) {
      all.push({ payment, cells, first, items: usable, signed, isComplete: signers.isEnough(signed), isSure });
    }
  }
  all.sort(
    (a, b) => Number(b.isSure) - Number(a.isSure) || b.signed.size - a.signed.size || (a.payment < b.payment ? -1 : 1),
  );
  return { all, isWaiting };
}
