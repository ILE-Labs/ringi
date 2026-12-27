// A payment with enough signatures goes to both nodes, and nobody has to press anything for it. Whatever the nodes
// answer, only the chain says what became of it, so the rules name it again at each look until it's in a block.

import type { Hex } from "../engine/sheet.ts";
import { finished, type ToSend } from "../group/index.ts";
import { together } from "../store/together.ts";
import type { Cannot } from "./group.ts";
import type { Memory } from "./memory.ts";
import type { Outside } from "./outside.ts";
import type { PaymentFiles } from "./payments.ts";

/** Before this time has passed, nothing is sent a second time. */
const AGAIN = 60_000;

export class Sending {
  readonly #memory: Memory;
  readonly #outside: Outside;
  readonly #files: PaymentFiles;
  /** When each was last sent, by the clock that never jumps. */
  readonly #last = new Map<Hex, number>();
  /** Those that aren't to be sent and that both nodes have answered about since the start. */
  readonly #asked = new Set<Hex>();
  /** Those that a node has and that aren't in a block yet, with the time when that was first seen. */
  readonly waiting = new Map<Hex, number>();
  /** Why a finished payment couldn't be saved, and so wasn't sent. */
  trouble: Cannot | null = null;

  constructor(memory: Memory, outside: Outside, files: PaymentFiles) {
    this.#memory = memory;
    this.#outside = outside;
    this.#files = files;
  }

  /**
   * Sends whatever the rules name now, unless a node has it already or it went out a moment ago. Never twice at a time:
   * what's signed here goes out at once, and on a slow disk the next look comes before that's done.
   */
  readonly all = together<void>(() => this.#all());

  /**
   * One after the other, in the rules' order, which is the same in every program: where several spend the same cell,
   * both nodes get the same one first and refuse the rest. Side by side, each node could hold another one.
   */
  async #all(): Promise<void> {
    const { answer } = this.#memory;
    if (answer?.outcome !== "worked out") return;
    this.trouble = null;
    // Without any node the rules name nothing. Then nobody knows more than before.
    if (answer.nodes.answered === 0) return;
    for (const payment of this.waiting.keys()) if (this.#memory.isInBlock(payment)) this.waiting.delete(payment);
    for (const entry of answer.send) await this.#one(entry);
    // Once its request is taken back, the rules don't name a payment here any more, and it's never sent again. But it
    // can still land. So the nodes are asked about it once, and then for as long as one of them has it.
    const named = new Set(answer.send.map(({ payment }) => payment));
    const others = answer.requests.flatMap(({ canStillLand, paid, signing }) =>
      canStillLand && paid === null && signing !== null && !this.#asked.has(signing.payment) ? [signing.payment] : [],
    );
    for (const payment of new Set([...this.waiting.keys(), ...others])) {
      if (!named.has(payment)) await this.#ask(payment);
    }
  }

  /** Whether a node still has it. By its hash alone, so it's one small question, and nothing can go out. */
  async #ask(payment: Hex): Promise<void> {
    const said = await this.#outside.nodes.signedCopies(payment);
    // One that was silent may be the one that has it.
    if (said.every(({ ok }) => ok)) this.#asked.add(payment);
    const has = said.flatMap((each) => (each.ok ? [each.transaction !== null] : []));
    if (has.includes(true)) this.#saw(payment);
    else if (has.length > 0) this.waiting.delete(payment);
  }

  async #one(entry: ToSend): Promise<void> {
    const { nodes, clocks } = this.#outside;
    const done = finished(entry, this.#memory);
    // Mostly an earlier transaction that isn't here yet: it's in `wanted`.
    if (done.outcome !== "finished") return;
    const { payment } = entry;
    this.trouble = (await this.#files.keep(payment, done.file)) ?? this.trouble;
    if (this.trouble !== null) return;
    const last = this.#last.get(payment);
    if (last !== undefined) {
      const now = await nodes.look(done.transaction);
      const words = now.nodes.flatMap((said) => (said.ok ? [said.state] : []));
      if (words.includes("waiting")) this.#saw(payment);
      else if (words.length > 0) this.waiting.delete(payment);
      if (!words.includes("free") || clocks.passed() - last < AGAIN) return;
    }
    this.#last.set(payment, clocks.passed());
    const sent = await nodes.send(done.transaction);
    if (sent.nodes.some((said) => said.ok && said.has)) this.#saw(payment);
  }

  #saw(payment: Hex): void {
    if (!this.waiting.has(payment)) this.waiting.set(payment, this.#outside.clocks.now());
  }
}
