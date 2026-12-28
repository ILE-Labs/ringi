// The first page: the groups on this computer, and the two ways to one more. Whoever sets one up goes through the steps
// in `add.ts`. Whoever was sent a line pastes it (`join.ts`).

import type { GroupCard, Groups } from "../program/setup-calls.ts";
import { SETUP_LABELS } from "../words/setup/labels.ts";
import { addPages } from "./add.ts";
import { find, goTo, linkTo, make, named, said, sayOf } from "./dom.ts";
import { follow, warn } from "./follow.ts";
import { joinPage } from "./join.ts";
import { button, type Page } from "./press.ts";
import { part, parts } from "./renew.ts";
import { ask } from "./talk.ts";

/** Where this page can be. The browser keeps it for the way back, so nothing that somebody has typed is in it. */
type Where = { readonly page: "groups" } | { readonly page: "join" } | { readonly page: "add"; readonly step: number };

const main = find("main");
let where: Where = (history.state as Where | null) ?? { page: "groups" };
let groups: Groups | null = null;
/** What's on the screen. Nothing yet, before the first answer. */
let shown: Page<Groups> | null = null;

const { refresh, trouble } = follow(
  () => ask("groups", {}),
  (answer) => {
    const isFirst = groups === null && answer !== null;
    groups = answer ?? groups;
    if (isFirst) visit(where);
    else show();
  },
);
const host = { refresh, trouble };

function go(next: Where) {
  history.pushState(next, "");
  visit(next);
  void refresh();
}
const leave = () => go({ page: "groups" });

const cardOf = () =>
  part<GroupCard>("li", "card", ({ group, name, me, isIn, says }) => {
    const [link, who] = [linkTo(isIn ? "group" : "people", group, ...said(name)), make("p", "", ...said(me))];
    link.id = `open-${group}`;
    // Two groups can have the same name.
    link.setAttribute("aria-labelledby", `${named(link)} ${named(who)}`);
    return [make("h2", "", link), who, make("ul", "lines", ...says.map(sayOf))];
  });

function listPage(): Page<Groups> {
  const heading = make("h1", "", SETUP_LABELS.groups);
  const cards = parts<GroupCard>("ul", "cards", ({ group }) => group, cardOf);
  const ways = [button(SETUP_LABELS.add, "", () => go({ page: "add", step: 0 })), button(SETUP_LABELS.paste, "", () => go({ page: "join" }))];
  return {
    element: make("div", "", heading, cards.element, make("p", "buttons", ...ways)),
    heading,
    enter: () => {},
    show({ groups: all }) {
      heading.textContent = all.length === 0 ? SETUP_LABELS.none : SETUP_LABELS.groups;
      cards.show(all);
      // Without a group there's nothing else to do.
      for (const each of ways) each.className = all.length === 0 ? "main" : "";
    },
  };
}

const list = listPage();
/** Whatever was typed there stays, as long as this page is open. */
let adding: ReturnType<typeof addPages> | null = null;

function pageOf(its: Where, { form }: Groups): Page<Groups> {
  // A line is a secret: nothing of it is left once somebody has gone elsewhere.
  if (its.page === "join") return joinPage(host, leave);
  // The way back from another page leads to one of the steps, and what was typed there is gone.
  if (its.page === "groups" || (adding === null && its.step > 0)) return list;
  adding ??= addPages({ ...host, go: (step) => go({ page: "add", step }), leave }, form);
  return adding(its.step);
}

function show() {
  if (groups !== null && trouble() === null) shown?.show(groups);
  document.title = shown === null ? "Ringi" : `${shown.heading.textContent}: Ringi`;
  warn(trouble(), groups === null ? null : "");
}

function visit(next: Where) {
  where = next;
  if (groups === null) return;
  shown = pageOf(next, groups);
  shown.enter();
  main.replaceChildren(shown.element);
  show();
  scrollTo(0, 0);
  goTo(shown.heading);
}

addEventListener("popstate", ({ state }) => {
  visit((state as Where | null) ?? { page: "groups" });
  void refresh();
});
show();
void refresh();
