// The group's page: it asks Ringi every few seconds how everything stands, and shows it. As soon as an answer is
// missing, the page says since when nothing on it is up to date, and nothing can be pressed.

import type { View, Words } from "../program/calls.ts";
import { LABELS, oldSince } from "../words/labels.ts";
import { askPage } from "./ask.ts";
import { find, goTo, said } from "./dom.ts";
import { homePage } from "./home.ts";
import { paymentPage } from "./payment.ts";
import type { Host, Page, Where } from "./press.ts";
import { part } from "./renew.ts";
import { ask } from "./talk.ts";

/** Between two questions, in milliseconds. */
const PAUSE = 3_000;
/** After so many without an answer, what's on the screen counts as old. A computer that was asleep notices it by this. */
const OLD = 12_000;

const main = find("main");
const band = part<Words>("p", "", said);
find("band").append(band.element);
const group = part<Pick<View, "group" | "rule">>("p", "", ({ group: name, rule }) => ["", ...said(name), " ", ...said(rule)]);
const me = part<Words>("p", "", said);
const fresh = part<string>("p", "", (text) => [text]);
find("group").append(group.element);
find("me").append(me.element, fresh.element);

let where: Where = { page: "payments" };
let view: View | null = null;
let answeredAt = 0;
let trouble: Words | null = [LABELS.busy];
let isClosed = false;
/**
 * Each question has a number, and only the answer to the last one counts. After a press, and after each step to another
 * page, the page asks anew: an answer that was on its way already can be from before it.
 */
let asked = 0;
let answered = 0;
let askedAt = 0;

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
  const isOld = trouble !== null;
  document.body.classList.toggle("old", isOld);
  for (const each of document.querySelectorAll("main button:not(.back)")) each.ariaDisabled = isOld ? "true" : null;
  if (view !== null) {
    // All that waits for somebody here, and a payment that nothing explains above all. This tab often lies behind others.
    const { cards = [] } = view.blocks.find(({ kind }) => kind === "yours") ?? {};
    const yours = isOld ? 0 : view.alarms.length + cards.length;
    const name = view.group.map((part) => (typeof part === "string" ? part : part.theirs)).join("");
    const what = where.page === "payments" ? "" : `${pageOf(where).heading.textContent}, `;
    document.title = `${yours === 0 ? "" : `(${yours}) `}${what}${name}: Ringi`;
  }
  const { at = "", isNow = true, text = "" } = view?.fresh ?? {};
  const about: Words = trouble === null ? (isNow ? [] : [text]) : view === null ? trouble : [oldSince(at), " ", ...trouble];
  band.show(about);
  find("band").hidden = about.length === 0;
  fresh.show(about.length === 0 ? text : "");
}

function show() {
  if (view !== null && trouble === null) {
    group.show(view);
    me.show(view.me);
    pageOf(where).show(view);
  }
  say();
}

async function refresh() {
  if (isClosed) return;
  const number = (asked += 1);
  askedAt = Date.now();
  const answer = await ask("view", { open: where.page === "payment" ? where.request : null });
  if (number !== asked) return;
  answered = number;
  if (answer.outcome === "view") {
    view = answer;
    answeredAt = Date.now();
    trouble = null;
  } else {
    trouble = answer.outcome === "no" ? answer.text : [LABELS[answer.why]];
    isClosed = answer.outcome === "silent" && answer.why === "closed";
  }
  show();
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
  trouble: () => trouble,
};

addEventListener("popstate", ({ state }) => visit((state as Where | null) ?? { page: "payments" }));
document.addEventListener("visibilitychange", () => !document.hidden && void refresh());
setInterval(() => {
  const now = Date.now();
  if (trouble === null && now - answeredAt > OLD) {
    trouble = [LABELS.late];
    say();
  }
  // Not before the last question is answered: else a Ringi that needs longer than the pause would never be heard.
  if (answered === asked && now - askedAt >= PAUSE) void refresh();
}, 500);
visit((history.state as Where | null) ?? { page: "payments" });
