// Whose turn it is to sign: the same people on everybody's screen, and not always the same ones. Nothing here decides
// what can be signed. Whoever can sign may do so at any time.

import type { Hex } from "../engine/sheet.ts";
import type { Since } from "./answer.ts";
import type { Signers } from "./signers.ts";

/** The first no of somebody who hasn't signed since. */
export interface StandingNo {
  readonly signer: Hex;
  readonly seat: number;
  readonly time: number;
}

/**
 * Of those who have neither signed nor said no, the first ones, as many as are still needed, are asked. The rest are
 * backup.
 *
 * Since when? Whoever stands among the first M is asked from the start. Whoever stands further back moves up with each
 * no from somebody before them: at position p, counted from 0, it takes p - M + 1 of those. A signature never begins a
 * turn. That's for the screen and the reminders only, because most of these times are somebody's own word.
 */
export function turnOf(
  order: readonly Hex[],
  signers: Signers,
  signed: ReadonlySet<Hex>,
  refused: readonly StandingNo[],
  start: Since,
): { readonly asked: readonly { readonly signer: Hex; readonly since: Since }[]; readonly backup: readonly Hex[] } {
  const noes = new Map(refused.map((no) => [no.signer, no]));
  const left = order.filter((key) => !signed.has(key) && !noes.has(key));
  const needed = signers.missingWith(signed);
  const asked = left.slice(0, needed).map((signer) => {
    const position = order.indexOf(signer);
    if (position < signers.threshold) return { signer, since: start };
    const before = order.slice(0, position).flatMap((key) => noes.get(key) ?? []);
    before.sort((a, b) => a.time - b.time || a.seat - b.seat);
    const no = before[position - signers.threshold];
    const isLater = no !== undefined && no.time > start.time;
    return { signer, since: isLater ? ({ time: no.time, from: "refusal", seat: no.seat } as const) : start };
  });
  return { asked, backup: left.slice(needed) };
}
