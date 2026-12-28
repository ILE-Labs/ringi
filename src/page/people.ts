// Who's in one group, or how far it is with joining it. Which group that is stands in the page's address. On the computer
// that has set the group up, everybody else gets their line here.

import type { Say, Words } from "../program/calls.ts";
import type { Invitation, People, Person, Waiting } from "../program/setup-calls.ts";
import type { Address } from "../words/index.ts";
import { LABELS } from "../words/labels.ts";
import { SETUP_LABELS } from "../words/setup/labels.ts";
import { addressOf, find, goTo, linkHome, linkTo, make, plainOf, said, sayOf, section, whenLeft } from "./dom.ts";
import { follow, warn } from "./follow.ts";
import { joining } from "./join.ts";
import { about, button, copying, presses, told } from "./press.ts";
import { part, parts, type Part } from "./renew.ts";
import { ask } from "./talk.ts";

const main = find("main");
const top = part<Pick<People, "name" | "rule">>("p", "", ({ name, rule }) => ["", ...said(name), " ", ...said(rule)]);
const me = part<Words>("p", "", said);
find("group").append(top.element);
find("me").append(me.element);

/** With more than one in the address it's no group on this computer, as with none. */
const group = new URLSearchParams(location.search).getAll("group").join();
let latest: People | Waiting | null = null;
const host = follow(
  () => ask("people", { group }),
  (answer) => {
    latest = answer ?? latest;
    show();
  },
);

const sayings = () => part<readonly Say[]>("ul", "lines", (all) => all.map(sayOf));

/** One place in the group, and the line for whoever is to have it. */
function personOf(): Part<Person> {
  let seat = 0;
  /** How this place stands now. */
  let now = "";
  const mark = make("span", "seal");
  mark.ariaHidden = "true";
  const heading = part<Words>("h2", "", said);
  const what = make("p", "soft");
  const state = part<Pick<Person, "state" | "computers">>("div", "state", ({ state: its, computers }) => [
    ...(its.length === 0 ? [] : [make("p", "", ...said(its))]),
    ...computers.map(({ text }) => make("p", "", text)),
  ]);

  /** On the screen this once. It goes as soon as the place stands in another way than right after: it's used, or too old. */
  const line = part<Invitation | null>("div", "", (its) => {
    if (its === null) return [];
    const { copy, copied } = copying(SETUP_LABELS.copyLine, "main", its.line);
    return [make("ul", "lines", ...its.says.map(sayOf)), make("p", "code line", its.line), make("p", "buttons", about(copy, heading.element)), copied.element];
  });
  let madeAt: string | null = null;
  whenLeft(() => line.show(null));

  const place = told();
  const press = presses(host);
  const invite = button("", "", async () => {
    const answer = await press(place, () => ask("invite", { group, seat }), now);
    if (answer === null) return;
    line.show(answer);
    madeAt = null;
    goTo(line.element);
    await host.refresh();
  });
  const text = part<Words | null>("span", "", (its) => said(its ?? []));
  invite.append(text.element);
  const ways = make("p", "buttons", invite);
  const element = make("li", "card", make("div", "who", mark, make("div", "", heading.element, what), state.element), line.element, ways, place.element);
  return {
    element,
    show(person) {
      seat = person.seat;
      now = JSON.stringify([person.state, person.computers.map(({ key }) => key)]);
      mark.textContent = person.letter;
      element.classList.toggle("signed", person.computers.length > 0);
      heading.show(person.name);
      what.textContent = person.what;
      state.show({ state: person.state, computers: person.computers });
      if (madeAt !== null && madeAt !== now) line.show(null);
      madeAt = now;
      ways.hidden = person.invite === null;
      text.show(person.invite);
      place.follow(now);
    },
  };
}

function peoplePage() {
  const heading = make("h1", "", SETUP_LABELS.people);
  const says = sayings();
  const people = parts<Person>("ul", "cards", ({ seat }) => `${seat}`, personOf);
  const address = part<Address>("div", "", (its) => [section(SETUP_LABELS.address, addressOf(its))]);
  const ways = make("p", "ways", linkHome(SETUP_LABELS.groups), linkTo("group", group, LABELS.payments));
  return {
    element: make("div", "", ways, heading, says.element, people.element, address.element),
    heading,
    show(its: People) {
      top.show(its);
      me.show(its.me);
      says.show(its.says);
      people.show(its.people);
      address.show(its.address);
    },
  };
}

function waitingPage() {
  const heading = make("h1", "", SETUP_LABELS.joining);
  const says = sayings();
  // Whoever waits hears it as soon as there's something else to say.
  const status = make("div", "", says.element);
  status.setAttribute("role", "status");
  const field = joining(host);
  return {
    element: make("div", "", make("p", "ways", linkHome(SETUP_LABELS.groups)), heading, status, field),
    heading,
    show(its: Waiting) {
      says.show(its.says);
      field.hidden = !its.needsLine;
    },
  };
}

const [all, waiting] = [peoplePage(), waitingPage()];

function show() {
  if (latest !== null && host.trouble() === null) {
    if (latest.outcome === "people") all.show(latest);
    else waiting.show(latest);
    const { element, heading } = latest.outcome === "people" ? all : waiting;
    if (!element.isConnected) {
      main.replaceChildren(element);
      goTo(heading);
    }
    document.title = `${heading.textContent}${latest.outcome === "people" ? `, ${plainOf(latest.name)}` : ""}: Ringi`;
  }
  warn(host.trouble(), latest === null ? null : "");
}
show();
void host.refresh();
