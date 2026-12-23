// All that Ringi asks one node in one go, within one limit of time, and the same talk with both nodes side by side.

import { addressOf, ask, resultOf, type Question, type Reply } from "./ask.ts";
import { listTip, tipHeader, type Block, type Form } from "./form.ts";
import { LIMITS, NODES, NodeTrouble, type Both, type Limits, type Nodes, type Said } from "./nodes.ts";

export interface Options {
  /** For tests, which bring their own. There's no setting for this. */
  readonly nodes?: Nodes;
  readonly limits?: Limits;
}

/** A way to ask for the newest block. */
interface Newest {
  readonly question: Question;
  readonly form: Form<Block>;
}
/** The newest block of a node's chain. */
export const CHAIN: Newest = { question: { method: "get_tip_header", params: [] }, form: tipHeader };
/** The newest block that a node's lists know of. The lists follow the chain, up to a few blocks behind. */
export const LISTS: Newest = { question: { method: "get_indexer_tip", params: [] }, form: listTip };

export const sameBlock = (a: Block, b: Block): boolean => a.number === b.number && a.hash === b.hash;

export class Talk {
  readonly limits: Limits;
  readonly #node: string;
  readonly #until: number;
  readonly #signal: AbortSignal | undefined;

  constructor(node: string, limits: Limits, signal?: AbortSignal) {
    this.limits = limits;
    this.#node = node;
    this.#until = performance.now() + limits.secondsInAll * 1000;
    this.#signal = signal;
  }

  ask(questions: readonly Question[]): Promise<readonly Reply[]> {
    const seconds = Math.max(0, Math.min(this.limits.seconds, (this.#until - performance.now()) / 1000));
    return ask(this.#node, questions, { seconds, bytes: this.limits.bytes }, this.#signal);
  }

  /** Answers from one moment: the newest block is the same before and after them. Null when it isn't. */
  async askAtOnce(newest: Newest, questions: readonly Question[]): Promise<{ tip: Block; results: unknown[] } | null> {
    const replies = await this.ask([newest.question, ...questions, newest.question]);
    const results = replies.map(resultOf);
    const [tip, then] = [newest.form(results.shift()), newest.form(results.pop())];
    return sameBlock(tip, then) ? { tip, results } : null;
  }

  /** Does something again for as long as the chain moves on meanwhile, which it does about every ten seconds. */
  async settle<T>(work: () => Promise<T | null>): Promise<T> {
    for (let start = 0; start < this.limits.starts; start++) {
      const done = await work();
      if (done !== null) return done;
    }
    throw new NodeTrouble("unsettled");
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
