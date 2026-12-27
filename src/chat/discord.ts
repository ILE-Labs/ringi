// Discord's own forms: its webhooks, its people, and how a text looks in it.
// https://docs.discord.com/developers/reference#message-formatting

import type { Words } from "../program/calls.ts";
import type { Called } from "../words/group/chat.ts";

/** Where a group's messages go. Both parts together are a secret: with them, anybody can write into the chat. */
export interface Webhook {
  readonly id: string;
  readonly token: string;
}

const ADDRESS = /^https:\/\/(?:discord|ptb\.discord|canary\.discord|discordapp)\.com\/api(?:\/v\d{1,2})?\/webhooks\/(\d{17,20})\/([\w-]{1,200})$/;

/** What makes up the address of a webhook, as Discord gives it to whoever makes one. Null for any other address. */
export function webhookOf(address: string): Webhook | null {
  const [, id, token] = ADDRESS.exec(address) ?? [];
  return id === undefined || token === undefined ? null : { id, token };
}

/** A member's number in Discord. It can call nobody by a name. */
export const numberIn = (name: string | null): string | null => (name !== null && /^\d{17,20}$/.test(name) ? name : null);

/** What its formats are made of, all of them plain ASCII, and what a program could take for a link. */
const SPECIAL = /[@<>*_~|`\\[\]]|:(?=\/\/)|\.(?=\p{L})/gu;
/** Letters that are read from right to left. */
const LEFTWARD = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Adlam}]/u;

/**
 * Somebody's own text, so that it does nothing but stand there. Each of those characters becomes its wide twin, which
 * looks alike and means nothing. And letters that go the other way take nothing of Ringi's own words along.
 */
function harmless(text: string): string {
  const still = text.replace(SPECIAL, (one) => String.fromCharCode(one.charCodeAt(0) + 0xfee0));
  return LEFTWARD.test(still) ? `\u2068${still}\u2069` : still;
}

const isCalled = (part: object): part is Called => "number" in part;

/** A message as Discord takes it: one line. */
export const contentOf = (words: Words): string =>
  words.map((part) => (typeof part === "string" ? part : isCalled(part) ? `<@${part.number}>` : harmless(part.theirs))).join("");

/** Whom a message calls. */
export const calledIn = (words: Words): string[] => [
  ...new Set(words.flatMap((part) => (typeof part !== "string" && isCalled(part) ? [part.number] : []))),
];
