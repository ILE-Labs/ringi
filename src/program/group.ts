// What the program that runs a group gives to the desk, which makes the page's calls out of it (`desk.ts`). The tests
// have a scripted one. Everything about what may be pressed, and when, is the desk's: whoever writes this part only
// says what's so, and does what it's told.

import type { Answer, Build, CanAsk, CantAskYet, NoAnswer, PaidBefore, Sign, Wish } from "../group/answer.ts";
import type { Item, Refusal, Written } from "../group/items.ts";
import type { Contents } from "../group/types.ts";
import type { Hex } from "../engine/sheet.ts";
import type { Proof } from "./setup-calls.ts";

/** Where everything stands, from the last look. Times are in milliseconds. */
export interface Facts {
  /**
   * What `workOut` says, put through `stillKnown` with the answer before (`known.ts`), so that nothing that was known
   * goes away while a node is silent. Straight after a start it's what the items say, without a word on whose turn it is.
   * Null: nothing has been worked out yet.
   */
  readonly answer: Answer | NoAnswer | null;
  /** When both nodes last answered. Null: not since the start. */
  readonly looked: number | null;
  /** When the other members' items were last asked for, and somebody answered. Null: not since the start. */
  readonly heard: number | null;
  /**
   * Whether everything was here, when they were last asked, that more than half of the group's relays have. One relay
   * alone may have lost it all, and it doesn't say so: then it looks as if the others had written nothing.
   */
  readonly isAllHere: boolean;
  /**
   * The payments that a node has and that aren't in a block yet, by their hash, each with the time when this program
   * first saw it there. Only these are called "sent". While no node answers, it stays as it was.
   */
  readonly sent: ReadonlyMap<Hex, number>;
  /** The requests that this very program has written: only here can they be corrected. */
  readonly own: ReadonlySet<string>;
  /**
   * The requests about which this program wrote something that no relay has given back yet: the request itself, a
   * signature or a no. So the others may not have it.
   */
  readonly onlyHere: ReadonlySet<string>;
  /** The files that lie in "Sign here" and wait for this member's signature. */
  readonly atNeuron: readonly AtNeuron[];
  /** What this member has compared with Neuron and with the others, as it is now. */
  readonly compared: ReadonlySet<Proof["what"]>;
  /** Whatever is in the way now, the worst first. Nothing: all is well. */
  readonly troubles: readonly Trouble[];
}

export interface Trouble {
  /**
   * Where it matters. `nodes`: one of the two doesn't answer, or neither. `relays`: none can be reached, so nothing that
   * this member does gets to the others. `clock`: this computer's clock is far off, so what's written now gets a wrong
   * time. `files`: some of this program's own files were damaged, as it found out at its start. `chat`: the group's chat
   * doesn't hear what it should.
   */
  readonly about: "nodes" | "relays" | "clock" | "files" | "chat";
  readonly reason: string;
  /** What's wrong, and what to do. The page shows it as it is. */
  readonly sentence: string;
}

export interface AtNeuron {
  readonly request: string;
  readonly payment: Hex;
  /** The file's name, and its folder as people find it. */
  readonly file: string;
  readonly folder: string;
  /** This member is the last one: Neuron sends the payment itself, and no file comes back. */
  readonly isLast: boolean;
  /** The files that Neuron saved and that don't hold the signature, with the Neuron part's reason: "file.unsigned". */
  readonly notes: readonly { readonly file: string; readonly reason: string }[];
}

/** Why something isn't possible: a reason that the words know, and its sentence for the case that they don't. */
export interface Cannot {
  readonly outcome: "can't";
  readonly reason: string;
  readonly sentence: string;
  /** The one command that puts it right, for a terminal on this computer, if there's one. */
  readonly repair?: string | null;
}

/** It's on this computer's disk, and it's still there after a crash. */
export interface Kept {
  readonly outcome: "kept";
}

export interface Made {
  readonly outcome: "made";
  /** The payment's hash. */
  readonly payment: Hex;
  /** Its Sigsheet file: this is what gets checked, and what the page shows. */
  readonly file: Uint8Array;
  /** The file for this member's Neuron, as `writeForNeuron` gives it. */
  readonly neuron: { readonly outcome: "written"; readonly file: Uint8Array; readonly last: boolean } | Cannot;
}

export interface GroupProgram {
  /** Asked every few seconds by every open page. It only hands out what's there. */
  readonly facts: () => Facts;

  // The rules, with everything that this program knows now.

  /** `beforeAsking` */
  readonly before: (wish: Wish) => CanAsk | CantAskYet | NoAnswer;
  /** `paidBefore`, the newest first. */
  readonly paidBefore: (address: string) => readonly PaidBefore[];
  /** `workOut` with this item among the others: that says who'll be asked, before anybody hears of it. */
  readonly tryOut: (item: Item) => Answer | NoAnswer;
  /** `writeItem` with this program's message key and its clock. Nothing is kept yet. */
  readonly write: <T extends "request" | "refused" | "told">(type: T, content: Contents[T]) => Written | Refusal;

  // What a press does. Each comes back when `facts` counts it in, so that the next press already knows of it. After a
  // press the page says what the answer here was, and nothing else: "kept" may only be said of what's on the disk.

  /** Keeps the item on the disk, and then gives it to the others. If it can't be kept, nobody gets it. */
  readonly add: (item: Written) => Promise<Kept | Cannot>;
  /** Keeps in mind that this payment was made by hand. */
  readonly byHand: (payment: Hex) => Promise<Kept | Cannot>;
  /**
   * Makes the payment that's offered, after both nodes were asked once more for every cell that it spends. The same
   * offer gives the same bytes. It writes nothing.
   */
  readonly make: (offer: Sign | Build) => Promise<Made | Cannot>;
  /**
   * Writes Neuron's file into "Sign here", and waits for the signature. The same one twice is still one file. Not when
   * the request has landed, was refused, corrected or taken back in the meantime.
   */
  readonly place: (request: string, made: Made) => Promise<{ readonly outcome: "placed" } | Cannot>;
  /**
   * Takes the signature out of a file that somebody chose by hand, exactly as if it had been found. Not when the request
   * has ended in the meantime, as above: then there's nothing left to sign.
   */
  readonly load: (request: string, file: Uint8Array) => Promise<{ readonly outcome: "signed" } | Cannot>;
}
