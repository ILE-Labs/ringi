// Groups with a history of their own: messages that are lost or late, computers that crash or go back to an old folder,
// blocks that are dropped, a node that lies or says nothing, payments by hand, false signatures, and people who sign
// whatever they're shown. Every one of their Ringis runs the real rules, and only sees what a real one would see. The
// world alone knows what's true, and holds every answer against it.

import type { Hex, OutPoint, RawTransaction } from "../../src/engine/index.ts";
import type { Answer, Offer, Request } from "../../src/group/answer.ts";
import { beforeAsking, workOut } from "../../src/group/index.ts";
import type { Item } from "../../src/group/items.ts";
import { nameOf, type NodeSays } from "../../src/group/path.ts";
import type { Contents } from "../../src/group/types.ts";
import { singleKey } from "../build.ts";
import { CKB, addressOf, groupOf, type Output } from "../chain.ts";
import type { Random } from "../random.ts";
import { requestContent } from "./items.ts";
import { hidingCells, withPayment } from "./nodes.ts";
import { outputs } from "./past.ts";
import { paymentFrom, quickHash, quickTools, randomId } from "./quick.ts";
import { Ringi, Stage } from "./stage.ts";

const PAYEES = [201, 202, 203].map((key) => ({ address: addressOf(singleKey(key)), lock: singleKey(key) }));
const AMOUNTS = [100n, 150n, 200n].map((ckb) => ckb * CKB);

/** What must never happen. */
export type What =
  | "paid twice"
  | "paid after over"
  | "a signature that isn't one"
  | "different answers"
  | "no answer"
  | "landed, but it isn't so"
  | "a state that isn't so"
  | "sent, though it was taken back"
  | "sent, though another one could land as well"
  | "a question that wasn't asked"
  | "stuck";

export interface Trouble {
  readonly what: What;
  readonly more: string;
}

export interface Harshness {
  /** The most blocks that the chain drops, seen from the highest that it ever had. From 24 on, nothing is promised. */
  readonly deepest?: number;
  /** Whether people say "that was by hand" when it wasn't. */
  readonly careless?: boolean;
  /** How many of the groups have somebody who corrects requests from other money than an honest program would. */
  readonly strays?: number;
  /** Writes down everything that happens. */
  readonly isTold?: boolean;
}

/** One signature that somebody gave, as it truly was. */
interface Given {
  readonly signer: Hex;
  readonly version: string;
  /** What the payment spends. */
  readonly cells: readonly OutPoint[];
  /** The program that offered it, and every version of any request that it held at that moment. */
  readonly player: Player | null;
  readonly held: ReadonlySet<string>;
  /** The payments of which this computer had been told wrongly that they were by hand. */
  readonly fooledBy: ReadonlySet<Hex>;
}

type Mode =
  | { readonly kind: "honest" }
  | { readonly kind: "silent" }
  | { readonly kind: "behind"; readonly blocks: number }
  /** It leaves out the payments of its last blocks, and doesn't say that it's behind. */
  | { readonly kind: "hides payments"; readonly blocks: number }
  /** It leaves some cells out of everything. */
  | { readonly kind: "hides cells"; readonly digit: string }
  /** It leaves out of its cells what a waiting payment spends. */
  | { readonly kind: "with the pool" }
  /** It shows a payment that never was. */
  | { readonly kind: "invents"; readonly payment: RawTransaction; readonly block: bigint };

interface Snapshot {
  readonly items: ReadonlyMap<string, Item>;
  readonly byHand: readonly Hex[];
  readonly missing: Ringi["missing"];
  readonly fooledBy: readonly Hex[];
}

/** One computer, whoever sits before it, and what's on its way to it. */
class Player {
  readonly ringi: Ringi;
  readonly name: string;
  readonly inbox: { readonly item: Item; readonly due: number }[] = [];
  readonly fooledBy = new Set<Hex>();
  /** Neuron has sent the payment, and Ringi hasn't written the item yet. */
  readonly later: { readonly payment: Hex; readonly content: Contents["signature"] }[] = [];
  modes: readonly [Mode, Mode] = [{ kind: "honest" }, { kind: "honest" }];
  isOut = false;
  /** How often its folder or its nodes were replaced. */
  changes = 0;
  last: { readonly seen: string; readonly answer: Answer } | null = null;
  snapshot: Snapshot = { items: new Map(), byHand: [], missing: [], fooledBy: [] };

  constructor(ringi: Ringi, name: string) {
    this.ringi = ringi;
    this.name = name;
  }

  save(): void {
    const { items, byHand, missing } = this.ringi;
    this.snapshot = { items: new Map(items) as Map<string, Item>, byHand: [...byHand], missing, fooledBy: [...this.fooledBy] };
  }

  /** The computer broke, and somebody copied an old folder onto the next one. */
  goBack(): void {
    const { ringi, snapshot, fooledBy, later } = this;
    this.changes++;
    ringi.items.clear();
    ringi.hears(...snapshot.items.values());
    ringi.byHand.splice(0, Infinity, ...snapshot.byHand);
    ringi.missing = snapshot.missing;
    ringi.checked.clear();
    ringi.transactions.clear();
    fooledBy.clear();
    for (const hash of snapshot.fooledBy) fooledBy.add(hash);
    later.length = 0;
  }
}

const shown = (value: unknown): string =>
  JSON.stringify(value, (_, each: unknown) => (typeof each === "bigint" ? `${each}n` : each));

/** What can happen, and how often. */
const EVENTS: readonly (readonly [number, (world: World, player: Player, random: Random) => void])[] = [
  [14, (world, player) => world.asks(player)],
  [5, (world, player) => world.corrects(player)],
  [34, (world, player) => world.signs(player)],
  [4, (world, player) => world.refuses(player)],
  [2, (world, player) => world.takesBack(player)],
  [6, (world, player) => world.explains(player)],
  [10, (world, player) => world.sends(player)],
  [8, (world, player, random) => world.meets(player, random.pick(world.players))],
  [14, (world, _, random) => world.mines(random.pick([1, 1, 2, 3, 10, 24, 30]))],
  [4, (world) => world.undoes()],
  [5, (world) => world.paysByHand()],
  [2, (world) => world.getsMoney()],
  [3, (_, player) => player.save()],
  [2, (world, player) => world.crashes(player)],
  [6, (world, player) => world.changesNodes(player)],
  [2, (world, player) => world.cheats(player)],
  [1, (world) => world.takesOut()],
  [4, (world, player) => world.writesLater(player)],
  [6, (world, player) => world.strays(player)],
];

export class World {
  readonly stage: Stage;
  readonly players: Player[] = [];
  readonly troubles: Trouble[] = [];
  readonly counts = new Map<string, number>();
  readonly log: string[] = [];
  readonly #random: Random;
  readonly #harshness: Required<Harshness>;
  readonly #loss: number;
  readonly #weights: readonly number[];
  #step = 0;
  #isQuiet = false;
  /** How often the chain or what waits for it has changed. */
  #changes = 0;
  #highest = 0n;
  /** The very first version of each request. */
  readonly #roots = new Map<string, string>();
  /** Requests that were asked anew after another one was over: both are for the same thing. */
  readonly #anew = new Map<string, string>();
  readonly #given = new Map<Hex, Given[]>();
  readonly #byHand = new Set<Hex>();
  readonly #waiting = new Map<Hex, { readonly transaction: RawTransaction; readonly from: bigint }>();
  /** The versions that a program called over, with those before them. */
  readonly #saidOver = new Map<string, readonly string[]>();
  /** Whether somebody here corrects requests as no honest program would. */
  readonly #hasStrays: boolean;

  constructor(random: Random, harshness: Harshness = {}) {
    this.#random = random;
    this.#harshness = { deepest: 23, careless: false, strays: 0.4, isTold: false, ...harshness };
    this.#hasStrays = random.chance(this.#harshness.strays);
    this.#loss = random.pick([0, 0.1, 0.4]);
    // No two groups are alike: in some of them a thing happens all the time, and in others never.
    this.#weights = EVENTS.map(([weight], i) => weight * (i < 3 ? random.pick([1, 1, 2]) : random.pick([0, 0.3, 1, 1, 3])));
    const count = random.pick([2, 3, 3, 4, 4, 5]);
    const threshold = random.int(1, count);
    const required = random.chance(0.3) ? random.int(1, threshold) : 0;
    const keys = [11, 12, 13, 14, 15].slice(0, count);
    this.stage = new Stage({
      settings: groupOf("multisig-v2", required, threshold, keys),
      helpers: random.chance(0.3) ? 1 : 0,
      tools: quickTools(random),
    });
    for (const [i, ringi] of this.stage.ringis.entries()) this.#seat(ringi, "ABCDEF"[i] as string);
    if (random.chance(0.4)) this.#secondComputer(random.int(0, count - 1));
    this.stage.tellAll();
    this.stage.fund(...Array.from({ length: random.int(1, 4) }, () => random.pick([200, 300, 500])));
    this.#highest = this.stage.chain.tip;
    this.#tell(() => `${threshold} of ${count}, ${required} required`);
  }

  // What happens.

  /** So many things happen, one after the other. Then it gets quiet, and everybody does what they're asked for. */
  play(steps = 40): readonly Trouble[] {
    this.storms(steps);
    this.#calm();
    this.#judge();
    return this.troubles;
  }

  storms(steps: number): void {
    for (; this.#step < steps; this.#step++) {
      this.#deliver();
      this.#happens();
    }
  }

  #happens(): void {
    const random = this.#random;
    let at = random.next() * this.#weights.reduce((all, weight) => all + weight, 0);
    const event = EVENTS[this.#weights.findIndex((weight) => (at -= weight) < 0)];
    event?.[1](this, random.pick(this.players), random);
  }

  #seat(ringi: Ringi, name: string): Player {
    const player = new Player(ringi, name);
    ringi.nodes = () => {
      const [one, two] = player.modes;
      return [this.#says(one), this.#says(two)];
    };
    this.players.push(player);
    return player;
  }

  /** Another program for a seat that somebody has already. */
  #secondComputer(seat: number): Player {
    const { stage } = this;
    const person = stage.ringis.length + 1;
    const ringi = new Ringi(stage, person, seat);
    stage.ringis.push(ringi);
    const player = this.#seat(ringi, `${"ABCDEF"[seat]}${person}`);
    const [creator] = this.players;
    if (creator !== undefined) this.#spread(creator, creator.ringi.writes("joined", { seat, key: ringi.key }, []));
    return player;
  }

  /** An item goes to all the others. Some of them never get it, and some get it late or twice. */
  #spread(from: Player, item: Item): void {
    const random = this.#random;
    for (const player of this.players) {
      if (player === from) continue;
      for (let copies = random.chance(0.1) ? 2 : 1; copies > 0; copies--) {
        if (!random.chance(this.#loss)) player.inbox.push({ item, due: this.#step + random.pick([0, 0, 1, 2, 5, 12, 25]) });
      }
    }
  }

  #deliver(): void {
    for (const { inbox, ringi } of this.players) {
      const due = inbox.filter((each) => each.due <= this.#step);
      if (due.length === 0) continue;
      inbox.splice(0, Infinity, ...inbox.filter((each) => each.due > this.#step));
      ringi.hears(...this.#random.shuffled(due).map(({ item }) => item));
    }
  }

  /** Two programs compare their lists. */
  meets({ ringi: a }: Player, { ringi: b }: Player): void {
    b.hears(...a.items.values());
    a.hears(...b.items.values());
  }

  asks(player: Player, wished?: { readonly payee: string; readonly amount: bigint; readonly instead: string }): boolean {
    const random = this.#random;
    const { payee, amount } = wished ?? { payee: random.pick(PAYEES).address, amount: this.#amount() };
    const item = this.#writesRequest(player, payee, amount, null, wished !== undefined);
    if (item === null) return false;
    this.#roots.set(item.id, item.id);
    if (wished !== undefined) this.#anew.set(item.id, this.#rootOf(wished.instead));
    this.#tell(() => `${player.name} asks ${this.#named(item.id)}: ${payee.slice(-4)} ${amount}, from ${item.content.first.tx_hash.slice(2, 6)}`);
    return true;
  }

  /** Mostly a round one, and sometimes everything that a cell holds: then nothing comes back to the group. */
  #amount(): bigint {
    const random = this.#random;
    const { cells } = this.stage.says();
    return random.chance(0.15) && cells.length > 0 ? BigInt(random.pick(cells).output.capacity) : random.pick(AMOUNTS);
  }

  #writesRequest(player: Player, payee: string, amount: bigint, corrects: string | null, isOneMore: boolean): Item<"request"> | null {
    const random = this.#random;
    const { ringi } = player;
    const known = ringi.known();
    const answer = beforeAsking(known, { payee, amount, link: null, corrects });
    if (answer.outcome !== "can ask") {
      this.#count(`can't ask: ${answer.reason}`);
      if (answer.outcome === "can't" && answer.reason === "group.failed") this.#trouble("no answer", "before asking");
      return null;
    }
    const isSame = answer.same.length > 0;
    if (isSame) this.#count("the same, or one more?");
    // "It's the same": then there's nothing to ask for.
    if (isSame && !isOneMore && random.chance(0.5)) return null;
    const content = requestContent({ payee, amount: isSame ? answer.oneMore : amount, first: answer.first, earlier: answer.earlier });
    if (random.chance(0.4)) this.#checksQuestion(player, content, corrects);
    const item = ringi.writes("request", content, []);
    this.#spread(player, item);
    return item;
  }

  corrects(player: Player): void {
    const random = this.#random;
    const own = [...player.ringi.items.values()].filter((item) => item.type === "request" && item.key === player.ringi.key);
    if (own.length === 0) return;
    const old = random.pick(own) as Item<"request">;
    const payee = random.chance(0.3) ? random.pick(PAYEES).address : old.content.payee;
    const amount = random.chance(0.6) ? this.#amount() : old.content.amount;
    const item = this.#writesRequest(player, payee, amount, old.id, false);
    if (item === null) return;
    this.#roots.set(item.id, this.#rootOf(old.id));
    this.#count("corrected");
    this.#tell(() => `${player.name} corrects ${this.#named(old.id)} into ${this.#named(item.id)}: ${payee.slice(-4)} ${item.content.amount}, from ${item.content.first.tx_hash.slice(2, 6)}`);
  }

  /**
   * A correction that no honest program would write: it starts from any of the group's cells, from one that a waiting
   * payment for another version spends, or from what such a payment will give back. Or the program was copied from an
   * old folder, has forgotten the later versions, and corrects an old one a second time.
   */
  strays(player: Player): void {
    const random = this.#random;
    const { ringi } = player;
    const own = [...ringi.items.values()].filter((item): item is Item<"request"> => item.type === "request" && item.key === ringi.key);
    if (!this.#hasStrays || own.length === 0) return;
    const old = random.pick(own);
    const root = this.#rootOf(old.id);
    const family = own.filter(({ id }) => this.#rootOf(id) === root);
    const payee = random.chance(0.3) ? random.pick(PAYEES).address : old.content.payee;
    const amount = this.#amount() + BigInt(random.pick([0, random.int(1, 999)]));
    let { first } = old.content;
    let earlier = [...new Set(family.flatMap(({ id, content }) => [id, ...content.earlier]))].sort();
    if (random.chance(0.4)) {
      const known = ringi.known();
      const kept = new Set([old.id, ...old.content.earlier]);
      const items = known.items.filter(({ id }) => kept.has(id) || !family.some((each) => each.id === id));
      const answer = beforeAsking({ ...known, items }, { payee, amount, link: null, corrects: old.id });
      if (answer.outcome !== "can ask") return;
      ({ first } = answer);
      earlier = [...answer.earlier];
    } else {
      const signed = [...this.#given].filter(([, given]) => given.some(({ version }) => this.#rootOf(version) === root));
      const waiting = signed.flatMap(([hash]) => {
        const transaction = this.#waiting.get(hash)?.transaction;
        const { lock } = this.stage.settings;
        const back = transaction?.outputs.findIndex((output) => output.lock.args === lock.args) ?? -1;
        const spent = transaction?.inputs.map(({ previous_output }) => previous_output) ?? [];
        return [...spent, ...(back < 0 ? [] : [{ tx_hash: hash, index: `0x${back.toString(16)}` as Hex }])];
      });
      const { there } = this.stage.says();
      const cells = waiting.length > 0 && random.chance(0.5) ? waiting : there;
      if (cells.length === 0) return;
      first = random.pick(cells);
    }
    const item = ringi.writes("request", requestContent({ payee, amount, first, earlier }), []);
    this.#roots.set(item.id, root);
    this.#count("corrected from other money");
    this.#tell(
      () =>
        `${player.name} corrects ${this.#named(old.id)} into ${this.#named(item.id)}, from other money: ${payee.slice(-4)} ${amount}, from ${first.tx_hash.slice(2, 6)}, naming ${earlier.map((id) => this.#named(id)).join(" ")}`,
    );
    this.#spread(player, item);
  }

  signs(player: Player): void {
    const offered = this.#look(player).requests.filter(({ offer }) => offer?.do === "sign" || offer?.do === "build");
    if (offered.length === 0) return;
    this.#signsThis(player, this.#random.chance(0.6) ? (offered[0] as Request) : this.#random.pick(offered));
  }

  #signsThis(player: Player, { id, offer, signing }: Request, isQuiet = false): void {
    if (offer?.do !== "sign" && offer?.do !== "build") return;
    const { ringi } = player;
    const signer = ringi.signer as Hex;
    const cells = offer.do === "sign" ? offer.cells : offer.cells.map(({ out_point }) => out_point);
    const { payment, signature } = ringi.signatureOn(offer.request, cells);
    const content = { request: id, cells, payment, signer, signature };
    const given = this.#given.get(payment) ?? [];
    const held = new Set([...ringi.items.values()].flatMap((item) => (item.type === "request" ? [item.id] : [])));
    given.push({ signer, version: id, cells, player, held, fooledBy: new Set(player.fooledBy) });
    this.#given.set(payment, given);
    this.#count(offer.do === "sign" ? "signed after others" : "signed first");
    this.#tell(() => `${player.name} signs ${this.#named(id)}, payment ${payment.slice(2, 6)} (${offer.do})`);
    const others = offer.do === "sign" ? (signing?.signed.map((each) => each.signer) ?? []) : [];
    // The last signer's Neuron sends the payment. Ringi finds it on the chain later, and only then writes the item.
    if (!isQuiet && this.#isEnough([...others, signer]) && this.#random.chance(0.3)) {
      this.#sent(this.#paymentOf(offer.request, cells));
      player.later.push({ payment, content });
      this.#count("sent by the last signer");
      return;
    }
    this.#spread(player, ringi.writes("signature", content, []));
  }

  writesLater(player: Player, isQuiet = false): void {
    for (const each of player.later.splice(0)) {
      if (isQuiet || this.stage.chain.has(each.payment)) {
        this.#spread(player, player.ringi.writes("signature", each.content, []));
        this.#tell(() => `${player.name}: the item for ${each.payment.slice(2, 6)} comes later`);
      } else player.later.push(each);
    }
  }

  refuses(player: Player): void {
    const open = this.#look(player).requests.filter(({ state }) => state === "open");
    if (open.length === 0) return;
    const { id } = this.#random.pick(open);
    this.#spread(player, player.ringi.writes("refused", { request: id }, []));
    this.#count("a no");
    this.#tell(() => `${player.name} says no to ${this.#named(id)}`);
  }

  takesBack(player: Player, only?: string): void {
    const own = this.#look(player).requests.filter(
      ({ state, seat, id }) => state === "open" && seat === player.ringi.seat && (only === undefined || id === only),
    );
    if (own.length === 0) return;
    const { id } = this.#random.pick(own);
    this.#spread(player, player.ringi.writes("refused", { request: id }, []));
    this.#count("taken back");
    this.#tell(() => `${player.name} takes back ${this.#named(id)}`);
  }

  explains(player: Player): void {
    for (const { payment } of this.#look(player).unexplained) {
      const wasByHand = this.#byHand.has(payment);
      if (!wasByHand && !(this.#harshness.careless && this.#random.chance(0.5))) continue;
      player.ringi.byHand.push(payment);
      if (!wasByHand) player.fooledBy.add(payment);
      this.#count(wasByHand ? "by hand" : "by hand, but it wasn't");
      this.#tell(() => `${player.name}: ${payment.slice(2, 6)} was by hand${wasByHand ? "" : ", but it wasn't"}`);
    }
  }

  sends(player: Player, answer = this.#look(player)): void {
    const isCounted = this.#countedBy(player);
    for (const { request, cells, payment, version } of answer.send) {
      const seat = answer.requests.find(({ id }) => id === version)?.seat;
      const knows = [...player.ringi.items.values()].some(
        (item) =>
          isCounted(item) &&
          ((item.type === "refused" && item.content.request === version && this.#seatOf(item.key) === seat) ||
            (item.type === "request" && item.content.earlier.includes(version) && this.#rootOf(item.id) === this.#rootOf(version))),
      );
      if (knows) this.#trouble("sent, though it was taken back", `${player.name} ${this.#named(version)}`);
      if (this.#knowsRival(player, version, payment, cells)) {
        this.#trouble("sent, though another one could land as well", `${player.name} ${this.#named(version)}`);
      }
      this.#sent(this.#paymentOf(request, cells));
      this.#tell(() => `${player.name} sends ${payment.slice(2, 6)}`);
    }
  }

  /** Whether this program holds enough signatures for another payment for the same request that shares no cell with this one. */
  #knowsRival({ ringi }: Player, version: string, payment: Hex, cells: readonly OutPoint[]): boolean {
    const spent = new Set(cells.map(nameOf));
    const signers = new Map<Hex, Hex[]>();
    for (const item of ringi.items.values()) {
      if (item.type !== "signature") continue;
      const { content } = item;
      if (content.payment === payment || this.#rootOf(content.request) !== this.#rootOf(version)) continue;
      const given = this.#given.get(content.payment) ?? [];
      // Some items say something false.
      const isTrue = given.some(
        ({ signer, version, cells }) =>
          signer === content.signer && version === content.request && `${cells.map(nameOf)}` === `${content.cells.map(nameOf)}`,
      );
      const isRival = content.cells.every((cell) => this.stage.chain.isThere(cell) && !spent.has(nameOf(cell)));
      if (isTrue && isRival) signers.set(content.payment, [...(signers.get(content.payment) ?? []), content.signer]);
    }
    return [...signers.values()].some((each) => this.#isEnough(each));
  }

  #paymentOf(request: Parameters<typeof paymentFrom>[0], cells: readonly OutPoint[]): RawTransaction {
    return paymentFrom(request, cells, this.stage.chain.transactions) as RawTransaction;
  }

  #sent(transaction: RawTransaction): void {
    const hash = quickHash(transaction);
    // The same payment, sent twice, is the same payment. Some wait for a long time.
    const from = this.stage.chain.tip + BigInt(this.#random.pick([0, 0, 0, 3, 30]));
    if (this.#waiting.has(hash) || this.stage.chain.has(hash)) return;
    this.#waiting.set(hash, { transaction, from });
    this.#changes++;
  }

  mines(count: number, isQuiet = false): void {
    const { chain } = this.stage;
    this.#changes++;
    const random = this.#random;
    for (let i = 0; i < count; i++) {
      const ready = [...this.#waiting].filter(([, { from }]) => isQuiet || (from <= chain.tip && random.chance(0.6)));
      const landed = chain.block(...random.shuffled(ready).map(([, { transaction }]) => transaction));
      for (const hash of landed) {
        this.#waiting.delete(hash);
        this.#tell(() => `block ${chain.tip}: ${hash.slice(2, 6)}`);
      }
      for (const [hash, { transaction }] of this.#waiting) {
        if (!transaction.inputs.every(({ previous_output }) => chain.isThere(previous_output))) this.#waiting.delete(hash);
      }
    }
    if (chain.tip > this.#highest) this.#highest = chain.tip;
    this.#tell(() => `the chain is at ${chain.tip}`);
  }

  undoes(): void {
    const { chain } = this.stage;
    const random = this.#random;
    const count = random.chance(0.8) ? random.int(1, 4) : random.int(5, Math.max(5, this.#harshness.deepest));
    const least = this.#highest - BigInt(this.#harshness.deepest);
    const possible = Math.min(count, Number(chain.tip - (least > 0n ? least : 0n)));
    if (possible <= 0) return;
    const dropped = chain.undo(possible);
    this.#changes++;
    this.#count("blocks dropped");
    for (const transaction of dropped) {
      if (transaction.inputs.some(({ previous_output }) => previous_output.tx_hash.startsWith("0xeeee"))) {
        // Money from outside comes back too, but not always at once.
        if (random.chance(0.7)) this.#waiting.set(quickHash(transaction), { transaction, from: chain.tip });
        else this.#waiting.set(quickHash(transaction), { transaction, from: chain.tip + 26n });
      } else {
        this.#count("payments dropped");
        if (random.chance(0.6)) this.#waiting.set(quickHash(transaction), { transaction, from: chain.tip });
      }
    }
    this.#tell(() => `${possible} blocks dropped, with ${dropped.length} payments`);
  }

  /** Enough of them pay something without Ringi, with any of the group's cells, as wallets do. */
  paysByHand(): void {
    const random = this.#random;
    const { lock, config } = this.stage.settings;
    const cells = this.stage.says().cells;
    if (cells.length === 0) return;
    const spent = random.shuffled(cells).slice(0, random.pick([1, 1, 2]));
    const sum = spent.reduce((all, { output }) => all + BigInt(output.capacity), 0n);
    const open = [...this.stage.items.values()].filter((item): item is Item<"request"> => item.type === "request");
    const like = random.chance(0.15) && open.length > 0 ? random.pick(open).content : null;
    const amount = like?.amount ?? random.pick(AMOUNTS) + BigInt(random.pick([0, 0, 7]));
    const payee = PAYEES.find(({ address }) => address === like?.payee) ?? random.pick(PAYEES);
    const gives: Output[] = [{ lock: payee.lock, shannons: amount }];
    const left = sum - amount;
    if (left < 0n || random.chance(0.15)) gives.splice(0, 1, { lock: payee.lock, shannons: sum });
    else if (left >= 200n * CKB && random.chance(0.3)) {
      gives.push({ lock, shannons: left / 2n }, { lock, shannons: left - left / 2n });
    } else if (left >= 61n * CKB) gives.push({ lock, shannons: left });
    // Some wallets put the change first, and somebody may write data into a cell.
    if (random.chance(0.3)) gives.reverse();
    if (random.chance(0.1)) {
      const at = gives.findIndex((each) => each.lock === lock);
      if (at >= 0) gives[at] = { ...(gives[at] as Output), data: "0x01" };
    }
    const transaction: RawTransaction = {
      version: "0x0",
      cell_deps: [],
      header_deps: [],
      inputs: spent.map(({ out_point }) => ({ since: "0x0", previous_output: out_point })),
      ...outputs(gives),
    };
    const hash = quickHash(transaction);
    // The same payment as one of Ringi's: then it's that one.
    if (this.#given.has(hash)) return;
    this.#byHand.add(hash);
    this.#sent(transaction);
    this.#count("paid by hand");
    this.#tell(() => `by hand (${config.threshold} of them): ${hash.slice(2, 6)}, ${amount} to ${payee.address.slice(-4)}`);
  }

  getsMoney(): void {
    const { chain, settings } = this.stage;
    chain.pay({ lock: settings.lock, shannons: BigInt(this.#random.pick([100, 200, 300])) * CKB });
    this.#changes++;
    if (chain.tip > this.#highest) this.#highest = chain.tip;
  }

  crashes(player: Player): void {
    if (this.#random.chance(0.5)) {
      player.ringi.checked.clear();
      player.ringi.transactions.clear();
      return;
    }
    player.goBack();
    // Nobody gets in without the items that say who's in: those come with the setup.
    player.ringi.hears(...[...this.stage.items.values()].filter(({ type }) => type === "group"));
    this.#count("an old folder");
    this.#tell(() => `${player.name} goes back to an old folder`);
  }

  // What the nodes say.

  changesNodes(player: Player): void {
    const random = this.#random;
    const bad = this.#badMode();
    const good: Mode = random.chance(0.8) ? { kind: "honest" } : { kind: "behind", blocks: random.int(1, 3) };
    const pair = random.chance(0.15) ? [{ kind: "silent" } as const, bad] : random.chance(0.4) ? [good, { kind: "honest" } as const] : [good, bad];
    player.modes = (random.chance(0.5) ? pair : pair.toReversed()) as unknown as Player["modes"];
    player.changes++;
    this.#tell(() => `${player.name}'s nodes: ${player.modes.map(({ kind }) => kind).join(", ")}`);
  }

  #badMode(): Mode {
    const random = this.#random;
    const kind = random.pick(["silent", "behind", "hides payments", "hides cells", "with the pool", "with the pool", "invents"] as const);
    if (kind === "behind") return { kind, blocks: random.pick([1, 5, 30]) };
    if (kind === "hides payments") return { kind, blocks: random.pick([5, 30, 60]) };
    if (kind === "hides cells") return { kind, digit: random.int(0, 15).toString(16) };
    if (kind !== "invents") return { kind };
    const { cells, tip } = this.stage.says();
    const requests = [...this.stage.items.values()].filter((item): item is Item<"request"> => item.type === "request");
    if (cells.length === 0) return { kind: "silent" };
    const cell = random.pick(cells);
    const { payee, amount } =
      requests.length > 0 && random.chance(0.7) ? random.pick(requests).content : { payee: PAYEES[0]?.address as string, amount: 100n * CKB };
    const { transactions } = this.stage.chain;
    const like = random.chance(0.7) ? paymentFrom({ group: this.stage.settings, payee, amount }, [cell.out_point], transactions) : null;
    const lock = random.chance(0.5) ? this.stage.settings.lock : singleKey(201);
    // Not one that people really sign: this node makes it up.
    const payment: RawTransaction = like ?? {
      version: "0x0",
      cell_deps: [],
      header_deps: [],
      inputs: [{ since: "0x0", previous_output: cell.out_point }],
      ...outputs([{ lock, shannons: BigInt(cell.output.capacity) - 5n }]),
    };
    // Whoever wants to spend what it gives gets the whole of it from this node, and its hash fits.
    transactions.set(quickHash(payment), payment);
    return { kind, payment, block: tip - BigInt(random.pick([0, 3, 40])) };
  }

  #says(mode: Mode): NodeSays | null {
    const { stage } = this;
    const { tip } = stage.chain;
    const back = (blocks: number): bigint => (tip > BigInt(blocks) ? tip - BigInt(blocks) : 0n);
    switch (mode.kind) {
      case "silent":
        return null;
      case "honest":
        return stage.says();
      case "behind":
        return stage.says(back(mode.blocks));
      case "hides payments":
        return { ...stage.says(back(mode.blocks)), tip };
      case "with the pool":
        return stage.says(tip, [...this.#waiting.values()].map(({ transaction }) => transaction));
      case "hides cells":
        return hidingCells(stage.says(), ({ tx_hash }) => tx_hash.at(-1) === mode.digit);
      case "invents":
        return withPayment(stage.says(), stage.settings.lock, quickHash(mode.payment), mode.payment, mode.block < 1n ? 1n : mode.block);
    }
  }

  // Bad members, and the one who lets others in.

  /** Items that say something false. Whoever writes them is in the group. */
  cheats(player: Player): void {
    const random = this.#random;
    const requests = [...player.ringi.items.values()].filter((item) => item.type === "request");
    const signatures = [...player.ringi.items.values()].filter((item) => item.type === "signature") as Item<"signature">[];
    if (requests.length === 0) return;
    const request = random.pick(requests).id;
    const others = requests.filter(({ key }) => key !== player.ringi.key) as Item<"request">[];
    if (others.length > 0 && random.chance(0.3)) {
      // It says that it corrects what somebody else has asked for.
      const { id, content } = random.pick(others);
      const item = player.ringi.writes("request", { ...content, payee: random.pick(PAYEES).address, earlier: [id] }, []);
      this.#roots.set(item.id, item.id);
      this.#tell(() => `${player.name} says that ${this.#named(item.id)} corrects ${this.#named(id)}`);
      this.#spread(player, item);
      return;
    }
    const cells = this.stage.says().cells.map(({ out_point }) => out_point);
    const signers = this.stage.settings.config.public_key_hashes;
    const made = `0x${randomId(random)}` as Hex;
    const like = signatures.length > 0 ? random.pick(signatures).content : null;
    const some = cells.length > 0 ? [random.pick(cells)] : [{ tx_hash: made, index: "0x0" as const }];
    const contents: Contents["signature"][] = [
      // Somebody else's name.
      { request, cells: some, payment: made, signer: random.pick(signers), signature: `0x${"5a".repeat(52)}` },
      // Their own signature, for a payment that isn't this one.
      ...(player.ringi.signer === null
        ? []
        : [{ request, cells: some, payment: made, signer: player.ringi.signer, signature: `${player.ringi.signer}${made.slice(2)}` as Hex }]),
      // A real signature, said to be for something else.
      ...(like === null ? [] : [{ ...like, request }, { ...like, cells: some }, { ...like, signer: random.pick(signers) }]),
    ];
    const content = random.pick(contents);
    if (content.payment === made && content.signer === player.ringi.signer) {
      this.#given.set(made, [{ signer: content.signer, version: request, cells: [], player: null, held: new Set(), fooledBy: new Set() }]);
    }
    this.#count("a false item");
    this.#tell(() => `${player.name} writes a false signature for ${this.#named(request)}`);
    this.#spread(player, player.ringi.writes("signature", content, []));
  }

  /** A program is taken out, and its member gets a new one. The items that the creator has from it still count. */
  takesOut(): void {
    const random = this.#random;
    const [creator, ...others] = this.players;
    const player = random.pick(others.filter(({ isOut }) => !isOut));
    if (creator === undefined || player === undefined || others.length > 6) return;
    const { key, seat } = player.ringi;
    const items = [...creator.ringi.items.values()].filter((item) => item.key === key).map(({ id }) => id).sort();
    player.isOut = true;
    this.#spread(creator, creator.ringi.writes("removed", { key, items }, []));
    this.#count("a program taken out");
    this.#tell(() => `${player.name} is taken out, with ${items.length} items that count`);
    const next = this.#secondComputer(seat);
    this.meets(creator, next);
  }

  // What everybody is shown, held against what's true.

  #look(player: Player): Answer {
    const { ringi, last } = player;
    const { items, byHand } = ringi;
    // As long as nothing has changed that it can see, it needn't look again.
    const seen = `${this.#changes} ${player.changes} ${items.size} ${byHand.length}`;
    if (last?.seen === seen) return last.answer;
    let answer: Answer;
    try {
      answer = ringi.look();
    } catch (error) {
      this.#trouble("no answer", String(error));
      throw error;
    }
    this.#count(this.#isQuiet ? "looks when it's quiet" : "looks");
    player.last = { seen, answer };
    this.#checks(player, answer);
    if (this.#random.chance(0.02)) this.#asksAgain(player, answer);
    return answer;
  }

  #checks(player: Player, { requests, group }: Answer): void {
    const { chain, items } = this.stage;
    const isCounted = this.#countedBy(player);
    for (const { id, state, paid, signing, offer, content, key, correctedBy, takenBack, seat } of requests) {
      this.#count(`${state}${offer === null ? "" : `, ${told(offer)}`}`);
      const root = this.#rootOf(id);
      const isCorrected = correctedBy.some((each) => each !== id && this.#rootOf(each) === root);
      const isBack = (): boolean =>
        [...items.values()].some((item) => item.type === "refused" && item.content.request === id && this.#seatOf(item.key) === seat);
      const isOut = !isCounted({ id, key });
      if ((state === "corrected" && !isCorrected) || (takenBack !== null && !isBack()) || isOut) {
        this.#trouble("a state that isn't so", `${player.name} ${this.#named(id)}: ${state}${isOut ? ", of a program that's out" : ""}`);
      }
      if (player.isOut && group.removed.includes(player.ringi.key) && offer !== null) {
        this.#trouble("a state that isn't so", `${player.name} is out, and gets an offer`);
      }
      if (state === "over") this.#saidOver.set(id, content.earlier);
      if (state === "landed" && paid !== null) {
        const isSo = chain.has(paid.payment) && chain.tip >= paid.block.number + 24n;
        if (!isSo) this.#trouble("landed, but it isn't so", `${player.name} ${this.#named(id)}`);
      }
      if (state === "landed" && paid === null) this.#trouble("landed, but it isn't so", `without a payment: ${content.purpose}`);
      if (signing === null) continue;
      const given = this.#given.get(signing.payment) ?? [];
      const isSigned = ({ signer }: { readonly signer: Hex }): boolean => given.some((each) => each.signer === signer);
      if (!signing.signed.every(isSigned)) this.#trouble("a signature that isn't one", `${player.name} ${this.#named(id)}`);
      if (signing.isComplete && !this.#isEnough(given.map(({ signer }) => signer))) {
        this.#trouble("a signature that isn't one", `${player.name} ${this.#named(id)}: complete`);
      }
    }
  }

  /** The same items in another order, some of them twice, the nodes the other way round, and nothing remembered. */
  #asksAgain(player: Player, answer: Answer): void {
    const known = player.ringi.known();
    const items = this.#random.shuffled([...known.items, ...known.items.filter(() => this.#random.chance(0.2))]);
    const [one, two] = known.nodes;
    const { checked, ...rest } = known;
    const again = workOut({ ...rest, items, nodes: [two, one] });
    this.#count("asked again in another order");
    if (shown(again) !== shown(answer)) this.#trouble("different answers", player.name);
  }

  /** What whoever asks has to be asked themselves: is it the same? */
  #checksQuestion(player: Player, { payee, amount }: Contents["request"], corrects: string | null): void {
    const answer = this.#look(player);
    const root = corrects === null ? null : this.#rootOf(corrects);
    const like = answer.requests.filter(
      (each) => each.content.payee === payee && each.content.amount === amount && each.state !== "landed" && this.#rootOf(each.id) !== root,
    );
    if (like.length > 0) this.#trouble("a question that wasn't asked", player.name);
  }

  // The end.

  /** The storm is over: the nodes are honest, every message arrives, and everybody does what's asked of them. */
  #calm(): void {
    const { players } = this;
    this.#tell(() => "it gets quiet");
    this.#isQuiet = true;
    for (const player of players) {
      this.writesLater(player, true);
      player.modes = [{ kind: "honest" }, { kind: "honest" }];
      player.changes++;
    }
    this.#everybodyHears();
    this.mines(1, true);
    this.mines(30);
    for (let round = 0; round < 60; round++) {
      this.#count("rounds when it's quiet");
      let isBusy = false;
      for (const player of this.#random.shuffled(players)) {
        if (player.isOut) continue;
        let answer = this.#look(player);
        if (this.#explainsTruly(player, answer)) {
          isBusy = true;
          answer = this.#look(player);
        }
        // Once something is sent, everybody waits for the next block.
        if (answer.send.length > 0) {
          this.sends(player, answer);
          isBusy = true;
          break;
        }
        const request = this.#mayYetSign(player, answer);
        if (request !== undefined) {
          this.#signsThis(player, request, true);
          this.#everybodyHears();
          isBusy = true;
        }
        isBusy = this.#asksAnew(player, answer) || isBusy;
        isBusy = this.#givesUp(player, answer) || isBusy;
        // Some things go on by themselves, with another block.
        isBusy = answer.requests.some(({ offer }) => offer?.do === "wait" && offer.block !== null) || isBusy;
      }
      if (!isBusy && this.#waiting.size === 0) break;
      this.mines(1, true);
      this.mines(24);
    }
    const [first] = players;
    if (first === undefined) return;
    for (const { id, state, offer } of this.#look(first).requests) {
      if (state !== "open") continue;
      // Without money nobody can pay.
      if (offer?.do === "wait" && offer.reason.startsWith("money.")) this.#count("open at the end: no money");
      else this.#trouble("stuck", `${this.#named(id)}: ${offer === null ? "nothing" : told(offer)}`);
    }
  }

  /** What somebody signs who does whatever they're asked for, and stays with their no. */
  #mayYetSign({ ringi }: Player, { requests }: Answer): Request | undefined {
    return requests.find(
      ({ offer, refusals }) =>
        (offer?.do === "sign" || offer?.do === "build") && !refusals.some(({ seat }) => seat === ringi.seat),
    );
  }

  /** What anybody has, or what's still on its way. What was lost with a computer stays lost. */
  #everybodyHears(): void {
    const all = new Map<string, Item>();
    for (const { ringi, inbox } of this.players) {
      for (const item of ringi.items.values()) if (item.type !== "newer") all.set(item.id, item);
      for (const { item } of inbox.splice(0)) all.set(item.id, item);
    }
    for (const { ringi } of this.players) ringi.hears(...all.values());
  }

  /** People talk to each other, and say what's true. */
  #explainsTruly(player: Player, { unexplained }: Answer): boolean {
    let isBusy = false;
    for (const { payment, stops } of unexplained) {
      const paidFor = new Set((this.#given.get(payment) ?? []).map(({ version }) => this.#rootOf(version)));
      // It was for a version of this very request that nobody has any more. Then whoever asked takes the request back.
      const own = stops.filter((id) => paidFor.has(this.#rootOf(id)));
      for (const id of own) {
        const { requests } = this.#look(player);
        if (requests.find((each) => each.id === id)?.seat === player.ringi.seat) {
          this.takesBack(player, id);
          this.#everybodyHears();
          isBusy = true;
        }
      }
      if (own.length > 0) continue;
      player.ringi.byHand.push(payment);
      isBusy = true;
    }
    return isBusy;
  }

  /**
   * The versions of a request start from different money, or one of them was lost with the only computer that had it, or
   * it starts from a cell that nothing can spend. Ringi says what helps: take it back, and ask anew.
   */
  #givesUp(player: Player, { requests }: Answer): boolean {
    const reasons: string[] = ["wait.elsewhere", "wait.version", "wait.version-removed"];
    if (this.#waiting.size === 0) reasons.push("wait.on-its-way");
    const stuck = requests.filter(
      ({ seat, offer }) =>
        seat === player.ringi.seat && offer?.do === "wait" && offer.block === null && reasons.includes(offer.reason),
    );
    for (const { id, content } of stuck) {
      this.takesBack(player, id);
      this.#everybodyHears();
      this.#count("taken back, to ask anew");
      const root = this.#rootOf(id);
      if (stuck.length > 1 || [...this.#anew.values()].includes(root)) continue;
      this.asks(player, { payee: content.payee, amount: content.amount, instead: id });
      this.#everybodyHears();
    }
    return stuck.length > 0;
  }

  /** Whoever still wants what's over asks anew. */
  #asksAnew(player: Player, { requests }: Answer): boolean {
    let isBusy = false;
    if (player.isOut) return false;
    for (const { id, state, seat, content } of requests) {
      const root = this.#rootOf(id);
      if (state !== "over" || seat !== player.ringi.seat || [...this.#anew.values()].includes(root)) continue;
      isBusy = this.asks(player, { payee: content.payee, amount: content.amount, instead: id }) || isBusy;
      this.#everybodyHears();
      this.#count("asked anew");
    }
    return isBusy;
  }

  /** Whether anything was paid that shouldn't have been. */
  #judge(): void {
    const { chain } = this.stage;
    const paid = new Map<string, Hex[]>();
    const hashes = [...this.#given.keys()].filter((hash) => chain.has(hash));
    for (const hash of hashes) {
      this.#count("landed through Ringi");
      for (const root of new Set((this.#given.get(hash) ?? []).map(({ version }) => this.#rootOf(version)))) {
        paid.set(root, [...(paid.get(root) ?? []), hash]);
      }
    }
    for (const [root, payments] of paid) {
      if (payments.length > 1) this.#paidTwice(root, payments, "paid twice");
      const before = this.#anew.get(root);
      const earlier = before === undefined ? [] : (paid.get(before) ?? []);
      if (earlier.length > 0) this.#paidTwice(root, [...earlier, ...payments], "paid after over");
    }
    // Whoever asked can still correct it: then it has a new start.
    const paidFor = new Set(hashes.flatMap((hash) => (this.#given.get(hash) ?? []).map(({ version }) => version)));
    for (const [id, earlier] of this.#saidOver) {
      if ([id, ...earlier].some((each) => paidFor.has(each))) this.#trouble("paid after over", `${this.#named(id)} was over`);
    }
  }

  /** It's the program's fault unless everybody who signed the later one had said that the earlier one was by hand. */
  #paidTwice(root: string, payments: readonly Hex[], what: What): void {
    const isFooled = payments.some((later) =>
      payments.some((earlier) => earlier !== later && (this.#given.get(later) ?? []).every(({ fooledBy }) => fooledBy.has(earlier))),
    );
    if (isFooled) this.#count("paid twice because somebody said that it was by hand");
    else if (!this.#areNamed(payments) && !this.#wasKnown(payments)) this.#count("paid twice: two copies of one folder, and nobody knew");
    else this.#trouble(what, `${this.#named(root)}: ${payments.map((hash) => hash.slice(2, 6)).join(", ")}`);
  }

  /** Whether two of these payments are for one version, or for two of which one names the other. */
  #areNamed(payments: readonly Hex[]): boolean {
    const all = payments.map((hash) => (this.#given.get(hash) ?? []).map(({ version }) => version));
    const isNamed = (a: string, b: string): boolean => {
      const earlier = (this.stage.items.get(b) as Item<"request">).content.earlier;
      return a === b || earlier.some((id) => isNamed(a, id));
    };
    return all.some((some, i) => all.some((others, j) => i !== j && some.some((a) => others.some((b) => isNamed(a, b)))));
  }

  /**
   * Whether one program offered two of these payments, and held the version that the first one was for when it offered
   * the second. If neither version names the other, nothing more can be promised: whoever asks could as well ask two
   * halves of the group for two things.
   */
  #wasKnown(payments: readonly Hex[]): boolean {
    const all = payments.map((hash) => this.#given.get(hash) ?? []);
    return all.some((later, i) =>
      all.some(
        (earlier, j) =>
          i !== j &&
          later.some(({ player, held }) => player !== null && earlier.some((each) => each.player === player && held.has(each.version))),
      ),
    );
  }

  // Small things.

  #isEnough(signers: readonly Hex[]): boolean {
    const { public_key_hashes: keys, require_first_n: first, threshold } = this.stage.settings.config;
    const signed = keys.map((key) => signers.includes(key));
    return signed.filter(Boolean).length >= threshold && signed.slice(0, first).every(Boolean);
  }

  /** Whether an item counts, by the lists of the creator that this program has: a program that's out says nothing any more. */
  #countedBy({ ringi }: Player): (item: { readonly id: string; readonly key: string }) => boolean {
    const removed = [...ringi.items.values()].flatMap((item) => (item.type === "removed" ? [item.content] : []));
    return ({ id, key }) => {
      const lists = removed.filter((each) => each.key === key);
      return lists.length === 0 || lists.some(({ items }) => items.includes(id));
    };
  }

  #seatOf(key: string): number | undefined {
    return this.players.find(({ ringi }) => ringi.key === key)?.ringi.seat;
  }

  #rootOf(id: string): string {
    return this.#roots.get(id) ?? id;
  }

  /** A short name for a request: which one, and which version. */
  #named(id: string): string {
    const root = this.#rootOf(id);
    const versions = [...this.#roots].filter(([, each]) => each === root).map(([each]) => each);
    return `R${[...new Set(this.#roots.values())].indexOf(root) + 1}.${versions.indexOf(id) + 1}`;
  }

  #count(what: string): void {
    this.counts.set(what, (this.counts.get(what) ?? 0) + 1);
  }

  #trouble(what: What, more: string): void {
    this.troubles.push({ what, more });
    this.#tell(() => `>>> ${what}: ${more}`);
  }

  #tell(text: () => string): void {
    if (this.#harshness.isTold) this.log.push(`${this.#step} ${text()}`);
  }
}

const told = (offer: Offer): string => (offer.do === "wait" ? offer.reason : offer.do);
