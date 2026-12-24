// All that Ringi asks one node in one go, within one limit of time, and the same talk with both nodes side by side.

import { addressOf, ask, resultOf, type Question, type Reply } from "./ask.ts";
import { changed, hexOf, tipHeader, type Block } from "./form.ts";
import { LIMITS, NODES, NodeTrouble, type Both, type Limits, type Nodes, type Said } from "./nodes.ts";

export interface Options {
  /** For tests, which bring their own. There's no setting for this. */
  readonly nodes?: Nodes;
  readonly limits?: Limits;
}

/** More time for a question about many cells or transactions. The two nodes take up to 40 ms for one of them. */
export const withTimeFor = (many: number, { limits = LIMITS, ...rest }: Options): Options => ({
  ...rest,
  limits: { ...limits, secondsInAll: limits.secondsInAll + many / 25 },
});

const NEWEST: Question = { method: "get_tip_header", params: [] };

export const sameBlock = (a: Block, b: Block): boolean => a.number === b.number && a.hash === b.hash;

/** Which block a node's chain has at this height. */
export const hashAt = (height: bigint): Question => ({ method: "get_block_hash", params: [hexOf(height)] });

/** A question, and what becomes of its answer. */
export interface Errand {
  readonly question: Question;
  readonly take: (result: unknown) => void;
}
/**
 * So many at a time that the answers fit in the limit, as long as they're of an ordinary size. On 24 December 2026 both
 * nodes gave 100 whole transactions, 3.6 million bytes, in about three seconds.
 */
const AT_ONCE = 100;

export class Talk {
  readonly node: string;
  readonly limits: Limits;
  readonly #until: number;
  readonly #signal: AbortSignal | undefined;

  constructor(node: string, limits: Limits, signal?: AbortSignal) {
    this.node = node;
    this.limits = limits;
    this.#until = performance.now() + limits.secondsInAll * 1000;
    this.#signal = signal;
  }

  /** Never takes longer than what's left of the time for everything. */
  ask(questions: readonly Question[], seconds = this.limits.seconds): Promise<readonly Reply[]> {
    const left = Math.max(0, (this.#until - performance.now()) / 1000);
    return ask(this.node, questions, { seconds: Math.min(seconds, left), bytes: this.limits.bytes }, this.#signal);
  }

  /** Answers from one moment: the chain's newest block is the same before and after them. Null when it isn't. */
  async askAtOnce(questions: readonly Question[]): Promise<{ tip: Block; results: unknown[] } | null> {
    const results = (await this.ask([NEWEST, ...questions, NEWEST])).map(resultOf);
    const [tip, then] = [tipHeader(results.shift()), tipHeader(results.pop())];
    return sameBlock(tip, then) ? { tip, results } : null;
  }

  /**
   * Asks any number of things, and hands over each answer. Some answers are large, and some lines are slow: what's too
   * much together is asked for in halves, and one thing alone gets all the time that's left. With a block, only a
   * machine whose chain has it may answer.
   */
  async run(errands: readonly Errand[], above?: Block): Promise<void> {
    const some = async (part: readonly Errand[]): Promise<void> => {
      const [isAlone, half] = [part.length === 1, Math.ceil(part.length / 2)];
      const questions = part.map(({ question }) => question);
      let replies: readonly Reply[];
      try {
        const all = above === undefined ? questions : [...questions, hashAt(above.number)];
        replies = await this.ask(all, isAlone ? Infinity : this.limits.seconds);
      } catch (error) {
        const isMuch = error instanceof NodeTrouble && (error.trouble === "too-large" || error.trouble === "too-slow");
        if (!isMuch || isAlone) throw error;
        await some(part.slice(0, half));
        return some(part.slice(half));
      }
      if (above !== undefined && resultOf(replies.at(-1)) !== above.hash) throw changed();
      for (const [i, { take }] of part.entries()) take(resultOf(replies[i]));
    };
    for (let i = 0; i < errands.length; i += AT_ONCE) await some(errands.slice(i, i + AT_ONCE));
  }

  /** Does something again for as long as something changes meanwhile: then it gives null, or throws `changed`. */
  async settle<T>(work: () => Promise<T | null>): Promise<T> {
    for (let start = 0; start < this.limits.starts; start++) {
      const done = await work().catch((error: unknown) => {
        if (error instanceof NodeTrouble && error.trouble === "unsettled") return null;
        throw error;
      });
      if (done !== null) return done;
    }
    throw changed();
  }
}

/** Has the same talk with both nodes, at the same time. Trouble with one never stops the other. */
export async function both<T extends object>(
  { nodes = NODES, limits = LIMITS }: Options,
  work: (talk: Talk) => Promise<T>,
  signal?: AbortSignal,
): Promise<Both<T>> {
  for (const node of nodes) addressOf(node);
  const say = async (node: string): Promise<Said<T>> => {
    try {
      return { ok: true, node, ...(await work(new Talk(node, limits, signal))) };
    } catch (error) {
      // Anything else that an answer sets off in here is the answer's fault too.
      return { ok: false, node, trouble: error instanceof NodeTrouble ? error.trouble : "nonsense" };
    }
  };
  return Promise.all([say(nodes[0]), say(nodes[1])]);
}
