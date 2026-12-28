// What was known of the chain stays known while a node is silent.
//
// The rules say "landed" and "over" only while both nodes say so, and without any node they know of no payment and no
// signature. That's right for what can be signed now. But what landed last month isn't anybody's turn again because
// this computer has no network. The first line of the page says since when it isn't up to date.

import type { Answer, Request } from "../group/answer.ts";

function asKnown(now: Request, last: Request | undefined, isSeen: boolean): Request {
  // It came while no node answered. It may have been paid already, so nobody can say whose turn it is.
  if (last === undefined) return isSeen ? now : { ...now, turn: null };
  const isPaid = last.state === "landed" || (last.paid !== null && now.paid === null);
  const hasEnded = isPaid || (last.state === "over" && now.state === "open");
  if (isSeen && !hasEnded) {
    // Both have had it in this very block. The one that answers counts on.
    const isSeenByBoth = now.paid !== null && last.paid?.byBoth === true && last.paid.block.hash === now.paid.block.hash;
    return isSeenByBoth && now.paid !== null ? { ...now, paid: { ...now.paid, byBoth: true } } : now;
  }
  // It takes no node to know that whoever asked has taken it back or corrected it since. Anything else does: without
  // the signatures nobody can say whether there can still be enough of them.
  const isClosed = now.state === "taken back" || now.state === "corrected";
  const isSame = !isClosed && now.refusals.length === last.refusals.length;
  const { signing, missing, paid, canStillLand, cameFirst } = last;
  // Whoever has signed still has, so their no doesn't count, whichever came first.
  const signed = new Set([...(signing?.signed ?? []), ...last.refusals.filter(({ counts }) => !counts)].map(({ signer }) => signer));
  return {
    ...now,
    state: isClosed && last.state !== "landed" ? now.state : last.state,
    refusals: now.refusals.map((no) => ({ ...no, counts: no.counts && !signed.has(no.signer) })),
    ...{ signing, missing, paid, canStillLand, cameFirst },
    turn: isSame && !hasEnded ? last.turn : null,
    offer: hasEnded ? null : now.offer,
  };
}

/**
 * The answer for the page, from the one before and what `workOut` says now. As long as no node has answered since the
 * start, it says what was asked for and by whom, and of nothing whose turn it is: by the items alone, what landed last month
 * is still open. `byHand`: the payments that this member has explained.
 */
export function stillKnown(before: Answer | null, now: Answer, byHand: readonly string[]): Answer {
  const { answered } = now.nodes;
  if (answered === 2 || (before === null && answered === 1)) return now;
  // Without the signatures, a request that some said no to may have landed as well.
  const atStart = (each: Request): Request => ({ ...each, state: each.state === "refused" ? "open" : each.state, turn: null });
  if (before === null) return { ...now, requests: now.requests.map(atStart), unexplained: [] };
  const last = new Map(before.requests.map((request) => [request.id, request]));
  const requests = now.requests.map((request) => asKnown(request, last.get(request.id), answered === 1));
  if (answered === 1) return { ...now, requests };
  const unexplained = before.unexplained.filter(({ payment }) => !byHand.includes(payment));
  return { ...now, balance: before.balance, requests, unexplained };
}
