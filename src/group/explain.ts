// Whether anything here explains a payment out of the group's money. Only one thing does: a member's signature for it,
// together with the request that this signature names. Without that request it may be a later version of the very one
// that's to be signed next, and then the group would pay twice. Another request for the same amount explains nothing.
// What nothing explains, a person has to look at.

import { encodeAddress } from "../engine/address.ts";
import { NETWORK, isSameScript } from "../engine/request.ts";
import type { Unexplained } from "./answer.ts";
import { sightingOf, type Past } from "./path.ts";
import { because, type Why } from "./reasons.ts";
import { genuineOn, signedBy, spends, type Scene } from "./scene.ts";

/** "missing": it may be, but transactions are missing without which a signature can't be checked. */
export function explained(past: Past, { byHand, signaturesOn, versions, signatures }: Scene): "yes" | "no" | "missing" {
  if (byHand.has(past.hash)) return "yes";
  let answer: "no" | "missing" = "no";
  for (const item of signaturesOn.get(past.hash) ?? []) {
    const version = versions.get(item.content.request);
    if (version === undefined || !spends(past.transaction, item)) continue;
    const isRight = signatures.isRight(item, version.item);
    if (isRight === true) return "yes";
    if (isRight === null) answer = "missing";
  }
  return answer;
}

/** What can be said of a payment that nothing explains. `stops` are the requests that wait for it. */
export function unexplained(past: Past, stops: readonly string[], scene: Scene): Unexplained {
  const { group, chain, versions, requests } = scene;
  const whyNot = (request: string): Why => {
    if (versions.has(request)) return because("named.other-payment");
    const own = group.ignored.get(request);
    if (own !== undefined) return because(own);
    // What's held and isn't a request can't be the one that was signed for.
    return requests.ignored.get(request) ?? because(group.all.has(request) ? "named.other-payment" : "named.absent");
  };
  const named = [...Map.groupBy(genuineOn(past, scene), ({ content }) => content.request)].map(([request, items]) => ({
    ...whyNot(request),
    request,
    signed: signedBy(items, scene),
  }));
  const { block, depth, byBoth } = sightingOf(past.hash, chain) ?? { block: past.block, depth: 0n, byBoth: false };
  const gone = past.transaction.outputs.filter(({ lock }) => !isSameScript(lock, group.group.lock));
  return {
    payment: past.hash,
    block,
    depth,
    byBoth,
    paid: gone.map(({ lock, capacity }) => ({ address: encodeAddress(lock, NETWORK), amount: BigInt(capacity) })),
    named: named.sort((a, b) => (a.request < b.request ? -1 : 1)),
    stops: [...stops].sort(),
  };
}
