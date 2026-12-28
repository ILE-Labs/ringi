// What the pages say about who's in a group: before it's made, and from then on.

import { encodeAddress } from "../../engine/address.ts";
import type { MultisigConfig, Script } from "../../engine/sheet.ts";
import { LIMITS } from "../../group/limits.ts";
import type { Membership } from "../../group/members.ts";
import type { Contents, Seat } from "../../group/types.ts";
import type { Say, Words } from "../../program/calls.ts";
import type { Computer, FoundGroup, GroupForm, Invitation, People, Person, Plan, Proof, TakeOut } from "../../program/setup-calls.ts";
import { addressOf } from "../group/address.ts";
import { ruleOf } from "../group/home.ts";
import { peopleOf, type People as Names } from "../group/people.ts";
import { listed, say, theirs } from "../group/text.ts";
import type { When } from "../group/when.ts";
import { codeOf } from "../../setup/code.ts";
import { memberAddresses, type Address } from "../parts.ts";

const note = (text: Words): Say => ({ tone: "note", text });
const careful = (text: Words): Say => ({ tone: "careful", text });

export const groupAddress = (lock: Script): Address => addressOf(encodeAddress(lock, "testnet"));

const ofSeat = ({ signer = null }: { readonly signer?: Seat["signer"] | null }): Pick<Person, "what" | "address"> => ({
  what: signer === null ? "Can ask, and has no key" : "Signs",
  address: signer === null ? null : (memberAddresses(signer, "testnet")[0] ?? null),
});

// Setting a group up.

/** Of a group in a settings file nobody has a name yet. */
function foundRule({ public_key_hashes: all, require_first_n: first, threshold }: MultisigConfig): Words {
  return [`${threshold} of ${all.length} sign${first === 0 ? "" : `, the first ${first === 1 ? "one" : first} of them in any case`}`];
}

/** One group of a settings file. `form` holds all that the file knows. */
export const foundWords = (name: string, { lock, config }: Pick<Contents["group"], "lock" | "config">, form: GroupForm): FoundGroup => ({
  name: name.trim() === "" ? [] : [theirs(name, LIMITS.name)],
  rule: foundRule(config),
  address: groupAddress(lock),
  form,
  addresses: config.public_key_hashes.flatMap((key) => memberAddresses(key, "testnet")),
  why: [],
});

/** Why Ringi can't have a group that stands in a settings file. */
const CANT_HAVE = {
  "settings.lock": "This group has a lock that Neuron doesn't know, so nobody could sign for it there.",
  "settings.mainnet": "This group is on mainnet, and this Ringi works on testnet only.",
  "settings.member": "One of the addresses in it isn't one person's, so nobody can sign with it.",
  "settings.same-key": "The same address stands in it twice, and one person can't sign for two.",
  "settings.threshold": "It needs more signatures than it has members.",
  "settings.numbers": "How many have to sign can't be right in this file: export it once more.",
  "settings.many": "This group has more than 20 members, and that's the most here.",
  "settings.changed": "These settings make another group than the file says. It was changed or damaged: export it once more.",
} as const;
export type CantHave = keyof typeof CANT_HAVE;

export const cantHave = (name: string, why: CantHave): FoundGroup => ({
  name: name.trim() === "" ? [] : [theirs(name, LIMITS.name)],
  rule: [],
  address: null,
  form: null,
  addresses: [],
  why: [CANT_HAVE[why]],
});

/** Whoever sets the group up reads it before, and finds it again beside the group. */
const onlyHere = (can: string): Words => [
  `Only this computer ${can} let people in and take them out. If it's ever gone, payments go on as before, and one of you can set the group up anew, with the same address.`,
];

/** `others`: the groups on this computer that have the same address. */
export function planWords({ name, lock, config, seats, chat }: Contents["group"], me: number, draft: string, others: readonly string[]): Plan {
  const members = seats.map((seat, i) => ({ ...seat, seat: i, signer: seat.signer ?? null, chat: null, keys: [] }));
  const people = peopleOf({ group: { members }, me: { seat: me } });
  return {
    outcome: "plan",
    draft,
    name: [theirs(name, LIMITS.name)],
    rule: ruleOf({ answer: { group: { config, members } }, people }),
    address: groupAddress(lock),
    people: seats.map((seat, i) => ({ name: i === me ? say`${people.name(i)}, that's you` : people.name(i), ...ofSeat(seat) })),
    says: [
      ...others.map((other) => careful(say`This Ringi has a group with this address already: ${theirs(other, LIMITS.name)}. What's asked for in one of them isn't seen in the other.`)),
      note([chat === undefined ? "Without a chat, everybody has to look into Ringi to see whose turn it is." : "Ringi writes into your group's chat on Discord whose turn it is."]),
      note(onlyHere("will be able to")),
    ],
  };
}

/**
 * Other groups on this computer have the same address, by their names. If one was set up anew after a loss, that's how it's
 * meant to be. Otherwise somebody else may have set it up: address, names and all can be known from outside.
 */
export const twinWords = (others: readonly string[]): Say =>
  careful(
    say`Another group on this computer has the same address: ${listed(others.map((name) => [theirs(name, LIMITS.name)]))}. What's asked for in one of them isn't seen in the other. If you haven't agreed with the others to set it up anew, somebody may be posing as them: ask them, and sign nothing in either until you know.`,
  );

/** What to press in Neuron v0.210, so that it knows the group. */
export const IMPORT: readonly Words[] = [
  ["In Neuron, choose “Tools”, then “Multisig Addresses”."],
  ["Press the arrow that points up, and choose this file. Neuron says “Imports succeeded 1, failed 0”."],
];

// Who's in it.

/** What this computer knows of who's in a group. */
export interface Crew {
  /** The group's id. */
  readonly id: string;
  readonly known: Membership;
  /** This Ringi's message key, and its place. Without one it's still waiting to be let in. */
  readonly me: string;
  readonly seat: number;
  /** The lines that would still let somebody in, each with its place and the time until which it works. */
  readonly lines: readonly { readonly seat: number; readonly until: number }[];
  /** What was compared with Neuron, and was the same. */
  readonly compared: ReadonlySet<Proof["what"]>;
}

/** Whoever set the group up, as sentences name them. Their own letter in can still be on its way. */
export function creatorIn({ creator, seats }: Pick<Membership, "creator" | "seats">, people: Pick<Names, "name">): Words {
  const seat = seats.get(creator);
  return seat === undefined ? ["whoever set the group up"] : people.name(seat);
}

/** "10 Dec, 14:05", for a time that's still to come. */
const momentOf = (time: number, when: (now: number) => When): string => when(time).moment(time);

/** What to compare, and where it stands in Neuron v0.210. `creator`: whoever set the group up, null if that's whoever reads this. */
function proofsOf(compared: Crew["compared"], creator: Words | null): Proof[] {
  const isDone = { own: compared.has("own"), group: compared.has("group"), code: compared.has("code") };
  return [
    {
      what: "own",
      title: "Your own address, from Neuron",
      steps: [
        say`In Neuron, choose “Receive”, and copy the address that ${creator === null ? "you've put in for yourself" : say`you gave to ${creator}`}.`,
        ["If Neuron shows a newer one there, yours is in the “Address Book”."],
      ],
      text: isDone.own ? "Compared: the group has your key." : "If the group had another one for you, you couldn't sign.",
      isDone: isDone.own,
    },
    {
      what: "group",
      title: "The group's address, from Neuron",
      steps: [
        ["In Neuron, choose “Tools”, then “Multisig Addresses”. If your group isn't there, save the file for Neuron first."],
        ["In the line of your group, press “More”, then “Info”. Point at the long address there, and press the sign for copying."],
      ],
      text: isDone.group ? "Compared: Neuron has the same group." : "Do this before any money goes there. If Neuron had another one, you'd sign for a group that you don't know.",
      isDone: isDone.group,
    },
    {
      what: "code",
      title: "The group's code",
      steps: [],
      text: isDone.code ? "Compared: somebody else is in the same group." : "Not compared yet.",
      isDone: isDone.code,
    },
  ];
}

export function peopleWords({ id, known, me, seat, lines, compared }: Crew, when: (now: number) => When, now: number): People {
  const { group, members, creator, items, seats } = known;
  const isRemoved = known.removed.includes(me);
  const isCreator = me === creator;
  const people = peopleOf({ group: { members }, me: { seat } });
  const today = when(now);
  const joined = new Map(items.flatMap((item) => (item.type === "joined" ? [[item.content.key, item.time] as const] : [])).toSorted((a, b) => b[1] - a[1]));

  const versions = items.filter((item) => item.type === "group");
  const gone = items.filter((item) => item.type === "removed");
  /** Those who were taken out, and still know the link that's used now. */
  const knows = gone.filter(({ time }) => group.chat !== undefined && versions.some((each) => each.time <= time && each.content.chat === group.chat));
  /** When the last computer of somebody who has none any more was taken out. */
  const goneFrom = (seat: number): number | null => gone.reduce<number | null>((last, { content: { key }, time }) => (seats.get(key) === seat ? Math.max(last ?? 0, time) : last), null);

  /** The line for this place that nobody has used yet ends with it. */
  const lineEnds = (seat: number, whom: Words): Say[] => (lines.some((line) => line.seat === seat) ? [note(say`The line for ${whom} that nobody has used yet won't work any more.`)] : []);
  /** Taking out the only computer that somebody has here: then they're out themselves. It's the one press here that hurts somebody. */
  const takeSomebodyOut = (seat: number): TakeOut => {
    const name = people.name(seat);
    return {
      button: say`Take ${name} out`,
      says: [
        note(say`${name}'s Ringi gets nothing new from then on, and nothing that it writes counts any more. What it has sent until now still counts, and what ${name} has read stays with ${name}.`),
        ...((members[seat]?.signer ?? null) !== null
          ? [careful(say`${name} can still sign in Neuron: the key is in the group's address, not in Ringi. Whoever wants it out needs a new group, with a new address.`)]
          : []),
        ...(group.chat === undefined ? [] : [careful(say`${name} still has the link to the group's chat, and can write there. In Discord, make a new one afterwards, and put it in here.`)]),
        ...lineEnds(seat, name),
      ],
      yes: say`Yes, take ${name} out`,
    };
  };
  /** Taking out one computer of somebody who stays in the group: it's lost, or somebody else has it now. */
  const takeComputerOut = (seat: number): TakeOut => {
    const name = people.name(seat);
    const [its, whom, yes]: [Words, Words, Words] = people.isMe(seat)
      ? [["Your other computer"], ["you"], ["Yes, take your other computer out"]]
      : [say`This computer of ${name}'s`, name, say`Yes, take this computer of ${name}'s out`];
    return {
      button: ["Take this computer out"],
      says: [
        note(say`${its} gets nothing new from then on, and nothing that it writes counts any more. What it has sent until now still counts, and what was read on it stays there.`),
        ...(group.chat === undefined
          ? []
          : [careful(say`Whoever has this computer still has the link to the group's chat, and can write there. If that isn't ${whom} any more, make a new one in Discord afterwards, and put it in here.`)]),
        ...lineEnds(seat, whom),
      ],
      yes,
    };
  };

  const computer = (key: string, seat: number, isLast: boolean): Computer => {
    const time = today.moment(joined.get(key) ?? 0);
    const what = key === creator ? "set the group up" : "joined";
    return {
      key,
      text: key === me ? `This computer, ${what} ${time}` : `${what.replace(/^./, (first) => first.toUpperCase())} ${time}`,
      takeOut: !isCreator || key === creator ? null : isLast ? takeSomebodyOut(seat) : takeComputerOut(seat),
    };
  };
  const signs = (members[seat]?.signer ?? null) !== null;
  /** Whoever reads this has set the group up, on this computer or on another one. */
  const isOwn = seats.get(creator) === seat;
  const elsewhere = seats.get(creator) === undefined ? ["the Ringi that set the group up"] : isOwn ? ["the computer on which you've set the group up"] : say`${creatorIn(known, people)}'s Ringi`;
  const stateOf = (seat: number, keys: readonly string[]): Words => {
    const line = lines.find((each) => each.seat === seat);
    const time = goneFrom(seat);
    if (line !== undefined) return [`Has a line that works until ${momentOf(line.until, when)}`];
    return keys.length > 0 ? [] : [time === null ? "Not here yet" : `Taken out ${today.moment(time)}`];
  };
  /** Somebody has no computer in the group yet, and no line that lets one in. */
  const isMissing = members.some(({ seat, keys }) => keys.length === 0 && goneFrom(seat) === null && !lines.some((line) => line.seat === seat));
  return {
    outcome: "people",
    name: [theirs(group.name, LIMITS.name)],
    rule: ruleOf({ answer: { group: { config: group.config, members } }, people }),
    me: isRemoved ? say`You were ${people.name(seat)}` : say`You are ${people.name(seat)}`,
    address: groupAddress(group.lock),
    code: codeOf(id),
    says: [
      ...(isRemoved ? [careful(["This Ringi was taken out of the group. Nothing can be asked for or signed here any more."])] : []),
      ...(isCreator && isMissing ? [note(["Whoever isn't here yet needs a line from you: make it here, and send it to them. They paste it into Ringi on their own computer."])] : []),
      ...(isCreator && knows.length > 0
        ? [careful(["Somebody whose Ringi was taken out still knows the link to the group's chat, and can write there. In Discord, delete that webhook, make a new one, and put it in here."])]
        : []),
      ...(isCreator && gone.length > 0 ? [note(["Whoever was taken out also knows the group's relays. There they can see when the group does something, and not what."])] : []),
      note(isCreator ? onlyHere("can") : say`Only ${elsewhere} can let people in and take them out.`),
    ],
    proofs: signs && !isRemoved ? proofsOf(compared, isOwn ? null : creatorIn(known, people)) : [],
    people: members.map(({ seat, signer, keys }): Person => {
      const name = people.name(seat);
      return {
        seat,
        name,
        letter: people.letter(seat),
        ...ofSeat({ signer }),
        state: stateOf(seat, keys),
        computers: keys.toSorted((a, b) => (joined.get(a) ?? 0) - (joined.get(b) ?? 0)).map((key) => computer(key, seat, keys.length === 1)),
        invite: !isCreator ? null : keys.length === 0 ? say`Make a line for ${name}` : say`Make a line for another computer of ${people.isMe(seat) ? "yours" : say`${name}'s`}`,
      };
    }),
    chat: group.chat?.slice(-4) ?? null,
    relays: group.relays,
    change: isCreator ? { name: group.name, people: members.map(({ name, chat }) => ({ name, chat: chat ?? "" })), chat: null } : null,
  };
}

/** The line itself, for the one person that it lets in. `isAnother`: there was one for them already, and nobody had used it. */
export function invitationWords(line: string, name: Words, { signs, isAnother }: { readonly signs: boolean; readonly isAnother: boolean }, until: number, when: (now: number) => When): Invitation {
  return {
    outcome: "line",
    line,
    says: [
      careful(
        say`Send it to ${name} alone, where nobody else reads it: whoever pastes it first gets ${name}'s place. They could read everything, and ask for payments as ${name}.${signs ? " They couldn't sign: that takes the key in Neuron." : ""}`,
      ),
      ...(isAnother ? [note(say`The line from before doesn't work any more: send ${name} this one.`)] : []),
      note([`It works once, until ${momentOf(until, when)}. Ringi doesn't keep it, so copy it now. If it gets lost, make another one.`]),
    ],
  };
}
