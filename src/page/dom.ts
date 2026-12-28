// Putting things on the page. Whatever comes in becomes text on the screen, never HTML.

import type { Say, Words } from "../program/calls.ts";
import type { Address, Line, Row, Table } from "../words/index.ts";

export const find = <Kind extends HTMLElement>(id: string) => document.getElementById(id) as Kind;

/** An element with these children; a string becomes text. */
export function make<Name extends keyof HTMLElementTagNameMap>(
  name: Name,
  kind: string,
  ...children: (Node | string)[]
): HTMLElementTagNameMap[Name] {
  const element = document.createElement(name);
  if (kind !== "") element.className = kind;
  element.append(...children);
  return element;
}

const count = (number: number) => number.toLocaleString("en-US");
let ids = 0;

/** A name for an element that another one speaks of. */
export function named(element: HTMLElement): string {
  if (element.id === "") element.id = `named-${(ids += 1)}`;
  return element.id;
}

/** Moves whoever uses a keyboard or a screen reader there. */
export function goTo(element: HTMLElement) {
  if (element.tabIndex < 0) element.tabIndex = -1;
  element.focus();
}

/** Puts items into a parent, fifty at a time: a file can hold thousands. */
export function fill<Item>(parent: HTMLElement, items: readonly Item[], show: (item: Item) => Node, from = 0): HTMLElement {
  const until = from + 50;
  parent.append(...items.slice(from, until).map(show));
  if (items.length <= until) return parent;
  const button = make("button", "", `Show more: ${count(items.length - until)} are left`);
  button.type = "button";
  // A list holds only items, and a table only rows.
  const isList = parent.localName === "ul";
  const more = isList ? make("li", "", button) : parent.localName === "tbody" ? make("tr", "", make("td", "", button)) : button;
  button.addEventListener("click", () => {
    const next = parent.childElementCount - 1;
    more.remove();
    fill(parent, items, show, until);
    // The keyboard goes on where the button was.
    const first = parent.children[next];
    if (first instanceof HTMLElement) goTo(first);
  });
  parent.append(more);
  return parent;
}

/** What people have written stands apart from Ringi's words: its letters can't turn the others around. */
export const said = (words: Words): (Node | string)[] =>
  words.map((part) => (typeof part === "string" ? part : make("bdi", "", part.theirs)));

/** The same as one text, for the title of the page. */
export const plainOf = (words: Words): string => words.map((part) => (typeof part === "string" ? part : part.theirs)).join("");

/** An address in blocks of four characters, the part that tells it from others in bold. */
export function addressOf({ label, text, common }: Address): HTMLElement {
  const blocks: HTMLElement[] = [];
  for (let at = 0; at < text.length; at += 4) {
    const end = Math.min(at + 4, text.length);
    const turn = Math.min(Math.max(common, at), end);
    blocks.push(make("span", "", text.slice(at, turn), make("b", "", text.slice(turn, end))));
  }
  const address = make("p", "address", ...blocks);
  return label === "" ? address : make("div", "", make("p", "label", label), address);
}

/** A part of the page under a heading, by which a screen reader finds it. */
export function section(title: string | readonly (Node | string)[], ...children: (Node | string)[]): HTMLElement {
  const heading = make("h2", "", ...(typeof title === "string" ? [title] : title));
  const all = make("section", "card", heading, ...children);
  all.setAttribute("aria-labelledby", named(heading));
  return all;
}

const TAGS = { stop: "Stop", careful: "Careful", note: "" } as const;

/** What to know before going on. The most serious ones say so in a word, not only by their colour. */
export function toned(tone: Line["tone"], ...children: (Node | string)[]): HTMLElement {
  const tag = TAGS[tone] === "" ? [] : [make("strong", "tag", TAGS[tone]), " "];
  return make("li", tone, ...tag, ...children);
}

export const sayOf = ({ tone, text }: Say): HTMLElement => toned(tone, ...said(text));

export function lineOf({ tone, text, id, more }: Line): HTMLElement {
  const item = toned(tone, text, " ", make("small", "", id));
  if (more !== undefined) item.append(folded("Show them", () => fill(make("ul", ""), more, (each) => make("li", "", each))));
  return item;
}

/** Something that's made only when somebody opens it. */
export function folded(title: string, content: () => Node): HTMLElement {
  const all = make("details", "", make("summary", "", title));
  all.addEventListener("toggle", () => all.append(content()), { once: true });
  return all;
}

/** A link to one of Ringi's own pages about a group, whatever stands in its id. */
export function linkTo(page: "group" | "people", group: string, ...children: (Node | string)[]): HTMLAnchorElement {
  const link = make("a", "", ...children);
  link.href = `/${page}?${new URLSearchParams({ group })}`;
  return link;
}

/** The group in this page's own address. With more than one in it that's no group on this computer, as with none. */
export const ownGroup = (): string => new URLSearchParams(location.search).getAll("group").join();

/** A link to the first page. */
export function linkHome(text: string): HTMLAnchorElement {
  const link = make("a", "back", text);
  link.href = "/";
  return link;
}

/** Goes on to who's in the group. The browser's way back doesn't lead to what was filled in here. */
export const moveTo = (group: string): void => location.replace(`/people?${new URLSearchParams({ group })}`);

/** For whatever nobody may find on this page once it was left: a browser can keep all of a page for the way back. */
export const whenLeft = (forget: () => void): void => addEventListener("pagehide", forget);

const rowOf = ([label, value]: Row): HTMLElement => {
  const head = make("th", "", label);
  head.scope = "row";
  return make("tr", "", head, make("td", "", value));
};

export function tableOf({ title, rows }: Table): HTMLElement {
  const body = make("tbody", "");
  fill(body, rows, rowOf);
  return make("table", "", make("caption", "", title), body);
}
