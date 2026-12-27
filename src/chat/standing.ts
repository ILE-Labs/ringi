// Where a request stands, as far as it concerns the chat: a fingerprint of that, and the words for it. The fingerprint
// is the same for everybody: no text goes into it, no time, and nothing that only one member sees.

import { createHash } from "node:crypto";

import type { Hex } from "../engine/sheet.ts";
import type { Answer, Request } from "../group/answer.ts";
import type { Item } from "../group/items.ts";
import type { Words } from "../program/calls.ts";
import { landedWords, openWords, overWords, refusedWords, stuckWords, takenBackWords, type ChatScene } from "../words/group/chat.ts";

export interface Standing {
  readonly state: Hex;
  readonly words: (scene: ChatScene) => Words;
  /** The message key of the Ringi whose own item led to it: that one is surely open. Null: the chain did. */
  readonly from: string | null;
}

/** The items that name one version of a request, and what the chat was told about any of its versions. */
export interface Around {
  readonly signatures: readonly Item<"signature">[];
  readonly noes: readonly Item<"refused">[];
  readonly told: readonly Item<"told">[];
}

export const fingerprint = (...what: readonly unknown[]): Hex =>
  `0x${createHash("sha256").update(JSON.stringify(what)).digest("hex").slice(0, 16)}`;

/** Nobody can say yet whether anybody can sign, or that's settled in a few minutes. Until then the chat hears nothing. */
const UNSETTLED: readonly string[] = [
  ...["wait.no-node", "wait.one-node", "wait.nodes-apart", "wait.node-wrong", "nodes.oldest", "nodes.cells", "wait.transactions"],
  ...["wait.in-block", "wait.ended", "wait.gone", "wait.version", "wait.version-newer", "me.full"],
];
/** By the time that anybody has read the message, they can sign. */
const SOON: readonly string[] = ["money.too-new", "wait.on-its-way"];

/** Whether an open request can be signed. False: only once somebody does something about it. Null: that isn't settled. */
export function canBeSigned({ offer }: Pick<Request, "offer">): boolean | null {
  if (offer?.do !== "wait" || SOON.includes(offer.reason)) return true;
  return offer.block !== null || UNSETTLED.includes(offer.reason) ? null : false;
}

/** Whoever wrote the last one of these, by the times on them. */
const lastOf = (items: readonly Item[]): string | null =>
  items.toSorted((a, b) => b.time - a.time || (a.id < b.id ? -1 : 1))[0]?.key ?? null;

/** Null as long as there's nothing to tell: nobody has to do anything, or nobody can say yet what. */
export function standingOf(request: Request, { signatures, noes, told }: Around, { requests }: Answer): Standing | null {
  const { id, story, state, content, key, paid, takenBack, correctedBy, signing, refusals, canStillLand, turn } = request;
  // It's in a block, and lands within minutes.
  if (paid !== null && state !== "landed") return null;
  const said = [...new Set(refusals.filter(({ counts }) => counts).map(({ signer }) => signer))].sort();
  switch (state) {
    case "corrected":
      return null;
    case "landed": {
      const isShared = requests.some((other) => other.story !== story && paid?.together.includes(other.id));
      const isOdd = correctedBy.length > 0 || takenBack !== null || isShared;
      return { state: fingerprint(state, story, paid?.payment), words: (scene) => landedWords(request, isOdd, scene), from: null };
    }
    case "taken back":
      return { state: fingerprint(state, id, canStillLand), words: (scene) => takenBackWords(request, scene), from: lastOf(noes) };
    case "over":
      return { state: fingerprint(state, id), words: (scene) => overWords(request, scene), from: null };
    case "refused":
      return { state: fingerprint(state, id, said), words: (scene) => refusedWords(request, scene), from: lastOf(noes) };
    case "open":
  }
  const can = canBeSigned(request);
  // Once enough have signed, nobody has to do anything before it lands.
  if (can === null || turn === null || turn.asked.length === 0) return null;
  const hasHeard = (state: Hex) => told.some((item) => item.content.state === state);
  const stuck = fingerprint("stuck", id);
  // Whoever knows of it already finds out in Ringi.
  if (!can) return told.length > 0 && !hasHeard(stuck) ? null : { state: stuck, words: (scene) => stuckWords(request, scene), from: key };

  // Whatever was signed before another payment came first is for nothing.
  const tried = request.cameFirst === null ? [] : [...new Set(signatures.map((item) => item.content.payment))];
  const lost = tried.filter((payment) => payment !== signing?.payment).sort();
  const openWith = (signers: readonly Hex[], noes: readonly Hex[]) => fingerprint(state, id, lost, signers, noes);
  const before = {
    isCorrected: content.earlier.length > 0 && told.every((item) => item.content.request !== id),
    isAgain: lost.length > 0 && !hasHeard(openWith([], [])),
    wasStuck: told.length > 0 && told.every((item) => item.content.state === stuck),
  };
  const acts = [...signatures.filter((item) => item.content.payment === signing?.payment), ...noes];
  return {
    state: openWith((signing?.signed ?? []).map(({ signer }) => signer).sort(), said),
    words: (scene) => openWords(request, before, scene),
    from: acts.length > 0 ? lastOf(acts) : before.isAgain || before.wasStuck ? null : key,
  };
}
