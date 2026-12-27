// A member's own signature: the payment is made and handed to them, and their signature comes back in a file, or on the
// chain when they were the last one and Neuron has sent the payment by itself.

import { build, choose, join, read, rebuild, type Built, type Payment } from "../engine/index.ts";
import { recordOf } from "../engine/payment.ts";
import type { Hex, OutPoint, RawTransaction } from "../engine/sheet.ts";
import type { Build, Item, Request, Sign } from "../group/index.ts";
import { copyWith, looksFor, placeFile, readFromChain, readFromNeuron, removeFile, writeForNeuron, type Placed } from "../neuron/index.ts";
import type { Store } from "../store/index.ts";
import type { AtNeuron, Cannot, Made } from "./group.ts";
import type { Memory } from "./memory.ts";
import { givenDone, givenNote, type Given } from "./notes.ts";
import type { Outside } from "./outside.ts";

const cannot = (reason: string, sentence: string): Cannot => Object.freeze({ outcome: "can't", reason, sentence });

const ENDED = cannot("request.ended", "There's nothing left to sign for this request.");
const OTHER = cannot("payment.other", "It isn't the payment any more that was shown: look at it once more.");
const NOT_YOURS = cannot("file.other-member", "Your own signature isn't in this file.");
const UNFIT = cannot("payment.failed", "Something went wrong in Ringi while it made the payment.");

/** Why a payment isn't handed to anybody: its money has to be there, untouched, by both nodes, at this very moment. */
const NOT_FREE: Readonly<Record<string, Cannot>> = {
  landed: cannot("payment.landed", "This payment is on the chain already."),
  waiting: cannot("payment.on-its-way", "This payment is on its way already."),
  taken: cannot("money.on-its-way", "Another payment that's on its way spends the same money: try again in a minute."),
  spent: cannot("money.spent", "Another payment has spent this money: Ringi puts a new one together in a moment."),
  gone: cannot("money.spent", "Another payment has spent this money: Ringi puts a new one together in a moment."),
  disagree: cannot("nodes.apart", "The two public nodes don't say the same about the group's money: try again in a minute."),
  "no-answer": cannot("nodes.silent", "Ringi needs both public nodes for this, and not both answer: try again in a minute."),
};

/** A payment at this member's Neuron, or one that was there. */
interface Open {
  given: Given;
  readonly payment: Payment;
  readonly stop: AbortController;
  /** The files that Neuron saved and that don't hold the signature. */
  notes: AtNeuron["notes"];
}

export interface Keeping {
  /** Notes on the disk. */
  readonly note: Store["note"];
  /** Writes this member's signature, keeps it, and gives it to the others. */
  readonly sign: (content: Item<"signature">["content"]) => Promise<Cannot | null>;
}

const pointsOf = (offer: Sign | Build): readonly OutPoint[] =>
  offer.do === "sign" ? offer.cells : offer.cells.map(({ out_point }) => out_point);
const cellsOf = (payment: Payment): OutPoint[] =>
  recordOf(payment).file.sheet.transaction.inputs.map(({ previous_output: { tx_hash, index } }) => ({ tx_hash, index }));

/** Nobody can sign for it any more, whatever a node says later: only a request that's still offered can be signed. */
const isEnded = (request: Request | undefined): boolean =>
  request === undefined || request.paid !== null || (request.state !== "open" && request.state !== "refused");

export class Signing {
  readonly #memory: Memory;
  readonly #outside: Outside;
  readonly #keeping: Keeping;
  readonly #open = new Map<Hex, Open>();
  /** What was open when the program ended, until each payment is made again. */
  #left: readonly Given[];

  constructor(memory: Memory, outside: Outside, keeping: Keeping, left: readonly Given[]) {
    this.#memory = memory;
    this.#outside = outside;
    this.#keeping = keeping;
    this.#left = left;
  }

  async make(offer: Sign | Build): Promise<Made | Cannot> {
    const built = await this.#built(offer);
    if (built.outcome === "can't") return built;
    const hash = built.payment.transactionHash;
    if (offer.do === "sign" && hash !== offer.payment) return OTHER;
    const now = await this.#outside.nodes.look(recordOf(built.payment).file.sheet.transaction);
    if (now.state !== "free") return NOT_FREE[now.state] ?? UNFIT;
    const accepted = read(this.#fileWith(built.payment));
    if (accepted.outcome === "refused") return UNFIT;
    const { signer } = this.#memory;
    if (signer === null) return cannot("member.no-key", "This member has no key in the group, so there's nothing to sign with.");
    return Object.freeze({
      outcome: "made",
      payment: hash,
      file: copyWith(accepted.payment, []),
      neuron: writeForNeuron(accepted.payment, signer),
    });
  }

  /** The payment's file with every signature that's here. */
  #fileWith(payment: Payment): Uint8Array {
    const group = payment.groups[0]?.lockHash ?? "0x";
    const signatures = [...this.#memory.signaturesFor(payment.transactionHash)];
    return copyWith(payment, signatures.map(([signer, signature]) => ({ group, signer, signature })));
  }

  /** The transactions that made these cells, fetched if they aren't here. */
  async #earlierFor(cells: readonly OutPoint[]): Promise<Map<Hex, RawTransaction>> {
    const here = this.#memory.earlier();
    const absent = [...new Set(cells.map(({ tx_hash }) => tx_hash))].filter((hash) => !here.has(hash));
    if (absent.length === 0) return here;
    const { transactions } = await this.#outside.nodes.transactionsOf(absent);
    for (const [hash, transaction] of transactions) this.#memory.transactions.set(hash, transaction);
    return this.#memory.earlier();
  }

  async #built(offer: Sign | Build): Promise<Built | Cannot> {
    const earlier = await this.#earlierFor(pointsOf(offer));
    if (offer.do === "sign") return rebuild(offer.request, offer.cells, earlier);
    let made = build(offer.request, offer.cells, earlier);
    let cells = offer.cells;
    const [one, two] = this.#memory.nodes;
    const left = new Set<Hex>();
    // A cell from a huge transaction makes the file too large. The largest one's cells are left out, never the first
    // cell of all: every payment for this request has to spend that one.
    while (made.outcome === "can't" && made.reason === "money.large-file" && one !== null && two !== null) {
      const sizes = await this.#earlierFor(cells.map(({ out_point }) => out_point));
      const [largest] = cells
        .map(({ out_point: { tx_hash } }) => tx_hash)
        .filter((hash) => hash !== offer.request.first?.tx_hash)
        .sort((a, b) => JSON.stringify(sizes.get(b)).length - JSON.stringify(sizes.get(a)).length);
      if (largest === undefined || left.has(largest)) return made;
      left.add(largest);
      const without = (node: typeof one) => ({ ...node, cells: node.cells.filter(({ out_point }) => !left.has(out_point.tx_hash)) });
      const chosen = choose(offer.request, [without(one), without(two)]);
      if (chosen.outcome !== "chosen") return made;
      cells = chosen.cells;
      made = build(offer.request, cells, await this.#earlierFor(cells.map(({ out_point }) => out_point)));
    }
    return made;
  }

  /** Whether this payment is what's offered for this request now. */
  #isOffered(request: Request | undefined, payment: Hex): boolean {
    const offer = request?.offer;
    return !isEnded(request) && (offer?.do === "build" || (offer?.do === "sign" && offer.payment === payment));
  }

  async place(id: string, made: Made): Promise<{ readonly outcome: "placed" } | Cannot> {
    if (!this.#isOffered(this.#memory.requestOf(id), made.payment)) return ENDED;
    if (made.neuron.outcome === "can't") return made.neuron;
    const accepted = read(made.file);
    if (accepted.outcome === "refused" || accepted.payment.transactionHash !== made.payment) return UNFIT;
    const { payment } = accepted;
    const given: Given = { payment: made.payment, request: id, cells: cellsOf(payment), placed: null, isOver: false, isLast: made.neuron.last };
    // It has to be this request's own payment, or the signature would count for nothing.
    if ((await this.#paymentOf(given)) === null) return OTHER;
    // The note comes first. With it, the signature is waited for even if everything ends right after the file is there.
    const noted = await this.#keeping.note([givenNote(given)]);
    if (noted.outcome === "can't") return noted;
    const placed = await placeFile(this.#outside.signHere, payment, made.neuron.file);
    if (placed.outcome === "can't") {
      await this.#keeping.note([givenDone(made.payment)]);
      return placed;
    }
    const kept = await this.#keeping.note([givenNote({ ...given, placed })]);
    if (kept.outcome === "can't") {
      await removeFile(placed);
      return kept;
    }
    const before = this.#open.get(made.payment)?.given.placed ?? null;
    this.#wait({ ...given, placed }, payment);
    // Somebody has signed since the last time, so the new file has more in it. Or two windows have asked for one at the
    // same moment. Nobody should have to choose between two.
    if (before !== null && before.path !== placed.path) await removeFile(before);
    return Object.freeze({ outcome: "placed" });
  }

  /** From now on, this member's signature may come at any moment. */
  #wait(given: Given, payment: Payment): void {
    this.#open.get(given.payment)?.stop.abort();
    const open: Open = { given, payment, stop: new AbortController(), notes: [] };
    this.#open.set(given.payment, open);
    // Without the search, both nodes and a file chosen by hand are left.
    if (given.placed !== null) this.#search(open, given.placed).catch((error: unknown) => this.#outside.log?.(`the search for Neuron's file has ended: ${error}`));
  }

  /** Looks for the file that Neuron saves, until the signature is there or the payment is over. */
  async #search(open: Open, placed: Placed): Promise<void> {
    const usual = await this.#outside.usual().catch(() => []);
    for await (const { found, notes } of looksFor(placed, open.payment, usual, open.stop.signal, this.#outside.filePause)) {
      open.notes = notes.map(({ path, reason }) => ({ file: path.split(/[\\/]/).at(-1) ?? "", reason }));
      for (const { signatures } of found) {
        const own = signatures.find(({ signer }) => signer === this.#memory.signer);
        if (own !== undefined && (await this.#signed(open.given, own.signature)) === null) return;
      }
    }
  }

  /** Goes on with what was open when the program ended. What can't be made again yet waits for the next look. */
  async resume(): Promise<void> {
    const left: Given[] = [];
    for (const given of this.#left) {
      if (this.#open.has(given.payment)) continue;
      const payment = await this.#paymentOf(given);
      if (payment === null) left.push(given);
      else this.#wait(given, payment);
    }
    this.#left = left;
  }

  /** The payment, made again from its request and its cells. Null as long as something for it is missing. */
  async #paymentOf({ payment, request, cells }: Given): Promise<Payment | null> {
    const item = this.#memory.items.get(request);
    const { answer } = this.#memory;
    const [first] = cells;
    if (item?.type !== "request" || answer?.outcome !== "worked out" || first === undefined) return null;
    const { payee, amount } = item.content;
    const { lock, config } = answer.group;
    const made = rebuild({ group: { lock, config }, payee, amount, first }, cells, await this.#earlierFor(cells));
    return made.outcome === "built" && made.payment.transactionHash === payment ? made.payment : null;
  }

  /**
   * Asks both nodes for every payment that was handed out. When the last signer confirms in Neuron, it sends the
   * payment by itself and saves no file, so their signature is nowhere else.
   */
  async askNodes(): Promise<void> {
    for (const { given, payment } of [...this.#open.values()]) {
      for (const said of await this.#outside.nodes.signedCopies(given.payment)) {
        const read = said.ok ? readFromChain(said.transaction, payment) : null;
        if (read?.outcome !== "signed") continue;
        const own = read.signatures.find(({ signer }) => signer === this.#memory.signer);
        if (own !== undefined && (await this.#signed(given, own.signature)) === null) break;
      }
    }
  }

  /**
   * After a look at which both nodes have answered: takes away the files that nobody is to sign any more, and stops
   * waiting where no signature can come, or none is needed.
   */
  async tend(): Promise<void> {
    for (const open of [...this.#open.values()]) {
      const { given } = open;
      const { payment, request, placed, isOver } = given;
      const now = this.#memory.requestOf(request);
      const isOther = now?.offer?.do === "sign" && now.offer.payment !== payment;
      if (this.#memory.hasSigned(payment, request) || this.#memory.isPast(given)) await this.#done(payment);
      else if (!isOver && (isEnded(now) || isOther)) {
        if (placed !== null) await removeFile(placed);
        open.given = { ...given, isOver: true };
        await this.#keeping.note([givenNote(open.given)]);
      }
    }
  }

  /** The signature becomes an item. Only when that's on the disk, the file and the note go. */
  async #signed({ payment, request, cells }: Given, signature: Hex): Promise<Cannot | null> {
    const { signer } = this.#memory;
    if (signer === null) return NOT_YOURS;
    const failed = await this.#keeping.sign({ request, cells, payment, signer, signature });
    if (failed === null) await this.#done(payment);
    return failed;
  }

  async #done(payment: Hex): Promise<void> {
    const open = this.#open.get(payment);
    if (open === undefined) return;
    this.#open.delete(payment);
    open.stop.abort();
    if (open.given.placed !== null) await removeFile(open.given.placed);
    await this.#keeping.note([givenDone(payment)]);
  }

  async load(id: string, file: Uint8Array): Promise<{ readonly outcome: "signed" } | Cannot> {
    const request = this.#memory.requestOf(id);
    if (isEnded(request)) return ENDED;
    let why: Cannot = ENDED;
    for (const { given, payment } of await this.#candidates(request as Request)) {
      const found = this.#signatureIn(file, payment);
      if (typeof found === "string") return (await this.#signed(given, found)) ?? Object.freeze({ outcome: "signed" });
      if (why === ENDED || why.reason === "file.other-payment") why = found;
    }
    return why;
  }

  /** The payments of this request that this member may have signed: those that were handed out, and what's offered now. */
  async #candidates({ id, offer }: Request): Promise<{ readonly given: Given; readonly payment: Payment }[]> {
    const open = [...this.#open.values()].filter(({ given }) => given.request === id);
    if (offer?.do !== "sign" && offer?.do !== "build") return open;
    const built = await this.#built(offer);
    if (built.outcome === "can't" || open.some(({ payment }) => payment.transactionHash === built.payment.transactionHash)) return open;
    const { payment } = built;
    const given: Given = { payment: payment.transactionHash, request: id, cells: cellsOf(payment), placed: null, isOver: false, isLast: false };
    return [...open, { given, payment }];
  }

  /** This member's signature in a file, whether Neuron saved it or it's a Sigsheet file. */
  #signatureIn(file: Uint8Array, payment: Payment): Hex | Cannot {
    const { signer } = this.#memory;
    if (read(file).outcome === "refused") {
      const found = readFromNeuron(file, payment);
      if (found.outcome === "nothing") return cannot(found.reason, found.sentence);
      return found.signatures.find((each) => each.signer === signer)?.signature ?? NOT_YOURS;
    }
    const joined = join([copyWith(payment, []), file]);
    if (joined.outcome === "refused") return cannot("file.other-payment", "This file is for another payment.");
    const all = [...recordOf(joined.payment).signatures.verified.values()].flatMap((each) => [...each]);
    return all.find(([key]) => key === signer)?.[1] ?? NOT_YOURS;
  }

  /** The files that lie in "Sign here" and wait for this member. */
  atNeuron(): readonly AtNeuron[] {
    return [...this.#open.values()].flatMap(({ given: { payment, request, placed, isOver, isLast }, notes }): AtNeuron[] => {
      if (placed === null || isOver) return [];
      return [{ request, payment, file: placed.path.split(/[\\/]/).at(-1) ?? "", folder: this.#outside.signHere, isLast, notes }];
    });
  }

  get isWaiting(): boolean {
    return this.#open.size + this.#left.length > 0;
  }

  close(): void {
    for (const { stop } of this.#open.values()) stop.abort();
  }
}
