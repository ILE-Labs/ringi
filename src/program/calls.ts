// Everything that the group's page can ask the program behind it, and what comes back. Plain data only, and all of it
// finished: the words, the order, what may be pressed. The page puts it on the screen and works nothing out.
//
// Each call is a POST to /api/<its name>, with its question as JSON, under the same rules as every other request
// (server.ts). Only `load` sends a file, and names the payment in the address: /api/load?request=<id>.
//
// `desk.ts` answers these calls, with the help of the program that runs the group (`group.ts`).

import type { Address, PaymentWords } from "../words/index.ts";

/** Text for the screen. What a person wrote stands apart from Ringi's own words, so that it's shown as theirs. */
export type Words = readonly (string | Theirs)[];

export interface Theirs {
  readonly theirs: string;
}

/** `stop`: don't go on. `careful`: something to find out or to agree to first. `note`: good to know. */
export interface Say {
  readonly tone: "stop" | "careful" | "note";
  readonly text: Words;
}

/** It didn't work: what happened, and what to do. */
export interface No {
  readonly outcome: "no";
  readonly text: Words;
}

/** Mistakes in what was typed, each for its own field, in words that say what to do. Nothing was sent. */
export interface Mistakes<Field extends string> {
  readonly outcome: "mistakes";
  readonly fields: Readonly<Partial<Record<Field, string>>>;
}

export interface Done {
  readonly outcome: "done";
}

// Everything there is to see.

export interface View {
  readonly outcome: "view";
  /** The group's name. */
  readonly group: Words;
  /** "2 of 3 sign" */
  readonly rule: Words;
  /** "You are Lin" */
  readonly me: Words;
  readonly fresh: Fresh;
  /** What everybody here has to know first: this Ringi was taken out of the group, no relay can be reached. */
  readonly says: readonly Say[];
  readonly alarms: readonly Alarm[];
  /** "Your turn", "Waiting for others", "Landed", "Ended without a payment", in this order. */
  readonly blocks: readonly Block[];
  /** "In the wallet: 12,400,000 CKB" */
  readonly balance: string;
  /** Whether this member can ask for a payment. */
  readonly canAsk: boolean;
  /** The payment that the page has open, if it named one that's there. */
  readonly opened: Opened | null;
}

/** How new all of this is. */
export interface Fresh {
  /** When the chain was last looked at, as a time to read: "14:05", or "9 Dec, 14:05". Empty: not since the start. */
  readonly at: string;
  readonly isNow: boolean;
  /** "Up to date, 14:05", or "Not up to date since 14:05", and why. */
  readonly text: string;
}

export interface Block {
  readonly kind: "yours" | "unknown" | "others" | "landed" | "ended";
  readonly title: string;
  readonly cards: readonly Card[];
  /** What's said when there's no card, or when there are more than are listed here. */
  readonly note: string;
}

/** One payment in a list. Its one button opens it, and does nothing else. */
export interface Card {
  readonly request: string;
  readonly title: Words;
  /** What was asked for. When it has landed, that's also what was paid. */
  readonly amount: string;
  readonly to: Words;
  /** "New address" */
  readonly tags: readonly string[];
  readonly seals: readonly Seal[];
  readonly notes: readonly Words[];
  /** Only then does it get a check mark. */
  readonly isLanded: boolean;
  readonly button: string;
}

/** Somebody's place on the sheet: a red seal when they've signed, a dashed circle as long as they're missing. */
export interface Seal {
  readonly kind: "signed" | "asked" | "refused" | "free";
  /** The first letter of their name. Empty when the words are about several at once. */
  readonly letter: string;
  /** "Kai signed, 10 Dec": colour alone never says anything. */
  readonly text: Words;
}

/** A payment out of the group's money that nothing here explains. Somebody has to look before anything is signed. */
export interface Alarm {
  /** For `byHand`. */
  readonly payment: string;
  readonly title: string;
  readonly text: readonly Words[];
  readonly paid: readonly { readonly amount: string; readonly address: Address }[];
  /** The ways out, the likeliest first. One of them ends with `byHand`. */
  readonly ways: readonly { readonly title: string; readonly text: Words; readonly isByHand: boolean }[];
}

// One payment, opened.

export interface Opened {
  readonly request: string;
  /** What it's for, as in the list. */
  readonly title: Words;
  /** "Check before you sign", "Waiting for Sam", "Landed" */
  readonly heading: Words;
  /** Where it stands, and what's expected of whoever reads this. */
  readonly says: readonly Say[];
  /** The version of the same request that counts instead of this one, with the words for the button that opens it. */
  readonly instead: { readonly request: string; readonly button: string } | null;
  /** What the group has paid for it, once that's on the chain. */
  readonly paid: { readonly title: string; readonly address: Address } | null;
  readonly asked: Asked;
  /**
   * The payment that this member can sign now. Null for everybody else, also when others have signed it: they see what was
   * asked for, and who has signed.
   */
  readonly payment: Payment | null;
  /** Ringi is putting the payment together: ask again soon. */
  readonly isMaking: boolean;
  readonly neuron: AtNeuron | null;
  readonly seals: readonly Seal[];
  readonly story: readonly Step[];
  /** To copy into the group's chat for those whose turn it is: names, purpose and amount, and nothing to press. */
  readonly reminder: string | null;
  /** What this member hasn't compared yet, though they can sign now. The page has a way there, and nothing is in the way of signing. */
  readonly unproven: Words | null;
  readonly can: Can;
}

/** What whoever asked has written. Nobody has checked any of it. */
export interface Asked {
  /** "Written by Rui, not checked" */
  readonly title: Words;
  /** "Asked by Rui, 9 Dec, 10:02" */
  readonly by: Words;
  readonly rows: readonly { readonly name: string; readonly text: Words }[];
  /** Where they want the money, when there's no payment yet that says so itself. */
  readonly address: Address | null;
  /** The one link that there can be. It opens only after a press, and all of it is on the screen before. */
  readonly link: string | null;
}

/** The payment itself, as the check of its file reads it: nothing else says who gets how much, or what the fee is. */
export interface Payment {
  /** Stands for exactly this payment's files. "Sign in Neuron" hands it back, and nothing else gets written. */
  readonly shown: string;
  readonly words: PaymentWords;
  /** "First payment to this address", or "Paid 3 times before, last on 3 Dec" */
  readonly before: string;
  /** Whether both nodes know of no payment to this address: then the whole address has to be compared. */
  readonly isNew: boolean;
}

/** The file lies in "Sign here", and Ringi waits for the signature. */
export interface AtNeuron {
  readonly file: string;
  readonly folder: string;
  /** Neuron sends the payment itself, and saves no file that somebody could open here. */
  readonly isLast: boolean;
  /** One line each. The last signer presses something else than the others. */
  readonly steps: readonly NeuronStep[];
  /** That Ringi waits, and what was wrong with a file that Neuron has saved. */
  readonly says: readonly Say[];
}

/** What to press in Neuron, in the words that stand on its buttons. */
export interface NeuronStep {
  readonly text: string;
  /**
   * What Neuron has to show at this step, written as Neuron writes it, and taken from the payment itself. It's the last
   * place where somebody can notice that this isn't the payment that they've checked.
   */
  readonly shows: readonly { readonly address: string; readonly amount: string; readonly what: string }[];
  /** What to do if it shows something else. Empty when there's nothing to look at. */
  readonly otherwise: string;
}

/** One line of a payment's story. */
export interface Step {
  readonly kind: "asked" | "signed" | "refused" | "corrected" | "sent" | "block" | "landed" | "ended";
  /** The first letter of whoever did it. Empty when it was nobody in the group. */
  readonly letter: string;
  readonly text: Words;
  /** "9 Dec, 10:02". Empty when nobody can say. */
  readonly when: string;
  /** The reason that somebody gave, in their own words. */
  readonly why: Words;
}

/** What this member can do with it now. The page has a button for each, and no other one. */
export interface Can {
  /** Sign the `payment` in Neuron. */
  readonly sign: boolean;
  /** Say no, with the reason. */
  readonly refuse: boolean;
  /** Take back what they asked for. */
  readonly takeBack: boolean;
  readonly change: Change | null;
}

/** Correct a request, or ask for it anew when it's over. */
export interface Change {
  /** "Correct it", "Ask anew" */
  readonly button: string;
  /** The form, as it was filled in. */
  readonly form: Form;
  /** For `look`. */
  readonly corrects: string | null;
}

// Asking for a payment.

/** What was typed, letter by letter. */
export interface Form {
  readonly purpose: string;
  readonly recipient: string;
  readonly link: string;
  readonly payee: string;
  readonly amount: string;
  readonly due: string;
  readonly note: string;
}

export interface Wish {
  readonly form: Form;
  /** The request that this corrects. Null for a new one. */
  readonly corrects: string | null;
  /** The answer to "The same, or one more?" was "one more". */
  readonly isOneMore: boolean;
}

/** What the group will get. Nothing was sent yet. */
export interface Look {
  readonly outcome: "look";
  /** Stands for exactly this request. `ask` sends it, and nothing else. */
  readonly draft: string;
  /** "Pay 500,000 CKB" */
  readonly title: string;
  readonly address: Address;
  readonly rows: readonly { readonly name: string; readonly text: Words }[];
  readonly says: readonly Say[];
  /** Who'll be asked to sign, and who's the backup. */
  readonly told: Words;
}

/** One payment would end both: the same thing asked for twice, or one more? */
export interface Same {
  readonly outcome: "same";
  readonly text: Words;
  readonly others: readonly { readonly request: string | null; readonly text: Words }[];
  /** "One more: 100.00000001 CKB", and why there's one shannon more. */
  readonly oneMore: string;
}

export type Looked = Look | Same | Mistakes<keyof Form> | No;

/** It was sent. The same press a second time gives the same answer, and sends nothing. */
export interface Sent {
  readonly outcome: "asked";
  readonly request: string;
}

/** Something has changed since it was shown. Nothing was sent or written: this is how it looks now. */
export interface Changed<Now> {
  readonly outcome: "changed";
  readonly now: Now;
}

// The calls.

export interface Reason {
  readonly request: string;
  readonly why: string;
}

export interface Calls {
  /** The page asks every few seconds, and at once after each press. `open` is the payment that it shows. */
  readonly view: (question: { readonly open: string | null }) => Promise<View | No>;
  /** What would be sent, and what whoever asks has to know before. */
  readonly look: (wish: Wish) => Promise<Looked>;
  readonly ask: (question: { readonly draft: string }) => Promise<Sent | Changed<Looked> | No>;
  /** Says no, and why. */
  readonly refuse: (reason: Reason) => Promise<Done | Mistakes<"why"> | No>;
  readonly takeBack: (reason: Reason) => Promise<Done | Mistakes<"why"> | No>;
  /** "That was by hand": whatever paid it, no request of this group did. */
  readonly byHand: (question: { readonly payment: string }) => Promise<Done | No>;
  /** Writes the file for Neuron, if it's still the one that was shown. */
  readonly sign: (question: { readonly request: string; readonly shown: string }) => Promise<Done | Changed<null> | No>;
  /** The file that Neuron saved, by hand. */
  readonly load: (question: { readonly request: string }, file: Uint8Array) => Promise<Done | No>;
}
