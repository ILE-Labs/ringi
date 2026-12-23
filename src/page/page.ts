// The page: opens a file, shows what Ringi says about it, and compares an address. Everything it shows is plain data
// from Ringi's own check, and becomes text on the screen, never HTML.

import type { Address, Line, PaymentWords, RefusalWords, Row, Table } from "../words/index.ts";
import { FAILED, GONE, TOO_LARGE } from "../words/refusals.ts";
import { compare } from "./compare.ts";

const FILE_BYTES = 5 * 1024 * 1024;

const find = <Kind extends HTMLElement>(id: string) => document.getElementById(id) as Kind;
const input = find<HTMLInputElement>("file");
const drop = find("drop");
const status = find("status");
const result = find("result");
const token = document.querySelector<HTMLMetaElement>('meta[name="ringi-token"]')?.content ?? "";

/** An element with these children; a string becomes text. */
function make<Name extends keyof HTMLElementTagNameMap>(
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

/** Puts items into a parent, fifty at a time: a file can hold thousands. */
function fill<Item>(parent: HTMLElement, items: readonly Item[], show: (item: Item) => Node, from = 0): HTMLElement {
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
    if (first instanceof HTMLElement) {
      first.tabIndex = -1;
      first.focus();
    }
  });
  parent.append(more);
  return parent;
}

/** An address in blocks of four characters, the part that tells it from others in bold. */
function addressOf({ label, text, common }: Address): Node {
  const blocks: HTMLElement[] = [];
  for (let at = 0; at < text.length; at += 4) {
    const end = Math.min(at + 4, text.length);
    const turn = Math.min(Math.max(common, at), end);
    blocks.push(make("span", "", text.slice(at, turn), make("b", "", text.slice(turn, end))));
  }
  const address = make("p", "address", ...blocks);
  return label === "" ? address : make("div", "", make("p", "label", label), address);
}

function section(title: string, ...children: (Node | string)[]): HTMLElement {
  const heading = make("h2", "", title);
  heading.id = `heading-${(ids += 1)}`;
  const all = make("section", "card", heading, ...children);
  all.setAttribute("aria-labelledby", heading.id);
  return all;
}

const TAGS = { stop: "Stop", careful: "Careful", note: "" } as const;

function lineOf({ tone, text, id, more }: Line): HTMLElement {
  const tag = TAGS[tone] === "" ? [] : [make("strong", "tag", TAGS[tone]), " "];
  const item = make("li", tone, ...tag, text, " ", make("small", "", id));
  if (more !== undefined) item.append(folded("Show them", () => fill(make("ul", ""), more, (each) => make("li", "", each))));
  return item;
}

/** Something that's made only when somebody opens it. */
function folded(title: string, content: () => Node): HTMLElement {
  const all = make("details", "", make("summary", "", title));
  all.addEventListener("toggle", () => all.append(content()), { once: true });
  return all;
}

const rowOf = ([label, value]: Row): HTMLElement => {
  const head = make("th", "", label);
  head.scope = "row";
  return make("tr", "", head, make("td", "", value));
};

function tableOf({ title, rows }: Table): HTMLElement {
  const body = make("tbody", "");
  fill(body, rows, rowOf);
  return make("table", "", make("caption", "", title), body);
}

function comparing(words: PaymentWords): HTMLElement {
  const pasted = make("textarea", "");
  pasted.id = "pasted";
  pasted.rows = 3;
  pasted.spellcheck = false;
  pasted.autocomplete = "off";
  const label = make("label", "", "The address that you have");
  label.htmlFor = pasted.id;
  const answer = make("p", "answer");
  answer.setAttribute("role", "status");
  pasted.addEventListener("input", () => {
    const compared = compare(pasted.value, words);
    answer.className = compared === null ? "answer" : compared.isSame ? "answer same" : "answer different";
    answer.textContent = compared === null ? "" : `${compared.isSame ? "✓" : "✗"} ${compared.text}`;
  });
  return section(
    "Compare an address",
    make("p", "", "Copy the address from the payee's own page or message, and paste it here. Ringi compares every character."),
    label,
    pasted,
    answer,
  );
}

function paymentOf(words: PaymentWords): Node[] {
  const { title, lines, network, payees, money, signers, details } = words;
  const first = section(title, ...(lines.length === 0 ? [] : [make("ul", "lines", ...lines.map(lineOf))]), make("p", "small", network));
  first.classList.add("first", lines[0]?.tone ?? "note");
  const all: Node[] = [first];
  if (payees.length > 0) {
    all.push(
      fill(make("div", ""), payees, ({ title: what, addresses, hint }) =>
        section(what, ...addresses.map(addressOf), make("p", "small", hint)),
      ),
      comparing(words),
    );
  }
  all.push(section(money.title, tableOf(money), make("p", "small", money.remark ?? "")));
  all.push(
    fill(make("div", ""), signers, ({ title: who, state, members }) => {
      const list = fill(make("ul", "members"), members, ({ name, signed, state: its, addresses }) => {
        const seal = make("span", "seal", signed ? "✓" : "–");
        seal.ariaHidden = "true";
        return make("li", signed ? "signed" : "", make("p", "", seal, ` ${name}: ${its}`), ...addresses.map(addressOf));
      });
      return section(who, make("p", "", state), ...(members.length === 0 ? [] : [list]));
    }),
  );
  const everything = folded("Every detail", () => fill(make("div", "details"), details, tableOf));
  all.push(make("div", "card", everything));
  return all;
}

const refusalOf = ({ title, text, advice, id }: RefusalWords): Node => {
  const all = section(title, make("p", "", text), ...(advice === "" ? [] : [make("p", "", advice)]), make("small", "", id));
  all.classList.add("first", "stop");
  return all;
};

function show(words: PaymentWords | RefusalWords) {
  result.replaceChildren(...(words.outcome === "refused" ? [refusalOf(words)] : paymentOf(words)));
  document.title = `${words.title} Ringi`;
  status.textContent = "";
  const heading = result.querySelector("h2");
  if (heading === null) return;
  heading.tabIndex = -1;
  heading.focus();
}

let latest = new AbortController();

async function open(file: File) {
  // Nothing of the file before stays on the screen, and its answer isn't shown if it comes late.
  latest.abort();
  latest = new AbortController();
  const { signal } = latest;
  result.replaceChildren();
  document.title = "Ringi";
  status.textContent = "Ringi is checking the file…";
  const words = file.size > FILE_BYTES ? TOO_LARGE : await ask(file, signal);
  if (!signal.aborted) show(words);
}

async function ask(file: File, signal: AbortSignal): Promise<PaymentWords | RefusalWords> {
  try {
    const answer = await fetch("/api/check", {
      method: "POST",
      body: file,
      headers: { "Content-Type": "application/octet-stream", "X-Ringi-Token": token },
      signal,
    });
    if (answer.status === 401) return GONE;
    const words = await answer.json();
    return words.outcome === "shown" || words.outcome === "refused" ? words : FAILED;
  } catch {
    return GONE;
  }
}

input.addEventListener("change", () => {
  const [file] = input.files ?? [];
  if (file !== undefined) void open(file);
  // So that the same file can be opened again.
  input.value = "";
});
for (const name of ["dragenter", "dragover", "dragleave", "drop"] as const) {
  addEventListener(name, (event) => {
    // Otherwise the browser would leave this page and open the file itself.
    event.preventDefault();
    drop.classList.toggle("over", name === "dragenter" || name === "dragover");
    const file = name === "drop" ? event.dataTransfer?.files[0] : undefined;
    if (file !== undefined) void open(file);
  });
}
