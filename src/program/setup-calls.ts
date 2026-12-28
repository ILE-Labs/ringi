// Everything that a page can ask about the groups on this computer: setting one up, letting people in, joining with a line,
// and whether it's the same group as in Neuron. What comes back is as in `calls.ts`: plain data, all of it finished, and the
// page works nothing out.
//
// Each call is a POST to /api/<its name>, as the others are. Only `settings` sends a file. `setup.ts` answers them. The
// calls in `calls.ts` are about one group, and its id stands in the address: /api/view?group=<id>.

import type { Address } from "../words/index.ts";
import type { Calls, Done, Mistakes, No, Say, Words } from "./calls.ts";

/** Nothing has to be said with this question. */
export type Nothing = Readonly<Record<never, never>>;

export interface OfGroup {
  /** The group's id, as `groups` gives it. */
  readonly group: string;
}

// The groups on this computer.

export interface Groups {
  readonly outcome: "groups";
  readonly groups: readonly GroupCard[];
  /** The form for a new one before anybody has typed, with the relays that most groups take. */
  readonly form: GroupForm;
}

export interface GroupCard extends OfGroup {
  readonly name: Words;
  /** "You are Kai", "Waiting for Lin's Ringi", or what else there is to know of it. */
  readonly me: Words;
  /** This Ringi is in the group, or was. Otherwise it's joining it, and there's nothing to see but `people`. */
  readonly isIn: boolean;
  readonly says: readonly Say[];
}

// Setting one up.

/** Somebody who is to be in the group, as it was typed. */
export interface PersonForm {
  readonly name: string;
  /** Their address in Neuron: they sign with its key. Null for somebody who has no key and can only ask. */
  readonly address: string | null;
  /** Their number in the group's chat, so that the chat can call them. May be empty. */
  readonly chat: string;
}

/** Which of CKB's locks holds the group's money: the one that Neuron makes today, or the one from before. */
export type GroupLock = "multisig-v2" | "multisig-genesis";

/** A group, as it was typed. */
export interface GroupForm {
  readonly name: string;
  /** Everybody, in their places. They keep these for good. The signers' order makes the address: another order, another group. */
  readonly people: readonly PersonForm[];
  /** How many have to sign: "2". */
  readonly threshold: string;
  /** So many signers, from the top, have to sign in any case. 0, unless a settings file says otherwise. */
  readonly first: number;
  /** As Ringi gave it with the form. */
  readonly lock: GroupLock;
  /** Which of them you are: the place in `people`. Null as long as nobody has said it. */
  readonly me: number | null;
  /** The address of the webhook by which Ringi writes into the group's chat. May be empty. */
  readonly chat: string;
  /** The relays' addresses, with spaces or line breaks between them. */
  readonly relays: string;
}

/** What was found in a settings file. */
export interface Settings {
  readonly outcome: "settings";
  readonly groups: readonly FoundGroup[];
}

export interface FoundGroup {
  /** What Neuron calls it. Empty if it has no name there. */
  readonly name: Words;
  /** "2 of 3 sign" */
  readonly rule: Words;
  readonly address: Address | null;
  /** All that the file knows. The names are missing, and which of them you are. Null if Ringi can't have this group. */
  readonly form: GroupForm | null;
  /** The addresses of those in the form, in their places, as their Neuron shows them. */
  readonly addresses: readonly Address[];
  /** Why it can't. */
  readonly why: Words;
}

/** What the group will be. Nothing was made yet. */
export interface Plan {
  readonly outcome: "plan";
  /** Stands for exactly this group. `setUp` makes it, and no other one. */
  readonly draft: string;
  readonly name: Words;
  readonly rule: Words;
  /** Where the group's money will lie. */
  readonly address: Address;
  readonly people: readonly Pick<Person, "name" | "what" | "address">[];
  readonly says: readonly Say[];
}

/** Mistakes in a form for a whole group, each for its own field. Nothing was made or changed. */
export interface GroupMistakes<Field extends string = "name" | "people" | "threshold" | "me" | "chat" | "relays", Each extends string = keyof PersonForm> {
  readonly outcome: "mistakes";
  readonly fields: Readonly<Partial<Record<Field, string>>>;
  /** For each person, in their places. */
  readonly people: readonly Readonly<Partial<Record<Each, string>>>[];
}

export type Planned = Plan | GroupMistakes | No;

/** The group is on this computer now. The same press a second time gives the same answer, and does nothing. */
export interface Here extends OfGroup {
  readonly outcome: "here";
}

/** The settings file, for a Neuron that doesn't know the group yet. The page saves it where its browser saves files. */
export interface ForNeuron {
  readonly outcome: "file";
  readonly name: string;
  readonly text: string;
  /** What to press in Neuron, one line each. */
  readonly steps: readonly Words[];
}

// Who's in it.

export interface People {
  readonly outcome: "people";
  readonly name: Words;
  readonly rule: Words;
  /** "You are Kai" */
  readonly me: Words;
  readonly address: Address;
  /** 16 characters that everybody in this group has, and nobody in one that only looks like it. */
  readonly code: string;
  readonly says: readonly Say[];
  /** What to compare before anybody signs. Nothing for somebody without a key. */
  readonly proofs: readonly Proof[];
  readonly people: readonly Person[];
  /** The last four characters of the chat's webhook: whoever has all of it can write there. Null if there's none. */
  readonly chat: string | null;
  readonly relays: readonly string[];
  /** The form for a new version of the group. Null where that can't be made: only the computer that set it up can. */
  readonly change: ChangeForm | null;
}

/** A place in the group. */
export interface Person {
  readonly seat: number;
  readonly name: Words;
  /** The first letter of the name, for the seal. */
  readonly letter: string;
  /** "Signs", or "Can ask, and has no key" */
  readonly what: string;
  /** Their address in Neuron, if they sign. */
  readonly address: Address | null;
  /** "Not here yet", "Has a line that works until 10 Dec, 14:05", "Taken out 9 Dec, 10:02". Empty once they're in and nothing is under way. */
  readonly state: Words;
  /** Their computers that are in the group. */
  readonly computers: readonly Computer[];
  /** The button that makes a line for them. Null where that can't be done. */
  readonly invite: Words | null;
}

export interface Computer {
  /** For `takeOut`. */
  readonly key: string;
  /** "Joined 9 Dec, 10:02", "This computer, joined 9 Dec, 10:02" */
  readonly text: string;
  /** Null where it can't be taken out. */
  readonly takeOut: TakeOut | null;
}

/** Taking a computer out, in two presses. */
export interface TakeOut {
  /** The first one: it only asks. */
  readonly button: Words;
  /** What it does, and what it doesn't, to be read before the second one. */
  readonly says: readonly Say[];
  /** The second one, which does it, with the name in it. */
  readonly yes: Words;
}

/** Something to compare, once and for all: the addresses with Neuron, and the code with somebody else in the group. */
export interface Proof {
  readonly what: "own" | "group" | "code";
  /** "Your own address, from Neuron" */
  readonly title: string;
  /** Where it stands in Neuron, one line each. */
  readonly steps: readonly Words[];
  /** Whether it was compared, and what it's good for. */
  readonly text: string;
  readonly isDone: boolean;
}

export interface Compared {
  readonly outcome: "compared";
  readonly isSame: boolean;
  /** That it's the same, or what to do now. */
  readonly text: Words;
}

/** Lets one person in. */
export interface Invitation {
  readonly outcome: "line";
  /** To copy, for this one person alone. It's on the screen this once: Ringi doesn't keep it. */
  readonly line: string;
  readonly says: readonly Say[];
}

/** What can be changed in a group. Its lock and its signers can't: that would be another group. */
export interface ChangeForm {
  readonly name: string;
  /** Everybody, in their places. Whoever is added at the end has no key, and can ask. */
  readonly people: readonly Omit<PersonForm, "address">[];
  /** The address of another webhook. Null: the one that's there stays. Empty: none any more. */
  readonly chat: string | null;
}
export type ChangeMistakes = GroupMistakes<"name" | "people" | "chat", "name" | "chat">;

// Joining one.

/** A line was pasted here, and this Ringi isn't in the group yet. */
export interface Waiting {
  readonly outcome: "waiting";
  /** "Waiting for Lin's Ringi. It has to be open once." Or why the line doesn't work, and what to do. */
  readonly says: readonly Say[];
  /** Only another line helps now: the page has a field for it. */
  readonly needsLine: boolean;
}

// The calls.

export interface SetupCalls {
  readonly groups: (question: Nothing) => Promise<Groups | No>;
  /** Reads a settings file from Neuron or ckb-cli. Nothing of it is kept: each group in it comes back as a form. */
  readonly settings: (question: Nothing, file: Uint8Array) => Promise<Settings | No>;
  /** What the group would be, and what whoever sets it up has to know before. */
  readonly plan: (form: GroupForm) => Promise<Planned>;
  /** Makes the group. From then on this computer alone can let people in. */
  readonly setUp: (question: { readonly draft: string }) => Promise<Here | No>;
  readonly forNeuron: (question: OfGroup) => Promise<ForNeuron | No>;
  /** The page asks every few seconds, as it does with `view`. */
  readonly people: (question: OfGroup) => Promise<People | Waiting | No>;
  /** Compares what was pasted or typed with the group, and keeps in mind that it's the same. For the code, `address` is the code. */
  readonly compare: (question: OfGroup & { readonly what: Proof["what"]; readonly address: string }) => Promise<Compared | Mistakes<"address"> | No>;
  /** Makes a line for somebody. One from before that nobody has used is worth nothing from then on. */
  readonly invite: (question: OfGroup & { readonly seat: number }) => Promise<Invitation | No>;
  readonly takeOut: (question: OfGroup & { readonly key: string }) => Promise<Done | No>;
  /** Makes a new version of the group. */
  readonly change: (question: OfGroup & { readonly form: ChangeForm }) => Promise<Done | ChangeMistakes | No>;
  /** Pastes a line. A newer one for the same group takes the place of the one before. */
  readonly join: (question: { readonly line: string }) => Promise<Here | Mistakes<"line"> | No>;
}

/** All that any page can ask. */
export type AllCalls = Calls & SetupCalls;

/** Whom the pages ask. */
export interface Desks {
  readonly setup: SetupCalls;
  /** The one for this group. Null if there's no such group on this computer. */
  readonly of: (group: string) => Calls | null;
}
