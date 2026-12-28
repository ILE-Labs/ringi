// What the pages for the groups on this computer have to show of an answer: every text, in this order and with nothing else.

import type { FoundGroup, Groups, Invitation, People, Plan, Waiting } from "../../src/program/setup-calls.ts";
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
/** `beside`: what stands beside the person in this place. */
export const peopleOnPage = (its: People | Waiting, beside: { readonly seat: number; readonly line?: Invitation; readonly told?: string } | null = null): string => {
  if (its.outcome === "waiting") return [ITS.groups, ITS.joining, ...its.says.map(sayText), ...(its.needsLine ? [ITS.line, ITS.lineHint, ITS.join] : [])].join("");
  return [
    ...[ITS.groups, LABELS.payments, ITS.people, ...its.says.map(sayText)],
    ...its.people.flatMap(({ seat, letter, name, what, state, computers, invite }) => {
      const { line, told = "" } = beside?.seat === seat ? beside : {};
      return [
        ...[letter, plain(name), what, plain(state), ...computers.map(({ text }) => text)],
        ...(line === undefined ? [] : [...line.says.map(sayText), line.line, ITS.copyLine]),
        ...[invite === null ? "" : plain(invite), told],
      ];
    }),
    ...[ITS.address, addressText(its.address)],
  ].join("");
};

/** The page on which a line is pasted. */
export const pasteOnPage = (mistake = "", told = ""): string => [ITS.groups, ITS.paste, ITS.line, mistake, ITS.lineHint, ITS.join, told].join("");
