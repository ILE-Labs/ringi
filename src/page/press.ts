// Buttons that ask Ringi for something. What came of it is said right beside the button, in the words of the answer.

import type { No, Words } from "../program/calls.ts";
import { LABELS } from "../words/labels.ts";
import { make, named, said } from "./dom.ts";
import type { Silent } from "./talk.ts";

/** Where the page can be. */
export type Where =
  | { readonly page: "payments" }
  | { readonly page: "ask"; readonly change: Correcting | null }
  | { readonly page: "payment"; readonly request: string };

export interface Correcting {
  readonly request: string;
  readonly button: string;
  readonly form: Readonly<Record<string, string>>;
  readonly corrects: string | null;
}

/** What each part of the page can ask of the whole one. */
export interface Host {
  readonly go: (where: Where) => void;
  readonly back: () => void;
  /** Asks at once how everything stands. */
  readonly refresh: () => Promise<void>;
  /** Why nothing can be pressed: what's on the screen isn't up to date. */
  readonly trouble: () => Words | null;
}

/** One of the page's pages. It stays as somebody left it, with all that they've typed. */
export interface Page<View> {
  readonly element: HTMLElement;
  readonly heading: HTMLElement;
  /** Somebody has come here, not for the first time perhaps. */
  readonly enter: () => void;
  readonly show: (view: View) => void;
}

export function button(text: string, kind: "" | "main" | "back", press: () => unknown, id = ""): HTMLButtonElement {
  const element = make("button", kind, text);
  element.type = "button";
  if (id !== "") element.id = id;
  element.addEventListener("click", () => void press());
  return element;
}

/** A button's own words, and then what it's about: many buttons say "Open", and two payments can be for the same thing. */
export function about(element: HTMLButtonElement, ...subjects: HTMLElement[]): HTMLButtonElement {
  element.setAttribute("aria-labelledby", [element, ...subjects].map(named).join(" "));
  return element;
}

export interface Told {
  readonly element: HTMLElement;
  /** `about`: how the thing stood that this is about. What came of a press is about the page as it is afterwards. */
  readonly say: (words: Words, about?: string | null) => void;
  /** How that thing stands now. Once it has changed, what was said about it goes: it may not be so any more. */
  readonly follow: (now: string) => void;
  readonly isEmpty: () => boolean;
}

/** Nothing stands like this: what was said about it goes with the next answer. */
const OLD = "old";

/** The place where the page says what came of a press. A screen reader reads it out at once. */
export function told(): Told {
  const element = make("p", "told");
  element.setAttribute("role", "status");
  let since: string | null = null;
  const say = (words: Words, about: string | null = null) => {
    element.replaceChildren(...said(words));
    since = about;
  };
  return {
    element,
    say,
    follow(now) {
      if (since !== null && since !== now) say([]);
      since = now;
    },
    isEmpty: () => element.childNodes.length === 0,
  };
}

const isTrouble = (answer: { readonly outcome: string }): answer is Silent | No => answer.outcome === "silent" || answer.outcome === "no";

/**
 * Does what a press is for, once: as long as Ringi hasn't answered, the same press again does nothing. Gives back what
 * the caller has to show, and null when there's nothing more to say. `about`: see `Told`.
 */
export function presses(host: Host) {
  let isBusy = false;
  return async <Answer extends { readonly outcome: string }>(place: Told, run: () => Promise<Answer>, about: string | null = null): Promise<Exclude<Answer, Silent | No> | null> => {
    if (isBusy) return null;
    const trouble = host.trouble();
    if (trouble !== null) {
      place.say(trouble, OLD);
      return null;
    }
    isBusy = true;
    place.say([]);
    const slow = setTimeout(place.say, 400, [LABELS.busy]);
    const answer = await run();
    clearTimeout(slow);
    isBusy = false;
    if (!isTrouble(answer)) {
      place.say([]);
      return answer as Exclude<Answer, Silent | No>;
    }
    place.say(answer.outcome === "no" ? (answer as No).text : [`${LABELS[(answer as Silent).why]} ${LABELS.unsure}`], about);
    await host.refresh();
    return null;
  };
}
