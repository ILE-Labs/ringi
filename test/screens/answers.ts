// What the rules can answer, made by hand: every state that a request can be in, as each of four people sees it. The
// names, the texts and the days are those of the first drafts of the screens.

import assert from "node:assert/strict";

import type { Answer, Build, Member, Offer, Paid, Refusal, Request, Sign, Signing, Turn, Waiting } from "../../src/group/answer.ts";
import type { Contents } from "../../src/group/types.ts";
import type { Hex } from "../../src/engine/index.ts";
import type { AtNeuron, Facts } from "../../src/program/group.ts";
import { keyHash, repeat } from "../build.ts";
import { CKB, PAYEE, addressOf, groupOf } from "../chain.ts";
import { cellAt, idOf, messageKey } from "../group/items.ts";

/** Saturday, 12 December 2026, 14:05. */
export const NOW = Date.UTC(2026, 11, 12, 14, 5);
export const at = (day: number, clock = "10:02", month = 12): number => {
  const [hour = 0, minute = 0] = clock.split(":").map(Number);
  return Date.UTC(2026, month - 1, day, hour, minute);
};

/** Kai, Lin and Sam hold the keys, and two of them have to sign. Rui can only ask. */
export const [KAI, LIN, SAM, RUI] = [0, 1, 2, 3] as const;
export const NAMES = ["Kai", "Lin", "Sam", "Rui"];
export const KEYS = [11, 12, 13] as const;
export const SETTINGS = groupOf("multisig-v2", 0, 2, KEYS);
export const TIP = 23_500_000n;

export const members = (names: readonly string[] = NAMES): Member[] =>
  names.map((name, seat): Member => {
    const key = KEYS[seat];
    return { seat, name, signer: key === undefined ? null : keyHash(key), chat: null, keys: [messageKey(seat + 1)] };
  });

export const signerOf = (seat: number): Hex => keyHash(KEYS[seat] ?? 0);
export const hashOf = (number: number): Hex => repeat(number.toString(16).padStart(2, "0"), 32);

export const signed = (...all: readonly (readonly [seat: number, time: number])[]) =>
  all.map(([seat, time]) => ({ seat, signer: signerOf(seat), time }));

export const signing = (number: number, by: readonly (readonly [number, number])[], changes: Partial<Signing> = {}): Signing => ({
  payment: hashOf(number),
  cells: [cellAt(number)],
  signed: signed(...by),
  isComplete: by.length >= 2,
  heldBy: null,
  ...changes,
});

export const turn = (asked: readonly (readonly [seat: number, since: number])[], backup: readonly number[] = []): Turn => ({
  asked: asked.map(([seat, time]) => ({ seat, signer: signerOf(seat), since: { time, from: "request", seat: RUI } })),
  backup: backup.map((seat) => ({ seat, signer: signerOf(seat) })),
  me: null,
});

export const no = (seat: number, time: number, why: string | null, counts = true): Refusal => ({ seat, signer: signerOf(seat), time, why, counts });

/** The rules count to 24, and no further. */
export const paid = (number: number, id: string, time: number, depth: bigint, changes: Partial<Paid> = {}): Paid => ({
  payment: hashOf(number),
  block: { number: TIP - depth, hash: hashOf(0xb0), time },
  depth: depth < 24n ? depth : 24n,
  byBoth: true,
  isSettled: depth >= 24n,
  version: id,
  together: [],
  signed: signed([KAI, at(10, "14:05")], [LIN, at(12, "09:31")]),
  ...changes,
});

export const TEAM: Partial<Contents["request"]> = {
  purpose: "Lantern wallet, milestone 2",
  recipient: "the Lantern team",
  amount: 500_000n * CKB,
  note: "Milestone 2 passed its review on 8 December.",
  link: "https://talk.example/t/lantern-wallet/42",
  due: "2026-12-14",
};

export type Changes = Partial<Omit<Request, "id" | "content" | "offer">> & {
  readonly content?: Partial<Contents["request"]>;
  /** What's offered to those who can sign and haven't. It's worked out from `signing` when it isn't said. */
  readonly offer?: Offer | null;
};

/** Rui asked on 9 December. Nobody has signed, and it's Kai's and Lin's turn, unless it says otherwise. */
export function request(number: number, { content, offer, ...changes }: Changes = {}): Request {
  const id = idOf(number);
  // No other open request is for the same, and it was written by the asker's own Ringi.
  const more = { key: messageKey((changes.seat ?? RUI) + 1), sameAs: [] as readonly string[] };
  return {
    ...more,
    id,
    content: { rules: 1, payee: addressOf(PAYEE), amount: 100n * CKB, purpose: "Hall for the meeting", first: cellAt(1), earlier: [], ...content },
    seat: RUI,
    time: at(9),
    story: content?.earlier?.[0] ?? id,
    correctedBy: [],
    state: "open",
    takenBack: null,
    refusals: [],
    signing: null,
    missing: 2,
    turn: turn([[KAI, at(9)], [LIN, at(9)]], [SAM]),
    paid: null,
    canStillLand: false,
    cameFirst: null,
    offer: offer === undefined ? ("offered" as unknown as null) : offer,
    ...changes,
  };
}

export const paymentRequest = ({ content: { payee, amount, first } }: Request) => ({ group: SETTINGS, payee, amount, first });

/** What a member can do who can sign and hasn't. */
export function offerOf(request: Request): Sign | Build {
  const { signing } = request;
  return signing === null
    ? { do: "build", request: paymentRequest(request), cells: [] }
    : { do: "sign", payment: signing.payment, request: paymentRequest(request), cells: signing.cells };
}

/** The same requests as one member's Ringi has them: whose turn it is and what's offered depends on who reads it. */
export function answerFor(seat: number | null, requests: readonly Request[], changes: Partial<Answer> = {}): Answer {
  const canSign = (changes.me?.canSign ?? true) && changes.me?.isRemoved !== true && seat !== null && seat < KEYS.length;
  return {
    outcome: "worked out",
    group: {
      id: idOf(0xa0),
      name: "Treasury",
      address: addressOf(SETTINGS.lock),
      ...SETTINGS,
      relays: ["wss://relay.example/"],
      chat: null,
      chatSince: null,
      creator: messageKey(1),
      members: members(),
      removed: [],
      full: [],
    },
    me: { seat, isRemoved: false, canSign },
    nodes: { answered: 2, tip: TIP },
    balance: 12_400_000n * CKB,
    requests: requests.map((each): Request => {
      const { turn: its, signing: at, refusals, state, paid: done, offer } = each;
      // The rules never say this, so no scene may.
      assert.ok(!refusals.some((no) => no.counts && at?.signed.some((one) => one.seat === no.seat)), "a no counts beside the same member's signature");
      const has = (all: readonly { readonly seat: number }[]) => all.some((one) => one.seat === seat);
      const me = !canSign ? null : its !== null && has(its.asked) ? "asked" : its !== null && has(its.backup) ? "backup" : null;
      const mayAct = done === null && at?.isComplete !== true && (state === "open" || (state === "refused" && has(refusals)));
      const canDo = canSign && mayAct && !has(at?.signed ?? []);
      const isUnsaid = (offer as unknown) === "offered";
      return { ...each, turn: its === null ? null : { ...its, me }, offer: isUnsaid ? (canDo ? offerOf(each) : null) : mayAct ? offer : null };
    }),
    unexplained: [],
    send: [],
    wanted: [],
    remember: [],
    ignored: [],
    ...changes,
  };
}

export const waiting = (reason: string, changes: Partial<Waiting> = {}): Waiting =>
  ({ do: "wait", reason, sentence: `The rules' own sentence for ${reason}.`, block: null, ...changes }) as Waiting;

export const FACTS: Facts = {
  answer: null,
  looked: NOW,
  heard: NOW,
  isAllHere: true,
  sent: new Map(),
  own: new Set(),
  onlyHere: new Set(),
  atNeuron: [],
  compared: new Set(["own", "group", "code"]),
  troubles: [],
};

export const fileFor = (number: number, isLast = false, notes: AtNeuron["notes"] = []): AtNeuron => ({
  request: idOf(number),
  payment: hashOf(number),
  file: "payment-1a2b3c4d.json",
  folder: "Ringi, Sign here",
  isLast,
  notes,
});
