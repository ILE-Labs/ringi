// What the pages for the groups on this computer have to show of an answer: every text, in this order and with nothing else.

import type { Words } from "../../src/program/calls.ts";
import type { ChangeForm, FoundGroup, Groups, Invitation, People, Plan, Proof, TakeOut, Waiting } from "../../src/program/setup-calls.ts";
import { plain } from "../../src/words/group/text.ts";
import type { Address } from "../../src/words/index.ts";
import { LABELS } from "../../src/words/labels.ts";
import { SETUP_LABELS as ITS } from "../../src/words/setup/labels.ts";
import { addressText, sayText } from "../screens/onpage.ts";

const addressOf = (address: Address | null): string => (address === null ? "" : addressText(address));

/** The first page. */
export const groupsOnPage = ({ groups }: Groups): string =>
  [
    groups.length === 0 ? ITS.none : ITS.groups,
    ...groups.flatMap(({ name, me, says }) => [plain(name), plain(me), ...says.map(sayText)]),
    ...[ITS.add, ITS.paste],
  ].join("");

/** A file from Neuron, or the addresses by hand. `groups`: what was found in the file. */
export const startOnPage = (groups: readonly FoundGroup[], told = ""): string =>
  [
    ...[ITS.groups, ITS.add, ITS.inNeuron, ITS.inNeuronAbout, LABELS.load, told],
    ...groups.flatMap(({ name, rule, address, form, why }) => [plain(name), plain(rule), addressOf(address), plain(why), form === null ? "" : LABELS.goOn]),
    ...[ITS.isNew, ITS.isNewAbout, ITS.typeIn],
  ].join("");

/** All that the group will be, before the press that makes it. */
export const planOnPage = ({ name, rule, address, people, says }: Plan, told = ""): string =>
  [
    ...[ITS.back, LABELS.look, plain(name), plain(rule), ITS.address, addressText(address)],
    ...people.flatMap((each) => [plain(each.name), each.what, addressOf(each.address)]),
    ...says.map(sayText),
    ...[ITS.setUp, told],
  ].join("");

/** The page of one group, whether this Ringi is in it or not yet. */
export const topOnPage = (its: People | Waiting): string => (its.outcome === "waiting" ? "Ringi" : `Ringi${plain(its.name)} ${plain(its.rule)}${plain(its.me)}`);
/** What a mistake says at its field, and what came of a press, below its button. */
export interface Said {
  readonly mistake?: string;
  readonly told?: string;
}
/** What else stands there since somebody has pressed something. */
export interface Pressed extends Said {
  /** The place of the person beside whom a line stands, or why there's none. */
  readonly seat?: number;
  readonly line?: Invitation;
  /** For these computers, by their keys, it's asked whether they're to be taken out. */
  readonly asked?: readonly string[];
  /** What came of it there. */
  readonly refused?: Readonly<Record<string, string>>;
  readonly compared?: Readonly<Partial<Record<Proof["what"], Said>>>;
  /** What to press in Neuron, once the file for it is saved. */
  readonly steps?: readonly Words[];
  /** What stands below the form for changes, or in it once it's open. */
  readonly change?: string;
}
/** What it does to take a computer out, before the second press. */
export const sureOnPage = ({ says, yes }: TakeOut): string => [...says.map(sayText), plain(yes), LABELS.cancel].join("");
/** The form for changes, as it is once somebody has opened it. `more`: so many people were added there. */
export const changeOnPage = ({ name: _, people }: ChangeForm, hasChat: boolean, more = 0): string =>
  [
    ITS.name,
    ...Array.from({ length: people.length + more }, (_, i) => [`${ITS.person} ${i + 1}`, ITS.personName, `${ITS.number} ${LABELS.optional}`, i < people.length ? "" : ITS.less].join("")),
    ...[ITS.numbersAbout, ITS.moreAsk, `${hasChat ? ITS.newWebhook : ITS.webhook} ${LABELS.optional}`, hasChat ? ITS.newWebhookHint : ITS.webhookHint, hasChat ? ITS.noChat : "", ITS.keep],
  ].join("");
/** What to compare, and with what. Once it's compared, the field goes. */
const proofOnPage = ({ what, title, steps, text, isDone }: Proof, { mistake = "", told = "" }: Said = {}): string[] => [
  ...(what === "code" ? [] : [title, ...(isDone ? [] : steps.map(plain))]),
  ...[text, ...(isDone ? [] : [what === "code" ? ITS.codeTyped : ITS.addressTyped, mistake, ITS.compare]), told],
];
export const peopleOnPage = (its: People | Waiting, pressed: Pressed = {}): string => {
  if (its.outcome === "waiting") return [ITS.groups, ITS.joining, ...its.says.map(sayText), ...(its.needsLine ? [ITS.line, ITS.lineHint, ITS.join] : [])].join("");
  return [
    ...[ITS.groups, LABELS.payments, ITS.people, ...its.says.map(sayText)],
    ...its.people.flatMap(({ seat, letter, name, what, state, computers, invite }) => {
      const { line, told = "" } = pressed.seat === seat ? pressed : {};
      const outOf = (key: string, takeOut: TakeOut): string[] => [plain(takeOut.button), pressed.asked?.includes(key) === true ? sureOnPage(takeOut) : "", pressed.refused?.[key] ?? ""];
      return [
        ...[letter, plain(name), what, plain(state), ...computers.flatMap(({ key, text, takeOut }) => [text, ...(takeOut === null ? [] : outOf(key, takeOut))])],
        ...(line === undefined ? [] : [...line.says.map(sayText), line.line, ITS.copyLine]),
        ...[invite === null ? "" : plain(invite), told],
      ];
    }),
    ...its.proofs.filter(({ what }) => what !== "code").flatMap((each) => proofOnPage(each, pressed.compared?.[each.what])),
    ...[its.proofs.length === 0 ? "" : ITS.save, ...(pressed.steps ?? []).map(plain), ITS.code, its.code, ITS.codeAbout],
    ...its.proofs.filter(({ what }) => what === "code").flatMap((each) => proofOnPage(each, pressed.compared?.code)),
    ...[ITS.address, addressText(its.address), its.change === null ? "" : ITS.change, pressed.change ?? ""],
  ].join("");
};

/** The page on which a line is pasted. */
export const pasteOnPage = (mistake = "", told = ""): string => [ITS.groups, ITS.paste, ITS.line, mistake, ITS.lineHint, ITS.join, told].join("");
