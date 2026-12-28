// Every answer that the pages for the groups on this computer can get, by name: for the pages, for the words and for the
// pictures. Lin has set up a group with Kai and Sam, who sign as well, and with Rui, who has no key.

import assert from "node:assert/strict";

import { encodeAddress } from "../../src/engine/address.ts";
import { membersOf } from "../../src/group/members.ts";
import type { Contents, Draft, Item } from "../../src/group/index.ts";
import type { GroupForm, GroupMistakes, SetupCalls } from "../../src/program/setup-calls.ts";
import { whenOf } from "../../src/words/group/index.ts";
import * as words from "../../src/words/setup/index.ts";
import { MULTISIGS, addressOf, groupOf } from "../chain.ts";
import { singleKey } from "../build.ts";
import { messageKey, written } from "../group/items.ts";

export type Answers<Name extends keyof SetupCalls> = Awaited<ReturnType<SetupCalls[Name]>>;

/** 12 December 2026, 14:05 in UTC. */
export const NOW = Date.UTC(2026, 11, 12, 14, 5);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const when = (now: number) => whenOf(now, "UTC");

export const [KAI, LIN, SAM, RUI] = [0, 1, 2, 3] as const;
const SETTINGS = groupOf();
const LINE = `ringi1${"qpzry9x8gf2tvdw0s3jn54khce6mua7l".repeat(4)}`;
export const RELAYS = "wss://one.relay.example/ wss://two.relay.example/ wss://three.relay.example/";
export const EMPTY: GroupForm = {
  name: "",
  people: [{ name: "", address: "", chat: "" }],
  threshold: "",
  first: 0,
  lock: "multisig-v2",
  me: null,
  chat: "",
  relays: RELAYS,
};
const address = (key: number): string => encodeAddress(singleKey(key), "testnet");
/** Filled in as it should be. The keys are those of `groupOf`. */
export const FORM: GroupForm = {
  ...EMPTY,
  name: "Treasury",
  people: [
    { name: "Kai", address: address(11), chat: "123456789012345678" },
    { name: "Lin", address: address(12), chat: "" },
    { name: "Sam", address: address(13), chat: "" },
    { name: "Rui", address: null, chat: "" },
  ],
  threshold: "2",
  me: LIN,
  chat: "https://discord.com/api/webhooks/111111111111111111/abcd1234",
};
const mistakes = (changes: Partial<GroupForm>): GroupMistakes => {
  const read = words.readGroupForm({ ...FORM, ...changes });
  assert.ok("outcome" in read);
  return read;
};
const typed = (form = FORM) => {
  const read = words.readGroupForm(form);
  assert.ok("content" in read);
  return read;
};
const people = (...changes: readonly Partial<GroupForm["people"][number]>[]): GroupForm["people"] => FORM.people.map((each, i) => ({ ...each, ...changes[i] }));

// Who's in the group, from real items.

/** Whoever has the message key with this number. Lin has set the group up. */
const [LINS, LINS_OTHER, KAIS, KAIS_OTHER, SAMS, RUIS] = [2, 6, 1, 5, 3, 4] as const;
const first = written({ type: "group", group: null, content: typed().content }, LINS, NOW - 3 * HOUR).item;
const item = (draft: Pick<Draft, "type" | "content">, before: number): Item => written({ ...draft, group: first.id } as Draft, LINS, NOW - before).item;
const joined = (seat: number, key: number, before: number): Item => item({ type: "joined", content: { seat, key: messageKey(key) } }, before);
const lins = joined(LIN, LINS, 3 * HOUR);
const all = [first, lins, joined(KAI, KAIS, 2 * HOUR), joined(SAM, SAMS, HOUR), joined(RUI, RUIS, 50 * MINUTE)];

function crew(items: readonly Item[], me: number, changes: Partial<words.Crew> = {}): Answers<"people"> {
  const known = membersOf(items, first.id);
  const seat = known?.seats.get(messageKey(me));
  assert.ok(known !== null && seat !== undefined);
  return words.peopleWords({ id: first.id, known, me: messageKey(me), seat, lines: [], compared: new Set(), ...changes }, when, NOW);
}
function cardFor(items: readonly Item[], key: number) {
  const [known, me] = [membersOf(items, first.id), messageKey(key)];
  return words.openCard(first.id, { known, me, seat: known?.seats.get(me) ?? null });
}
const renamed = (changes: Partial<Contents["group"]>, before: number): Item => item({ type: "group", content: { ...typed().content, version: 2, ...changes } }, before);
/** The same group from then on, without its chat. */
const { chat: _, ...chatless } = typed().content;
const noChat = item({ type: "group", content: { ...chatless, version: 2 } }, 5 * MINUTE);
const kaiOut = item({ type: "removed", content: { key: messageKey(KAIS), items: [] } }, 10 * MINUTE);

const found = (name: string, lock: keyof typeof MULTISIGS, first = 0): Extract<Answers<"settings">, { outcome: "settings" }>["groups"][number] => {
  assert.ok(lock !== "multisig-2024");
  const form: GroupForm = { ...FORM, name, lock, first, me: null, chat: "", people: FORM.people.slice(0, 3).map(({ address }) => ({ name: "", address, chat: "" })) };
  return words.foundWords(name, typed({ ...form, people: people().slice(0, 3), name: "x", me: 0 }).content, form);
};
const waiting = (changes: Partial<words.Joining> = {}): Answers<"people"> => words.waitingWords({ from: "Lin", turned: null, isAlone: false, ...changes });
export const DISK = { outcome: "can't", reason: "disk.full", sentence: "The program's own sentence for the disk." } as const;

export const SCENES: { readonly [Name in keyof SetupCalls]: Readonly<Record<string, Answers<Name>>> } = {
  groups: {
    "Nothing yet": { outcome: "groups", groups: [], form: EMPTY },
    "Two with the same address": { outcome: "groups", groups: [cardFor(all, LINS), { ...cardFor(all, KAIS), group: "b".repeat(64) }].map((card) => ({ ...card, says: [words.twinWords(["Treasury"])] })), form: EMPTY },
    "In one group, taken out of another, joining two": {
      outcome: "groups",
      groups: [
        cardFor(all, LINS),
        { ...cardFor([...all, kaiOut], KAIS), group: "b".repeat(64) },
        words.waitingCard(messageKey(8), { from: "Ada", turned: null, isAlone: false }),
        words.waitingCard(messageKey(9), { from: "Ben", turned: "old", isAlone: false }),
      ],
      form: EMPTY,
    },
    "Just started, and one is in use, one is open to others, one is unknown and one went wrong": {
      outcome: "groups",
      groups: [
        words.openingCard("a".repeat(64)),
        words.closedCard("b".repeat(64), { ...DISK, reason: "folder.in-use" }),
        words.closedCard("c".repeat(64), { ...DISK, reason: "folder.open", repair: "chmod -R u+rwX,go-rwx 'folder'" }),
        words.openCard("d".repeat(64), { known: null, me: messageKey(1), seat: null }),
        words.closedCard("e".repeat(64), words.FAULT),
      ],
      form: EMPTY,
    },
    "The groups' folder can't be read": words.cantFind(DISK),
  },
  settings: {
    "Two groups in one file": { outcome: "settings", groups: [found("Treasury", "multisig-v2"), found("", "multisig-genesis", 1)] },
    "Groups that Ringi can't have": {
      outcome: "settings",
      groups: (["lock", "mainnet", "member", "same-key", "threshold", "numbers", "many", "changed"] as const).map((why) => words.cantHave(why === "lock" ? "" : "Garden club", `settings.${why}`)),
    },
    "Too large": words.badSettings("settings.large"),
    "Another file": words.badSettings("settings.form"),
    "No group in it": words.badSettings("settings.none"),
    "Too many": words.badSettings("settings.too-many"),
  },
  plan: {
    "Lin sets up the group": words.planWords(typed().content, LIN, "a".repeat(64), []),
    "Lin has one with this address": words.planWords(typed().content, LIN, "a".repeat(64), ["Garden club"]),
    "A group without a chat": words.planWords(typed({ ...FORM, chat: "" }).content, LIN, "a".repeat(64), []),
    "Nothing filled in": mistakes(EMPTY),
    "Names": mistakes({ name: "x".repeat(41), people: people({ name: "a\nb" }, { name: "Каі" }, { name: "Kai\u200b" }, { name: "" }), chat: "chat", relays: "relay.example" }),
    "Addresses": mistakes({
      people: people(
        { address: address(11).slice(0, -1), chat: "Kai" },
        { address: encodeAddress(singleKey(12), "mainnet"), chat: "123456789012345679" },
        { address: addressOf(SETTINGS.lock), chat: "123456789012345679" },
      ),
    }),
    "The same key twice, and more than have a key": mistakes({ people: people({}, { address: address(11) }), threshold: "4", relays: "" }),
    "No key at all": mistakes({ people: people({ address: null }, { address: null }, { address: null }), relays: Array.from({ length: 6 }, (_, i) => `wss://${i}.relay.example`).join("\n") }),
    "Too many people": mistakes({ people: Array.from({ length: 21 }, (_, i) => ({ name: `Member ${i}`, address: i === 0 ? address(11) : null, chat: "" })), threshold: "1" }),
    "Fewer than have to sign in any case": mistakes({ first: 2, threshold: "1" }),
  },
  setUp: {
    "Set up": { outcome: "here", group: first.id },
    "Looked at too long ago": words.PLAN_GONE,
    "It can't be saved": words.notSetUp(DISK),
  },
  forNeuron: {
    "The file": { outcome: "file", name: "multisig-config_a7f3.json", text: "{}", steps: words.IMPORT },
    "No such group": words.NOT_HERE,
  },
  people: {
    "Lin, just set up": crew([first, lins], LINS),
    "Lin, two lines are out": crew([first, lins], LINS, { lines: [{ seat: KAI, until: NOW + 24 * HOUR }, { seat: RUI, until: NOW + 23 * HOUR }], compared: new Set(["group"]) }),
    "Lin, all are in, and Kai with two computers": crew([...all, joined(KAI, KAIS_OTHER, 5 * MINUTE)], LINS, { compared: new Set(["own", "group", "code"]) }),
    "Lin has another computer, and lines for Lin and Kai are out": crew([...all, joined(LIN, LINS_OTHER, 5 * MINUTE)], LINS, { lines: [KAI, LIN].map((seat) => ({ seat, until: NOW + 24 * HOUR })) }),
    "Lin and Kai have two computers each, in a group without a chat": crew([...all, noChat, joined(LIN, LINS_OTHER, 5 * MINUTE), joined(KAI, KAIS_OTHER, 5 * MINUTE)], LINS),
    "Lin has taken Kai's computer out": crew([...all, kaiOut], LINS),
    "Lin has taken Kai's computer out, and the chat has a new link": crew([...all, kaiOut, renamed({ chat: "https://discord.com/api/webhooks/222222222222222222/wxyz9876" }, 5 * MINUTE)], LINS),
    "Kai, just joined": crew(all.slice(0, 3), KAIS),
    "Kai, whose computer was taken out": crew([...all, kaiOut], KAIS),
    "Lin, on another computer than the one that set the group up": crew([...all, joined(LIN, LINS_OTHER, 5 * MINUTE)], LINS_OTHER),
    "Rui, who has no key": crew(all, RUIS),
    "Kai, before Lin's own place is here": crew([first, joined(KAI, KAIS, HOUR)], KAIS),
    "Kai is waiting": waiting(),
    "Kai is waiting, and no relay can be reached": waiting({ isAlone: true }),
    "Somebody else was faster with Kai's line": waiting({ turned: "used" }),
    "Kai's line is too old": waiting({ turned: "old" }),
    "Lin has made a newer line for Kai": waiting({ turned: "replaced" }),
    "No such group": words.NOT_HERE,
  },
  compare: {
    "Kai's own address": words.comparedWords("own", true, ["Lin"]),
    "The group's address": words.comparedWords("group", true, ["Lin"]),
    "Not Kai's own address": words.comparedWords("own", false, [{ theirs: "Lin" }]),
    "Not the group's address": words.comparedWords("group", false, [{ theirs: "Lin" }]),
    "Not Lin's own address": words.comparedWords("own", false, null),
    "Not the group's address, says Lin's Neuron": words.comparedWords("group", false, null),
    "The group's code": words.comparedWords("code", true, ["Lin"]),
    "Another code": words.comparedWords("code", false, [{ theirs: "Lin" }]),
    "Another code, and Lin has set the group up": words.comparedWords("code", false, null),
    "Not a whole code": words.BAD_CODE,
    "No address": words.badAddress(false),
    "An address on mainnet": words.badAddress(true),
  },
  invite: {
    "For Kai": words.invitationWords(LINE, [{ theirs: "Kai" }], { signs: true, isAnother: false }, NOW + 24 * HOUR, when),
    "For Rui": words.invitationWords(LINE, [{ theirs: "Rui" }], { signs: false, isAnother: false }, NOW + 24 * HOUR, when),
    "For Kai, once more": words.invitationWords(LINE, [{ theirs: "Kai" }], { signs: true, isAnother: true }, NOW + 24 * HOUR, when),
    "It's not Kai's to do": words.NOT_YOURS,
    "No such place": words.NO_PLACE,
    "It can't be saved": words.notChanged(DISK),
  },
  takeOut: { "Out": { outcome: "done" }, "It's not Kai's to do": words.NOT_YOURS },
  change: {
    "Changed": { outcome: "done" },
    "Mistakes": words.readChangeForm({ name: "", people: [{ name: "Kai", chat: "" }, { name: "kai", chat: "Lin" }], chat: "chat" }, typed().content) as Answers<"change">,
  },
  join: {
    "Joining": { outcome: "here", group: first.id },
    "Nothing pasted": words.badLine("line.empty"),
    "Something else": words.badLine("line.form"),
    "A character is wrong": words.badLine("line.broken"),
    "From a newer Ringi": words.badLine("line.newer"),
    "Lin pastes Kai's line": words.OWN_LINE,
    "In the group already, in another place": words.otherSeat([{ theirs: "Kai" }]),
    "It can't be saved": words.notJoined(DISK),
  },
};

/** Answers each call with the scene of this name, or with the first one there is. For a page that nothing is behind. */
export const scripted = (chosen: { readonly [Name in keyof SetupCalls]?: string } = {}): SetupCalls =>
  Object.fromEntries(
    Object.entries(SCENES).map(([name, scenes]) => [name, async () => (scenes as Readonly<Record<string, unknown>>)[chosen[name as keyof SetupCalls] ?? ""] ?? Object.values(scenes)[0]]),
  ) as unknown as SetupCalls;
