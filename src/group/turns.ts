// Whose turn it is to sign: the same people on everybody's screen, and not always the same ones. Nothing here decides
// what can be signed. Whoever can sign may do so at any time.

import type { Hex } from "../engine/sheet.ts";
import type { Since } from "./answer.ts";
import type { Signers } from "./signers.ts";

/** Somebody has signed the payment that's being signed, or said no, and when, as their own program says. */
export interface Act {
  readonly signer: Hex;
  readonly seat: number;
  readonly time: number;
  readonly isNo: boolean;
}

/**
 * Of those who have done neither, the first ones, as many as are still needed, are asked. The rest are backup.
 *
 * Since when? From the moment on from which somebody has been asked without a break. A no moves up whoever comes next.
 * A signature from somebody who wasn't asked ends the last one's turn, and a later no can begin it again. So this goes
 * through all of it in the order of its times. That's for the screen and the reminders only: most of these times are
 * somebody's own word, and no rule may depend on them.
 */
export function turnOf(
  order: readonly Hex[],
  signers: Signers,
  acts: readonly Act[],
  start: Since,
): { readonly asked: readonly { readonly signer: Hex; readonly since: Since }[]; readonly backup: readonly Hex[] } {
  const signed = new Set<Hex>();
  const refused = new Set<Hex>();
  let turns = new Map<Hex, Since>();
  const left = (): readonly Hex[] => order.filter((key) => !signed.has(key) && !refused.has(key));
  const ask = (now: Since): void => {
    const asked = left().slice(0, signers.missingWith(signed));
    turns = new Map(asked.map((key) => [key, turns.get(key) ?? now]));
  };
  ask(start);
  for (const { signer, seat, time, isNo } of acts.toSorted((a, b) => a.time - b.time || a.seat - b.seat)) {
    (isNo ? refused : signed).add(signer);
    // It's always a no that begins somebody's turn: with each signature, one less is needed.
    ask(time > start.time ? { time, from: "refusal", seat } : start);
  }
  return { asked: [...turns].map(([signer, since]) => ({ signer, since })), backup: left().slice(turns.size) };
}
