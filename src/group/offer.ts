// What this program's member can do for a request now. The first line that fits.

import { DEPTH } from "../engine/rules.ts";
import type { OutPoint } from "../engine/sheet.ts";
import type { Offer, Paid, Waiting } from "./answer.ts";
import type { Elsewhere } from "./look.ts";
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
  /** Why an earlier version that's named can't be judged here. */
  readonly gap: OwnReason | null;
  /** Whether two nodes have any version's path at different places. */
  readonly isApart: boolean;
  /** The payments on any version's path that nothing explains, and whether one is left that nobody can judge yet. */
  readonly unexplained: readonly Paid["payment"][];
  readonly isUnjudged: boolean;
  /** Since which block its first cell has been missing. */
  readonly goneSince: bigint | null;
  /** Whether its path is over for good. */
  readonly hasEnded: boolean;
  /** Other versions whose paths stand at another cell, so that a payment for them could land as well. */
  readonly elsewhere: Elsewhere | null;
  /** Whether a payment with enough signatures isn't sent, because one for another version could land as well. */
  readonly isHeld: boolean;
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

/** Another version's payment could land as well, until its path is over. */
export const untilOver = ({ end }: Elsewhere, scene: Scene): Waiting =>
  end === null ? wait("wait.elsewhere") : untilSettled("wait.elsewhere", end, scene);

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
  const { version, paths, paid, gap, isApart, unexplained, isUnjudged, goneSince } = standing;
  const { hasEnded, elsewhere, isHeld, candidates } = standing;
  const { chain, me, group } = scene;
  const [path] = paths;
  if (path === undefined) return wait("wait.no-node");
  if (me.isFull) return wait("me.full");
  if (paid !== null) return untilSettled("wait.in-block", paid.block.number, scene);
  // Before anybody is asked what a payment was: it may be explained by the very version that hasn't come.
  if (gap !== null) return wait(gap);
  if (isApart) return wait("wait.nodes-apart");
  if (unexplained.length > 0) return { do: "explain", payments: unexplained };
  if (isUnjudged) return wait("wait.transactions");
  const [best] = candidates.all;
  // With enough signatures it's sent, and there's nothing left to sign.
  if (best?.isComplete === true && best.isSure && !isHeld) return null;
  // Its own path comes first, unless that's over and done with.
  if (elsewhere !== null && (hasEnded || path.isThere)) return untilOver(elsewhere, scene);
  const last = path.payments.at(-1);
  if (path.at === null || (!path.isThere && last !== undefined)) {
    const ended = last === undefined || path.at !== null ? null : sightingOf(last.hash, chain);
    // Otherwise the last payment gave a cell back, and nothing has spent it, but it isn't there either.
    return ended === null ? wait("wait.node-wrong") : untilSettled("wait.ended", ended.block.number, scene);
  }
  if (!path.isThere) return goneSince === null ? wait("wait.gone") : untilSettled("wait.gone", goneSince, scene);
  if (candidates.isWaiting) return wait("wait.transactions");
  // Those that are sure come first.
  if (best === undefined || !best.isSure) return newPayment(version, path.at, scene);
  if (!me.canSign || me.signer === null || best.signed.has(me.signer)) return null;
  return { do: "sign", payment: best.payment, request: paymentRequestOf(version.item, group, path.at), cells: best.cells };
}
