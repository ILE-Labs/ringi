// What this program knows of its group, in memory, and what the group's rules make of it. Everything in here runs
// through without a pause, so an answer is always about one state of things.

import type { Hex, RawTransaction } from "../engine/sheet.ts";
import { beforeAsking, paidBefore, workOut } from "../group/index.ts";
import type { Answer, CanAsk, CantAskYet, Checked, Engine, Item, Known, Missing, Newer, NoAnswer, NodeSays, PaidBefore, Request, Wish } from "../group/index.ts";

export class Memory {
  readonly #group: string;
  readonly #key: string;
  readonly #engine: Engine | undefined;
  /** By their ids, also those that count for nothing: they may count tomorrow. */
  readonly items = new Map<string, Item | Newer>();
  readonly transactions = new Map<Hex, RawTransaction>();
  readonly byHand = new Set<Hex>();
  /** What came out for each signature. The rules believe it, so it's never on the disk. */
  readonly #checked = new Map<string, Checked>();
  nodes: readonly [NodeSays | null, NodeSays | null] = [null, null];
  missing: readonly Missing[] = [];
  /** The hash of the key that this member's wallet signs with: the one that the group has given to their seat. */
  signer: Hex | null = null;
  answer: Answer | NoAnswer | null = null;

  constructor(group: string, key: string, engine?: Engine) {
    this.#group = group;
    this.#key = key;
    this.#engine = engine;
  }

  /** Works out where everything stands. */
  workOut(): Answer | NoAnswer {
    let answer = workOut(this.#known());
    if (answer.outcome === "worked out") {
      const { me, group } = answer;
      const signer = me.seat === null ? null : (group.members[me.seat]?.signer ?? null);
      if (signer !== this.signer) {
        this.signer = signer;
        answer = workOut(this.#known());
      }
    }
    return (this.answer = answer);
  }

  /** The same with one more item, of which nobody knows yet. */
  tryOut(item: Item): Answer | NoAnswer {
    return workOut(this.#known(item));
  }

  before(wish: Wish): CanAsk | CantAskYet | NoAnswer {
    return beforeAsking(this.#known(), wish);
  }

  paidBefore(address: string): readonly PaidBefore[] {
    return paidBefore(this.#known(), address);
  }

  requestOf(id: string): Request | undefined {
    return this.answer?.outcome === "worked out" ? this.answer.requests.find((request) => request.id === id) : undefined;
  }

  /** The requests that this very program has written. */
  own(): Set<string> {
    const own = [...this.items.values()].filter(({ type, key }) => type === "request" && key === this.#key);
    return new Set(own.map(({ id }) => id));
  }

  isOwn(item: Item | Newer): boolean {
    return item.key === this.#key;
  }

  /** The checked signatures for a payment, one for each signer. */
  signaturesFor(payment: Hex): Map<Hex, Hex> {
    const right = [...this.items.values()].filter(
      (item): item is Item<"signature"> =>
        item.type === "signature" && item.content.payment === payment && this.#checked.get(item.id) === "right",
    );
    return new Map(right.map(({ content }) => [content.signer, content.signature]));
  }

  /** Whole transactions by their hashes, those of the group's own past among them. */
  earlier(): Map<Hex, RawTransaction> {
    const past = this.nodes.flatMap((node) => node?.past ?? []);
    return new Map([...this.transactions, ...past.map(({ hash, transaction }) => [hash, transaction] as const)]);
  }

  #known(more?: Item): Known {
    return {
      group: this.#group,
      items: more === undefined ? [...this.items.values()] : [...this.items.values(), more],
      nodes: this.nodes,
      transactions: this.transactions,
      me: { key: this.#key, signer: this.signer, byHand: [...this.byHand] },
      missing: this.missing,
      checked: this.#checked,
      ...(this.#engine === undefined ? {} : { engine: this.#engine }),
    };
  }
}
