// Asking for a payment, in two steps: what was typed, and then what the others would get. Only the second step sends
// something, and exactly what it shows. The form is made once and never drawn anew, so nothing typed gets lost.

import type { Form, Look, Looked, Same, View } from "../program/calls.ts";
import { LABELS } from "../words/labels.ts";
import { addressOf, goTo, make, named, said, toned } from "./dom.ts";
import { about, button, presses, told, type Correcting, type Host, type Page } from "./press.ts";
import { ask } from "./talk.ts";

interface Field<Name = string> {
  readonly name: Name;
  readonly label: string;
  readonly hint: string;
  readonly isOptional: boolean;
  /** How the text is typed: a line, more than one, an address, a day. */
  readonly kind: "line" | "lines" | "code" | "day";
}

const field = (name: keyof Form, label: string, kind: Field["kind"], isOptional = false, hint = "") => ({ name, label, hint, isOptional, kind });
const FIELDS: readonly Field<keyof Form>[] = [
  field("purpose", LABELS.purpose, "line", false, LABELS.purposeHint),
  field("recipient", LABELS.recipient, "line", true),
  field("link", LABELS.link, "line", true, LABELS.linkHint),
  field("payee", LABELS.payee, "code", false, LABELS.payeeHint),
  field("amount", LABELS.amount, "line"),
  field("due", LABELS.due, "day", true),
  field("note", LABELS.note, "lines", true),
];

/** A field with its name, a hint, and room for what's wrong with it. */
export function entry({ name, label, hint, isOptional, kind }: Field, start: string) {
  const isLong = kind === "lines" || kind === "code";
  const input = isLong ? make("textarea", kind === "code" ? "code" : "") : make("input", "");
  if (input instanceof HTMLInputElement) input.type = kind === "day" ? "date" : "text";
  else input.rows = 2;
  input.value = start;
  input.autocomplete = "off";
  input.spellcheck = kind === "lines";
  input.id = `field-${name}`;
  const text = make("label", "", label, ...(isOptional ? [" ", make("span", "soft", LABELS.optional)] : []));
  text.htmlFor = input.id;
  const about = make("p", "soft", hint);
  const mistake = make("p", "mistake");
  input.setAttribute("aria-describedby", `${named(mistake)} ${named(about)}`);
  /** What's wrong, or nothing any more. */
  const say = (what: string) => {
    mistake.textContent = what;
    input.setAttribute("aria-invalid", `${what !== ""}`);
  };
  // It was about what stood there before.
  input.addEventListener("input", () => say(""));
  return { element: make("div", `field ${name}`, text, input, mistake, about), input, say };
}

export function askPage(host: Host, change: Correcting | null, done: () => void): Page<View> {
  const heading = make("h1", "", change?.button ?? LABELS.ask);
  const entries = FIELDS.map((each) => ({ ...entry(each, change?.form[each.name] ?? ""), name: each.name }));
  const place = told();
  const press = presses(host);
  /** What was looked at. Null while the form is on the screen. */
  let shown: Look | null = null;

  const formOf = () => Object.fromEntries(entries.map(({ name, input }) => [name, input.value])) as unknown as Form;
  /** What came of a look is about what's typed, and goes with the first change. */
  const typed = () => JSON.stringify(formOf());
  const look = async (isOneMore: boolean) => {
    const wish = { form: formOf(), corrects: change?.corrects ?? null, isOneMore };
    const answer = await press(place, () => ask("look", wish), typed());
    if (answer !== null) show(answer);
  };
  const goOn = button(LABELS.goOn, "main", () => look(false));
  const fields = make("div", "fields", ...entries.map(({ element }) => element));
  const form = make("div", "", make("p", "soft", LABELS.askAbout), fields, make("p", "buttons", goOn));
  form.addEventListener("input", () => place.follow(typed()));
  for (const { input } of entries) {
    if (input instanceof HTMLInputElement) input.addEventListener("keydown", (event) => event.key === "Enter" && goOn.click());
  }

  const second = make("div", "second");
  const edit = () => {
    shown = null;
    place.say([]);
    second.replaceChildren();
    form.hidden = false;
    heading.textContent = change?.button ?? LABELS.ask;
    goTo(heading);
  };

  const send = async () => {
    if (shown === null) return;
    const { draft } = shown;
    const answer = await press(place, () => ask("ask", { draft }));
    if (answer?.outcome === "changed") {
      show(answer.now);
      if (shown !== null) place.say([LABELS.lookChanged], typed());
    } else if (answer !== null) {
      done();
      // Whoever has gone elsewhere meanwhile isn't called back.
      if (element.isConnected) host.go({ page: "payment", request: answer.request });
    }
  };

  /** What it would be, before anybody else sees it. */
  const lookOf = ({ title, address, rows, says, told: who }: Look): Node[] => {
    const all = make("section", "card first note", make("h2", "", title), make("p", "label", LABELS.payTo), addressOf(address));
    all.append(make("dl", "", ...rows.flatMap(({ name, text }) => [make("dt", "", name), make("dd", "", ...said(text))])));
    all.setAttribute("aria-label", title);
    return [
      all,
      make("ul", "lines", ...says.map(({ tone, text }) => toned(tone, ...said(text)))),
      make("p", "", ...said(who)),
      make("p", "buttons", button(LABELS.send, "main", send), button(LABELS.edit, "", edit)),
    ];
  };

  const sameOf = ({ text, others, oneMore }: Same): Node[] => [
    make("p", "", ...said(text)),
    make(
      "ul",
      "cards",
      ...others.map(({ request, text: what }) => {
        const subject = make("p", "", ...said(what));
        const open = request === null ? [] : [about(button(LABELS.open, "", () => host.go({ page: "payment", request })), subject)];
        return make("li", "card", subject, ...open);
      }),
    ),
    make("p", "", oneMore),
    make("p", "buttons", button(LABELS.oneMore, "", () => look(true)), button(LABELS.edit, "", edit)),
  ];

  function show(looked: Exclude<Looked, { outcome: "no" }> | Looked) {
    for (const { name, say } of entries) say(looked.outcome === "mistakes" ? (looked.fields[name] ?? "") : "");
    if (looked.outcome === "mistakes") {
      if (form.hidden) edit();
      const [first] = entries.filter(({ name }) => looked.fields[name] !== undefined);
      first?.input.focus();
      return;
    }
    if (looked.outcome === "no") {
      if (form.hidden) edit();
      place.say(looked.text, typed());
      return;
    }
    shown = looked.outcome === "look" ? looked : null;
    form.hidden = true;
    heading.textContent = looked.outcome === "look" ? LABELS.look : LABELS.same;
    second.replaceChildren(...(looked.outcome === "look" ? lookOf(looked) : sameOf(looked)));
    goTo(heading);
  }

  const element = make("div", "ask", button(LABELS.back, "back", host.back), heading, form, second, place.element);
  return {
    element,
    heading,
    enter: () => place.say([]),
    show: () => place.follow(typed()),
  };
}
