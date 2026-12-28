// Everything that the running program needs from outside: the two nodes, the other members' programs, the clocks and the
// folders. Tests put their own in its place, and so can play months in a minute.

import { historyAt, look, newestBlocks, send, signedCopies, transactionsOf } from "../chain/index.ts";
import type { Both, DatedBlock, Found, History, Look, Options, Sent } from "../chain/index.ts";
import type { Hex, RawTransaction, Script, Transaction } from "../engine/sheet.ts";
import type { Engine } from "../group/index.ts";
import { usualFolders } from "../neuron/index.ts";
import type { Disk } from "../store/index.ts";

/** What the two nodes are asked. None of these throws, and each comes back within its limit of time. */
export interface Nodes {
  /** It wants its own last answer back, the very same object. */
  readonly historyAt: (lock: Script, earlier?: Both<History>) => Promise<Both<History>>;
  readonly newestBlocks: () => Promise<Both<{ readonly block: DatedBlock }>>;
  readonly transactionsOf: (hashes: readonly Hex[]) => Promise<Pick<Found, "transactions">>;
  readonly signedCopies: (payment: Hex) => Promise<Both<{ readonly transaction: unknown }>>;
  readonly look: (payment: RawTransaction) => Promise<Look>;
  readonly send: (payment: Transaction) => Promise<Sent>;
}

export const nodesWith = (options: Options = {}): Nodes => ({
  historyAt: (lock, earlier) => historyAt(lock, earlier, options),
  newestBlocks: () => newestBlocks(options),
  transactionsOf: (hashes) => transactionsOf(hashes, options),
  signedCopies: (payment) => signedCopies(payment, options),
  look: (payment) => look(payment, options),
  send: (payment) => send(payment, options),
});

/** What came back when the others were asked. */
export interface Heard {
  /** The texts of the items that they have. */
  readonly texts: readonly string[];
  /** Whether everything is here now that more than half of the group's relays have. */
  readonly isAll: boolean;
}

/** The way to the other members' programs: `others.ts` takes it over the group's relays. Neither of the two may throw. */
export interface Others {
  /** Passes on an item that's on this computer's disk. Whether anybody got it, only `ask` shows. */
  readonly give: (text: string) => Promise<void>;
  /** Null if nobody answered. */
  readonly ask: () => Promise<Heard | null>;
}

export interface Clocks {
  /** Milliseconds since 1970, as this computer says. It can be wrong, and it can jump. */
  readonly now: () => number;
  /** Milliseconds since some moment. This one never jumps, so every pause is measured with it. */
  readonly passed: () => number;
}

export const CLOCKS: Clocks = { now: () => Date.now(), passed: () => performance.now() };

export interface Outside {
  readonly nodes: Nodes;
  readonly others: Others;
  readonly clocks: Clocks;
  /** The folder "Sign here". */
  readonly signHere: string;
  /** The other folders in which Neuron's window may open. */
  readonly usual: () => Promise<readonly string[]>;
  /** One line for whoever looks for a fault in Ringi. Never what's in an item, and never a key. */
  readonly log?: (line: string) => void;
  /** Milliseconds that the others have to answer. */
  readonly patience?: number;
  /** Milliseconds between two looks for Neuron's file. */
  readonly filePause?: number;
  /** For tests only, which bring their own. */
  readonly disk?: Disk;
  readonly engine?: Engine;
}

export const realOutside = (others: Others, signHere: string, options: Options = {}): Outside => ({
  nodes: nodesWith(options),
  others,
  clocks: CLOCKS,
  signHere,
  usual: () => usualFolders(),
});
