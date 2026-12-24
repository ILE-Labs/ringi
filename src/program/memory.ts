// What this program knows of its group, in memory, and what the group's rules make of it. Everything in here runs
// through without a pause, so an answer is always about one state of things.

import { SETTLED } from "../chain/index.ts";
import type { Hex, OutPoint, RawTransaction } from "../engine/sheet.ts";
import { beforeAsking, paidBefore, workOut } from "../group/index.ts";
import type { Answer, CanAsk, CantAskYet, Checked, Engine, Item, Known, Missing, Newer, NoAnswer, NodeSays, PaidBefore, Request, Wish } from "../group/index.ts";

const nameOf = ({ tx_hash, index }: OutPoint): string => `${tx_hash}:${index}`;

/** So many new signatures are checked at a time: about a tenth of a second on a slow computer. */
const AT_ONCE = 40;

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
  /** The signatures that `prepare` has already shown to the rules. */
  readonly #tried = new Set<string>();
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

  /**
   * Checks the signatures in these items and in those that are here, a few at a time. To check one takes a while, and
   * one member can send thousands. Once they're checked, `workOut` is quick. Nothing is said yet of what comes out.
   */
  async prepare(more: readonly (Item | Newer)[], pause: () => Promise<unknown>): Promise<void> {
    const all = [...this.items.values(), ...more];
    // One for a request that isn't here isn't checked. With a new request, it may matter after all.
    if (more.some(({ type }) => type !== "signature" && type !== "refused")) this.#tried.clear();
    const isNew = ({ type, id }: Item | Newer): boolean => type === "signature" && !this.#checked.has(id) && !this.#tried.has(id);
    const fresh = all.filter(isNew);
    const others = all.filter((item) => !isNew(item));
    for (let i = 0; i + AT_ONCE < fresh.length; i += AT_ONCE) {
      const some = fresh.slice(i, i + AT_ONCE);
      workOut({ ...this.#known(), items: [...others, ...some] });
      for (const { id } of some) this.#tried.add(id);
      await pause();
    }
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

  /** Whether this member's signature for this payment and this request is here. */
  hasSigned(payment: Hex, request: string): boolean {
    return [...this.items.values()].some(
      (item) =>
        item.type === "signature" &&
        item.content.payment === payment &&
        item.content.request === request &&
        item.content.signer === this.signer &&
        this.#checked.get(item.id) === "right",
    );
  }

  /** Whether both nodes have something so deep in the chain that this payment has landed for good, or never will. */
  isPast({ payment, cells }: { readonly payment: Hex; readonly cells: readonly OutPoint[] }): boolean {
    const names = new Set(cells.map(nameOf));
    const ends = this.nodes.map((node) =>
      node?.past.filter(
        ({ hash, transaction: { inputs }, block }) =>
          node.tip >= block.number + SETTLED && (hash === payment || inputs.some((input) => names.has(nameOf(input.previous_output)))),
      ),
    );
    const [one, two] = ends;
    return one?.some(({ hash, block }) => two?.some((other) => other.hash === hash && other.block.hash === block.hash)) ?? false;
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
