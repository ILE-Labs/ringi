// Who's in one group, or how far it is with joining it. Which group that is stands in the page's address.

import type { Say } from "../program/calls.ts";
import type { People, Waiting } from "../program/setup-calls.ts";
import { LABELS } from "../words/labels.ts";
import { SETUP_LABELS } from "../words/setup/labels.ts";
import { find, make, said, toned } from "./dom.ts";
import { part } from "./renew.ts";
import { ask } from "./talk.ts";

/** Between two questions, in milliseconds. */
const PAUSE = 3_000;

const listOf = (says: readonly Say[]): HTMLElement => make("ul", "lines", ...says.map(({ tone, text }) => toned(tone, ...said(text))));
const all = part<People | Waiting>("div", "", (its) => [
  listOf(its.says),
  ...(its.outcome === "waiting" ? [] : its.people.map(({ name, what, state }) => make("p", "", make("strong", "", ...said(name)), `, ${what} `, ...said(state)))),
]);
find("main").append(make("h1", "", SETUP_LABELS.people), all.element);

async function refresh() {
  const group = new URLSearchParams(location.search).get("group") ?? "";
  const answer = await ask("people", { group });
  if (answer.outcome === "people" || answer.outcome === "waiting") all.show(answer);
  find("band").replaceChildren(...(answer.outcome === "no" ? said(answer.text) : answer.outcome === "silent" ? [LABELS[answer.why]] : []));
  setTimeout(refresh, PAUSE);
}
void refresh();
