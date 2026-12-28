// Who's in one group, or how far it is with joining it. Which group that is stands in the page's address. Everybody
// compares here once that it's the group that they mean. On the computer that has set the group up, everybody else gets
// their line here, is taken out here, and the names and the chat are changed here.

import type { Say, Words } from "../program/calls.ts";
import type { ChangeForm, Computer, Invitation, People, Person, Proof, Waiting } from "../program/setup-calls.ts";
import type { Address } from "../words/index.ts";
import { LABELS } from "../words/labels.ts";
import { SETUP_LABELS } from "../words/setup/labels.ts";
import { entry } from "./ask.ts";
import { addressOf, find, goTo, linkHome, linkTo, make, named, ownGroup, plainOf, said, sayOf, section, whenLeft } from "./dom.ts";
import { follow, warn } from "./follow.ts";
import { joining } from "./join.ts";
import { about, button, copying, onEnter, presses, told } from "./press.ts";
import { part, parts, type Part } from "./renew.ts";
import { ask } from "./talk.ts";

const main = find("main");
const top = part<Pick<People, "name" | "rule">>("p", "", ({ name, rule }) => ["", ...said(name), " ", ...said(rule)]);
const me = part<Words>("p", "", said);
find("group").append(top.element);
find("me").append(me.element);

const group = ownGroup();
let latest: People | Waiting | null = null;
const host = follow(
  () => ask("people", { group }),
  (answer) => {
    latest = answer ?? latest;
    show();
  },
);

const sayings = () => part<readonly Say[]>("ul", "lines", (all) => all.map(sayOf));

/** One computer of somebody's. Taking it out takes two presses, and before the second one stands what it does. `who`: their name, above it. */
function computerOf(who: HTMLElement): Part<Computer> {
  let key = "";
  const text = make("p", "");
  const place = told();
  const press = presses(host);
  const out = part<Computer["takeOut"]>("div", "", (its) => {
    if (its === null) return [];
    const yes = button("", "main", async () => {
      const list = out.element.closest("ul");
      if ((await press(place, () => ask("takeOut", { group, key }), key)) === null) return;
      // All of this goes from the page, now or a moment ago. Whoever had the keyboard on it is with the person afterwards.
      if (list?.contains(document.activeElement)) goTo(who);
      sure.hidden = true;
      await host.refresh();
    });
    yes.append(...said(its.yes));
    const cancel = button(LABELS.cancel, "", () => {
      sure.hidden = true;
      goTo(first);
    });
    const sure = make("div", "sure", make("ul", "lines", ...its.says.map(sayOf)), make("p", "buttons", yes, cancel));
    sure.hidden = true;
    const first = button("", "", () => {
      sure.hidden = false;
      goTo(sure);
    });
    first.append(...said(its.button));
    // Several of them can be open at once, and several computers have the same button.
    for (const each of [first, yes, cancel]) about(each, who, text);
    return [make("p", "buttons", first), sure];
  });
  return {
    element: make("li", "", text, out.element, place.element),
    show(its) {
      key = its.key;
      text.textContent = its.text;
      out.show(its.takeOut);
      place.follow(key);
    },
  };
}

/** One place in the group, and the line for whoever is to have it. */
function personOf(): Part<Person> {
  let seat = 0;
  /** How this place stands now. */
  let now = "";
  const mark = make("span", "seal");
  mark.ariaHidden = "true";
  const heading = part<Words>("h2", "", said);
  const what = make("p", "soft");
  const state = part<Words>("div", "state", (its) => (its.length === 0 ? [] : [make("p", "", ...said(its))]));
  const computers = parts<Computer>("ul", "computers", ({ key }) => key, () => computerOf(heading.element));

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
  const element = make("li", "card person", make("div", "who", mark, make("div", "", heading.element, what), state.element, computers.element), line.element, ways, place.element);
  return {
    element,
    show(person) {
      seat = person.seat;
      now = JSON.stringify([person.state, person.computers.map(({ key }) => key)]);
      mark.textContent = person.letter;
      element.classList.toggle("signed", person.computers.length > 0);
      heading.show(person.name);
      what.textContent = person.what;
      state.show(person.state);
      computers.show(person.computers);
      if (madeAt !== null && madeAt !== now) line.show(null);
      madeAt = now;
      ways.hidden = person.invite === null;
      text.show(person.invite);
      place.follow(now);
    },
  };
}

/** One thing to compare: the field for what Neuron shows or somebody reads out, and what came of it. `heading`: which one it is. */
function comparing(what: Proof["what"], label: string, heading: HTMLElement): Part<Proof> {
  const typed = entry({ name: `compare-${what}`, label, hint: "", isOptional: false, kind: "code" }, "");
  const place = told();
  const press = presses(host);
  typed.input.setAttribute("aria-labelledby", `${named(typed.label)} ${named(heading)}`);
  const compare = button(SETUP_LABELS.compare, "main", async () => {
    const address = typed.input.value;
    const answer = await press(place, () => ask("compare", { group, what, address }), address);
    if (answer === null) return;
    // What came of it is about what stood there then. That it was the same stays so all the same.
    if (typed.input.value !== address) return host.refresh();
    typed.say(answer.outcome === "mistakes" ? (answer.fields.address ?? "") : "");
    if (answer.outcome === "mistakes") return typed.input.focus();
    place.element.className = `told answer ${answer.isSame ? "same" : "different"}`;
    place.say(answer.text, address);
    await host.refresh();
  });
  typed.input.addEventListener("input", () => {
    place.element.className = "told";
    place.follow(typed.input.value);
  });
  // Neither an address nor a code has a line break in it.
  onEnter(typed.input, (event) => {
    event.preventDefault();
    compare.click();
  });
  const form = make("div", "", typed.element, make("p", "buttons", about(compare, heading)));
  const text = make("p", "soft");
  const element = make("div", "proof", text, form, place.element);
  return {
    element,
    show({ text: its, isDone }) {
      text.textContent = its;
      // Compared once, compared for good: the field goes, and the keyboard stays at what it was about.
      if (isDone && form.contains(document.activeElement)) goTo(heading);
      form.hidden = isDone;
      element.classList.toggle("done", isDone);
    },
  };
}

/** The two addresses to compare with Neuron, each with where it stands there. */
function proofOf(): Part<Proof> {
  let its: Part<Proof> | null = null;
  const steps = part<Proof["steps"]>("ol", "steps", (all) => all.map((each) => make("li", "", ...said(each))));
  const room = make("div", "");
  const element = section("", steps.element, room);
  const heading = element.querySelector("h2") as HTMLElement;
  return {
    element,
    show(proof) {
      heading.textContent = proof.title;
      steps.show(proof.steps);
      steps.element.hidden = proof.isDone;
      if (its === null) room.append((its = comparing(proof.what, SETUP_LABELS.addressTyped, heading)).element);
      its.show(proof);
    },
  };
}

/** The settings file, for a Neuron that doesn't know the group yet, and what to press there. */
function saving(): HTMLElement {
  const place = told();
  const press = presses(host);
  const steps = part<readonly Words[]>("ol", "steps", (all) => all.map((each) => make("li", "", ...said(each))));
  const save = button(SETUP_LABELS.save, "", async () => {
    const answer = await press(place, () => ask("forNeuron", { group }));
    if (answer === null) return;
    const file = make("a", "");
    file.href = URL.createObjectURL(new Blob([answer.text], { type: "application/json" }));
    file.download = answer.name;
    file.click();
    // The browser takes it over at once, or a moment later.
    setTimeout(() => URL.revokeObjectURL(file.href), 60_000);
    steps.show(answer.steps);
    goTo(steps.element);
  });
  return make("div", "saving", make("p", "buttons", save), place.element, steps.element);
}

/** Other names, one more person who can ask, and another chat. Whatever somebody types here stays while the page asks on. */
function changing(): Part<Pick<People, "change" | "chat">> {
  let now: Pick<People, "change" | "chat"> = { change: null, chat: null };
  const [summary, room] = [make("summary", "", SETUP_LABELS.change), make("div", "")];
  const form = make("details", "card", summary, room);
  const [place, saved] = [told(), told()];
  const press = presses(host);
  let fields = 0;
  const lineOf = (label: string, start: string, isOptional: boolean, whose: HTMLElement | null) => {
    const its = entry({ name: `change-${(fields += 1)}`, label, hint: "", isOptional, kind: "line" }, start);
    if (whose !== null) its.input.setAttribute("aria-labelledby", `${named(its.label)} ${named(whose)}`);
    return its;
  };
  type Row = Readonly<Record<"name" | "chat", ReturnType<typeof lineOf>> & Record<"who" | "element", HTMLElement>>;

  /** The form as it is now. It's drawn once, when somebody opens it, and not again before they've saved it. */
  const draw = (its: ChangeForm, hasChat: boolean) => {
    const name = lineOf(SETUP_LABELS.name, its.name, false, null);
    const rows: Row[] = [];
    const list = make("div", "");
    const renew = () => {
      for (const [i, { who }] of rows.entries()) who.textContent = `${SETUP_LABELS.person} ${i + 1}`;
    };
    const add = (person: ChangeForm["people"][number]): Row => {
      const who = make("p", "label");
      const [called, chat] = [lineOf(SETUP_LABELS.personName, person.name, false, who), lineOf(SETUP_LABELS.number, person.chat, true, who)];
      const row: Row = { name: called, chat, who, element: make("div", "row", who, called.element, chat.element) };
      rows.push(row);
      list.append(row.element);
      renew();
      return row;
    };
    for (const person of its.people) add(person);
    const more = button(SETUP_LABELS.moreAsk, "", () => {
      const row = add({ name: "", chat: "" });
      // Whoever is in the group already keeps their place. Somebody who isn't yet can go again.
      const less = button(SETUP_LABELS.less, "", () => {
        const at = rows.indexOf(row);
        rows.splice(at, 1);
        row.element.remove();
        renew();
        (rows[at]?.name.input ?? more).focus();
      });
      row.element.append(make("p", "buttons", about(less, row.who)));
      row.name.input.focus();
    });
    const mistake = make("p", "mistake");
    more.setAttribute("aria-describedby", named(mistake));

    const [label, hint] = hasChat ? [SETUP_LABELS.newWebhook, SETUP_LABELS.newWebhookHint] : [SETUP_LABELS.webhook, SETUP_LABELS.webhookHint];
    const webhook = entry({ name: "webhook", label, hint, isOptional: true, kind: "code" }, "");
    // Whoever has it can write into the chat.
    whenLeft(() => void (webhook.input.value = ""));
    const none = make("input", "");
    none.type = "checkbox";
    // Another chat or none: it can't be both.
    none.addEventListener("change", () => void (webhook.element.hidden = none.checked));

    const formOf = (): ChangeForm => ({
      name: name.input.value,
      people: rows.map((row) => ({ name: row.name.input.value, chat: row.chat.input.value })),
      chat: none.checked ? "" : webhook.input.value.trim() === "" ? null : webhook.input.value,
    });
    const typed = () => JSON.stringify(formOf());
    const keep = button(SETUP_LABELS.keep, "main", async () => {
      const before = typed();
      const answer = await press(place, () => ask("change", { group, form: formOf() }), before);
      if (answer === null) return;
      if (answer.outcome === "done") {
        // Whoever has typed on meanwhile has more to save.
        if (typed() !== before) return host.refresh();
        if (room.contains(document.activeElement)) summary.focus();
        form.open = false;
        room.replaceChildren();
        saved.say([SETUP_LABELS.saved]);
        return host.refresh();
      }
      const spots = [
        { at: name, what: answer.fields.name },
        ...rows.flatMap((row, i) => [{ at: row.name, what: answer.people[i]?.name }, { at: row.chat, what: answer.people[i]?.chat }]),
        { at: { input: more, say: (what: string) => void (mistake.textContent = what) }, what: answer.fields.people },
        { at: webhook, what: answer.fields.chat },
      ];
      for (const { at, what = "" } of spots) at.say(what);
      spots.find(({ what }) => what !== undefined)?.at.input.focus();
    });
    const all = make(
      "div",
      "",
      ...[name.element, list, make("p", "soft", SETUP_LABELS.numbersAbout), make("p", "buttons", more), mistake, webhook.element],
      ...(hasChat ? [make("div", "field", make("label", "choice", none, make("span", "", SETUP_LABELS.noChat)))] : []),
      ...[make("p", "buttons", keep), place.element],
    );
    // What came of a press is about what was typed then.
    all.addEventListener("input", () => place.follow(typed()));
    // None of the fields has a line break in it.
    onEnter(all, (event) => {
      if (!(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)) return;
      event.preventDefault();
      keep.click();
    });
    room.replaceChildren(all);
  };
  form.addEventListener("toggle", () => {
    if (!form.open) return;
    saved.say([]);
    if (room.childElementCount === 0 && now.change !== null) draw(now.change, now.chat !== null);
  });
  const element = make("div", "", form, saved.element);
  return {
    element,
    show(its) {
      now = its;
      element.hidden = its.change === null;
    },
  };
}

function peoplePage() {
  const heading = make("h1", "", SETUP_LABELS.people);
  const says = sayings();
  const people = parts<Person>("ul", "cards", ({ seat }) => `${seat}`, personOf);
  const proofs = parts<Proof>("div", "", ({ what }) => what, proofOf);
  const forNeuron = saving();
  const code = part<string>("div", "", (its) => [addressOf({ label: "", text: its, common: 0 })]);
  const codes = section(SETUP_LABELS.code, code.element, make("p", "", SETUP_LABELS.codeAbout));
  const ofCode = comparing("code", SETUP_LABELS.codeTyped, codes.querySelector("h2") as HTMLElement);
  codes.append(ofCode.element);
  const toCompare = make("div", "", proofs.element, forNeuron, codes);
  const address = part<Address>("div", "", (its) => [section(SETUP_LABELS.address, addressOf(its))]);
  const change = changing();
  const ways = make("p", "ways", linkHome(SETUP_LABELS.groups), linkTo("group", group, LABELS.payments));
  return {
    element: make("div", "", ways, heading, says.element, people.element, toCompare, address.element, change.element),
    heading,
    /** The first thing that isn't compared yet, if there's one. */
    next: () => toCompare.querySelector(".proof:not(.done, [hidden])")?.closest("section")?.querySelector("h2") ?? null,
    show(its: People) {
      top.show(its);
      me.show(its.me);
      says.show(its.says);
      people.show(its.people);
      proofs.show(its.proofs.filter(({ what }) => what !== "code"));
      // Whoever has no key signs nothing, and reads out the code all the same.
      forNeuron.hidden = its.proofs.length === 0;
      code.show(its.code);
      const proof = its.proofs.find(({ what }) => what === "code");
      ofCode.element.hidden = proof === undefined;
      if (proof !== undefined) ofCode.show(proof);
      change.show({ change: its.change, chat: its.chat });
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
  /** The payment's page leads here to what isn't compared yet. */
  let next: HTMLElement | null = null;
  if (latest !== null && host.trouble() === null) {
    if (latest.outcome === "people") all.show(latest);
    else waiting.show(latest);
    const { element, heading } = latest.outcome === "people" ? all : waiting;
    if (!element.isConnected) {
      main.replaceChildren(element);
      if (latest.outcome === "people" && location.hash === "#compare") next = all.next();
      goTo(next ?? heading);
    }
    document.title = `${heading.textContent}${latest.outcome === "people" ? `, ${plainOf(latest.name)}` : ""}: Ringi`;
  }
  warn(host.trouble(), latest === null ? null : "");
  // Everything above it is where it stays now.
  next?.scrollIntoView();
}
show();
void host.refresh();
