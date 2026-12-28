// What the rules take, and what they answer. Everything that a screen, the chat or the program's own loop may say or do
// about the group is in the answer, so that nobody else has to work anything out.
//
// People are named by their seat: `members[seat]` has the name. Times are in milliseconds. A time on an item is what
// whoever wrote it says, so it's never shown as later than now, and no rule depends on it. A time on a block is the
// chain's own. Amounts are in shannons.

import type { LiveCell } from "../engine/cells.ts";
import type { PaymentRequest } from "../engine/request.ts";
import type { Hex, MultisigConfig, OutPoint, RawTransaction, Script } from "../engine/sheet.ts";
import type { Item, Newer } from "./items.ts";
import type { Block, NodeSays } from "./path.ts";
import type { Why } from "./reasons.ts";
import type { Checked, Engine } from "./signatures.ts";
import type { Contents } from "./types.ts";

// What goes in.

/** Who this program is, and what only its member can say. */
export interface Me {
  /** The program's message key. */
  readonly key: string;
  /** The hash of the key that this member's wallet signs with. Null without one. */
  readonly signer: Hex | null;
  /** The payments of which this member said: "that was by hand". */
  readonly byHand: readonly Hex[];
}

/** A cell that both nodes say isn't there, though nothing on the chain has spent it. */
export interface Missing {
  readonly cell: OutPoint;
  /** The first block with which it was missing, and it was in every look since. */
  readonly since: bigint;
}

export interface Known {
  /** The group's id: that of its very first item. */
  readonly group: string;
  /** What `readItem` gave, in any order, and maybe more than once. */
  readonly items: readonly (Item | Newer)[];
  /** What each of the two nodes says. Null for one that's silent. */
  readonly nodes: readonly [NodeSays | null, NodeSays | null];
  /** Transactions, by their hashes, that the program already has. It fetches those that the answer names in `wanted`. */
  readonly transactions: ReadonlyMap<Hex, RawTransaction>;
  readonly me: Me;
  /** What the last answer said to remember. Nothing at the very first look. */
  readonly missing: readonly Missing[];
  /**
   * What came out for each signature, by the id of its item. It's filled in here, and it only saves time: the answer is
   * the same without it. It may be kept for as long as the program runs, for one group.
   */
  readonly checked?: Map<string, Checked>;
  /** For tests that play thousands of groups. */
  readonly engine?: Engine;
}

// What comes out: the group.

/** Somebody's place in the group, and the programs that speak for it. */
export interface Member {
  /** Its place in the list of seats, which is what an item names it by. */
  readonly seat: number;
  readonly name: string;
  /** What it was called in earlier versions of the group, if that was something else. No rule asks for it. */
  readonly before?: readonly string[];
  /** The hash of the key that signs for it. Null for a seat that can only ask. */
  readonly signer: Hex | null;
  /** How the group's chat knows this person. */
  readonly chat: string | null;
  /** The message keys of its programs. None: nobody has joined yet, or they were all taken out. */
  readonly keys: readonly string[];
}

export interface Group {
  readonly id: string;
  readonly name: string;
  /** Where its money lies, as an address. */
  readonly address: string;
  readonly lock: Script;
  /** Its members' keys, how many have to sign, and which ones in any case. */
  readonly config: MultisigConfig;
  readonly relays: readonly string[];
  /** A link to its chat. */
  readonly chat: string | null;
  /** When the chat got this link in place of another one, as the program says that did it. Null: it's the first one, or there's none. */
  readonly chatSince: number | null;
  /** The message key of the program that set it up: the only one that lets others in and takes them out. */
  readonly creator: string;
  readonly members: readonly Member[];
  /** The message keys that were taken out. */
  readonly removed: readonly string[];
  /** The message keys with as many items as one can have: no more of them are taken. */
  readonly full: readonly string[];
}

// What comes out: a request.

/**
 * Landed: paid, and so deep in the chain that it stays. Taken back: whoever asked says so. Corrected: a later version
 * takes its place. Refused: so many said no that those who are left aren't enough. Over: the money that it started from
 * is gone, for every version of it, so whoever still wants it asks anew. Open: everything else.
 */
export type State = "open" | "refused" | "over" | "landed" | "taken back" | "corrected";

/** A signature that was checked. */
export interface Signed {
  readonly seat: number;
  readonly signer: Hex;
  /** When they signed, as their program says. */
  readonly time: number;
}

/** A no, with its reason. From whoever asked, it takes the request back. */
export interface No {
  readonly seat: number;
  readonly time: number;
  readonly why: string | null;
}

export interface Refusal extends No {
  readonly signer: Hex;
  /** False if the same member's signature is on a payment that can still land: then that counts. */
  readonly counts: boolean;
}

/** The payment that's being signed. */
export interface Signing {
  readonly payment: Hex;
  /** What it spends, in its order: with these, `rebuild` makes it again. */
  readonly cells: readonly OutPoint[];
  readonly signed: readonly Signed[];
  /** Whether that's enough. Then it's sent, unless the request's state or `heldBy` is against it. */
  readonly isComplete: boolean;
  /**
   * Another payment for the same request, because of which this one isn't sent though it has enough signatures. It's on
   * the chain already, or it's for a version that starts from other money and has enough signatures too: then both
   * could land.
   */
  readonly heldBy: Hex | null;
}

/** The payment on the chain that has paid a request, whoever made it. */
export interface Paid {
  readonly payment: Hex;
  readonly block: Block;
  /** How many blocks lie on top of that one, by the node that's further behind. It stays from `DEPTH`, 24, on. */
  readonly depth: bigint;
  /** Whether both nodes have it, in the same block. */
  readonly byBoth: boolean;
  /** Both do, and it's so deep that it stays: that's "landed", and nothing else is. */
  readonly isSettled: boolean;
  /** Which version of the request it paid. */
  readonly version: string;
  /** Other requests that the same payment has ended: whoever still needs one of them asks again. */
  readonly together: readonly string[];
  /** Those whose signatures on it are here. There can be fewer than it took: the last one comes a little later. */
  readonly signed: readonly Signed[];
}

/** Since when somebody is asked to sign, and who says so. */
export interface Since {
  readonly time: number;
  /**
   * What began it: the request, by the word of whoever asked; the block of a payment that came first, by the chain; or
   * somebody's no, by their own word.
   */
  readonly from: "request" | "block" | "refusal";
  /** Whose word it is. Null for the chain's. */
  readonly seat: number | null;
}

export interface Turn {
  /** Those who are asked to sign now: as many as are still needed, the same ones on every member's screen. */
  readonly asked: readonly { readonly seat: number; readonly signer: Hex; readonly since: Since }[];
  /** Those who can sign as well, and take the place of one who refuses. */
  readonly backup: readonly { readonly seat: number; readonly signer: Hex }[];
  /** This program's own member. Null: nothing is expected of them. */
  readonly me: "asked" | "backup" | null;
}

/** What this program's member can do for a request now. */
export type Offer = Sign | Build | Waiting | Explain;

/** Sign what others have signed: `rebuild` makes it from the request and these cells. */
export interface Sign {
  readonly do: "sign";
  readonly payment: Hex;
  /** For the engine: its `first` is the cell where the path stands. */
  readonly request: PaymentRequest;
  readonly cells: readonly OutPoint[];
}

/** Sign first: `build` makes the payment from the request and these cells, with the transactions that made them. */
export interface Build {
  readonly do: "build";
  readonly request: PaymentRequest;
  readonly cells: readonly LiveCell[];
}

/** Nothing for now. */
export interface Waiting extends Why {
  readonly do: "wait";
  /** The number of the block with which it goes on. Null if that depends on something else. */
  readonly block: bigint | null;
}

/** Nothing until somebody has looked: the answer's `unexplained` says more about each of these payments. */
export interface Explain {
  readonly do: "explain";
  readonly payments: readonly Hex[];
}

/** One version of a request. */
export interface Request {
  readonly id: string;
  /** Everything that was asked, with the texts. They're somebody's own words, and nothing in them was checked. */
  readonly content: Contents["request"];
  /** Who asked, and when, as they say. */
  readonly seat: number;
  readonly time: number;
  /** The message key of the program that wrote it: the only one that can correct it. */
  readonly key: string;
  /** The id of the first version, which is the same in all of them. */
  readonly story: string;
  /** The versions that take the place of this one, the latest last. */
  readonly correctedBy: readonly string[];
  /**
   * If it's open: the other open requests that its payment would end too, the lowest id first. They're for the same
   * payee and the same amount, and their next payment has to spend the same cell, so only one of them can land. Mostly
   * it's the very same payment that's offered for each, also to somebody who has signed it for one of them.
   */
  readonly sameAs: readonly string[];
  readonly state: State;
  readonly takenBack: No | null;
  /** Every no of somebody who could sign, the oldest first. */
  readonly refusals: readonly Refusal[];
  /** The payment that others have signed and that can still land. Null: whoever signs first makes a new one. */
  readonly signing: Signing | null;
  /** How many signatures are still missing. None once something on the chain has paid it. */
  readonly missing: number;
  /** Null when nobody is asked: the request isn't open any more, or something on the chain has paid it. */
  readonly turn: Turn | null;
  /** Set as soon as one node has it in a block. The state is "landed" only once it's settled. */
  readonly paid: Paid | null;
  /**
   * True if a payment for it has enough signatures and can land, though the request is taken back, corrected or landed
   * already. This program doesn't send it, but it can't stop it either.
   */
  readonly canStillLand: boolean;
  /**
   * The last payment that came before this request's own and spent the money that it would have spent. Signatures from
   * before it are for nothing, and everybody signs anew.
   */
  readonly cameFirst: { readonly payment: Hex; readonly block: Block } | null;
  /** Null: there's nothing that this member could do, or they've signed. */
  readonly offer: Offer | null;
}

// What comes out: everything else.

/** A payment out of the group's money that no signature here explains, at a place where an open request had to look. */
export interface Unexplained {
  readonly payment: Hex;
  readonly block: Block;
  readonly depth: bigint;
  readonly byBoth: boolean;
  /** Whom it paid, and how much, without what came back to the group. */
  readonly paid: readonly { readonly address: string; readonly amount: bigint }[];
  /** The requests that checked signatures for it name, and why none of them explains it. */
  readonly named: readonly (Why & { readonly request: string; readonly signed: readonly Signed[] })[];
  /** The open requests that wait for an explanation. */
  readonly stops: readonly string[];
}

/** A payment with enough signatures that isn't in a block yet: `finished` makes the transaction. */
export interface ToSend {
  readonly payment: Hex;
  /** The version of the request that it's for. */
  readonly version: string;
  readonly request: PaymentRequest;
  readonly cells: readonly OutPoint[];
  readonly signatures: readonly { readonly signer: Hex; readonly signature: Hex }[];
}

/** An item that counts for nothing here, and why. */
export interface Ignored extends Why {
  readonly id: string;
  /** Whose no it was, and to which request, if it doesn't count because their computer was taken out. */
  readonly no?: { readonly seat: number; readonly request: string };
}

export interface Answer {
  readonly outcome: "worked out";
  readonly group: Group;
  readonly me: {
    /** Null as long as this program isn't let in. */
    readonly seat: number | null;
    /** This program was taken out of the group: nothing is offered here any more. */
    readonly isRemoved: boolean;
    /** Whether the group's lock takes this member's signature. */
    readonly canSign: boolean;
  };
  readonly nodes: {
    /** How many of the two have answered. With one, everything but "landed" and "over" can be said. */
    readonly answered: 0 | 1 | 2;
    /** The newest block, by the one that's further behind. Null if none has answered. */
    readonly tip: bigint | null;
  };
  /** The group's money, as far as every node that has answered lists it: the least that they agree on. Null if none has. */
  readonly balance: bigint | null;
  /**
   * Every version of every request that counts. The open ones first, those with the most signatures before the others,
   * then the lower id. Then what was refused, what's over, what has landed (the newest first), taken back, corrected.
   */
  readonly requests: readonly Request[];
  readonly unexplained: readonly Unexplained[];
  readonly send: readonly ToSend[];
  /**
   * Transactions without which a signature can't be checked, or a payment that's offered or complete can't be made:
   * fetch them, and ask again.
   */
  readonly wanted: readonly Hex[];
  /** What to hand in as `missing` at the next look. */
  readonly remember: readonly Missing[];
  /** The items that count for nothing, the lowest id first. They're kept and passed on all the same. */
  readonly ignored: readonly Ignored[];
}

/** The group's very first item isn't here yet, or this program failed. */
export interface NoAnswer extends Why {
  readonly outcome: "can't";
}

// Before somebody asks.

/** What somebody wants to ask for, before anybody else hears of it. */
export interface Wish {
  readonly payee: string;
  readonly amount: bigint;
  readonly link: string | null;
  /** The request of one's own that this is a correction of, by the id of any version. Null for a new one. */
  readonly corrects: string | null;
}

/** A payment that gave something to an address. */
export interface PaidBefore {
  readonly payment: Hex;
  readonly block: Block;
  readonly depth: bigint;
  /** Whether both nodes have it, in the same block. */
  readonly byBoth: boolean;
  /** What the address got from it. */
  readonly amount: bigint;
}

/**
 * Something with the same payee and the same amount: one payment would end both, so whoever asks says whether it's the
 * same or one more. It's another request, or a payment that's on the chain already.
 */
export type Same = { readonly request: string } | { readonly payment: Hex };

/** What the item has to say, and what whoever asks has to see before they send it. */
export interface CanAsk {
  readonly outcome: "can ask";
  /** For the item: the cell that this request starts from, and all earlier versions of it. */
  readonly first: OutPoint;
  readonly earlier: readonly string[];
  /** If there's anything in here, ask: "The same, or one more?" */
  readonly same: readonly Same[];
  /** For one more: the next amount that none of them has. */
  readonly oneMore: bigint;
  /** What the group has paid this address, the newest first. Nothing: this would be the first payment to it. */
  readonly paidBefore: readonly PaidBefore[];
  /** The requests that asked for the same payee or named the same link, the lowest id first. */
  readonly askedBefore: readonly { readonly request: string; readonly samePayee: boolean; readonly sameLink: boolean }[];
  /**
   * Why it couldn't be paid at this moment, if that's so: not enough money, or too new. Then `block` is the number of
   * the one with which it could, if that's known. It can be asked all the same.
   */
  readonly now: (Why & { readonly block: bigint | null }) | null;
}

/** Not at this moment: one of the nodes is silent, or they don't agree. */
export interface CantAskYet extends Why {
  readonly outcome: "wait";
}
