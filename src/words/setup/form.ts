// A group as somebody has typed it: what's wrong with it, field by field, and what it comes to.

import { numberIn, webhookOf } from "../../chat/discord.ts";
import type { Hex } from "../../engine/sheet.ts";
import { LIMITS } from "../../group/limits.ts";
import { isAddressOnTheWeb, looksOf } from "../../group/text.ts";
import type { Contents, Seat } from "../../group/types.ts";
import type { ChangeForm, ChangeMistakes, GroupForm, GroupMistakes, PersonForm } from "../../program/setup-calls.ts";
import { groupWith, keyOf, lockIn } from "../../setup/keys.ts";
import { addressIn, asWritten, lineIn } from "../group/asking.ts";
import { count, grouped } from "../numbers.ts";

/** A group has so many places at most, with those of people who have no key. */
export const PLACES = 20;

const MOST_PEOPLE = `${PLACES} is the most.`;
const NAME = "Write a name.";
const SAME_NAME = "This name stands here twice, or two that look alike. Give each of them one of their own, or nobody can tell them apart.";
const NUMBER = "This isn't somebody's number in Discord: that one has 17 to 20 figures.";
const SAME_NUMBER = "This number stands here twice. Each person has one of their own.";
const NO_ADDRESS = "Put in their address. Neuron shows it to them under “Receive”.";
const NOT_ADDRESS = "This isn't a whole CKB address: a character is wrong or missing. Copy it once more.";
const MAINNET = "This address is for mainnet, and this Ringi works on testnet only. The right one starts with ckt1.";
const NOT_KEY = "This address isn't one person's: it belongs to a group or a program. Ask for the one that Neuron shows under “Receive”.";
const SAME_KEY = "This address stands here twice. Everybody who signs needs one of their own.";
const CHAT = "This isn't the address of a webhook. Discord gives it to whoever makes one, and it starts with https://";

/** Mistakes while they're looked for. */
type Open<T> = { -readonly [Name in keyof T]: T[Name] };
type Mistakes<Field extends string> = Partial<Record<Field, string>>;

/** The names and the numbers in the chat. */
function readNames(people: readonly Omit<PersonForm, "address">[]): { readonly seats: Open<Seat>[]; readonly wrong: Mistakes<keyof PersonForm>[] } {
  const wrong: Mistakes<keyof PersonForm>[] = people.map(() => ({}));
  const seats = people.map((person, i): Open<Seat> => {
    const mistakes = wrong[i] as Mistakes<keyof PersonForm>;
    const { text: name, mistake } = lineIn(person.name, LIMITS.name, NAME);
    if (mistake !== undefined) mistakes.name = mistake;
    const chat = person.chat.trim();
    if (chat === "") return { name };
    if (numberIn(chat) === null) mistakes.chat = NUMBER;
    return { name, chat };
  });
  for (const [i, { name, chat }] of seats.entries()) {
    const others = seats.filter((_, other) => other !== i);
    const mistakes = wrong[i] as Mistakes<keyof PersonForm>;
    if (name !== "" && others.some((other) => looksOf(other.name) === looksOf(name))) mistakes.name ??= SAME_NAME;
    if (chat !== undefined && others.some((other) => other.chat === chat)) mistakes.chat ??= SAME_NUMBER;
  }
  return { seats, wrong };
}

/** The key behind each address, and null for whoever has none. An address that somebody forgot doesn't mean that they have none. */
function readKeys(people: readonly PersonForm[], wrong: readonly Mistakes<keyof PersonForm>[]): (Hex | null)[] {
  const keys = people.map(({ address }, i): Hex | null => {
    if (address === null) return null;
    const typed = addressIn(address);
    const found = lockIn(typed);
    const key = found === null ? null : keyOf(found.script);
    const mistake = typed === "" ? NO_ADDRESS : found === null ? NOT_ADDRESS : found.network === "mainnet" ? MAINNET : key === null ? NOT_KEY : undefined;
    if (mistake !== undefined) (wrong[i] as Mistakes<keyof PersonForm>).address = mistake;
    return key;
  });
  for (const [i, key] of keys.entries()) {
    if (key !== null && keys.indexOf(key) !== keys.lastIndexOf(key)) (wrong[i] as Mistakes<keyof PersonForm>).address = SAME_KEY;
  }
  return keys;
}

/** The link to the chat, or why it isn't one. */
function readChat(typed: string, fields: Mistakes<"chat">): { readonly chat?: string } {
  if (typed.trim() === "") return {};
  const { text, mistake } = lineIn(typed, LIMITS.link);
  const chat = asWritten(text);
  if (mistake !== undefined) fields.chat = mistake;
  else if (webhookOf(chat) === null) fields.chat = CHAT;
  return { chat };
}

function readRelays(typed: string, fields: Mistakes<"relays">): string[] {
  const relays = [...new Set(typed.split(/[\s,;]+/).filter((each) => each !== "").map(asWritten))];
  if (relays.length === 0) fields.relays = "Name at least one relay. Everything that you write to each other goes through them.";
  else if (relays.length > LIMITS.relays) fields.relays = `These are ${grouped(relays.length)}. ${LIMITS.relays} is the most.`;
  else if (relays.some((each) => each.length > LIMITS.link || !isAddressOnTheWeb(each, "wss:"))) fields.relays = "One of these isn't the address of a relay: that starts with wss://";
  return relays;
}

const isFine = ({ fields, people }: { readonly fields: object; readonly people: readonly object[] }): boolean =>
  [fields, ...people].every((each) => Object.keys(each).length === 0);

/** What a form for a new group comes to: the first version of it, and the place of whoever sets it up. */
export function readGroupForm(form: GroupForm): { readonly content: Contents["group"]; readonly me: number } | GroupMistakes {
  const fields: Mistakes<keyof Omit<GroupForm, "first" | "lock">> = {};
  const { text: name, mistake } = lineIn(form.name, LIMITS.name, "Give the group a name. Everybody in it sees that.");
  if (mistake !== undefined) fields.name = mistake;
  const { seats, wrong } = readNames(form.people);
  const keys = readKeys(form.people, wrong);
  const signers = form.people.filter(({ address }) => address !== null).length;
  if (seats.length > PLACES) fields.people = `These are ${grouped(seats.length)} people. ${MOST_PEOPLE}`;
  else if (signers === 0) fields.people = "Nobody here has a key to sign with. Put in the address of at least one of them.";

  const typed = form.threshold.normalize("NFKC").trim();
  const threshold = /^\d{1,3}$/.test(typed) ? Number(typed) : 0;
  if (threshold === 0) fields.threshold = "Write how many of them have to sign, in figures.";
  else if (threshold > signers && signers > 0) fields.threshold = `Only ${count(signers, "person has", "people have")} a key here, so no more than that can sign.`;
  else if (threshold < form.first) fields.threshold = `In these settings the first ${form.first} have to sign in any case, so it can't be fewer.`;

  const { me } = form;
  if (me === null || !(me in form.people)) fields.me = "Say which of them you are.";
  const chat = readChat(form.chat, fields);
  const relays = readRelays(form.relays, fields);
  if (!isFine({ fields, people: wrong }) || me === null) return { outcome: "mistakes", fields, people: wrong };
  for (const [i, key] of keys.entries()) if (key !== null) (seats[i] as Open<Seat>).signer = key;
  const settings = groupWith(form.lock, keys.filter((key) => key !== null), form.first, threshold);
  return { content: { version: 1, name, ...settings, seats, relays, ...chat }, me };
}

/** What a new version of the group comes to. Its number is the one after the newest that's here. */
export function readChangeForm(form: ChangeForm, now: Contents["group"]): { readonly content: Contents["group"] } | ChangeMistakes {
  const fields: Mistakes<"name" | "people" | "chat"> = {};
  const { text: name, mistake } = lineIn(form.name, LIMITS.name, "Give the group a name. Everybody in it sees that.");
  if (mistake !== undefined) fields.name = mistake;
  const { seats, wrong } = readNames(form.people);
  if (seats.length < now.seats.length) fields.people = "A place in the group stays there. To keep somebody out, take their Ringi out.";
  else if (seats.length > PLACES) fields.people = `These are ${grouped(seats.length)} people. ${MOST_PEOPLE}`;
  const { chat: before, ...rest } = now;
  const chat = form.chat === null ? (before === undefined ? {} : { chat: before }) : readChat(form.chat, fields);
  if (!isFine({ fields, people: wrong })) return { outcome: "mistakes", fields, people: wrong };
  // The signers stay where they are: with others it would be another group.
  for (const [i, { signer }] of now.seats.entries()) if (signer !== undefined) (seats[i] as Open<Seat>).signer = signer;
  return { content: { ...rest, version: now.version + 1, name, seats, ...chat } };
}
