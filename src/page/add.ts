// Setting a group up, one step after the other: Neuron's file or the addresses by hand, who's who, who can ask without a
// key, the chat, and then all that it comes to, with the whole address. Only the last press makes something, and exactly
// what's on the screen. Each field is made once and stays the same one, so nothing typed gets lost on the way back.

import type { FoundGroup, GroupForm, GroupMistakes, Groups, PersonForm, Plan } from "../program/setup-calls.ts";
import type { Address } from "../words/index.ts";
import { LABELS } from "../words/labels.ts";
import { SETUP_LABELS } from "../words/setup/labels.ts";
import { entry } from "./ask.ts";
import { addressOf, goTo, make, moveTo, named, said, sayOf, section, whenLeft } from "./dom.ts";
import { about, button, onEnter, opening, presses, told, type Asker, type Page } from "./press.ts";
import { ask } from "./talk.ts";

/** The steps, by their numbers in the browser's history. */
const [START, SIGNERS, ASKERS, CHAT, PLAN] = [0, 1, 2, 3, 4] as const;

export interface AddHost extends Asker {
  /** Goes to this step. */
  readonly go: (step: number) => void;
  /** Goes to the first page, with all groups. */
  readonly leave: () => void;
}

type Entry = ReturnType<typeof entry>;
/** Where a mistake is said, and what the keyboard is on then. */
type Spot = { readonly say: (what: string) => void; readonly input: HTMLElement };

/** One of several that exclude each other. */
interface Choice {
  readonly input: HTMLInputElement;
  readonly element: HTMLElement;
}

/** Somebody who is to be in the group, with everything that can be typed about them on any step. */
interface Somebody {
  readonly element: HTMLElement;
  readonly legend: HTMLElement;
  readonly name: Entry;
  /** Null where nobody types it: it stands in the file, or they have no key. */
  readonly address: Entry | null;
  /** Their number in the chat. It stands on another step. */
  readonly chat: Entry;
  /** One of those who can be whoever sits here. */
  readonly me: Choice;
  /** Where else their name stands: it changes while it's typed. */
  readonly called: readonly HTMLElement[];
  /** Takes them away again. Null for those in a file. */
  readonly less: HTMLButtonElement | null;
  readonly typed: () => PersonForm;
}

/** The people on one step. What's wrong with all of them together stands beside the button for one more. */
interface Crew extends Spot {
  readonly element: HTMLElement;
  readonly all: readonly Somebody[];
  readonly add: () => Somebody;
  /** Which of them somebody is. */
  readonly which: Spot & { readonly element: HTMLElement };
}

/** A group that somebody has begun to describe: one from a file, or the one that they type in. */
interface Begun {
  readonly element: HTMLElement;
  readonly form: GroupForm;
  readonly name: Entry;
  readonly crew: Crew;
  /** "None of them is me" */
  readonly nobody: HTMLInputElement;
  /** Null where the file says it. */
  readonly threshold: Entry | null;
}

let ids = 0;
interface More {
  readonly hint?: string;
  readonly isOptional?: boolean;
  /** Many fields have the same label. This says whose each of them is. */
  readonly whose?: HTMLElement;
}
function fieldOf(label: string, kind: "line" | "code", start: string, { hint = "", isOptional = false, whose }: More = {}): Entry {
  const its = entry({ name: `add-${(ids += 1)}`, label, hint, isOptional, kind }, start);
  if (whose !== undefined) its.input.setAttribute("aria-labelledby", `${named(its.label)} ${named(whose)}`);
  return its;
}

function choice(group: string, text: Node | string): Choice {
  const input = make("input", "");
  input.type = "radio";
  input.name = group;
  return { input, element: make("label", "choice", input, make("span", "", text)) };
}

/** `known`: their address from the file. `remove`: takes them away, and is null for those in a file. */
function somebody(start: PersonForm, known: Address | null, remove: (() => void) | null): Somebody {
  const legend = make("legend", "");
  const name = fieldOf(SETUP_LABELS.personName, "line", start.name, { whose: legend });
  const address = start.address === null || known !== null ? null : fieldOf(SETUP_LABELS.personAddress, "code", start.address, { whose: legend });
  const chat = fieldOf("", "line", start.chat);
  const called = [make("bdi", ""), make("bdi", "")] as const;
  chat.label.replaceChildren(called[1]);
  const less = remove === null ? null : about(button(SETUP_LABELS.less, "", remove), legend);
  return {
    element: make(
      "fieldset",
      "card person",
      legend,
      ...(known === null ? [] : [addressOf(known)]),
      name.element,
      ...(address === null ? [] : [address.element]),
      ...(less === null ? [] : [make("p", "buttons", less)]),
    ),
    ...{ legend, name, address, chat, called, less },
    me: choice(start.address === null ? "asker" : "signer", called[0]),
    typed: () => ({ name: name.input.value, address: address === null ? start.address : address.input.value, chat: chat.input.value }),
  };
}

/** `known`: their addresses, if all of them stand in a file. `others`: who else one can be. `changed`: there's somebody more or less. */
function crewOf(start: readonly PersonForm[], known: readonly Address[] | null, others: readonly Choice[], changed: () => void): Crew {
  const hasKeys = others.length > 0;
  const all: Somebody[] = [];
  const list = make("div", "");
  const [mine, missing] = [make("div", ""), make("p", "mistake")];
  const which = make("fieldset", "field", make("legend", "", SETUP_LABELS.whoIsMe), mine, ...others.map(({ element }) => element), missing);
  which.addEventListener("change", () => (missing.textContent = ""));
  const mistake = make("p", "mistake");
  const say = (what: string) => void (mistake.textContent = what);
  const renew = () => {
    // Without anybody who signs there's no group.
    for (const { less } of all) if (less !== null) less.hidden = hasKeys && all.length === 1;
    say("");
    changed();
  };
  const put = (form: PersonForm, address: Address | null): Somebody => {
    const remove = () => {
      const at = all.indexOf(its);
      all.splice(at, 1);
      its.element.remove();
      its.me.element.remove();
      renew();
      goTo((all[at] ?? all[at - 1])?.name.input ?? more);
    };
    const its = somebody(form, address, known === null ? remove : null);
    all.push(its);
    list.append(its.element);
    mine.append(its.me.element);
    return its;
  };
  const add = (): Somebody => {
    const its = put({ name: "", address: hasKeys ? "" : null, chat: "" }, null);
    renew();
    return its;
  };
  const more = button(SETUP_LABELS.more, "", () => add().name.input.focus());
  more.setAttribute("aria-describedby", named(mistake));
  for (const [i, each] of start.entries()) put(each, known?.[i] ?? null);
  for (const { less } of all) if (less !== null) less.hidden = all.length === 1;
  return {
    ...{ all, add, say, input: more },
    element: make("div", "", list, ...(known === null ? [make("p", "buttons", more), mistake] : []), which),
    which: {
      element: which,
      /** The browser's keys go on from there to the others. */
      get input() {
        return which.querySelector("input") ?? more;
      },
      say: (what) => {
        missing.textContent = what;
        for (const each of which.querySelectorAll("input")) each.setAttribute("aria-describedby", named(missing));
      },
    },
  };
}

/** What a group will be, all of it. */
const planOf = ({ name, rule, address, people, says }: Plan): Node[] => {
  const each = people.map(({ name: who, what, address: its }) => make("li", "", make("p", "", make("strong", "", ...said(who))), make("p", "soft", what), ...(its === null ? [] : [addressOf(its)])));
  const all = section(said(name), make("p", "", ...said(rule)), make("p", "label", SETUP_LABELS.address), addressOf(address), make("ul", "members", ...each));
  all.classList.add("first", "note");
  return [all, make("ul", "lines", ...says.map(sayOf))];
};

/** `empty`: the form before anybody has typed. Gives back the page for each step, or for the last one before it that there is. */
export function addPages(host: AddHost, empty: GroupForm): (step: number) => Page<Groups> {
  /** Whatever somebody has begun stays as they left it, also when they choose another file meanwhile. */
  const all = new Map<string, Begun>();
  let begun: Begun | null = null;
  /** What Ringi has made of what was typed. */
  let looked: { readonly typed: string; readonly plan: Plan } | null = null;

  const everybody = (): readonly Somebody[] => [...(begun?.crew.all ?? []), ...askers.all];
  const isElsewhere = (): boolean => begun?.nobody.checked ?? false;
  const renew = () => {
    for (const [i, { legend, name, called }] of everybody().entries()) {
      legend.textContent = `${SETUP_LABELS.person} ${i + 1}`;
      for (const each of called) each.textContent = name.input.value.trim() || legend.textContent;
    }
    askers.which.element.hidden = !isElsewhere() || askers.all.length === 0;
  };
  const askers = crewOf([], null, [], () => renew());
  const webhook = fieldOf(SETUP_LABELS.webhook, "line", empty.chat, { hint: SETUP_LABELS.webhookHint, isOptional: true });
  const relays = fieldOf(SETUP_LABELS.relays, "code", empty.relays, { hint: SETUP_LABELS.relaysHint });
  // Whoever has it can write into the group's chat.
  whenLeft(() => void (webhook.input.value = ""));

  const formOf = (): GroupForm => {
    if (begun === null) return empty;
    const { form, name, crew, threshold } = begun;
    const isMe = ({ me }: Somebody): boolean => me.input.checked;
    const mine = (isElsewhere() ? askers : crew).all.find(isMe);
    return {
      ...form,
      name: name.input.value,
      people: everybody().map((each) => each.typed()),
      threshold: threshold?.input.value ?? form.threshold,
      me: mine === undefined ? null : everybody().indexOf(mine),
      chat: webhook.input.value,
      relays: relays.input.value,
    };
  };
  const typed = (): string => JSON.stringify(formOf());

  /** Everything that can be wrong, in the order in which it stands on the pages. Without a field it's said below all of them. */
  function spotsOf({ fields, people }: Pick<GroupMistakes, "fields" | "people">, now: number): { readonly step: number; readonly what: string | undefined; readonly at: Spot | null }[] {
    if (begun === null) return [];
    const { crew, name, threshold } = begun;
    const signers = crew.all.length;
    const isTooEarly = now === SIGNERS;
    return [
      { step: SIGNERS, what: fields.name, at: name },
      ...crew.all.flatMap((each, i) => [
        { step: SIGNERS, what: people[i]?.name, at: each.name },
        { step: SIGNERS, what: people[i]?.address, at: each.address },
      ]),
      { step: SIGNERS, what: isTooEarly ? fields.people : undefined, at: crew },
      { step: SIGNERS, what: isElsewhere() ? undefined : fields.me, at: crew.which },
      { step: SIGNERS, what: fields.threshold, at: threshold },
      ...askers.all.map((each, i) => ({ step: ASKERS, what: people[signers + i]?.name, at: each.name })),
      { step: ASKERS, what: isTooEarly ? undefined : fields.people, at: askers },
      { step: ASKERS, what: isElsewhere() ? fields.me : undefined, at: askers.all.length === 0 ? askers : askers.which },
      { step: CHAT, what: fields.chat, at: webhook },
      ...everybody().map((each, i) => ({ step: CHAT, what: people[i]?.chat, at: each.chat })),
      { step: CHAT, what: fields.relays, at: relays },
    ];
  }

  /** Goes on to the next step, unless something on this one or on one before it is wrong. */
  async function goOn(step: number): Promise<void> {
    const { press, place, element } = steps[step]!;
    const before = typed();
    const answer = await press(place, () => ask("plan", formOf()), before);
    // Whoever has gone elsewhere meanwhile isn't called back.
    if (answer === null || !element.isConnected) return;
    // This was about what stood there before.
    if (typed() !== before) return goOn(step);
    looked = answer.outcome === "plan" ? { typed: before, plan: answer } : null;
    const spots = spotsOf(answer.outcome === "mistakes" ? answer : { fields: {}, people: [] }, step).filter((each) => each.step <= step);
    for (const { at, what = "" } of spots) at?.say(what);
    const wrong = spots.filter(({ what }) => what !== undefined);
    const first = wrong.find((each) => each.step === step) ?? wrong[0];
    if (first === undefined) return host.go(step + 1);
    if (first.step !== step) host.go(first.step);
    const homeless = wrong.filter(({ at }) => at === null).map(({ what = "" }) => what);
    if (homeless.length > 0) steps[first.step]!.place.say([homeless.join(" ")], before);
    if (first.at === null) return;
    if (rare.contains(first.at.input)) rare.open = true;
    first.at.input.focus();
  }

  const setUp = async () => {
    if (looked === null) return;
    const { draft } = looked.plan;
    const { press, place } = steps[PLAN]!;
    const answer = await press(place, () => ask("setUp", { draft }));
    // Also for somebody who has gone back a step meanwhile: the group is there now.
    if (answer !== null && steps.some(({ element }) => element.isConnected)) moveTo(answer.group);
  };

  /** Describes this group from now on. `found`: how it stands in the file, and null for one that's typed in. */
  const begin = (form: GroupForm, found: FoundGroup | null) => {
    const key = JSON.stringify([form, found]);
    const its = all.get(key) ?? begunWith(form, found);
    all.set(key, its);
    begun = its;
    host.go(SIGNERS);
  };
  function begunWith(form: GroupForm, found: FoundGroup | null): Begun {
    const name = fieldOf(SETUP_LABELS.name, "line", form.name, { hint: SETUP_LABELS.nameHint });
    const nobody = choice("signer", SETUP_LABELS.isNobody);
    const crew = crewOf(form.people, found?.addresses ?? null, [nobody], () => renew());
    const threshold = found === null ? fieldOf(SETUP_LABELS.threshold, "line", form.threshold) : null;
    const intro = found === null ? [] : [make("p", "", ...said(found.rule)), make("p", "", SETUP_LABELS.signersAbout)];
    const element = make("div", "", ...intro, name.element, crew.element, ...(threshold === null ? [] : [threshold.element]));
    return { element, form, name, crew, nobody: nobody.input, threshold };
  }

  /** One group of a file, with the way on, or with the reason why there's none. */
  function foundOf(found: FoundGroup): HTMLElement {
    const { name, rule, address, form, why } = found;
    // Without a name in the file, or without a lock that Ringi knows, there's less to show.
    const [title, more] = [make("h3", "", ...said(name.length === 0 ? rule : name)), make("p", "", ...said(name.length === 0 ? [] : rule))];
    const place = address === null ? null : addressOf(address);
    const next = about(button(LABELS.goOn, "main", () => form !== null && begin(form, found)), title, more);
    // Two groups can have the same name and the same rule.
    if (place !== null) next.setAttribute("aria-describedby", named(place));
    const lines = [title, more, ...(place === null ? [] : [place]), make("p", "", ...said(why)), ...(form === null ? [] : [make("p", "buttons", next)])];
    return make("li", "card", ...lines.filter((each) => each.childNodes.length > 0));
  }
  const groups = make("ul", "cards");
  const [read, fromFile] = [presses(host), told()];
  const open = async (file: File) => {
    // Nothing of the file before stays on the screen.
    groups.replaceChildren();
    const answer = await read(fromFile, () => ask("settings", {}, file));
    if (answer === null) return;
    groups.replaceChildren(...answer.groups.map(foundOf));
    const [only, ...others] = answer.groups;
    if (!groups.isConnected) return;
    if (only !== undefined && only.form !== null && others.length === 0) begin(only.form, only);
    else goTo(groups);
  };

  /** One step: the way back, what it's about, and the button that goes on. */
  function stepOf(step: number, title: string, enter: () => void, content: readonly Node[], next: { readonly text: string; readonly press: () => unknown } | null) {
    const [heading, place] = [make("h1", "", title), told()];
    const back = step === START ? button(SETUP_LABELS.groups, "back", host.leave) : button(SETUP_LABELS.back, "back", () => host.go(step - 1));
    const element = make("div", "add", back, heading, ...content, ...(next === null ? [] : [make("p", "buttons", button(next.text, "main", next.press))]), place.element);
    // What came of a press is about what was typed then.
    element.addEventListener("input", () => {
      place.follow(typed());
      renew();
    });
    onEnter(element, ({ target }) => target instanceof HTMLInputElement && next?.press());
    // To the browser it's enough that the line with the keyboard can be seen, and an address has several.
    element.addEventListener("focusin", ({ target }) => target instanceof HTMLTextAreaElement && target.scrollIntoView({ block: "nearest" }));
    // Whoever has gone back meanwhile can go on from there, before an answer is here for the step that they were on.
    return { element, heading, place, press: presses(host), enter, show: () => {} };
  }
  const goingOn = (step: number) => ({ text: LABELS.goOn, press: () => goOn(step) });

  const [who, numbers, look] = [make("div", ""), make("div", ""), make("div", "")];
  const numbersTitle = make("h2", "", SETUP_LABELS.numbers);
  const rare = make("details", "card", make("summary", "", SETUP_LABELS.rare), numbersTitle, make("p", "soft", SETUP_LABELS.numbersAbout), numbers, relays.element);
  const enterChat = () => {
    for (const { chat } of everybody()) chat.input.setAttribute("aria-labelledby", `${named(numbersTitle)} ${named(chat.label)}`);
    numbers.replaceChildren(...everybody().map(({ chat }) => chat.element));
  };
  const enterAskers = () => {
    // Whoever has no key either is the first one of them.
    if (isElsewhere() && askers.all.length === 0) askers.add().me.input.checked = true;
    renew();
  };
  const enterSigners = () => {
    who.replaceChildren(...(begun === null ? [] : [begun.element]));
    renew();
  };
  const start = [
    section(SETUP_LABELS.inNeuron, make("p", "", SETUP_LABELS.inNeuronAbout), make("p", "buttons", ...opening(fromFile, open)), fromFile.element, groups),
    section(SETUP_LABELS.isNew, make("p", "", SETUP_LABELS.isNewAbout), make("p", "buttons", button(SETUP_LABELS.typeIn, "", () => begin(empty, null)))),
  ];
  const steps = [
    stepOf(START, SETUP_LABELS.add, () => {}, start, null),
    stepOf(SIGNERS, SETUP_LABELS.signers, enterSigners, [who], goingOn(SIGNERS)),
    stepOf(ASKERS, SETUP_LABELS.askers, enterAskers, [make("p", "", SETUP_LABELS.askersAbout), askers.element], goingOn(ASKERS)),
    stepOf(CHAT, SETUP_LABELS.chat, enterChat, [make("p", "", SETUP_LABELS.chatAbout), webhook.element, rare], goingOn(CHAT)),
    stepOf(PLAN, LABELS.look, () => look.replaceChildren(...(looked === null ? [] : planOf(looked.plan))), [look], { text: SETUP_LABELS.setUp, press: setUp }),
  ];
  return (step) => steps[begun === null ? START : step === PLAN && looked?.typed !== typed() ? CHAT : step] ?? steps[START]!;
}
