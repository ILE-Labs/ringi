// Every type of item there is: what it holds, besides the group's id, and who may write it. This is the only place. A
// type that's added here is read, kept and passed on, and counts for nothing until a rule asks for it.

import { groupOf } from "../engine/request.ts";
import type { Hex, MultisigConfig, OutPoint, Script } from "../engine/sheet.ts";
import {
  address,
  amount,
  chatName,
  day,
  hashType,
  hex,
  id,
  ids,
  index,
  line,
  list,
  messageKey,
  object,
  optional,
  someHex,
  webAddress,
  whole,
  type Fields,
  type Reader,
} from "./fields.ts";
import { BUILDING_RULES, LIMITS } from "./limits.ts";
import { InField, Stop } from "./reasons.ts";

/** A place in the group. Its number is its place in the list of seats, and stays the same in every version. */
export interface Seat {
  readonly name: string;
  /** The hash of the key that this seat signs with. Without one, it can ask, and can't sign or refuse. */
  readonly signer?: Hex;
  /** How the group's chat knows this person. */
  readonly chat?: string;
}

/** What each type holds. */
export interface Contents {
  /** Who and what the group is. The id of the first one is the group's id. */
  readonly group: {
    /** 1 for the first one, and a higher one for each that takes its place. */
    readonly version: number;
    readonly name: string;
    readonly lock: Script;
    readonly config: MultisigConfig;
    readonly seats: readonly Seat[];
    readonly relays: readonly string[];
    /** A link to the group's chat. */
    readonly chat?: string;
  };
  /** Lets a message key in. */
  readonly joined: {
    readonly seat: number;
    readonly key: string;
  };
  /** Takes a message key out. */
  readonly removed: {
    readonly key: string;
    /** Those of its items that still count. */
    readonly items: readonly string[];
  };
  /** Asks the group for a payment. */
  readonly request: {
    /** Which rules make the payment out of all this. */
    readonly rules: number;
    /** An address, as it was written. */
    readonly payee: string;
    /** In shannons. */
    readonly amount: bigint;
    /** What it's for. */
    readonly purpose: string;
    /** Who gets it. */
    readonly recipient?: string;
    readonly note?: string;
    readonly link?: string;
    /** By which day it's needed. */
    readonly due?: string;
    /** The cell where this request's path starts: the group's oldest one when it was written. */
    readonly first: OutPoint;
    /** All earlier versions of this request. */
    readonly earlier: readonly string[];
  };
  /** Somebody's signature on a payment for a request. */
  readonly signature: {
    readonly request: string;
    /** What the payment spends, in its order. That and the request are enough to make it again. */
    readonly cells: readonly OutPoint[];
    /** The payment's hash. */
    readonly payment: Hex;
    /** The hash of the key that signed. */
    readonly signer: Hex;
    readonly signature: Hex;
  };
  /** Says no to a request. From whoever asked, it takes the request back. */
  readonly refused: {
    readonly request: string;
    readonly why?: string;
  };
  /** What the group's chat was told. No rule asks for it: it keeps the others from telling it once more. */
  readonly told: {
    /** Without one it was about the whole group. */
    readonly request?: string;
    /** What it said: a short fingerprint, which comes out the same for everybody (`src/chat`). */
    readonly state: Hex;
    /** The number of the reminder. 0 for the first word about it. */
    readonly reminder: number;
  };
}

export type ItemType = keyof Contents;

/** Whose items of a type count: only the creator's, those of everybody with a seat, or whoever sent them. */
export type Writer = "creator" | "seat" | "anybody";

interface Type<T> {
  readonly by: Writer;
  readonly fields: Fields<T>;
  /** What has to fit together, once each field is right by itself. */
  readonly check?: (content: T) => void;
}

const HASH = hex(32);
const KEY_HASH = hex(20);

const lock = object<Script>({ args: someHex, code_hash: HASH, hash_type: hashType });

const config = object<MultisigConfig>({
  // What the numbers may be, and that they fit together, is the engine's question.
  public_key_hashes: list(KEY_HASH, 255),
  require_first_n: whole(0, 255),
  threshold: whole(0, 255),
});

const cell = object<OutPoint>({ index, tx_hash: HASH });

const seat = object<Seat>({
  chat: optional(chatName(LIMITS.chat)),
  name: line(LIMITS.name),
  signer: optional(KEY_HASH),
});

/** By other rules a newer Ringi makes other payments, and nobody here could make them again. */
const rules: Reader<number> = (value) => {
  const read = whole(1)(value);
  if (read > BUILDING_RULES) throw new Stop("field.unknown");
  return read;
};

const isEachOnce = (values: readonly string[]): boolean => new Set(values).size === values.length;

function checkGroup({ lock, config, seats }: Contents["group"]): void {
  try {
    groupOf({ lock, config });
  } catch (error) {
    throw new InField("config", error);
  }
  const signers = seats.flatMap(({ signer }) => signer ?? []);
  const members = new Set<string>(config.public_key_hashes);
  if (signers.length !== members.size || !isEachOnce(signers) || !signers.every((signer) => members.has(signer))) {
    throw new InField("seats", new Stop("group.seats"));
  }
  if (!isEachOnce(seats.flatMap(({ chat }) => chat ?? []))) throw new InField("seats", new Stop("group.chat"));
}

export const TYPES: { readonly [T in ItemType]: Type<Contents[T]> } = {
  group: {
    by: "creator",
    fields: {
      version: whole(1),
      name: line(LIMITS.name),
      lock,
      config,
      // How many there can be is up to the size of an item.
      seats: list(seat, Number.MAX_SAFE_INTEGER),
      relays: list(webAddress("wss:", LIMITS.link), LIMITS.relays),
      chat: optional(webAddress("https:", LIMITS.link)),
    },
    check: checkGroup,
  },
  joined: { by: "creator", fields: { seat: whole(0), key: messageKey } },
  removed: { by: "creator", fields: { key: messageKey, items: ids } },
  request: {
    by: "seat",
    fields: {
      rules,
      payee: address,
      amount,
      purpose: line(LIMITS.purpose),
      recipient: optional(line(LIMITS.recipient)),
      note: optional(line(LIMITS.note)),
      link: optional(webAddress("https:", LIMITS.link)),
      due: optional(day),
      first: cell,
      earlier: ids,
    },
  },
  signature: {
    // It proves itself: it can only come from the key that it names, whoever passed it on.
    by: "anybody",
    fields: {
      request: id,
      cells: list(cell, LIMITS.cells),
      payment: HASH,
      signer: KEY_HASH,
      signature: hex(65),
    },
  },
  refused: { by: "seat", fields: { request: id, why: optional(line(LIMITS.why)) } },
  told: { by: "seat", fields: { request: optional(id), state: hex(8), reminder: whole(0) } },
};
