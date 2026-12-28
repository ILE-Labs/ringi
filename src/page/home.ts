// The first page: what's expected of whoever reads it, and where everything else stands. Its buttons only open things,
// but for the one that says of a payment that somebody made it by hand.

import type { Alarm, Block, Card, Seal, View } from "../program/calls.ts";
import { LABELS } from "../words/labels.ts";
import { SETUP_LABELS } from "../words/setup/labels.ts";
import { addressOf, goTo, linkHome, linkTo, make, named, ownGroup, said, sayOf } from "./dom.ts";
import { about, button, presses, told, type Host, type Page } from "./press.ts";
import { part, parts, type Part } from "./renew.ts";
import { ask } from "./talk.ts";

const MARKS: Record<Seal["kind"], string> = { signed: "", asked: "", refused: "✗", free: "" };

/** Somebody's seal. The words beside it say the same, for whoever doesn't see the colour. */
export function sealOf({ kind, letter, text }: Seal): HTMLElement {
  const mark = make("span", "seal", MARKS[kind] === "" ? letter : MARKS[kind]);
  mark.ariaHidden = "true";
  return make("li", kind, ...(letter === "" ? [] : [mark]), make("span", "", ...said(text)));
}

const cardOf = (host: Host, kind: Block["kind"]): Part<Card> =>
  part("li", "card", ({ request, title, amount, to, tags, seals, notes, isLanded, button: text }) => {
    const [heading, sum] = [make("h3", isLanded ? "done" : "", ...said(title)), make("p", "amount", amount)];
    const isMain = text !== "Open";
    const open = button(text, isMain ? "main" : "", () => host.go({ page: "payment", request }), `open-${request}`);
    const more = make("ul", "notes", ...notes.map((note) => make("li", "", ...said(note))));
    return [
      make("div", "what", heading, sum),
      make("p", "to", ...(to.length === 0 ? [] : [make("span", "", ...said(to))]), ...tags.map((tag) => make("span", "label-tag", tag))),
      make("ul", "seals", ...seals.map(sealOf)),
      // What's paid every month differs only by its day, and what won't be paid by the reason.
      make("div", "foot", more, about(open, heading, sum, ...(kind === "landed" || kind === "ended" ? [more] : []))),
    ];
  });

function blockOf(kind: Block["kind"], host: Host): Part<Block> {
  const heading = make("h2", "");
  const cards = parts<Card>("ul", "cards", ({ request }) => request, () => cardOf(host, kind));
  const note = make("p", "soft");
  const element = make("section", kind, heading, cards.element, note);
  element.setAttribute("aria-labelledby", named(heading));
  return {
    element,
    show(block) {
      heading.textContent = block.title;
      cards.show(block.cards);
      note.textContent = block.note;
    },
  };
}

/** A payment that nothing explains. Saying that it was made by hand takes two presses: afterwards nobody is warned. */
function alarmOf({ payment }: Alarm, host: Host): Part<Alarm> {
  const text = part<Alarm>("div", "", ({ title, text: all, paid, ways }) => {
    const heading = make("h2", "", title);
    const lines = all.map((each) => make("p", "", ...said(each)));
    const sums = paid.map(({ amount }) => make("p", "amount", amount));
    // There can be two of these, and each button has to say which payment it's about.
    const which = [...lines.slice(0, 1), ...sums];
    for (const each of [first, yes, cancel]) about(each, ...which);
    element.setAttribute("aria-labelledby", [heading, ...which].map(named).join(" "));
    return [
      heading,
      ...lines,
      ...paid.map(({ address }, i) => make("div", "", ...sums.slice(i, i + 1), addressOf(address))),
      ...ways.flatMap((way) => [make("h3", "", way.title), make("p", "", ...said(way.text)), ...(way.isByHand ? [hand] : [])]),
    ];
  });
  const place = told();
  const press = presses(host);
  const yes = button(LABELS.byHandYes, "main", async () => {
    if ((await press(place, () => ask("byHand", { payment }))) !== null) await host.refresh();
  });
  const cancel = button(LABELS.cancel, "", () => {
    sure.hidden = true;
    goTo(first);
  });
  const sure = make("div", "sure", make("p", "", LABELS.byHandSure), make("p", "buttons", yes, cancel));
  sure.hidden = true;
  const first = button(LABELS.byHand, "", () => {
    sure.hidden = false;
    goTo(sure);
  });
  const hand = make("div", "", make("p", "buttons", first), sure, place.element);
  const element = make("section", "card first stop", text.element);
  return {
    element,
    show(alarm) {
      text.show(alarm);
      place.follow("");
    },
  };
}

export function homePage(host: Host): Page<View> {
  const heading = make("h1", "unseen", LABELS.payments);
  const alarms = parts<Alarm>("div", "", ({ payment }) => payment, (alarm) => alarmOf(alarm, host));
  const says = part<View["says"]>("ul", "lines", (all) => all.map(sayOf));
  const start = button(LABELS.ask, "", () => host.go({ page: "ask", change: null }), "ask");
  start.hidden = true;
  const blocks = parts<Block>("div", "blocks", ({ kind }) => kind, ({ kind }) => blockOf(kind, host));
  const balance = make("p", "soft");
  const ways = make("p", "ways", linkHome(SETUP_LABELS.groups), linkTo("people", ownGroup(), SETUP_LABELS.people));
  return {
    element: make("div", "home", ways, heading, alarms.element, says.element, make("p", "start", start), blocks.element, balance),
    heading,
    enter: () => {},
    show(view) {
      alarms.show(view.alarms);
      says.show(view.says);
      start.hidden = !view.canAsk;
      blocks.show(view.blocks);
      balance.textContent = view.balance;
    },
  };
}
