// The group's page: what `follow.ts` hears from Ringi, on one of three pages.

import type { View, Words } from "../program/calls.ts";
import { askPage } from "./ask.ts";
import { find, goTo, plainOf, said } from "./dom.ts";
import { follow, warn } from "./follow.ts";
import { homePage } from "./home.ts";
import { paymentPage } from "./payment.ts";
import type { Host, Page, Where } from "./press.ts";
import { part } from "./renew.ts";
import { ask } from "./talk.ts";

const main = find("main");
const group = part<Pick<View, "group" | "rule">>("p", "", ({ group: name, rule }) => ["", ...said(name), " ", ...said(rule)]);
const me = part<Words>("p", "", said);
const fresh = part<string>("p", "", (text) => [text]);
find("group").append(group.element);
find("me").append(me.element, fresh.element);

let where: Where = { page: "payments" };
let view: View | null = null;
const { refresh, trouble } = follow(
  () => ask("view", { open: where.page === "payment" ? where.request : null }),
  (answer) => {
    view = answer ?? view;
    show();
  },
);

/** Every page that somebody has opened stays as they left it. */
const pages = new Map<string, Page<View>>();
const nameOf = (its: Where): string =>
  its.page === "ask" ? `ask ${its.change?.request ?? ""}` : its.page === "payment" ? `payment ${its.request}` : its.page;

function makePage(its: Where): Page<View> {
  if (its.page === "payments") return homePage(host);
  if (its.page === "payment") return paymentPage(its.request, host);
  return askPage(host, its.change, () => pages.delete(nameOf(its)));
}

function pageOf(its: Where): Page<View> {
  const page = pages.get(nameOf(its)) ?? makePage(its);
  pages.set(nameOf(its), page);
  return page;
}

function say() {
  if (view !== null) {
    // All that waits for somebody here, and a payment that nothing explains above all. This tab often lies behind others.
    const { cards = [] } = view.blocks.find(({ kind }) => kind === "yours") ?? {};
    const yours = trouble() !== null ? 0 : view.alarms.length + cards.length;
    const what = where.page === "payments" ? "" : `${pageOf(where).heading.textContent}, `;
    document.title = `${yours === 0 ? "" : `(${yours}) `}${what}${plainOf(view.group)}: Ringi`;
  }
  const { at = null, isNow = true, text = "" } = view?.fresh ?? {};
  fresh.show(warn(trouble(), at, isNow ? [] : [text]) ? "" : text);
}

function show() {
  if (view !== null && trouble() === null) {
    group.show(view);
    me.show(view.me);
    pageOf(where).show(view);
  }
  say();
}

function visit(next: Where) {
  where = next;
  const page = pageOf(next);
  page.enter();
  main.replaceChildren(page.element);
  if (next.page !== "payment") show();
  scrollTo(0, 0);
  goTo(page.heading);
  void refresh();
}

const host: Host = {
  go(next) {
    history.pushState(next, "");
    visit(next);
  },
  back: () => host.go({ page: "payments" }),
  refresh,
  trouble,
};

addEventListener("popstate", ({ state }) => visit((state as Where | null) ?? { page: "payments" }));
visit((history.state as Where | null) ?? { page: "payments" });
