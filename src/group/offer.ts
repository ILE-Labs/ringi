// What this program's member can do for a request now. The first line that fits.

import { DEPTH } from "../engine/rules.ts";
import type { OutPoint } from "../engine/sheet.ts";
import type { Offer, Paid, Waiting } from "./answer.ts";
import { nameOf, sightingOf, type Path } from "./path.ts";
import { because, type OwnReason, type Why } from "./reasons.ts";
import { paymentRequestOf, type Version } from "./requests.ts";
import type { Scene } from "./scene.ts";
import type { Candidates } from "./signing.ts";

/** What's known of one version when its offer is worked out. */
export interface Standing {
  readonly version: Version;
  /** Its path, as each of the nodes has it that answer. */
  readonly paths: readonly Path[];
  readonly paid: Paid | null;
  /** Whether two nodes have any version's path at different places. */
  readonly isApart: boolean;
  /** The payments on any version's path that nothing explains, and whether one is left that nobody can judge yet. */
  readonly unexplained: readonly Paid["payment"][];
  readonly isUnjudged: boolean;
  /** Since which block its first cell has been missing. */
  readonly goneSince: bigint | null;
  readonly candidates: Candidates;
}

const wait = (why: OwnReason | Why, block: bigint | null = null): Waiting =>
  ({ do: "wait", ...(typeof why === "string" ? because(why) : why), block });

/** For what began with this block, and what it takes both nodes and 24 more blocks to be sure of. */
function untilSettled(why: OwnReason, block: bigint, { chain }: Scene): Waiting {
  if (chain.tip < block + DEPTH) return wait(why, block + DEPTH);
  // One of the nodes is silent, or has it in another block, or not at all.
  return wait(chain.views.length === 1 ? "wait.one-node" : "wait.nodes-apart");
}

/** A new payment, from the cell where the path stands. */
function newPayment(version: Version, at: OutPoint, { group, chain: { views }, engine, me }: Scene): Offer | null {
  // Only a payment that's on its way can have taken it out of a node's list of cells: the node says that it's there.
  if (!views.every(({ listed }) => listed.has(nameOf(at)))) return wait("wait.on-its-way");
  const request = paymentRequestOf(version.item, group, at);
  const [one, two = one] = views.map(({ says }) => says);
  if (one === undefined || two === undefined) return wait("wait.no-node");
  const chosen = engine.choose(request, [one, two]);
  if (chosen.outcome === "chosen") {
    return me.canSign ? { do: "build", request, cells: chosen.cells } : null;
  }
  const { outcome, ...why } = chosen;
  return wait(why, outcome === "wait" ? (chosen.block ?? null) : null);
}

export function offerFor(standing: Standing, scene: Scene): Offer | null {
  const { version, paths, paid, isApart, unexplained, isUnjudged, goneSince, candidates } = standing;
  const { chain, me, group } = scene;
  const [path] = paths;
  if (path === undefined) return wait("wait.no-node");
  if (me.isFull) return wait("me.full");
  if (paid !== null) return untilSettled("wait.in-block", paid.block.number, scene);
  if (isApart) return wait("wait.nodes-apart");
  if (unexplained.length > 0) return { do: "explain", payments: unexplained };
  if (isUnjudged) return wait("wait.transactions");
  const last = path.payments.at(-1);
  if (path.at === null || (!path.isThere && last !== undefined)) {
    const ended = last === undefined || path.at !== null ? null : sightingOf(last.hash, chain);
    // Otherwise the last payment gave a cell back, and nothing has spent it, but it isn't there either.
    return ended === null ? wait("wait.node-wrong") : untilSettled("wait.ended", ended.block.number, scene);
  }
  if (!path.isThere) return goneSince === null ? wait("wait.gone") : untilSettled("wait.gone", goneSince, scene);
  if (candidates.isWaiting) return wait("wait.transactions");
  const best = candidates.all.find(({ isSure }) => isSure);
  if (best === undefined) return newPayment(version, path.at, scene);
  // With enough signatures it's sent, and there's nothing left to sign.
  if (best.isComplete || !me.canSign || me.signer === null || best.signed.has(me.signer)) return null;
  return { do: "sign", payment: best.payment, request: paymentRequestOf(version.item, group, path.at), cells: best.cells };
}
