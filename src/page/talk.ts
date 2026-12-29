// Asking Ringi, which runs on this same computer. An answer that doesn't come, or that has another form than it should
// have, is an answer of its own: the page never guesses what it would have been.

import type { AllCalls } from "../program/setup-calls.ts";
import { ANSWERS, isOfOne } from "../program/shapes.ts";
import { enter, hear, isStillRingi, type Why } from "./door.ts";

/** No answer, and why. */
export interface Silent {
  readonly outcome: "silent";
  readonly why: Why;
}

export type Answer<Name extends keyof AllCalls> = Awaited<ReturnType<AllCalls[Name]>> | Silent;

/** After a press, Ringi says after a minute that it takes too long. So a page that waits longer always hears of it. */
const PRESS = 75_000;
const VIEW = 10_000;
/** These only look, again and again. With all others something goes along that somebody has typed or chosen: a secret line, a file. */
const LOOKS: readonly (keyof AllCalls)[] = ["groups", "people", "view"];

/** Ringi takes no larger file than this. */
export const FILE_BYTES = 5 * 1024 * 1024;

const silent = (why: Silent["why"]): Silent => ({ outcome: "silent", why });

/**
 * Asks one of the calls. Only `load` and `settings` have a file. Which group a page is about stands in its own address, and
 * goes with every question about that group just as it stands there: Ringi says whether there's such a group.
 */
export async function ask<Name extends keyof AllCalls>(name: Name, question: Parameters<AllCalls[Name]>[0], file?: File): Promise<Answer<Name>> {
  const about = isOfOne(name) ? new URLSearchParams(location.search).getAll("group").map((group) => ["group", group]) : [];
  const named = [...about, ...(file === undefined ? [] : Object.entries(question))];
  const search = named.length === 0 ? "" : `?${new URLSearchParams(named)}`;
  const entry = await enter();
  if (entry.why !== null) return silent(entry.why);
  const signal = AbortSignal.timeout(name === "view" ? VIEW : PRESS);
  try {
    if (!LOOKS.includes(name) && !(await isStillRingi(entry, signal))) return silent("closed");
    const answer = await hear(`/api/${name}${search}`, file ?? JSON.stringify(question), entry, signal);
    if (answer === null || answer.status === 401) return silent("closed");
    const body: unknown = JSON.parse(answer.text);
    return answer.status === 200 && ANSWERS[name](body) ? (body as Answer<Name>) : silent("strange");
  } catch (error) {
    return silent(signal.aborted ? "late" : error instanceof SyntaxError ? "strange" : "silent");
  }
}
