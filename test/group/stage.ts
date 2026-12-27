// A whole group for the tests: its chain, its people, and what each one's Ringi knows and does. A test tells who does
// what, and who hears of it.

import assert from "node:assert/strict";

import { transactionHash } from "../../src/engine/hash.ts";
import type { GroupSettings, Hex, OutPoint, RawTransaction } from "../../src/engine/index.ts";
import { beforeAsking, finished, workOut } from "../../src/group/index.ts";
import type { Answer, CanAsk, Known, Missing, Request, ToSend, Wish } from "../../src/group/answer.ts";
import type { Draft, Item, Newer } from "../../src/group/items.ts";
import type { NodeSays } from "../../src/group/path.ts";
import { ENGINE, type Checked, type Engine } from "../../src/group/signatures.ts";
import type { Contents, ItemType } from "../../src/group/types.ts";
import { sign } from "../build.ts";
import { CKB, PAYEE, addressOf, groupOf, keyOf, type Output } from "../chain.ts";
import { AT, MINUTE, groupContent, itemIn, messageKey, requestContent, written } from "./items.ts";
import { TestChain } from "./ledger.ts";
import { outputs } from "./past.ts";

/** What a stage works with. The real things, unless a test plays thousands of groups. */
export interface Tools {
  readonly engine: Engine;
  readonly hash?: (transaction: RawTransaction) => Hex;
  /** What somebody's wallet signs. */
  readonly sign: (message: Hex, signer: Hex) => Hex;
  /** One program writes an item, and another one reads it. */
  readonly write: (draft: Draft, person: number, time: number) => Item;
  readonly finish: (toSend: ToSend, known: Known) => RawTransaction;
}

export const REAL: Tools = {
  engine: ENGINE,
  sign: (message, signer) => sign(message, keyOf(signer)),
  write: (draft, person, time) => itemIn(written(draft, person, time).text),
  finish: (toSend, known) => {
    const done = finished(toSend, known);
    assert(done.outcome === "finished", done.outcome === "finished" ? "" : done.reason);
    assert.equal(done.transactionHash, toSend.payment);
    return done.transaction;
  },
};

type Nodes = Known["nodes"];

export class Ringi {
  readonly stage: Stage;
  readonly person: number;
  readonly seat: number;
  readonly signer: Hex | null;
  readonly items = new Map<string, Item | Newer>();
  readonly transactions = new Map<Hex, RawTransaction>();
  readonly checked = new Map<string, Checked>();
  readonly byHand: Hex[] = [];
  missing: readonly Missing[] = [];
  /** What its two nodes say. Two honest ones, unless a test says otherwise. */
  nodes: () => Nodes = () => [this.stage.says(), this.stage.says()];

  constructor(stage: Stage, person: number, seat: number) {
    this.stage = stage;
    this.person = person;
    this.seat = seat;
    this.signer = stage.settings.config.public_key_hashes[seat] ?? null;
  }

  get key(): string {
    return messageKey(this.person);
  }

  known(): Known {
    const { stage, items, transactions, checked, missing, key, signer, byHand } = this;
    return {
      group: stage.id,
      items: [...items.values()],
      nodes: this.nodes(),
      transactions,
      me: { key, signer, byHand },
      missing,
      checked,
      engine: stage.tools.engine,
    };
  }

  /** Where everything stands, by this program. It fetches what's missing, and remembers what it's told to. */
  look(): Answer {
    for (let round = 0; ; round++) {
      const answer = workOut(this.known());
      assert(answer.outcome === "worked out", answer.outcome === "worked out" ? "" : answer.sentence);
      this.missing = answer.remember;
      if (answer.wanted.length === 0) return answer;
      assert(round < 3, "it wants transactions that it has already");
      for (const hash of answer.wanted) {
        const transaction = this.stage.chain.transactions.get(hash);
        assert(transaction !== undefined, "it wants a transaction that never was");
        this.transactions.set(hash, transaction);
      }
    }
  }

  /** One request, by the id of the version. */
  of(request: Item): Request {
    const found = this.look().requests.find(({ id }) => id === request.id);
    assert(found !== undefined, "the request isn't in the answer");
    return found;
  }

  hears(...items: readonly (Item | Newer)[]): void {
    for (const item of items) this.items.set(item.id, item);
  }

  /** Writes an item. Everybody hears of it at once, or only those who are named. */
  writes<T extends ItemType>(type: T, content: Contents[T], hearers: readonly Ringi[] = this.stage.ringis): Item<T> {
    const { stage } = this;
    stage.now += MINUTE;
    const item = stage.tools.write({ type, content, group: stage.id } as Draft, this.person, stage.now);
    for (const ringi of [this, ...hearers]) ringi.hears(item);
    stage.items.set(item.id, item);
    return item as Item<T>;
  }

  beforeAsking(wish: Partial<Wish> = {}): CanAsk {
    const { payee = addressOf(PAYEE), amount = 100n * CKB, link = null, corrects = null } = wish;
    const answer = beforeAsking(this.known(), { payee, amount, link, corrects });
    assert(answer.outcome === "can ask", answer.outcome === "can ask" ? "" : answer.sentence);
    return answer;
  }

  /** Asks for 100 CKB for the usual payee, unless it says otherwise. `corrects`: an earlier one, in its place. */
  asks(changes: Partial<Contents["request"]> & { readonly corrects?: Item } = {}, hearers?: readonly Ringi[]): Item<"request"> {
    const { corrects = null, ...asked } = changes;
    const content = requestContent(asked);
    const { first, earlier } = this.beforeAsking({ ...content, link: null, corrects: corrects?.id ?? null });
    return this.writes("request", { ...content, first, earlier, ...asked }, hearers);
  }

  /** Its member signs what's offered to them. */
  signs(request: Item, hearers?: readonly Ringi[]): Item<"signature"> {
    const { offer } = this.of(request);
    assert(offer?.do === "build" || offer?.do === "sign", `it offers ${offer?.do ?? "nothing"}`);
    const cells = offer.do === "sign" ? offer.cells : offer.cells.map(({ out_point }) => out_point);
    const { payment, signature } = this.signatureOn(offer.request, cells);
    if (offer.do === "sign") assert.equal(payment, offer.payment);
    const { signer } = this;
    assert(signer !== null);
    return this.writes("signature", { request: request.id, cells, payment, signer, signature }, hearers);
  }

  signatureOn(request: Parameters<Engine["rebuild"]>[0], cells: readonly OutPoint[]): { payment: Hex; signature: Hex } {
    const { stage, signer } = this;
    const { engine, sign } = stage.tools;
    const made = engine.rebuild(request, cells, stage.chain.transactions);
    assert(made.outcome === "built" && signer !== null, made.outcome === "built" ? "" : made.reason);
    const payment = made.payment.transactionHash;
    return { payment, signature: sign(engine.messageOf(stage.settings, payment, cells.length), signer) };
  }

  refuses(request: Item, why: string | null = null, hearers?: readonly Ringi[]): Item<"refused"> {
    return this.writes("refused", { request: request.id, ...(why === null ? {} : { why }) }, hearers);
  }

  /** Sends every payment that has enough signatures. The next block takes it, if it can. */
  sends(): readonly Hex[] {
    const { send } = this.look();
    this.stage.pool.push(...send.map((each) => this.stage.tools.finish(each, this.known())));
    return send.map(({ payment }) => payment);
  }
}

export interface Staging {
  readonly settings?: GroupSettings;
  /** Seats that can only ask. */
  readonly helpers?: number;
  /** What else the group's first item says. */
  readonly group?: Partial<Contents["group"]>;
  readonly tools?: Tools;
}

export class Stage {
  readonly settings: GroupSettings;
  readonly tools: Tools;
  readonly chain: TestChain;
  /** Every item that anybody wrote. */
  readonly items = new Map<string, Item>();
  readonly ringis: Ringi[] = [];
  readonly id: string;
  /** Payments that were sent and aren't in a block. */
  readonly pool: RawTransaction[] = [];
  now = AT;

  constructor({ settings = groupOf(), helpers = 0, group = {}, tools = REAL }: Staging = {}) {
    this.settings = settings;
    this.tools = tools;
    this.chain = tools.hash === undefined ? new TestChain() : new TestChain(tools.hash);
    const seats = [
      ...groupContent(settings).seats,
      ...Array.from({ length: helpers }, (_, i) => ({ name: `Helper ${i + 1}` })),
    ];
    const content = groupContent(settings, { seats, ...group });
    const start = tools.write({ type: "group", group: null, content }, 1, this.now);
    this.id = start.id;
    this.items.set(start.id, start);
    // Person 1 has seat 0, and so on. The first one set the group up.
    for (const seat of content.seats.keys()) this.ringis.push(new Ringi(this, seat + 1, seat));
    for (const { key, seat } of this.ringis) this.ringis[0]?.writes("joined", { seat, key });
    this.tellAll();
  }

  says(tip = this.chain.tip, waiting: readonly RawTransaction[] = []): NodeSays {
    return this.chain.says(this.settings.lock, tip, waiting);
  }

  /** Money for the group, in one cell for each amount in CKB, and so old that it can be spent. */
  fund(...amounts: readonly number[]): OutPoint[] {
    const made = this.chain.pay(...amounts.map((ckb) => ({ lock: this.settings.lock, shannons: BigInt(ckb) * CKB })));
    this.chain.mine(24);
    return made;
  }

  /** Everybody hears of everything. */
  tellAll(): void {
    for (const ringi of this.ringis) ringi.hears(...this.items.values());
  }

  /** A block with everything that was sent, and as many empty ones on top. */
  land(onTop = 24): Hex[] {
    const landed = this.chain.block(...this.pool.splice(0));
    this.chain.mine(onTop);
    return landed;
  }

  /** Enough members sign a payment without Ringi. The next block takes it. */
  paysByHand(spends: readonly OutPoint[], ...gives: readonly Output[]): Hex {
    const transaction: RawTransaction = {
      version: "0x0",
      cell_deps: [],
      header_deps: [],
      inputs: spends.map((previous_output) => ({ since: "0x0", previous_output })),
      ...outputs(gives),
    };
    this.pool.push(transaction);
    return (this.tools.hash ?? transactionHash)(transaction);
  }

  /** What the group has, in the order of its past. */
  get cells(): readonly OutPoint[] {
    return this.says().there;
  }
}

/** The people of a stage by their names, as many as it has. */
export function people(stage: Stage): readonly [Ringi, Ringi, Ringi, ...Ringi[]] {
  const [kai, lin, sam, ...others] = stage.ringis;
  assert(kai !== undefined && lin !== undefined && sam !== undefined);
  return [kai, lin, sam, ...others];
}
