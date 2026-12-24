// A program that runs a group, as far as the desk can tell. What's so is up to the test. Its payments are the engine's
// own, its items and Neuron's files the real ones, and each of its actions can be made to fail.

import { build, choose, read, rebuild, type Built, type GroupSettings, type Hex, type LiveCell, type Payment } from "../../src/engine/index.ts";
import type { Answer, CanAsk, NoAnswer, PaidBefore, Request, Wish } from "../../src/group/answer.ts";
import { writeItem, type Item, type Written } from "../../src/group/items.ts";
import { copyWith, writeForNeuron } from "../../src/neuron/index.ts";
import type { AtNeuron, Cannot, Facts, GroupProgram, Made } from "../../src/program/group.ts";
import { stillKnown } from "../../src/program/known.ts";
import type { Check } from "../../src/program/checker.ts";
import { wordsFor } from "../../src/words/index.ts";
import { sign } from "../build.ts";
import { CKB, Ledger, PAYEE, addressOf } from "../chain.ts";
import { idOf, secretOf } from "../group/items.ts";
import { FACTS, KAI, KEYS, LIN, NOW, SAM, SETTINGS, TIP, answerFor, no, request, signed, turn, type Changes } from "./answers.ts";
import { silenced } from "./silence.ts";

export const ACTIONS = ["before", "paidBefore", "tryOut", "write", "add", "byHand", "make", "place", "load"] as const;
export type Action = (typeof ACTIONS)[number];
/** It says that it can't, it breaks, it never comes back, or it comes back with nothing. */
export type Failure = "can't" | "throws" | "never" | "nothing";

const GROUP = idOf(0xa0);

/** The check in this same process: starting another one for each file takes too long for so many tests. */
export const quickCheck: Check = async (file) => new TextEncoder().encode(JSON.stringify(wordsFor(file, NOW / 1000)));

const opened = (file: Uint8Array): Payment => {
  const answer = read(file);
  if (answer.outcome !== "accepted") throw new Error(answer.sentence);
  return answer.payment;
};
const builtIn = (answer: Built | { readonly sentence: string }): Built => {
  if (!("payment" in answer)) throw new Error(answer.sentence);
  return answer;
};

export class Stage implements GroupProgram {
  readonly ledger = new Ledger();
  readonly money: LiveCell;
  requests: Request[] = [];
  more: Partial<Answer> = {};
  so: Partial<Facts> = {};
  answer: Answer | NoAnswer | null | undefined;
  before_: readonly PaidBefore[] = [];
  now = NOW;
  readonly seat: number;

  /** What it was told to do, in this order. */
  readonly done: string[] = [];
  readonly added: Written[] = [];
  readonly placed: { readonly request: string; readonly made: Made }[] = [];
  readonly loaded: { readonly request: string; readonly file: Uint8Array }[] = [];
  readonly fails = new Map<Action, Failure>();
  /** Changes what `make` gives. */
  change: (made: Made) => Made | Cannot = (made) => made;
  /** Before an action comes back, something else can happen that it doesn't know of. */
  meanwhile: (action: Action) => void = () => {};
  /** How long an action takes, in milliseconds. */
  wait = 0;
  /** How many of the two nodes answer. */
  nodes: 0 | 1 | 2 = 2;
  #known: Answer | null = null;
  #looked: number | null = null;

  constructor(seat: number) {
    this.seat = seat;
    const [money] = this.ledger.add(100, 1, { lock: SETTINGS.lock, shannons: 12_400_000n * CKB });
    if (money === undefined) throw new Error("no money");
    this.money = money;
  }

  // What's so.

  /** The payment that the engine makes for a request, with the signatures of these seats. */
  paymentFor({ content: { payee, amount, first } }: Pick<Request, "content">, seats: readonly number[] = []): Payment {
    const wanted = { group: SETTINGS, payee, amount, first };
    const node = this.ledger.at(TIP);
    const chosen = choose(wanted, [node, node]);
    if (chosen.outcome !== "chosen") throw new Error(chosen.sentence);
    return this.#signed(builtIn(build(wanted, chosen.cells, this.ledger.transactions)).payment, seats);
  }

  /** The payment that another group makes for the same: 100 CKB to the same address. */
  paymentOf(group: GroupSettings): Payment {
    const ledger = new Ledger();
    ledger.add(100, 1, { lock: group.lock, shannons: 500n * CKB });
    const wanted = { group, payee: addressOf(PAYEE), amount: 100n * CKB, first: null };
    const node = ledger.at(TIP);
    const chosen = choose(wanted, [node, node]);
    if (chosen.outcome !== "chosen") throw new Error(chosen.sentence);
    return builtIn(build(wanted, chosen.cells, ledger.transactions)).payment;
  }

  /** The payment's own file. */
  fileOf = (payment: Payment): Uint8Array => copyWith(payment, []);

  #signed(payment: Payment, seats: readonly number[]): Payment {
    const [group] = payment.groups;
    if (group?.kind == null) throw new Error("not a group's payment");
    const { lockHash, message } = group;
    return seats.reduce((so, seat): Payment => {
      const signer = SETTINGS.config.public_key_hashes[seat] ?? "0x";
      return opened(copyWith(so, [{ group: lockHash, signer, signature: sign(message, KEYS[seat] ?? 0) }]));
    }, payment);
  }

  /** Somebody has asked, and these seats have signed. */
  ask(number: number, { content, by = [], ...changes }: Changes & { readonly by?: readonly (readonly [number, number])[] } = {}): Request {
    const plain = request(number, { ...changes, content: { first: this.money.out_point, ...content } });
    const payment = this.paymentFor(plain);
    const signing = by.length === 0 ? {} : {
      signing: {
        payment: payment.transactionHash,
        cells: [this.money.out_point],
        signed: signed(...by),
        isComplete: by.length >= 2,
        heldBy: null,
      },
      missing: Math.max(0, 2 - by.length),
    };
    const rest = [KAI, LIN, SAM].filter((seat) => !by.some(([signer]) => signer === seat));
    const asks = by.length === 0 || changes.turn !== undefined ? {} : { turn: turn(rest.slice(0, 2 - by.length).map((seat) => [seat, plain.time]), rest.slice(2 - by.length)) };
    const asked: Request = { ...plain, ...asks, ...signing, ...("signing" in changes ? { signing: changes.signing ?? null } : {}) };
    this.requests = [...this.requests.filter(({ id }) => id !== asked.id), asked];
    return asked;
  }

  replace(id: string, changes: Partial<Request>): void {
    this.requests = this.requests.map((each) => (each.id === id ? { ...each, ...changes } : each));
  }

  worked(requests = this.requests): Answer {
    const { requests: all, ...rest } = answerFor(this.seat, requests, this.more);
    return {
      ...rest,
      requests: all.map((each) => (each.offer?.do === "build" ? { ...each, offer: { ...each.offer, cells: [this.money] } } : each)),
    };
  }

  /** It looks each time that it's asked where everything stands. */
  facts = (): Facts => {
    const { nodes, now, so, answer = (this.#known = stillKnown(this.#known, nodes === 2 ? this.worked() : silenced(this.worked(), nodes), [])) } = this;
    if (nodes === 2) this.#looked = now;
    return { ...FACTS, looked: this.#looked, heard: now, ...so, answer };
  };

  // What it does.

  #begin(action: Action): Cannot | null {
    this.done.push(action);
    const failure = this.fails.get(action);
    if (failure === "throws") throw new Error(`${action} is broken`);
    if (failure === "nothing") return undefined as unknown as Cannot;
    return failure === "can't" ? { outcome: "can't", reason: "test.failed", sentence: `The program can't: ${action}.` } : null;
  }

  async #slowly<T>(action: Action, run: () => T): Promise<T | Cannot> {
    const failure = this.#begin(action);
    if (this.fails.get(action) === "never") return new Promise(() => {});
    await new Promise((resolve) => setTimeout(resolve, this.wait));
    if (failure !== null) return failure;
    const done = run();
    this.meanwhile(action);
    return done;
  }

  before = ({ payee, amount, corrects }: Wish): CanAsk => {
    const failure = this.#begin("before");
    if (failure !== null) return failure as unknown as CanAsk;
    const isAlike = (shannons: bigint) => (each: Request) =>
      each.state !== "landed" && each.id !== corrects && each.content.payee === payee && each.content.amount === shannons;
    let oneMore = amount + 1n;
    while (this.requests.some(isAlike(oneMore))) oneMore += 1n;
    const before = this.requests.find(({ id }) => id === corrects);
    return {
      outcome: "can ask",
      first: this.money.out_point,
      earlier: before === undefined ? [] : [...before.content.earlier, before.id].sort(),
      same: this.requests.filter(isAlike(amount)).map(({ id }) => ({ request: id })),
      oneMore,
      paidBefore: this.before_,
      askedBefore: [],
      now: null,
    };
  };

  paidBefore = (): readonly PaidBefore[] => {
    this.#begin("paidBefore");
    return this.before_;
  };

  #requestOf({ id, time, content }: Item): Request {
    const plain = request(0, { content: content as Request["content"], time, seat: this.seat });
    return { ...plain, id, story: plain.content.earlier[0] ?? id, turn: turn([[0, time], [1, time]], [2]) };
  }

  tryOut = (item: Item): Answer | NoAnswer => {
    const failure = this.#begin("tryOut");
    return failure === null ? this.worked([...this.requests, this.#requestOf(item)]) : (failure as NoAnswer);
  };

  write = ((type: "request" | "refused", content: never) => {
    const failure = this.#begin("write");
    if (failure !== null) return failure && { ...failure, outcome: "refused" };
    return writeItem({ type, group: GROUP, content }, secretOf(this.seat + 1), this.now);
  }) as GroupProgram["write"];

  add = (written: Written) =>
    this.#slowly("add", () => {
      const { item } = written;
      if (!this.added.some(({ text }) => text === written.text)) this.added.push(written);
      if (item.type === "request" && !this.requests.some(({ id }) => id === item.id)) {
        this.requests = [...this.requests, this.#requestOf(item)];
        this.so = { ...this.so, own: new Set([...(this.so.own ?? []), item.id]) };
      }
      if (item.type === "refused") {
        const { request: id, why = null } = item.content;
        const { seat = -1, refusals = [] } = this.requests.find((each) => each.id === id) ?? {};
        const isAsker = seat === this.seat;
        this.replace(id, isAsker ? { state: "taken back", takenBack: { seat, time: item.time, why }, turn: null } : { refusals: [...refusals, no(this.seat, item.time, why)] });
      }
      return { outcome: "kept" } as const;
    });

  byHand = (payment: Hex) =>
    this.#slowly("byHand", () => {
      this.more = { ...this.more, unexplained: (this.more.unexplained ?? []).filter((each) => each.payment !== payment) };
      return { outcome: "kept" } as const;
    });

  make: GroupProgram["make"] = (offer) =>
    this.#slowly("make", () => {
      const made = builtIn(offer.do === "build" ? build(offer.request, offer.cells, this.ledger.transactions) : rebuild(offer.request, offer.cells, this.ledger.transactions)).payment;
      const hash = made.transactionHash;
      const seats = this.requests.flatMap(({ signing }) => (signing?.payment === hash ? signing.signed.map(({ seat }) => seat) : []));
      const payment = this.#signed(made, seats);
      const neuron = writeForNeuron(payment, SETTINGS.config.public_key_hashes[this.seat] ?? "0x");
      return this.change({ outcome: "made", payment: hash, file: copyWith(payment, []), neuron });
    });

  place = (id: string, made: Made) =>
    this.#slowly("place", () => {
      this.placed.push({ request: id, made });
      const isLast = made.neuron.outcome === "written" && made.neuron.last;
      const file: AtNeuron = { request: id, payment: made.payment, file: "payment-1a2b3c4d.json", folder: "Ringi, Sign here", isLast, notes: [] };
      this.so = { ...this.so, atNeuron: [...(this.so.atNeuron ?? []).filter(({ request: other }) => other !== id), file] };
      return { outcome: "placed" } as const;
    });

  load = (id: string, file: Uint8Array) =>
    this.#slowly("load", () => {
      this.loaded.push({ request: id, file });
      return { outcome: "signed" } as const;
    });
}
