// The first page: all groups on this computer, each with a link to its own page.

import type { Say } from "../program/calls.ts";
import type { GroupCard } from "../program/setup-calls.ts";
import { LABELS } from "../words/labels.ts";
import { SETUP_LABELS } from "../words/setup/labels.ts";
import { find, make, said, toned } from "./dom.ts";
import { part } from "./renew.ts";
import { ask } from "./talk.ts";

/** Between two questions, in milliseconds. */
const PAUSE = 3_000;

const band = part<string>("p", "", (text) => [text]);
find("band").append(band.element);
const linkTo = ({ group, name, isIn }: GroupCard): HTMLElement => {
  const link = make("a", "", ...said(name));
  link.href = `/${isIn ? "group" : "people"}?${new URLSearchParams({ group })}`;
  return link;
};
const listOf = (says: readonly Say[]): HTMLElement[] => (says.length === 0 ? [] : [make("ul", "lines", ...says.map(({ tone, text }) => toned(tone, ...said(text))))]);
const list = part<readonly GroupCard[]>("div", "", (groups) => [
  ...(groups.length === 0 ? [make("p", "", SETUP_LABELS.none)] : []),
  ...groups.map((each) => make("section", "card", make("h2", "", linkTo(each)), make("p", "", ...said(each.me)), ...listOf(each.says))),
]);
find("main").append(make("h1", "", SETUP_LABELS.groups), list.element);

async function refresh() {
  const answer = await ask("groups", {});
  if (answer.outcome === "groups") list.show(answer.groups);
  band.show(answer.outcome === "silent" ? LABELS[answer.why] : "");
  find("band").hidden = answer.outcome !== "silent";
  setTimeout(refresh, PAUSE);
}
void refresh();
