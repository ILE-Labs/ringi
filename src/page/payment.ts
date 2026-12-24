// One payment, opened: what it does by its own file, what whoever asked has written, and what can be done with it now.
// The payment on the screen never changes by itself: when Ringi has another one, somebody has to press before it's
// shown. So nobody signs what they haven't seen.

import type { Address, PaymentWords } from "../words/index.ts";
import type { AtNeuron, Opened, Payment, Step, View } from "../program/calls.ts";
import { LABELS } from "../words/labels.ts";
import { entry } from "./ask.ts";
import { compare } from "./compare.ts";
import { addressOf, fill, folded, goTo, lineOf, make, named, said, section, tableOf, toned } from "./dom.ts";
import { sealOf } from "./home.ts";
import { button, presses, told, type Host, type Page, type Told } from "./press.ts";
import { part, type Part } from "./renew.ts";
import { ask } from "./talk.ts";

const FILE_BYTES = 5 * 1024 * 1024;

/** What the payment does. One that's only a group's payment to somebody is told in two sentences. */
function paymentOf({ title, lines, plain, network, details }: PaymentWords): Node[] {
  const all = section(
    title,
    ...(plain === undefined ? [make("ul", "lines", ...lines.map(lineOf))] : [make("p", "", plain.rest)]),
    make("p", "small", network),
    folded(LABELS.details, () => fill(make("div", "details"), details, tableOf)),
  );
  all.classList.add("first", plain === undefined ? (lines[0]?.tone ?? "note") : "note");
  return [all];
}

/** The line and the mark of each thing that has happened. */
const STEPS: Record<Step["kind"], string> = { asked: "", corrected: "", signed: "", refused: "✗", sent: "→", block: "…", landed: "✓", ended: "–" };
function stepOf({ kind, letter, text, when, why }: Step): HTMLElement {
  const mark = make("span", "seal", STEPS[kind] === "" ? letter : STEPS[kind]);
  mark.ariaHidden = "true";
  const reason = why.length === 0 ? [] : [make("p", "soft", "“", ...said(why), "”")];
  return make("li", kind, mark, make("div", "", make("p", "", ...said(text)), ...reason), make("p", "when", when));
}

/** Whether the pasted address is the payee's. Null as long as nothing is pasted. */
type Compared = "same" | "different" | null;

/**
 * The payee's address, and a field to compare it with the one that they've written themselves, where the link leads.
 * `changed`: what somebody has typed there is another one now.
 */
function comparing(changed: () => void) {
  let words: PaymentWords | null = null;
  let compared: Compared = null;
  const address = part<{ before: string; addresses: readonly Address[]; hint: string }>("div", "", ({ before, addresses, hint }) => [
    make("h2", "", before),
    ...addresses.map(addressOf),
    make("p", "small", hint),
  ]);
  const pasted = make("textarea", "code");
  pasted.id = "pasted";
  pasted.rows = 2;
  pasted.spellcheck = false;
  pasted.autocomplete = "off";
  const label = make("label", "", LABELS.compare);
  label.htmlFor = pasted.id;
  const answer = make("p", "answer");
  answer.setAttribute("role", "status");
  const look = () => {
    const result = words === null ? null : compare(pasted.value, words);
    compared = result === null ? null : result.isSame ? "same" : "different";
    answer.className = compared === null ? "answer" : `answer ${compared}`;
    answer.textContent = result === null ? "" : `${result.isSame ? "✓" : "✗"} ${result.text}`;
  };
  pasted.addEventListener("input", () => {
    look();
    changed();
  });
  const post = part<string | null>("div", "", (link) => (link === null ? [] : linkOf(link)));
  const element = make("section", "card", address.element, label, post.element, pasted, answer);
  return {
    element,
    field: pasted,
    compared: () => compared,
    show(payment: Payment, link: string | null) {
      words = payment.words;
      post.show(link);
      const [payee] = words.payees;
      address.show({ before: payment.before, addresses: payee?.addresses ?? [], hint: payee?.hint ?? "" });
      element.setAttribute("aria-labelledby", named(address.element.firstElementChild as HTMLElement));
      look();
    },
  };
}

/** The one link. It opens outside Ringi, and only once somebody has read where it goes. */
function linkOf(link: string): HTMLElement[] {
  const sure = make(
    "div",
    "sure",
    make("p", "", LABELS.opens),
    make("p", "code", link),
    make(
      "p",
      "buttons",
      button(LABELS.open, "main", () => open(link, "_blank", "noopener,noreferrer")),
      button(LABELS.cancel, "", () => {
        sure.hidden = true;
        goTo(first);
      }),
    ),
  );
  sure.hidden = true;
  const first = button(LABELS.openPost, "", () => {
    sure.hidden = false;
    goTo(sure);
  }, "open-post");
  return link.startsWith("https://") ? [first, sure] : [];
}

/** What to press in Neuron, one step after the other. */
const stepsOf = (host: Host, act: ReturnType<typeof presses>, sign: () => Promise<void>, request: string, place: Told): Part<{ neuron: AtNeuron; ends: string } | null> =>
  part("div", "", (data) => {
    if (data === null) return [];
    const { neuron, ends } = data;
    const file = make("input", "unseen");
    file.type = "file";
    file.id = "neuron-file";
    file.accept = ".json,application/json";
    file.addEventListener("change", async () => {
      const [chosen] = file.files ?? [];
      // So that the same file can be opened again.
      file.value = "";
      if (chosen === undefined) return;
      if (chosen.size > FILE_BYTES) return place.say([LABELS.loadLarge]);
      if ((await act(place, () => ask("load", { request }, chosen))) !== null) await host.refresh();
    });
    const label = make("label", "button", LABELS.load);
    label.htmlFor = file.id;
    const steps = neuron.steps.map(({ text, shows, otherwise }) =>
      make(
        "li",
        "",
        make("p", "", text),
        ...(shows.length === 0
          ? []
          : [
              make("ul", "shows", ...shows.map(({ address, amount, what }) => make("li", "", make("span", "code", address), make("b", "", amount), make("span", "soft", what)))),
              make("p", "", otherwise),
              make("p", "soft", ends),
            ]),
      ),
    );
    return [
      make(
        "section",
        "card first note",
        make("ol", "steps", ...steps),
        make("ul", "lines", ...neuron.says.map(({ tone, text }) => toned(tone, ...said(text)))),
        make("p", "buttons", button(LABELS.again, "", sign, "again"), make("span", "soft", LABELS.againAbout)),
        ...(neuron.isLast ? [] : [make("p", "buttons", file, label, make("span", "soft", LABELS.loadAbout))]),
      ),
    ];
  });

/** Saying no, or taking back what one has asked for. Both can have a reason, and the typed one stays until it's sent. */
function reasoning(host: Host, act: ReturnType<typeof presses>, request: string) {
  const kinds = {
    refuse: { call: "refuse", first: LABELS.refuse, label: LABELS.why, send: LABELS.sayNo },
    takeBack: { call: "takeBack", first: LABELS.takeBack, label: LABELS.whyBack, send: LABELS.takeBack },
  } as const;
  const place = told();
  const all = Object.values(kinds).map(({ call, first: text, label, send }) => {
    const why = entry({ name: `why-${call}`, label, hint: "", isOptional: call === "takeBack", kind: "lines" }, "");
    const press = async () => {
      const answer = await act(place, () => ask(call, { request, why: why.input.value }));
      why.say(answer?.outcome === "mistakes" ? (answer.fields.why ?? "") : "");
      if (answer?.outcome === "mistakes") return why.input.focus();
      if (answer === null) return;
      form.hidden = true;
      await host.refresh();
    };
    const form = make(
      "div",
      "card",
      why.element,
      make("p", "buttons", button(send, "main", press), button(LABELS.cancel, "", () => {
        form.hidden = true;
        why.say("");
        goTo(first);
      })),
    );
    form.hidden = true;
    const first = button(text, "", () => {
      form.hidden = false;
      why.input.focus();
    });
    return { call, first, form };
  });
  return {
    buttons: all.map(({ first }) => first),
    element: make("div", "", ...all.map(({ form }) => form), place.element),
    show(can: Opened["can"]) {
      for (const { call, first, form } of all) {
        first.hidden = !can[call];
        if (!can[call]) form.hidden = true;
      }
      place.follow(JSON.stringify([can.refuse, can.takeBack]));
    },
    place,
  };
}

export function paymentPage(request: string, host: Host): Page<View> {
  /** The payment on the screen. Ringi can have another one meanwhile. */
  let seen: Payment | null = null;
  /** The last one that was there. Between two payments there can be none for a moment. */
  let last: string | null = null;
  let latest: Opened | null = null;

  const back = button(LABELS.back, "back", host.back);
  const title = part<Opened["title"]>("p", "title", said);
  const heading = part<Opened["heading"]>("h1", "", said);
  const says = part<Opened["says"]>("ul", "lines", (all) => all.map(({ tone, text }) => toned(tone, ...said(text))));
  const instead = part<Opened["instead"]>("div", "", (other) =>
    other === null ? [] : [make("p", "buttons", button(other.button, "main", () => host.go({ page: "payment", request: other.request }), "instead"))],
  );
  const making = make("p", "soft", LABELS.making);

  const act = presses(host);
  const place = told();
  const another = told();
  const show = (opened: Opened, isPressed: boolean) => {
    const { payment } = opened;
    latest = opened;
    // Another payment than the one on the screen takes its place only after a press.
    const isSame = payment === null || last === null || isPressed || payment.shown === last;
    if (isSame) {
      seen = payment;
      last = payment?.shown ?? last;
    }
    changed.hidden = isSame;
    title.show(opened.title);
    heading.show(opened.heading);
    says.show(opened.says);
    instead.show(opened.instead);
    making.hidden = !opened.isMaking;
    words.show(seen?.words ?? null);
    address.element.hidden = seen === null;
    if (seen !== null) address.show(seen, opened.asked.link);
    paid.show(opened.paid);
    asked.show(seen === null ? opened.asked : { ...opened.asked, link: null });
    signers.show(opened.seals);
    story.show(opened.story);
    reminder.show(opened.reminder);
    change.show(opened.can.change);
    reasons.show(opened.can);
    const isAtNeuron = opened.neuron !== null && isSame;
    steps.show(isAtNeuron && opened.neuron !== null ? { neuron: opened.neuron, ends: address.compared() === "same" ? LABELS.compared : LABELS.notCompared } : null);
    first.hidden = !opened.can.sign || !isSame || isAtNeuron;
    if (first.hidden || seen?.isNew !== true) sure.hidden = true;
    loaded.follow(`${isAtNeuron}`);
    another.follow(unlike());
    place.follow(JSON.stringify([first.hidden, seen?.shown]));
    never.hidden = !opened.can.sign;
    const { sign: _, change: what, ...others } = opened.can;
    // What came of a press stays there, also when nothing can be pressed any more.
    actions.hidden = first.hidden && what === null && !Object.values(others).some(Boolean) && place.isEmpty() && reasons.place.isEmpty();
  };

  const changed = make(
    "div",
    "card first careful",
    make("p", "", LABELS.changed),
    make("p", "buttons", button(LABELS.showNow, "main", () => {
      if (latest !== null) show(latest, true);
      goTo(heading.element);
    })),
  );
  changed.hidden = true;
  const words = part<PaymentWords | null>("div", "", (all) => (all === null ? [] : paymentOf(all)));
  const address = comparing(() => {
    sure.hidden = true;
    another.follow(unlike());
  });
  /** What somebody has pasted, as long as it isn't the payment's address. */
  const unlike = () => (address.compared() === "different" ? address.field.value : "");

  /** Hands back what's on the screen, so that nothing else can come out of it. */
  const sign = async () => {
    sure.hidden = true;
    if (seen === null) return;
    const { shown } = seen;
    const answer = await act(place, () => ask("sign", { request, shown }));
    if (answer === null) return;
    if (answer.outcome === "changed") place.say([LABELS.wasChanged]);
    await host.refresh();
    if (answer.outcome === "done") goTo(heading.element);
  };
  const toCompare = () => {
    sure.hidden = true;
    address.field.focus();
  };
  const first = button(LABELS.sign, "main", () => {
    const compared = address.compared();
    if (compared === "different") {
      another.say([LABELS.different], unlike());
      return toCompare();
    }
    if (compared === null && seen?.isNew === true) {
      sure.hidden = false;
      return goTo(sure);
    }
    return sign();
  });
  const sure = make("div", "sure card first careful", make("p", "", LABELS.isNew), make("p", "buttons", button(LABELS.compareNow, "main", toCompare), button(LABELS.signAnyway, "", sign)));
  sure.hidden = true;
  const never = make("p", "soft", LABELS.never);
  const reasons = reasoning(host, act, request);
  const loaded = told();
  const steps = stepsOf(host, act, sign, request, loaded);

  const asked = part<Opened["asked"]>("div", "", ({ title: what, by, rows, address: wanted, link }) => [
    section(
      said(what),
      make("dl", "", ...rows.flatMap(({ name, text }) => [make("dt", "", name), make("dd", "", ...said(text))])),
      ...(wanted === null ? [] : [addressOf(wanted)]),
      ...(link === null ? [] : linkOf(link)),
      make("p", "small", ...said(by)),
    ),
  ]);
  const paid = part<Opened["paid"]>("div", "", (its) => (its === null ? [] : [section(its.title, addressOf(its.address))]));
  const signers = part<Opened["seals"]>("div", "", (all) => (all.length === 0 ? [] : [section(LABELS.signers, make("ul", "seals", ...all.map(sealOf)))]));
  const story = part<Opened["story"]>("div", "", (all) => [section(LABELS.story, make("ol", "story", ...all.map(stepOf)))]);
  const change = part<Opened["can"]["change"]>("span", "", (what) =>
    what === null ? [] : [button(what.button, "", () => host.go({ page: "ask", change: { request, ...what, form: { ...what.form } } }), "change")],
  );
  const reminder = part<string | null>("div", "", (text) => {
    if (text === null) return [];
    const copied = told();
    const copy = button(LABELS.reminder, "", async () => {
      copied.say([]);
      try {
        await navigator.clipboard.writeText(text);
        copied.say([LABELS.copied]);
      } catch {
        copied.say([LABELS.notCopied]);
      }
    }, "copy");
    return [make("div", "card", make("p", "", text), make("p", "buttons", copy), make("p", "soft", LABELS.reminderAbout), copied.element)];
  });

  const actions = make("div", "actions", make("p", "buttons", first, ...reasons.buttons, change.element), sure, reasons.element, another.element, place.element, never);
  const all = make(
    "div",
    "",
    ...[says.element, instead.element, changed, steps.element, loaded.element, making, words.element, address.element, paid.element],
    make("div", "pair", asked.element, signers.element, actions, story.element),
    reminder.element,
  );
  return {
    element: make("div", "payment", back, title.element, heading.element, all),
    heading: heading.element,
    enter() {
      // Whoever comes here again sees nothing of what was here before, and then the payment as it is now.
      last = null;
      all.hidden = true;
      heading.show([LABELS.busy]);
      for (const each of [place, another, loaded, reasons.place]) each.say([]);
    },
    show(view) {
      const { opened } = view;
      all.hidden = opened === null;
      if (opened === null) heading.show([LABELS.gone]);
      else show(opened, false);
    },
  };
}
