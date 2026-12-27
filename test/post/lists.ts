// Lists of what somebody has, for tests: words that everybody has from the beginning, and messages that are written by hand.

import { PASSING, wrap } from "../../src/post/wrap.ts";
import { START, writeItem, type Group, type Known, type Member } from "./member.ts";

/** Words of one member that everybody has already, written some days ago. */
export function words(at: Group, from: Member, count: number, name = "word"): readonly Known[] {
  return Array.from({ length: count }, (_, i) =>
    writeItem({ type: "word", word: `${name} ${i}` }, at.id, from.secret, (START - 5 * 86_400 + i) * 1_000),
  );
}

/** Somebody who writes their messages by hand, as they like them. Every relay gets it. */
export function tell(at: Group, to: Member, text: string): void {
  const event = wrap(text, to.key, at.now() + 300, PASSING);
  for (const keeper of at.keepers) keeper.hand(event);
}
