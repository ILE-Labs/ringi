// The form of everything that goes between the page and the program. Each side checks what it gets: the program answers
// no question of another form, and the page shows no answer in which something is missing or wrong. So a page and a
// program that don't belong together never show anything that isn't so.

import type { Address, Line, PaymentWords, PlainWords } from "../words/index.ts";
import type * as calls from "./calls.ts";
import type * as setup from "./setup-calls.ts";
import type { AllCalls } from "./setup-calls.ts";

export type Shape<T> = (value: unknown) => value is T;
type Shapes<T> = { readonly [Name in keyof Required<T>]: Shape<T[Name]> };

/**
 * What a page of Ringi's and Ringi prove to each other with, so that neither has to say a secret (`../page/door.ts`): the
 * HMAC with SHA-256 of this, and of the answer's own bytes after it. The number is new for each question. Different words
 * go into the two proofs. So whoever hears the one can't send it back as the other.
 */
export const entering = (number: string): string => `Ringi: let this page in\n${number}`;
export const answering = (number: string, path: string, status: number): string => `Ringi: this is the answer\n${number}\n${path}\n${status}\n`;

const text: Shape<string> = (value): value is string => typeof value === "string";
const flag: Shape<boolean> = (value): value is boolean => typeof value === "boolean";
const count: Shape<number> = (value): value is number => Number.isSafeInteger(value);
const place: Shape<number> = (value): value is number => count(value) && value >= 0;

const maybe = <T>(shape: Shape<T>): Shape<T | null> => (value): value is T | null => value === null || shape(value);
const optional = <T>(shape: Shape<T>): Shape<T | undefined> => (value): value is T | undefined => value === undefined || shape(value);
const list = <T>(shape: Shape<T>): Shape<readonly T[]> => (value): value is readonly T[] => Array.isArray(value) && value.every(shape);
const one = <T extends string>(...all: readonly T[]): Shape<T> => (value): value is T => all.some((each) => each === value);
const either = <All extends readonly unknown[]>(...shapes: { readonly [I in keyof All]: Shape<All[I]> }): Shape<All[number]> =>
  (value): value is All[number] => shapes.some((shape) => shape(value));

/** These fields, each in its own form, and no other one. */
const fields = <T extends object>(shapes: Shapes<T>): Shape<T> => {
  const all = new Map(Object.entries<Shape<unknown>>(shapes));
  return (value): value is T => {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
    const given = new Map(Object.entries(value));
    return [...given.keys()].every((name) => all.has(name)) && [...all].every(([name, shape]) => shape(given.get(name)));
  };
};

const words: Shape<calls.Words> = list(either(text, fields<calls.Theirs>({ theirs: text })));
const say = fields<calls.Say>({ tone: one("stop", "careful", "note"), text: words });
const says = list(say);
const no = fields<calls.No>({ outcome: one("no"), text: words });
const done = fields<calls.Done>({ outcome: one("done") });

// The words for a payment (`src/words`).

const address = fields<Address>({ label: text, text, common: count });
const addresses = list(address);
const rows = list((value): value is readonly [string, string] => list(text)(value) && value.length === 2);
const table = fields<PaymentWords["money"]>({ title: text, rows, remark: optional(text) });
const line = fields<Line>({ tone: one("stop", "careful", "note"), text, id: text as Shape<Line["id"]>, more: optional(list(text)) });
const plain = fields<PlainWords>({
  payment: text as Shape<PlainWords["payment"]>,
  rest: text,
  outputs: list(fields<PlainWords["outputs"][number]>({ address: text, amount: text, isBack: flag })),
});
const member = fields<PaymentWords["signers"][number]["members"][number]>({ name: text, signed: flag, state: text, addresses });
const paymentWords = fields<PaymentWords>({
  outcome: one("shown"),
  title: text,
  lines: list(line),
  plain: optional(plain),
  network: text,
  payees: list(fields<PaymentWords["payees"][number]>({ name: text, title: text, addresses, hint: text })),
  own: list(fields<PaymentWords["own"][number]>({ name: text, addresses })),
  money: table,
  signers: list(fields<PaymentWords["signers"][number]>({ title: text, state: text, members: list(member) })),
  details: list(table),
});

// What there is to see.

const seals = list(fields<calls.Seal>({ kind: one("signed", "asked", "refused", "free"), letter: text, text: words }));
const card = fields<calls.Card>({ request: text, title: words, amount: text, to: words, tags: list(text), seals, notes: list(words), isLanded: flag, button: text });
const block = fields<calls.Block>({ kind: one("yours", "unknown", "others", "landed", "ended"), title: text, cards: list(card), note: text });
const alarm = fields<calls.Alarm>({
  payment: text,
  title: text,
  text: list(words),
  paid: list(fields<calls.Alarm["paid"][number]>({ amount: text, address })),
  ways: list(fields<calls.Alarm["ways"][number]>({ title: text, text: words, isByHand: flag })),
});

const named = list(fields<calls.Asked["rows"][number]>({ name: text, text: words }));
const form = fields<calls.Form>({ purpose: text, recipient: text, link: text, payee: text, amount: text, due: text, note: text });
const step = fields<calls.Step>({
  kind: one("asked", "signed", "refused", "corrected", "sent", "block", "landed", "ended"),
  letter: text,
  text: words,
  when: text,
  why: words,
});
const opened = fields<calls.Opened>({
  request: text,
  title: words,
  heading: words,
  says,
  instead: maybe(fields<NonNullable<calls.Opened["instead"]>>({ request: text, button: text })),
  paid: maybe(fields<NonNullable<calls.Opened["paid"]>>({ title: text, address })),
  asked: fields<calls.Asked>({ title: words, by: words, rows: named, address: maybe(address), link: maybe(text) }),
  payment: maybe(fields<calls.Payment>({ shown: text, words: paymentWords, before: text, isNew: flag })),
  isMaking: flag,
  neuron: maybe(
    fields<calls.AtNeuron>({
      file: text,
      folder: text,
      isLast: flag,
      steps: list(
        fields<calls.NeuronStep>({
          text,
          shows: list(fields<calls.NeuronStep["shows"][number]>({ address: text, amount: text, what: text })),
          otherwise: text,
        }),
      ),
      says,
    }),
  ),
  seals,
  story: list(step),
  reminder: maybe(text),
  unproven: maybe(words),
  can: fields<calls.Can>({
    sign: flag,
    refuse: flag,
    takeBack: flag,
    change: maybe(fields<calls.Change>({ button: text, form, corrects: maybe(text) })),
  }),
});
const view = fields<calls.View>({
  outcome: one("view"),
  group: words,
  rule: words,
  me: words,
  fresh: fields<calls.Fresh>({ at: text, isNow: flag, text }),
  says,
  alarms: list(alarm),
  blocks: list(block),
  balance: text,
  canAsk: flag,
  opened: maybe(opened),
});

const look = fields<calls.Look>({ outcome: one("look"), draft: text, title: text, address, rows: named, says, told: words });
const same = fields<calls.Same>({
  outcome: one("same"),
  text: words,
  others: list(fields<calls.Same["others"][number]>({ request: maybe(text), text: words })),
  oneMore: text,
});
const mistakes = fields<calls.Mistakes<keyof calls.Form>>({
  outcome: one("mistakes"),
  fields: fields<calls.Mistakes<keyof calls.Form>["fields"]>({
    purpose: optional(text),
    recipient: optional(text),
    link: optional(text),
    payee: optional(text),
    amount: optional(text),
    due: optional(text),
    note: optional(text),
  }),
});
const looked = either(look, same, mistakes, no);
const mistakeIn = <Field extends string>(field: Field): Shape<calls.Mistakes<Field>> =>
  fields<calls.Mistakes<Field>>({
    outcome: one("mistakes"),
    fields: fields({ [field]: optional(text) } as Shapes<calls.Mistakes<Field>["fields"]>),
  });
const why = mistakeIn("why");

const reason = fields<calls.Reason>({ request: text, why: text });

// The groups on this computer, and who's in them.

const nothing = fields<setup.Nothing>({});
const ofGroup = fields<setup.OfGroup>({ group: text });
const groupForm = fields<setup.GroupForm>({
  name: text,
  people: list(fields<setup.PersonForm>({ name: text, address: maybe(text), chat: text })),
  threshold: text,
  first: place,
  lock: one("multisig-v2", "multisig-genesis"),
  me: maybe(place),
  chat: text,
  relays: text,
});
const changeForm = fields<setup.ChangeForm>({
  name: text,
  people: list(fields<setup.ChangeForm["people"][number]>({ name: text, chat: text })),
  chat: maybe(text),
});
const groups = fields<setup.Groups>({
  outcome: one("groups"),
  groups: list(fields<setup.GroupCard>({ group: text, name: words, me: words, isIn: flag, says })),
  form: groupForm,
});
const settings = fields<setup.Settings>({
  outcome: one("settings"),
  groups: list(fields<setup.FoundGroup>({ name: words, rule: words, address: maybe(address), form: maybe(groupForm), addresses, why: words })),
});
const planned = fields<setup.Plan["people"][number]>({ name: words, what: text, address: maybe(address) });
const plan = fields<setup.Plan>({ outcome: one("plan"), draft: text, name: words, rule: words, address, people: list(planned), says });
const groupMistakes = fields<setup.GroupMistakes>({
  outcome: one("mistakes"),
  fields: fields<setup.GroupMistakes["fields"]>({
    name: optional(text),
    people: optional(text),
    threshold: optional(text),
    me: optional(text),
    chat: optional(text),
    relays: optional(text),
  }),
  people: list(fields<setup.GroupMistakes["people"][number]>({ name: optional(text), address: optional(text), chat: optional(text) })),
});
const changeMistakes = fields<setup.ChangeMistakes>({
  outcome: one("mistakes"),
  fields: fields<setup.ChangeMistakes["fields"]>({ name: optional(text), people: optional(text), chat: optional(text) }),
  people: list(fields<setup.ChangeMistakes["people"][number]>({ name: optional(text), chat: optional(text) })),
});
const people = fields<setup.People>({
  outcome: one("people"),
  name: words,
  rule: words,
  me: words,
  address,
  code: text,
  says,
  proofs: list(fields<setup.Proof>({ what: one("own", "group", "code"), title: text, steps: list(words), text, isDone: flag })),
  people: list(
    fields<setup.Person>({
      seat: place,
      name: words,
      letter: text,
      what: text,
      address: maybe(address),
      state: words,
      computers: list(fields<setup.Computer>({ key: text, text, takeOut: maybe(fields<setup.TakeOut>({ button: words, says, yes: words })) })),
      invite: maybe(words),
    }),
  ),
  chat: maybe(text),
  relays: list(text),
  change: maybe(changeForm),
});
const waiting = fields<setup.Waiting>({ outcome: one("waiting"), says, needsLine: flag });
const here = fields<setup.Here>({ outcome: one("here"), group: text });

/** What the page may ask. */
export const QUESTIONS: { readonly [Name in keyof AllCalls]: Shape<Parameters<AllCalls[Name]>[0]> } = {
  view: fields({ open: maybe(text) }),
  look: fields<calls.Wish>({ form, corrects: maybe(text), isOneMore: flag }),
  ask: fields({ draft: text }),
  refuse: reason,
  takeBack: reason,
  byHand: fields({ payment: text }),
  sign: fields({ request: text, shown: text }),
  load: fields({ request: text }),
  groups: nothing,
  settings: nothing,
  plan: groupForm,
  setUp: fields({ draft: text }),
  forNeuron: ofGroup,
  people: ofGroup,
  compare: fields({ group: text, what: one("own", "group", "code"), address: text }),
  invite: fields({ group: text, seat: place }),
  takeOut: fields({ group: text, key: text }),
  change: fields({ group: text, form: changeForm }),
  join: fields({ line: text }),
};
/** These questions stand in the address, and what's sent is a file. */
export const WITH_FILE: ReadonlySet<keyof AllCalls> = new Set(["load", "settings"]);

const OF_ONE: { readonly [Name in keyof calls.Calls]: true } = { view: true, look: true, ask: true, refuse: true, takeBack: true, byHand: true, sign: true, load: true };
/** These are about one group, and which one stands in the address: `group=<id>`. */
export const isOfOne = (name: keyof AllCalls): name is keyof calls.Calls => Object.hasOwn(OF_ONE, name);

/** What the program answers. */
export const ANSWERS: { readonly [Name in keyof AllCalls]: Shape<Awaited<ReturnType<AllCalls[Name]>>> } = {
  view: either(view, no),
  look: looked,
  ask: either(
    fields<calls.Sent>({ outcome: one("asked"), request: text }),
    fields<calls.Changed<calls.Looked>>({ outcome: one("changed"), now: looked }),
    no,
  ),
  refuse: either(done, why, no),
  takeBack: either(done, why, no),
  byHand: either(done, no),
  sign: either(done, fields<calls.Changed<null>>({ outcome: one("changed"), now: (value): value is null => value === null }), no),
  load: either(done, no),
  groups: either(groups, no),
  settings: either(settings, no),
  plan: either(plan, groupMistakes, no),
  setUp: either(here, no),
  forNeuron: either(fields<setup.ForNeuron>({ outcome: one("file"), name: text, text, steps: list(words) }), no),
  people: either(people, waiting, no),
  compare: either(fields<setup.Compared>({ outcome: one("compared"), isSame: flag, text: words }), mistakeIn("address"), no),
  invite: either(fields<setup.Invitation>({ outcome: one("line"), line: text, says }), no),
  takeOut: either(done, no),
  change: either(done, changeMistakes, no),
  join: either(here, mistakeIn("line"), no),
};
