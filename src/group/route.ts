// What the chain says of one request: where the paths of all its versions are, and what lies on them.

import { isSameScript } from "../engine/request.ts";
import type { Hex } from "../engine/sheet.ts";
import { byAge, isSamePlace, pathFrom, sightingOf, type Chain, type Past, type Path, type Sighting } from "./path.ts";
import type { Version } from "./requests.ts";
import type { Scene } from "./scene.ts";

export interface Route {
  /** By the version's id: its path, as each of the nodes has it that answer. */
  readonly paths: ReadonlyMap<string, readonly Path[]>;
  /** Whether two nodes have one of them at different places. */
  readonly isApart: boolean;
  /** The payment that has paid the request. If there are several, the first on the chain, and a settled one before all. */
  readonly payer: Sighting | null;
  /** Both nodes have it on a path, in the same block, and so deep that it stays. */
  readonly isLanded: boolean;
  /** By the version's id: whatever else a node has on its path, up to the payment that has paid, the oldest first. */
  readonly before: ReadonlyMap<string, readonly Sighting[]>;
}

/** Whether a payment gives this version's payee exactly its amount, in a cell that holds nothing else. */
export const pays = (
  { transaction: { outputs, outputs_data } }: Past,
  { payee, amount }: Pick<Version, "payee" | "amount">,
): boolean =>
  outputs.some(
    ({ capacity, lock, type }, i) =>
      type === null &&
      outputs_data[i] === "0x" &&
      capacity === `0x${amount.toString(16)}` &&
      isSameScript(lock, payee),
  );

/** Payments in the chain's order, each with what's known of it. */
const inOrder = (hashes: Iterable<Hex>, chain: Chain): Sighting[] =>
  [...hashes].flatMap((hash) => sightingOf(hash, chain) ?? []).sort((a, b) => byAge(a.past, b.past));

export function routeOf(family: readonly Version[], { group, chain }: Pick<Scene, "group" | "chain">): Route {
  const { lock } = group.group;
  const paths = new Map(
    family.map(({ id, item }) => [id, chain.views.map((view) => pathFrom(item.content.first, view, lock))]),
  );
  const isPaying = (past: Past): boolean => family.some((version) => pays(past, version));
  // For each node, the first payment on each path that pays any version, whoever made it.
  const payers = chain.views.map(
    (_, node) => new Set([...paths.values()].flatMap((path) => path[node]?.payments.find(isPaying)?.hash ?? [])),
  );
  const found = inOrder(new Set(payers.flatMap((each) => [...each])), chain);
  const landed = found.filter(({ past, isSettled }) => isSettled && payers.every((each) => each.has(past.hash)));
  const before = new Map(
    [...paths].map(([id, all]) => {
      const others = all.flatMap(({ payments }) => {
        const end = payments.findIndex(isPaying);
        return end < 0 ? payments : payments.slice(0, end);
      });
      return [id, inOrder(new Set(others.map(({ hash }) => hash)), chain)] as const;
    }),
  );
  return {
    paths,
    isApart: [...paths.values()].some(([a, b]) => a !== undefined && b !== undefined && !isSamePlace(a, b)),
    payer: landed[0] ?? found[0] ?? null,
    isLanded: landed.length > 0,
    before,
  };
}
