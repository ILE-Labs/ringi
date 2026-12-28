// Asks Ringi every few seconds how everything stands. As soon as an answer is missing, the page says above everything
// else that it isn't up to date, and nothing can be pressed.

import type { No, Words } from "../program/calls.ts";
import { LABELS, oldSince } from "../words/labels.ts";
import { find, said } from "./dom.ts";
import { isTrouble, type Asker } from "./press.ts";
import { part } from "./renew.ts";
import type { Silent } from "./talk.ts";

/** Between two questions, in milliseconds. */
const PAUSE = 3_000;
/** After so many without an answer, what's on the screen counts as old. A computer that was asleep notices it by this. */
const OLD = 12_000;

/** What `show` gets with each answer, and null as soon as there's none: then it's the last one that's on the screen. */
type Good<Answer> = Exclude<Answer, Silent | No>;

export function follow<Answer extends { readonly outcome: string }>(question: () => Promise<Answer>, show: (answer: Good<Answer> | null) => void): Asker {
  let trouble: Words | null = [LABELS.busy];
  let isClosed = false;
  let answeredAt = 0;
  /**
   * Each question has a number, and only the answer to the last one counts. After a press, and after each step to another
   * page, the page asks anew: an answer that was on its way already can be from before it.
   */
  let asked = 0;
  let answered = 0;
  let askedAt = 0;

  async function refresh() {
    if (isClosed) return;
    const number = (asked += 1);
    askedAt = Date.now();
    const answer = await question();
    if (number !== asked) return;
    answered = number;
    if (isTrouble(answer)) {
      trouble = answer.outcome === "no" ? answer.text : [LABELS[answer.why]];
      isClosed = answer.outcome === "silent" && (answer.why === "closed" || answer.why === "used" || answer.why === "forgets");
      return show(null);
    }
    answeredAt = Date.now();
    trouble = null;
    show(answer as Good<Answer>);
  }

  document.addEventListener("visibilitychange", () => !document.hidden && void refresh());
  setInterval(() => {
    const now = Date.now();
    if (trouble === null && now - answeredAt > OLD) {
      trouble = [LABELS.late];
      show(null);
    }
    // Not before the last question is answered: else a Ringi that needs longer than the pause would never be heard.
    if (answered === asked && now - askedAt >= PAUSE) void refresh();
  }, 500);
  return { refresh, trouble: () => trouble };
}

const band = part<Words>("p", "", said);
find("band").append(band.element);

/**
 * The line above everything. `since`: from when the answer on the screen is, and null if there's none. `more`: what else
 * has to be said there of an answer that's new. Gives back whether anything stands there.
 */
export function warn(trouble: Words | null, since: string | null, more: Words = []): boolean {
  const isOld = trouble !== null;
  document.body.classList.toggle("old", isOld);
  for (const each of document.querySelectorAll("main button:not(.back)")) each.ariaDisabled = isOld ? "true" : null;
  const about = trouble === null ? more : since === null ? trouble : [oldSince(since), " ", ...trouble];
  band.show(about);
  find("band").hidden = about.length === 0;
  return about.length > 0;
}
