// Asking for a payment: what was typed, what's wrong with it, and what whoever asks has to know before it's sent.

import type { Answer, CanAsk, Request } from "../../group/answer.ts";
import { LIMITS } from "../../group/limits.ts";
import { isAddressOnTheWeb, isBlank, isDay, isPlainLine, lengthOf } from "../../group/text.ts";
import type { Form, Look, Mistakes, Same, Say, Words } from "../../program/calls.ts";
import { ckb, grouped } from "../numbers.ts";
import { addressOf } from "./address.ts";
import { purposeOf, type Scene } from "./scene.ts";
import { say, theirs } from "./text.ts";
import { hindranceText, type Reasoned } from "./waits.ts";
import type { When } from "./when.ts";

type Field = keyof Form;

/** What a form comes to, once each of its fields can be read. */
export interface Typed {
  readonly purpose: string;
  readonly payee: string;
  readonly amount: bigint;
  readonly recipient?: string;
  readonly note?: string;
  readonly link?: string;
  readonly due?: string;
}

const SHANNONS = 100_000_000n;

/**
 * An amount in CKB as people write it: 1500, 1,500, 1 500 or 0.5. Whatever could also mean something else, like 1,5,
 * isn't guessed. Null for that.
 */
export function shannonsIn(typed: string): bigint | null {
  // The figures of other keyboards, and the spaces that a program may have put between them.
  const text = typed.normalize("NFKC").trim().replace(/\s*ckb$/i, "").replace(/(?<=\d)[ '](?=\d{3}(?!\d))/g, ",");
  const [, whole, part = ""] = /^(\d{1,15}|\d{1,3}(?:,\d{3}){1,4})(?:\.(\d{1,8}))?$/.exec(text) ?? [];
  if (whole === undefined) return null;
  return BigInt(whole.replaceAll(",", "")) * SHANNONS + BigInt(part.padEnd(8, "0"));
}

/** One line of text, or why it isn't one. An empty one is fine unless it says what's missing. */
export function lineIn(typed: string, most: number, missing?: string): { readonly text: string; readonly mistake?: string } {
  const text = typed.trim();
  if (isBlank(text)) return { text: "", ...(missing === undefined ? {} : { mistake: missing }) };
  const length = lengthOf(text);
  if (length > most) return { text, mistake: `That's ${grouped(length)} characters. ${most} is the most.` };
  if (!isPlainLine(text)) return { text, mistake: "There's a line break or a character in it that nobody sees. Write it in one line, with plain letters." };
  return { text };
}

/** A link as the browser itself writes it: "https://a.example" becomes "https://a.example/". */
export const asWritten = (link: string): string => (URL.canParse(link) ? new URL(link).href : link);

/** An address holds no space or line break, and a chat adds some. All in capitals, as in a QR code, it's the same. */
export function addressIn(typed: string): string {
  const bare = typed.replace(/\s/g, "");
  return bare === bare.toUpperCase() ? bare.toLowerCase() : bare;
}

/** Reads what was typed. What only the group's rules can tell, such as whether an address is right, comes later. */
export function readForm(form: Form, when: When): { readonly typed: Typed } | Mistakes<Field> {
  const fields: Partial<Record<Field, string>> = {};
  const take = (field: Field, most: number, missing?: string) => {
    const { text, mistake } = lineIn(form[field], most, missing);
    if (mistake !== undefined) fields[field] = mistake;
    return text;
  };
  const purpose = take("purpose", LIMITS.purpose, "Say in a few words what it's for. The others read this first.");
  const recipient = take("recipient", LIMITS.recipient);
  const note = take("note", LIMITS.note);

  const typedLink = take("link", LIMITS.link);
  const link = asWritten(typedLink);
  if (fields.link === undefined && link !== "" && !isAddressOnTheWeb(link, "https:")) {
    fields.link = "This isn't a whole link. Copy it from the browser: it starts with https://";
  }
  const payee = addressIn(form.payee);
  if (payee === "") fields.payee = "Paste the address that gets the money. Take it from the payee's own page or message.";

  const amount = shannonsIn(form.amount);
  if (form.amount.trim() === "") fields.amount = "Write how much, in CKB.";
  else if (amount === null) fields.amount = "Write the amount in figures, like 1500 or 0.5, with a point and not a comma before the smaller part.";

  const due = form.due.trim();
  if (due !== "" && !isDay(due)) fields.due = "Choose a day, or leave this empty.";
  else if (due !== "" && when.date(due).isOver) fields.due = "That day is over. Choose a later one, or leave this empty.";

  if (Object.keys(fields).length > 0 || amount === null) return { outcome: "mistakes", fields };
  const optional = { recipient, note, link, due };
  const there = Object.fromEntries(Object.entries(optional).filter(([, text]) => text !== ""));
  return { typed: { purpose, payee, amount, ...there } };
}

/** What to do about an address, an amount or a text that the rules or the engine don't take. */
const FIELDS: Readonly<Record<string, readonly [Field, string]>> = {
  "payee.not-address": ["payee", "This isn't a whole CKB address: a character is wrong or missing. Copy it once more."],
  "payee.old-address": ["payee", "This address has an old form that doesn't catch every mistake. Ask for the new one: it starts with ckt1 too, and is longer."],
  "payee.mainnet": ["payee", "This address is for mainnet, and this Ringi pays on testnet only. Ask for one that starts with ckt1."],
  "payee.network": ["payee", "This address only works on mainnet, and this Ringi pays on testnet only. Ask for another one."],
  "payee.own": ["payee", "This is the group's own address. Paste the address of whoever gets the money."],
  "payee.waiting-time": ["payee", "This address has a waiting time in it: the money couldn't be used before that. Ask for another one."],
  "payee.hash-type": ["payee", "This address is broken: the money would be lost. Ask for another one."],
  "payee.args-length": ["payee", "This address is broken: the money would be lost. Ask for another one."],
  "amount.zero": ["amount", "Write more than zero."],
  "amount.negative": ["amount", "Write more than zero."],
  "amount.too-large": ["amount", "There isn't that much CKB. Look at the amount once more."],
};

/**
 * The mistake that a reason of the rules stands for, if it's about something that was typed. `field` is the part of the
 * item that a reason names itself.
 */
export function mistakeOf({ reason, sentence, field, amounts }: Reasoned): Mistakes<Field> | null {
  if (reason === "amount.too-small" && amounts !== undefined) {
    const text = `This address can't get less than ${ckb(amounts.least)}: the chain keeps no smaller amount there.`;
    return { outcome: "mistakes", fields: { amount: text } };
  }
  const known = FIELDS[reason];
  if (known !== undefined) return { outcome: "mistakes", fields: { [known[0]]: known[1] } };
  const isField = (name: string | undefined): name is Field =>
    name !== undefined && ["purpose", "recipient", "link", "payee", "amount", "due", "note"].includes(name);
  return isField(field) ? { outcome: "mistakes", fields: { [field]: sentence } } : null;
}

const note = (text: Words): Say => ({ tone: "note", text });
const careful = (text: Words): Say => ({ tone: "careful", text });

/** "First payment to this address", or how often the group has paid it before. */
export function beforeWords(before: CanAsk["paidBefore"], when: When): { readonly text: string; readonly isNew: boolean } {
  // One node alone could have made it up, and then a new address would look like an old one.
  const sure = before.filter(({ byBoth }) => byBoth);
  const [last] = sure;
  if (last === undefined) {
    return { text: before.length === 0 ? "First payment to this address" : "Only one of the two public nodes says that this address was paid before", isNew: true };
  }
  const day = when.day(last.block.time);
  return { text: sure.length === 1 ? `Paid once before, on ${day}` : `Paid ${grouped(sure.length)} times before, last on ${day}`, isNew: false };
}

/** What became of a request, in a word or two. */
const ENDS: Readonly<Record<Request["state"], string>> = {
  open: "still open",
  landed: "landed",
  refused: "refused",
  over: "over",
  "taken back": "taken back",
  corrected: "corrected",
};

/** "Rui's “Hall for the meeting” of 9 Dec, landed" */
export const otherWords = (request: Request, { people, when }: Scene): Words =>
  say`“${purposeOf(request)}”, asked by ${people.who(request.seat)} on ${when.day(request.time)}, ${request.state === "open" && request.paid !== null ? "in a block already" : ENDS[request.state]}`;

export function sameWords({ same, oneMore }: CanAsk, scene: Scene): Same {
  const { answer } = scene;
  return {
    outcome: "same",
    text: ["The same address and the same amount are here already. One payment would be for both, so Ringi has to know: is it the same, or one more?"],
    others: same.map((each) => {
      if ("payment" in each) return { request: null, text: ["A payment that's in a block already"] };
      const other = answer.requests.find(({ id }) => id === each.request);
      return { request: each.request, text: other === undefined ? ["Another request"] : otherWords(other, scene) };
    }),
    oneMore: `One more asks for ${ckb(oneMore)}: a tiny bit more, so that the two can be told apart and both get paid.`,
  };
}

/** Who'll be asked, by what the rules say of the group with this request in it. */
export function toldWords(request: Request | undefined, answer: Answer, { people }: Scene): Words {
  const asked = request?.turn?.asked.map(({ seat }) => seat) ?? [];
  const backup = request?.turn?.backup.map(({ seat }) => seat) ?? [];
  if (asked.length === 0) return ["Everybody in the group sees it here."];
  const signs = asked.length === 1 && !people.isMe(asked[0] ?? -1) ? "is" : "are";
  const [first, ...rest] = asked;
  const names = first !== undefined && rest.length === 0 ? people.Who(first) : people.all(asked);
  const start = asked.every(people.isMe) ? (["You"] as Words) : names;
  const others = backup.length === 0 ? [] : backup.length === 1 && backup.every(people.isMe) ? [" You're the backup."] : say` ${people.all(backup)} ${backup.length === 1 ? "is" : "are"} the backup.`;
  const { threshold, public_key_hashes: all } = answer.group.config;
  const need = threshold === 1 ? "one of those who can sign has" : threshold === all.length ? "everybody who can sign has" : `${threshold} of the ${all.length} who can sign have`;
  return say`${start} ${signs} asked to check it and sign.${others} Nothing moves until ${need} done so.`;
}

/** Everything that whoever asks should see before anybody else does. */
export function lookWords(typed: Typed, draft: string, can: CanAsk, tried: Answer, scene: Scene): Look {
  const { answer, when, facts } = scene;
  const { purpose, payee, amount, recipient, note: their, link, due } = typed;
  const before = beforeWords(can.paidBefore, when);
  const asked = can.askedBefore.flatMap(({ request, samePayee }) => {
    const other = answer.requests.find(({ id }) => id === request);
    // Of one request with several versions, only the latest.
    return other === undefined || other.correctedBy.length > 0 ? [] : [{ other, samePayee }];
  });
  const row = (name: string, text: Words) => ({ name, text });
  const troubles = facts.troubles.filter(({ about }) => about === "clock" || about === "relays");
  return {
    outcome: "look",
    draft,
    title: `Pay ${ckb(amount)}`,
    address: addressOf(payee),
    rows: [
      row("What for", [theirs(purpose, LIMITS.purpose)]),
      ...(recipient === undefined ? [] : [row("Who gets it", [theirs(recipient, LIMITS.recipient)])]),
      ...(link === undefined ? [] : [row("Link to their own post", [theirs(link, LIMITS.link)])]),
      ...(due === undefined ? [] : [row("Needed by", [when.date(due).text])]),
      ...(their === undefined ? [] : [row("Note", say`“${theirs(their, LIMITS.note)}”`)]),
    ],
    says: [
      ...troubles.map(({ sentence }) => careful([sentence])),
      before.isNew ? careful([`${before.text}. The signers will be asked to check it.`]) : note([`${before.text}.`]),
      ...asked.slice(0, 5).map(({ other, samePayee }) => careful(say`${samePayee ? "This address" : "This link"} was in another request: ${otherWords(other, scene)}.`)),
      ...(can.now === null ? [] : [careful([`It can be asked for, but not be paid yet. ${hindranceText(can.now)}`])]),
    ],
    told: toldWords(tried.requests.find(({ id }) => id === draft), tried, scene),
  };
}

/** The reason that somebody gives. A no needs one: without it, nobody knows what to do next. */
export function readWhy(typed: string, isNeeded: boolean): { readonly why: string } | Mistakes<"why"> {
  const { text, mistake } = lineIn(typed, LIMITS.why, isNeeded ? "Say why, in a few words. Whoever asked needs it to go on." : undefined);
  return mistake === undefined ? { why: text } : { outcome: "mistakes", fields: { why: mistake } };
}
