// What the page has to show of a view: every text, in this order and with nothing else.

import type { Alarm, Block, Opened, Say, Seal, Step, View, Words } from "../../src/program/calls.ts";
import type { Address, PaymentWords } from "../../src/words/index.ts";
import { LABELS } from "../../src/words/labels.ts";
import { SETUP_LABELS } from "../../src/words/setup/labels.ts";
import { plain } from "../../src/words/group/text.ts";

const TAGS = { stop: "Stop ", careful: "Careful ", note: "" } as const;
export const sayText = ({ tone, text }: Say): string => `${TAGS[tone]}${plain(text)}`;
export const addressText = ({ label, text }: Address): string => `${label}${text}`;
const sealText = ({ kind, letter, text }: Seal): string => `${letter === "" ? "" : kind === "refused" ? "✗" : letter}${plain(text)}`;
const rowText = ({ name, text }: { readonly name: string; readonly text: Words }): string => `${name}${plain(text)}`;

const alarmText = ({ title, text, paid, ways }: Alarm): string[] => [
  title,
  ...text.map(plain),
  ...paid.map(({ amount, address }) => `${amount}${addressText(address)}`),
  ...ways.map((way) => `${way.title}${plain(way.text)}${way.isByHand ? LABELS.byHand : ""}`),
];
const blockText = ({ title, cards, note }: Block): string[] => [
  title,
  ...cards.flatMap((card) => [plain(card.title), card.amount, plain(card.to), ...card.tags, ...card.seals.map(sealText), ...card.notes.map(plain), card.button]),
  note,
];

export const homeOnPage = ({ alarms, says, canAsk, blocks, balance }: View): string =>
  [SETUP_LABELS.groups, SETUP_LABELS.people, LABELS.payments, ...alarms.flatMap(alarmText), ...says.map(sayText), canAsk ? LABELS.ask : "", ...blocks.flatMap(blockText), balance].join("");

/** The top of every page: whose group it is, who sits here, and how old all of it is. */
export const topOnPage = ({ fresh, group, rule, me }: View): { readonly header: string; readonly band: string } => ({
  header: `Ringi${plain(group)} ${plain(rule)}${plain(me)}${fresh.isNow ? fresh.text : ""}`,
  band: fresh.isNow ? "" : fresh.text,
});

const paymentText = ({ title, lines, plain: short, network }: PaymentWords): string[] => [
  title,
  ...(short === undefined ? lines.flatMap(({ tone, text, id, more }) => [TAGS[tone], text, " ", id, more === undefined ? "" : "Show them"]) : [short.rest]),
  network,
  LABELS.details,
];

const MARKS: Partial<Record<Step["kind"], string>> = { refused: "✗", sent: "→", block: "…", landed: "✓", ended: "–" };
const stepText = ({ kind, letter, text, why, when }: Step): string => `${MARKS[kind] ?? letter}${plain(text)}${why.length === 0 ? "" : `“${plain(why)}”`}${when}`;

/** `isCompared`: the whole address was compared on this page. */
export function openedOnPage(opened: Opened, isCompared = false): string {
  const { title, heading, says, instead, neuron, isMaking, payment, paid, asked, seals, can, story, reminder, unproven } = opened;
  const [payee] = payment?.words.payees ?? [];
  const link = asked.link === null ? "" : LABELS.openPost;
  return [
    ...[LABELS.back, plain(title), plain(heading)],
    ...says.map(sayText),
    instead?.button ?? "",
    ...(neuron === null
      ? []
      : [
          ...neuron.steps.flatMap(({ text, shows, otherwise }) => [
            text,
            ...shows.flatMap(({ address, amount, what }) => [address, amount, what]),
            ...(shows.length === 0 ? [] : [otherwise, isCompared ? LABELS.compared : LABELS.notCompared]),
          ]),
          ...neuron.says.map(sayText),
          ...[LABELS.again, LABELS.againAbout],
          ...(neuron.isLast ? [] : [LABELS.load, LABELS.loadAbout]),
        ]),
    isMaking ? LABELS.making : "",
    ...(payment === null
      ? []
      : [...paymentText(payment.words), payment.before, ...(payee?.addresses ?? []).map(addressText), payee?.hint ?? "", LABELS.compare, link]),
    ...(paid === null ? [] : [paid.title, addressText(paid.address)]),
    ...[plain(asked.title), ...asked.rows.map(rowText), asked.address === null ? "" : addressText(asked.address)],
    ...[payment === null ? link : "", plain(asked.by)],
    ...(seals.length === 0 ? [] : [LABELS.signers, ...seals.map(sealText)]),
    ...(unproven === null ? [] : [plain(unproven), SETUP_LABELS.compareThem]),
    ...[can.sign && neuron === null ? LABELS.sign : "", can.refuse ? LABELS.refuse : "", can.takeBack ? LABELS.takeBack : "", can.change?.button ?? ""],
    can.sign ? LABELS.never : "",
    ...[LABELS.story, ...story.map(stepText)],
    ...(reminder === null ? [] : [reminder, LABELS.reminder, LABELS.reminderAbout]),
  ].join("");
}
