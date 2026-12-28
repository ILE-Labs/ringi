// Everything that Ringi says about a group, as text: each scene, then what it says to whoever asks for a payment, and
// whatever can go wrong. A person has read and approved all of it: `words.txt`. What somebody else wrote stands in ‹ ›.

import type { Alarm, Block, Look, No, Opened, Say, Seal, View, Words } from "../../src/program/calls.ts";
import * as words from "../../src/words/group/index.ts";
import { fileWords } from "../../src/words/group/neuron.ts";
import { waitText, waitWords, hindranceText } from "../../src/words/group/waits.ts";
import { wordsFor, type PaymentWords } from "../../src/words/index.ts";
import { LABELS, oldSince } from "../../src/words/labels.ts";
import type { CanAsk } from "../../src/group/answer.ts";
import { REASONS as NEURON } from "../../src/neuron/reasons.ts";
import { CKB, PAYEE, addressOf } from "../chain.ts";
import { cellAt, idOf } from "../group/items.ts";
import { paymentOf } from "../neuron/payments.ts";
import { encoded } from "../vectors.ts";
import { FACTS, KAI, LIN, NOW, RUI, SAM, SETTINGS, answerFor, at, hashOf, paid, request, turn } from "./answers.ts";
import { SCENES, WAITS, lantern, type SceneOf } from "./scenes.ts";

const flat = (all: Words): string => all.map((part) => (typeof part === "string" ? part : `‹${part.theirs}›`)).join("");
const TONES = { stop: "STOP ", careful: "CAREFUL ", note: "" } as const;
const saidIn = ({ tone, text }: Say): string => `${TONES[tone]}${flat(text)}`;
const MARKS: Record<Seal["kind"], string> = { signed: "(X)", asked: "( )", refused: "(-)", free: "   " };
const sealOf = ({ kind, letter, text }: Seal): string => (letter === "" ? flat(text) : `${MARKS[kind]} ${letter} ${flat(text)}`);

const alarmText = ({ title, text, paid: all, ways }: Alarm): string[] => [
  `! ${title}`,
  ...text.map((each) => `  ${flat(each)}`),
  ...all.map(({ amount, address }) => `  ${amount} to ${address.text}`),
  ...ways.flatMap((way) => [`  * ${way.title}`, `    ${flat(way.text)}`, ...(way.isByHand ? ["    [That was by hand]"] : [])]),
];

const blockText = ({ title, cards, note }: Block): string[] => [
  `# ${title}`,
  ...(note === "" ? [] : [`  ${note}`]),
  ...cards.flatMap((card) => [
    `  ${card.isLanded ? "✓ " : ""}${flat(card.title)}  ${card.amount}  ${flat(card.to)}  ${card.tags.map((tag) => `<${tag}>`).join(" ")}  [${card.button}]`.replace(/ +(?= {2})/g, ""),
    ...card.seals.map((seal) => `    ${sealOf(seal)}`),
    ...card.notes.map((each) => `    ${flat(each)}`),
  ]),
];

export const homeText = ({ group, rule, me, fresh, says, alarms, blocks, balance, canAsk }: View): string[] => [
  `${flat(group)} | ${flat(rule)} | ${flat(me)} | ${fresh.text}${canAsk ? " | [Ask for a payment]" : ""}`,
  ...says.map(saidIn),
  ...alarms.flatMap(alarmText),
  ...blocks.flatMap(blockText),
  balance,
];

export const openedText = ({ heading, says, instead, paid, asked, payment, neuron, seals, story, reminder, unproven, can }: Opened): string[] => [
  `== ${flat(heading)}`,
  ...says.map(saidIn),
  ...(instead === null ? [] : [`[${instead.button}]`]),
  ...(paid === null ? [] : [`${paid.title}: ${paid.address.text}`]),
  ...(payment === null ? [] : [`${payment.before}${payment.isNew ? " (new)" : ""}`]),
  ...(neuron === null ? [] : [...neuron.steps.flatMap(({ text, shows, otherwise }, i) => [
    `${i + 1}. ${text}`,
    ...shows.map(({ address, amount, what }) => `     ${address}  ${amount}  (${what})`),
    ...(otherwise === "" ? [] : [`   ${otherwise}`]),
  ]), ...neuron.says.map(saidIn)]),
  `-- ${flat(asked.title)}`,
  flat(asked.by),
  ...asked.rows.map(({ name, text }) => `${name}: ${flat(text)}`),
  ...(asked.address === null ? [] : [`to ${asked.address.text}`]),
  ...(asked.link === null ? [] : [`link ${asked.link}`]),
  ...seals.map(sealOf),
  ...story.map(({ text, when, why }) => `> ${flat(text)}${when === "" ? "" : `, ${when}`}${why.length === 0 ? "" : `: “${flat(why)}”`}`),
  ...(reminder === null ? [] : [`To copy: ${reminder}`]),
  ...(unproven === null ? [] : [`Before the first signature: ${flat(unproven)}`]),
  [can.sign ? "[Sign in Neuron]" : "", can.refuse ? "[Don't sign, say why]" : "", can.takeBack ? "[Take it back]" : "", can.change === null ? "" : `[${can.change.button}]`].filter((each) => each !== "").join(" "),
];

const PAID = { payment: hashOf(4), block: { number: 1n, hash: hashOf(5), time: at(3, "09:12") }, depth: 100n, byBoth: true, amount: 45_000n * CKB };
const shown = wordsFor(encoded(paymentOf(SETTINGS).sheet), NOW / 1000) as PaymentWords;
const offered = (changes: Partial<words.Offered> = {}): words.Offered => ({
  ...words.NOT_OFFERED,
  payment: { shown: "ab", words: shown, before: words.beforeWords([], words.whenOf(NOW, "UTC")).text, isNew: true },
  ...changes,
});

export function viewFor({ answer, facts, open, now = NOW }: SceneOf, its = offered()): View {
  const scene = words.sceneOf(answer, facts, () => [], now, "UTC");
  const request = answer.requests.find(({ id }) => id === open);
  const isOffered = request?.offer?.do === "sign" || request?.offer?.do === "build";
  const isLast = request?.missing === 1;
  return words.viewOf(scene, request === undefined ? null : words.openedOf(request, isOffered ? { ...its, isLast } : words.NOT_OFFERED, scene));
}

const scene = words.sceneOf(answerFor(RUI, [lantern]), FACTS, () => [], NOW, "UTC");
const can = (changes: Partial<CanAsk> = {}): CanAsk => ({
  outcome: "can ask",
  first: cellAt(1),
  earlier: [],
  same: [],
  oneMore: 100_00000001n,
  paidBefore: [],
  askedBefore: [],
  now: null,
  ...changes,
});
const wish: words.Typed = { purpose: "Hall for the meeting", payee: addressOf(PAYEE), amount: 100n * CKB };
const tried = (turns = turn([[KAI, NOW], [LIN, NOW]], [SAM]), viewer: number = RUI) => answerFor(viewer, [request(0x99, { turn: turns })]);
const lookText = ({ title, address, rows, says, told }: Look): string[] => [
  title,
  `to ${address.text}`,
  ...rows.map(({ name, text }) => `${name}: ${flat(text)}`),
  ...says.map(saidIn),
  flat(told),
];
const look = (typed: Partial<words.Typed>, answers: Partial<CanAsk>, who = tried(), where = scene): string[] =>
  lookText(words.lookWords({ ...wish, ...typed }, idOf(0x99), can(answers), who, where));

const EMPTY = { purpose: "", recipient: "", link: "", payee: "", amount: "", due: "", note: "" };
const mistakes = (form: Partial<typeof EMPTY>): string[] => {
  const read = words.readForm({ ...EMPTY, purpose: "x", payee: "x", amount: "1", ...form }, words.whenOf(NOW, "UTC"));
  return "fields" in read ? Object.entries(read.fields).map(([field, text]) => `${field}: ${text}`) : ["fine"];
};
const ruled = (reason: string, more = {}): string => {
  const mistake = words.mistakeOf({ reason, sentence: `The rules' own sentence for ${reason}.`, ...more });
  return mistake === null ? `${reason}: not about a field` : Object.entries(mistake.fields).map(([field, text]) => `${field}: ${text}`).join();
};
const cannot = (reason: string) => ({ outcome: "can't", reason, sentence: `The program's own sentence for ${reason}.` }) as const;
const noText = ({ text }: No): string => flat(text);

export function allText(): string {
  const parts: [string, string[]][] = [];
  for (const [name, each] of Object.entries(SCENES)) {
    const view = viewFor(each);
    parts.push([name, view.opened === null ? homeText(view) : openedText(view.opened)]);
  }
  const more = (name: string, changes: Partial<words.Offered>, from = "Lin, nobody has signed") =>
    parts.push([name, openedText(viewFor(SCENES[from] as SceneOf, offered(changes)).opened as Opened)]);
  more("Lin, the payment isn't the one that was asked for", { isAsked: false });
  more("Lin, the payment can't be put together", { payment: null, cannot: cannot("earlier.missing") });
  const all = { ...shown, plain: { ...shown.plain, outputs: shown.plain?.outputs.slice(0, 1) } } as PaymentWords;
  more("Lin, in Neuron, when nothing goes back", { payment: { shown: "ab", words: all, before: "First payment to this address", isNew: true } }, "Lin, now in Neuron");
  more("Lin, in Neuron, while the payment is put together again", { payment: null, isMaking: true }, "Lin, now in Neuron");
  more("Lin, in Neuron, when it can't be put together any more", { payment: null, cannot: cannot("earlier.missing") }, "Lin, now in Neuron");
  more("Lin, Neuron doesn't know this kind of group", { neuronCannot: { outcome: "can't", reason: "group.2024", sentence: NEURON["group.2024"] } });

  const full = homeText(viewFor(SCENES["Sam, more than one page can show"] as SceneOf));
  parts.splice(parts.findIndex(([name]) => name === "Sam, more than one page can show"), 1, ["Sam, more than one page can show", [...full.slice(0, 7), `(${full.length} lines)`]]);

  const zone = words.whenOf(NOW, "UTC");
  parts.push(["What the group has paid this address before", [[], [PAID], [PAID, PAID, PAID], [{ ...PAID, byBoth: false }]].map((all) => words.beforeWords(all, zone).text)]);
  parts.push(["Nothing can be signed right now: in the list, on its page, and before asking", WAITS.flatMap(([reason, amounts, block = null]) => {
    const why = { reason, sentence: `The rules' own sentence for ${reason}.`, block, ...(amounts === undefined ? {} : { amounts: amounts as never }) };
    return [waitText(why), `  ${flat(waitWords(why, lantern, scene))}`, `  ${hindranceText(why)}`];
  })]);
  parts.push(["Files that Neuron saved", Object.entries(NEURON).filter(([reason]) => reason.startsWith("file.")).map(([reason, sentence]) => flat(fileWords("a.json", reason, sentence))).concat(flat(fileWords("a.json", "file.unheard-of")))]);
  parts.push(["Rules of other groups", ([[1, 0, 1], [3, 0, 3], [3, 1, 2], [4, 2, 3]] as const).map(([all, first, threshold]) => {
    const { group, ...rest } = answerFor(LIN, []);
    const config = { public_key_hashes: SETTINGS.config.public_key_hashes.concat("0x00").slice(0, all), require_first_n: first, threshold };
    return flat(words.viewOf(words.sceneOf({ ...rest, group: { ...group, config } }, FACTS, () => [], NOW, "UTC"), null).rule);
  })]);

  parts.push(["Asking: an empty form", mistakes({ purpose: " ", payee: "", amount: "" })]);
  parts.push(["Asking: mistakes that the form shows", mistakes({ purpose: "x".repeat(81), recipient: "a\nb", link: "www.example", amount: "1,5", due: "2026-02-30" }).concat(mistakes({ due: "2026-12-11" }))]);
  parts.push(["Asking: mistakes that the rules find", [
    ...["not-address", "old-address", "mainnet", "network", "own", "waiting-time", "hash-type", "args-length"].map((each) => ruled(`payee.${each}`)),
    ...["zero", "negative", "too-large"].map((each) => ruled(`amount.${each}`)),
    ruled("amount.too-small", { amounts: { least: 61n * CKB } }),
    ruled("text.long", { field: "note" }),
    ruled("ask.no-money"),
  ]]);
  parts.push(["Asking: the look, first payment to an address", look({ recipient: "the Lantern team", link: "https://talk.example/t/1", due: "2027-01-14", note: "Thanks!" }, {})]);
  parts.push(["Asking: the look, with everything that there is to know", look({}, {
    paidBefore: [PAID, PAID, PAID],
    askedBefore: [{ request: lantern.id, samePayee: true, sameLink: false }, { request: lantern.id, samePayee: false, sameLink: true }],
    now: { reason: "money.not-enough", sentence: "", amounts: { least: 61n * CKB, has: 45_000n * CKB, most: 44_938n * CKB, exactly: null } } as never,
  }, tried(), words.sceneOf(answerFor(RUI, [lantern]), {
    ...FACTS,
    troubles: [
      { about: "clock", reason: "clock.off", sentence: "This computer's clock is 3 hours behind. Set it right first: the others see the wrong time otherwise." },
      { about: "files", reason: "files.damaged", sentence: "This belongs on the first page only." },
    ],
  }, () => [], NOW, "UTC"))]);
  const lin = words.sceneOf(answerFor(LIN, [lantern]), FACTS, () => [], NOW, "UTC");
  parts.push(["Asking: who's told, when Lin asks", [
    turn([[KAI, NOW]], [LIN, SAM]),
    turn([[LIN, NOW]], [KAI]),
    turn([[KAI, NOW], [LIN, NOW]], []),
    turn([[KAI, NOW]], [LIN]),
    turn([]),
  ].map((turns) => look({}, {}, tried(turns, LIN), lin).at(-1) ?? "").concat([1, 3].map((threshold) => {
    const { group, ...rest } = tried();
    return look({}, {}, { ...rest, group: { ...group, config: { ...group.config, threshold } } }, lin).at(-1) ?? "";
  }))]);
  const same = words.sameWords(can({ same: [{ request: lantern.id }, { payment: paid(4, "", 0, 3n).payment }, { request: idOf(1) }] }), scene);
  parts.push(["Asking: the same, or one more?", [flat(same.text), ...same.others.map(({ text }) => `* ${flat(text)}`), same.oneMore]]);

  parts.push(["It doesn't work", [
    words.starting([]),
    words.starting([{ about: "nodes", reason: "nodes.silent", sentence: "Neither of the two public nodes answers. Look whether this computer is online." }]),
    words.noAnswer({ reason: "group.absent", sentence: "" }),
    words.noAnswer({ reason: "group.failed", sentence: "This program failed to work this out." }),
    ...["ask.no-money", "ask.no-seat", "ask.nodes", "ask.not-own", "ask.elsewhere", "ask.paid", "me.full", "wait.nodes-apart", "unheard-of"].map((reason) => words.cantAsk({ reason, sentence: "The rules' own sentence." })),
    words.DRAFT_GONE,
    words.notKept(cannot("disk")),
    words.byHandNotKept(cannot("disk")),
    words.notMade(cannot("node")),
    words.notPlaced(cannot("folder.unusable")),
    words.notLoaded(cannot("file.unsigned")),
    words.notLoaded(cannot("request.ended")),
    words.ABSENT,
    words.NOT_NOW,
    words.FAILED,
    words.LATE,
    words.CANT_SHOW,
    words.notMade(words.SLOW),
  ].map(noText)]);
  const why = (text: string, isNeeded: boolean): string => {
    const read = words.readWhy(text, isNeeded);
    return "why" in read ? `fine: ${read.why}` : (read.fields.why ?? "");
  };
  parts.push(["Reasons", [why("", true), why("", false), why("x".repeat(201), true), why("a\u202eb", true)]]);
  parts.push(["On the page, always the same", [...Object.values(LABELS), oldSince("14:05"), oldSince("")]]);
  return parts.map(([name, lines]) => `=== ${name}\n${lines.join("\n")}\n`).join("\n");
}
