// Some weeks of a group: money comes in, somebody asks for payments, members look at them hours apart, sign, and look
// again. Whatever has enough signatures is sent by somebody. The chain drops some of its newest blocks now and then.
// How often is somebody paid twice?

import assert from "node:assert/strict";
import { test } from "node:test";

import { build, choose, mayFollow, type Built, type LiveCell, type NodeCells, type PaymentRequest, type RawTransaction } from "../src/engine/index.ts";
import { DEPTH } from "../src/engine/rules.ts";
import { UNKNOWN_LOCK } from "./build.ts";
import { CKB, Ledger, addMoney, addressOf, groupOf } from "./chain.ts";
import { Random } from "./random.ts";

const LIVES = Number(process.env["RINGI_LIVES"] ?? 20);

interface Rules {
  /** A request names the first cell of its payments. */
  readonly named: boolean;
  /** A member signs another payment for a request only if it can't land beside those that the member knows of. */
  readonly follows: boolean;
}

interface Signed {
  readonly built: Built;
  readonly tx: RawTransaction;
  readonly signers: Set<number>;
}

/** A request, with the payments that anybody has signed for it. */
interface Asked {
  request: PaymentRequest;
  readonly payments: Map<string, Signed>;
}

class Life {
  readonly #random: Random;
  readonly #rules: Rules;
  readonly #ledger = new Ledger();
  readonly #members: number;
  readonly #threshold: number;
  readonly #group: PaymentRequest["group"];
  readonly #requests: Asked[] = [];
  #head = 10_000;
  /** No two payments share a place in a block. */
  #place = 100;
  /** Whether every node is up to date and right. */
  #isCalm = false;

  constructor(seed: number, rules: Rules) {
    const random = new Random(seed);
    this.#random = random;
    this.#rules = rules;
    this.#members = random.int(2, 5);
    this.#threshold = random.int(1, this.#members);
    this.#group = groupOf("multisig-v2", 0, this.#threshold, Array.from({ length: this.#members }, (_, i) => i + 1));
    for (let block = 100; block < 9_900; block += random.int(200, 900)) this.#receive(block);
  }

  #receive(block: number): void {
    addMoney(this.#random, this.#ledger, this.#group.lock, block, this.#random.pick([0, 1, 1, 1, 1]));
  }

  /** What a member's two nodes list. They can be up to 40 blocks behind, and now and then both miss the same cells. */
  #nodes(): [NodeCells, NodeCells] {
    const random = this.#random;
    if (this.#isCalm) return [this.#ledger.at(this.#head), this.#ledger.at(this.#head)];
    const missing = new Set<LiveCell>();
    if (random.chance(0.1)) {
      for (const cell of this.#ledger.at(this.#head).cells) if (random.chance(0.4)) missing.add(cell);
    }
    const node = (): NodeCells => {
      const { tip, cells } = this.#ledger.at(this.#head - random.pick([0, 0, 0, 1, 3, random.int(0, 40)]));
      const misses = random.chance(0.1) ? 0.4 : 0;
      return { tip, cells: cells.filter((cell) => !missing.has(cell) && !random.chance(misses)) };
    };
    return [node(), node()];
  }

  /** The same request, for a payment from the money that's there now. */
  #askedNow(request: PaymentRequest): PaymentRequest | null {
    if (!this.#rules.named) return request;
    const chosen = choose({ ...request, first: null }, this.#nodes());
    return chosen.outcome === "chosen" ? { ...request, first: (chosen.cells[0] as LiveCell).out_point } : null;
  }

  #ask(): void {
    const id = this.#requests.length.toString(16).padStart(4, "0");
    const request = this.#askedNow({
      group: this.#group,
      payee: addressOf({ ...UNKNOWN_LOCK, args: `0x${id}` }),
      amount: BigInt(this.#random.int(63, 900)) * CKB,
      first: null,
    });
    if (request !== null) this.#requests.push({ request, payments: new Map() });
  }

  /** A member looks at a request: their program builds its payment, and they sign it. */
  #look(member: number, { request, payments }: Asked): void {
    const chosen = choose(request, this.#nodes());
    if (chosen.outcome !== "chosen") return;
    const built = build(request, chosen.cells, this.#ledger.transactions);
    assert.ok(built.outcome === "built");
    // The member knows what they signed themselves, and has heard of half of the others.
    const known = [...payments.values()].filter(({ signers }) => signers.has(member) || this.#random.chance(0.5));
    const tip = BigInt(this.#head - this.#random.int(0, 3));
    const earlier = known.map(({ built: { payment }, tx }) => ({
      payment,
      fate: this.#ledger.fateOf(payment.transactionHash, tx, tip),
    }));
    // Nobody signs once they've seen that it's paid.
    if (earlier.some(({ fate }) => fate === "landed")) return;
    if (this.#rules.follows && mayFollow(built.payment, earlier).outcome !== "allowed") return;
    const id = built.payment.unsignedId;
    const tx = JSON.parse(new TextDecoder().decode(built.file)).transaction;
    const signed = payments.get(id) ?? { built, tx, signers: new Set() };
    signed.signers.add(member);
    payments.set(id, signed);
  }

  /** Whether the cell that a request names went into something else, for good: no payment for it can land any more. */
  #isOver(asked: Asked): boolean {
    const { first } = asked.request;
    const spent = first === null ? null : this.#ledger.spentIn(first, BigInt(this.#head));
    return spent !== null && spent + DEPTH <= this.#head && this.#countOf(asked) === 0;
  }

  #send(chance: number): void {
    for (const { payments } of this.#requests) {
      for (const { tx, signers } of payments.values()) {
        if (signers.size < this.#threshold || !this.#random.chance(chance)) continue;
        this.#place += 1;
        this.#ledger.land(tx, BigInt(this.#head), this.#place);
      }
    }
  }

  #countOf({ payments }: Asked): number {
    const isLanded = ({ built, tx }: Signed) =>
      this.#ledger.fateOf(built.payment.transactionHash, tx, BigInt(this.#head)) === "landed";
    return [...payments.values()].filter(isLanded).length;
  }

  #askAnew(asked: Asked): void {
    if (this.#rules.named && this.#isOver(asked)) asked.request = this.#askedNow(asked.request) ?? asked.request;
  }

  /** Lives for so many steps, and gives what became of each request. */
  run(steps: number): string[] {
    const random = this.#random;
    for (let step = 0; step < steps; step++) {
      this.#head += random.int(1, 12);
      if (random.chance(0.15)) this.#receive(this.#head);
      if (random.chance(0.1)) {
        // The new blocks are at least as many as those that they replace.
        this.#ledger.undo(BigInt(this.#head - random.int(1, Number(DEPTH))));
        this.#head += 1;
      }
      if (random.chance(0.15)) this.#ask();
      const recent = this.#requests.slice(-4);
      for (let looks = 2; looks > 0 && recent.length > 0; looks--) {
        this.#look(random.int(1, this.#members), random.pick(recent));
      }
      for (const each of recent) this.#askAnew(each);
      this.#send(0.2);
    }
    // Then whatever still can land does, and everybody looks once more at what isn't paid.
    this.#isCalm = true;
    for (const each of this.#requests) {
      this.#send(1);
      this.#head += 8_000;
      this.#askAnew(each);
      for (let member = 1; member <= this.#members; member++) this.#look(member, each);
      this.#send(1);
    }
    return this.#requests.map((each) => {
      const count = this.#countOf(each);
      if (count > 0) return count > 1 ? "PAID TWICE" : "paid once";
      // Where the named cell is gone for good, what counts is the answer to whoever asks anew.
      const request = this.#isOver(each) ? { ...each.request, first: null } : each.request;
      const chosen = choose(request, this.#nodes());
      return chosen.outcome === "can't" && chosen.reason.startsWith("money.") ? "short of money" : "STUCK";
    });
  }
}

test("some weeks of many groups: with a cell's name in the request nobody is paid twice, and nothing gets stuck", (t) => {
  const ALL: [string, Rules][] = [
    ["The order of the cells alone", { named: false, follows: false }],
    ["And no member signs two that could both land", { named: false, follows: true }],
    ["The request names its first cell", { named: true, follows: false }],
    ["Both", { named: true, follows: true }],
  ];
  const [order, , named, both] = ALL.map(([name, rules]) => {
    const counts = new Map<string, number>();
    for (let seed = 1; seed <= LIVES; seed++) {
      for (const what of new Life(seed, rules).run(80)) counts.set(what, (counts.get(what) ?? 0) + 1);
    }
    t.diagnostic(`${name}: ${[...counts].map(([what, count]) => `${count} ${what}`).join(", ")}`);
    return counts;
  });
  assert.ok((order?.get("PAID TWICE") ?? 0) > 0, "nothing in here could go wrong at all");
  for (const counts of [named, both]) {
    assert.ok((counts?.get("paid once") ?? 0) > LIVES);
    for (const never of ["PAID TWICE", "STUCK"]) assert.equal(counts?.get(never), undefined);
  }
});
