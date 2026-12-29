// Between the page and the program that runs the group. Here it's decided what can be pressed at this moment, that each
// press does its one thing once, and that Neuron gets exactly what was on the screen. After a press, the page gets what
// the program has answered, and never a guess. Every sentence comes from `src/words/group`.

import { createHash } from "node:crypto";

import type { Answer, Request } from "../group/answer.ts";
import type { Written } from "../group/items.ts";
import { BUILDING_RULES } from "../group/limits.ts";
import type { Contents } from "../group/types.ts";
import * as words from "../words/group/index.ts";
import type { PaymentWords, RefusalWords } from "../words/index.ts";
import { ckb } from "../words/numbers.ts";
import type { Calls, Changed, Done, Look, Looked, Mistakes, No, Reason, Wish } from "./calls.ts";
import type { Check } from "./checker.ts";
import { faultOf } from "./fault.ts";
import type { Facts, GroupProgram, Made } from "./group.ts";

export interface DeskOptions {
  /** Checks a payment's file, in a process of its own. */
  readonly check: Check;
  readonly log?: (line: string) => void;
  readonly now?: () => number;
  /** The time zone of whoever reads this. Without one it's this computer's. */
  readonly zone?: string;
  /** For so many milliseconds, a view waits for the payment that's being put together. */
  readonly patience?: number;
  /** After so many, nobody waits any more for the program to answer. */
  readonly limit?: number;
}

/** What was looked at can be sent for so many milliseconds. After that it's looked at once more. */
const DRAFT_AGE = 10 * 60_000;
/** A payment that couldn't be put together is tried again after so many. */
const RETRY = 10_000;
/** So many of each are kept in mind. */
const MOST = 50;

const DONE: Done = { outcome: "done" };

/** The same text for the same value. */
const textOf = (value: unknown): string => JSON.stringify(value, (_, each: unknown) => (typeof each === "bigint" ? `${each}n` : each));

/** Keeps the newest ones. */
function keep<T>(all: Map<string, T>, key: string, value: T): T {
  all.delete(key);
  all.set(key, value);
  for (const oldest of all.keys()) {
    if (all.size <= MOST) break;
    all.delete(oldest);
  }
  return value;
}

/** What the work comes to, or `late` when it takes longer than that. The work goes on. */
async function within<T, L>(work: Promise<T>, milliseconds: number, late: L): Promise<T | L> {
  let timer: NodeJS.Timeout | undefined;
  const waits = new Promise<L>((resolve) => {
    timer = setTimeout(resolve, milliseconds, late);
  });
  try {
    return await Promise.race([work, waits]);
  } finally {
    clearTimeout(timer);
  }
}

/** Stands for exactly these files. */
function digestOf({ payment, file, neuron }: Made): string {
  const hash = createHash("sha256");
  const forNeuron = neuron.outcome === "written" ? [`${neuron.last}`, neuron.file] : [neuron.reason];
  for (const part of [payment, file, ...forNeuron]) hash.update(`${Buffer.byteLength(part)} `).update(part);
  return hash.digest("hex");
}

/** A payment that was put together and checked. */
interface Prepared {
  readonly made: Made;
  readonly shown: string;
  readonly words: PaymentWords;
  /** It takes the group's money, and pays the payee and the amount of the request: exactly that, and nothing else. */
  readonly isAsked: boolean;
}

/** One that's being put together. */
interface Making {
  readonly since: number;
  /** What came out, last time. */
  result: Prepared | Exclude<words.Offered["cannot"], null> | null;
  isRunning: boolean;
  work: Promise<unknown>;
}

interface Draft {
  readonly wish: Wish;
  /** Everything that the item says. */
  readonly content: string;
  readonly item: Written;
  readonly look: Look;
  readonly since: number;
  isSent: boolean;
}

export function deskOf(program: GroupProgram, options: DeskOptions): Calls {
  const { check, log = () => {}, now = Date.now, zone, patience = 400, limit = 60_000 } = options;
  const payments = new Map<string, Making>();
  const drafts = new Map<string, Draft>();
  const byHand = new Set<string>();
  const forever = new AbortController().signal;

  // Where everything stands.

  function current(): { readonly answer: Answer; readonly facts: Facts; readonly scene: words.Scene } | No {
    const facts = program.facts();
    const { answer } = facts;
    if (answer === null) return words.starting(facts.troubles);
    if (answer.outcome !== "worked out") return words.noAnswer(answer);
    return { answer, facts, scene: words.sceneOf(answer, facts, program.paidBefore, now(), zone) };
  }

  /** A request as it stands now. */
  function requestNow(id: string) {
    const here = current();
    if ("outcome" in here) return here;
    const request = here.answer.requests.find((each) => each.id === id);
    return request === undefined ? words.ABSENT : { ...here, request };
  }

  // The payment that somebody can sign.

  /** The payment as its file says it, against what was asked for. Whether it's one that a group makes, `plain` says. */
  function isAskedFor({ plain, own }: PaymentWords, made: Made, { content, offer }: Request, { group }: Answer): boolean {
    const paid = plain?.outputs.find(({ isBack }) => !isBack);
    return (
      plain?.payment === made.payment &&
      (offer?.do !== "sign" || offer.payment === made.payment) &&
      own[0]?.addresses[0]?.text === words.addressOf(group.address).text &&
      paid?.address === words.addressOf(content.payee).text &&
      paid.amount === ckb(content.amount)
    );
  }

  /** Puts the payment together that's offered, and has its file checked, unless it's the same as `known`. */
  async function prepare(request: Request, answer: Answer, known: Prepared | null): Promise<Exclude<Making["result"], null>> {
    const { offer } = request;
    if (offer?.do !== "sign" && offer?.do !== "build") throw new TypeError("nothing is offered");
    const made = await program.make(offer);
    if (made.outcome === "can't") return made;
    const shown = digestOf(made);
    if (known?.shown === shown) return { ...known, made };
    const checked = JSON.parse(new TextDecoder().decode(await check(made.file, forever))) as PaymentWords | RefusalWords;
    if (checked.outcome === "refused") return { outcome: "can't", reason: checked.id, sentence: checked.text };
    return { made, shown, words: checked, isAsked: isAskedFor(checked, made, request, answer) };
  }

  /** Another signature on it makes other files, so it's put together anew. */
  const keyOf = ({ id, offer, signing }: Request): string => textOf([id, offer, signing?.signed.map(({ signer }) => signer)]);

  /** The payment that's offered. The first time it's asked for, and some time after a failure, the work begins. */
  function making(request: Request, answer: Answer, isAnew = false): Making {
    const key = keyOf(request);
    const known = payments.get(key);
    const hasFailed = known?.result != null && "outcome" in known.result;
    if (known !== undefined && (known.isRunning || !(isAnew || (hasFailed && now() - known.since > RETRY)))) return known;
    const before = known?.result ?? null;
    const next: Making = { since: now(), result: before, isRunning: true, work: Promise.resolve() };
    const work = prepare(request, answer, before !== null && "made" in before ? before : null).catch((error: unknown) => {
      log(`failed: make: ${faultOf(error)}`);
      return words.SLOW;
    });
    // A press waits longer than this. So it can still say that nothing was written.
    next.work = within(work, limit / 2, null).then((result) => {
      if (result === null) {
        log("failed: make: no answer");
        // A slow computer gets there later, and to begin anew takes it as long once more. So what comes after all is
        // shown, unless something better stands there by then.
        void work.then((late) => {
          const its = payments.get(key);
          if ("made" in late && its?.result != null && "outcome" in its.result) its.result = late;
        });
      }
      next.result = result ?? words.SLOW;
      next.isRunning = false;
    });
    return keep(payments, key, next);
  }

  function offeredOf(request: Request, answer: Answer, { when }: words.Scene): words.Offered {
    if (!words.isOffered(request)) return words.NOT_OFFERED;
    const { result } = making(request, answer);
    if (result === null) return { ...words.NOT_OFFERED, isMaking: true };
    if ("outcome" in result) return { ...words.NOT_OFFERED, cannot: result };
    const { made, shown, words: said, isAsked } = result;
    const payee = said.payees[0]?.addresses[0]?.text ?? "";
    const { text, isNew } = words.beforeWords(program.paidBefore(payee), when);
    return {
      payment: { shown, words: said, before: text, isNew },
      isMaking: false,
      isAsked,
      isLast: made.neuron.outcome === "written" && made.neuron.last,
      cannot: null,
      neuronCannot: made.neuron.outcome === "written" ? null : made.neuron,
    };
  }

  // One press after another: the next one already knows what the last one did.

  let last: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(run: () => Promise<T>): Promise<T> => {
    const next = last.then(run);
    last = next.catch(() => {});
    return next;
  };

  /** A press. When the program doesn't answer, nobody can say what it did, and the next press has its turn. */
  const press =
    <Question, A>(name: string, run: (question: Question) => Promise<A>) =>
    (question: Question): Promise<A | No> =>
      inTurn(async () => {
        const work = run(question).catch((error: unknown) => {
          log(`failed: ${name}: ${faultOf(error)}`);
          return words.FAILED;
        });
        const answer = await within(work, limit, null);
        if (answer === null) log(`failed: ${name}: no answer`);
        return answer ?? words.LATE;
      });

  /** Something to look at. Nothing is ever changed by it. */
  const glance =
    <Question, A>(name: string, run: (question: Question) => Promise<A>) =>
    async (question: Question): Promise<A | No> => {
      try {
        return await run(question);
      } catch (error) {
        log(`failed: ${name}: ${faultOf(error)}`);
        return words.CANT_SHOW;
      }
    };

  // Asking for a payment.

  type Asked = Contents["request"];

  /** What whoever asks has to know first, about this wish or about one that was looked at before. */
  function lookAt(wish: Wish, before: Draft | null): { readonly looked: Looked; readonly draft: Draft | null } {
    const none = (looked: Looked) => ({ looked, draft: null });
    const here = current();
    if ("outcome" in here) return none(here);
    const { scene } = here;
    const read = words.readForm(wish.form, scene.when);
    if ("outcome" in read) return none(read);
    let { typed } = read;
    const { corrects } = wish;
    const ask = () => program.before({ payee: typed.payee, amount: typed.amount, link: typed.link ?? null, corrects });
    let can = ask();
    if (can.outcome === "can ask" && can.same.length > 0 && wish.isOneMore) {
      typed = { ...typed, amount: can.oneMore };
      can = ask();
    }
    if (can.outcome !== "can ask") return none(words.mistakeOf(can) ?? words.cantAsk(can));
    if (can.same.length > 0) return none(words.sameWords(can, scene));

    const wanted: Asked = { rules: BUILDING_RULES, ...typed, first: can.first, earlier: can.earlier };
    const content = textOf(wanted);
    const isSame = before !== null && before.content === content && now() - before.since <= DRAFT_AGE;
    const item = isSame ? before.item : program.write("request", wanted);
    if (item.outcome === "refused") return none(words.mistakeOf(item) ?? words.cantAsk(item));
    const { id } = item.item;
    const tried = program.tryOut(item.item);
    if (tried.outcome !== "worked out") return none(words.noAnswer(tried));
    // Nobody is asked for something that wouldn't count.
    const ignored = tried.ignored.find((each) => each.id === id);
    if (ignored !== undefined || !tried.requests.some((each) => each.id === id)) return none(words.cantAsk(ignored ?? { reason: "", sentence: "" }));
    const look = words.lookWords(typed, id, can, tried, scene);
    const draft = isSame ? { ...before, look } : { wish, content, item, look, since: now(), isSent: false };
    return { looked: look, draft: keep(drafts, id, draft) };
  }

  async function ask({ draft: id }: { readonly draft: string }) {
    const draft = drafts.get(id);
    if (draft === undefined) return words.DRAFT_GONE;
    if (draft.isSent) return { outcome: "asked", request: id } as const;
    // Something may have come in since. Then it's not what was looked at any more, or not even the same item.
    const { looked, draft: again } = lookAt(draft.wish, draft);
    if (again === null || textOf(again.look) !== textOf(draft.look)) return { outcome: "changed", now: looked } as Changed<Looked>;
    const kept = await program.add(draft.item);
    if (kept.outcome !== "kept") return words.notKept(kept);
    keep(drafts, id, { ...again, isSent: true });
    return { outcome: "asked", request: id } as const;
  }

  // Saying no.

  async function sayNo({ request: id, why: typed }: Reason, isAsker: boolean): Promise<Done | Mistakes<"why"> | No> {
    const read = words.readWhy(typed, !isAsker);
    if ("outcome" in read) return read;
    const { why } = read;
    const here = requestNow(id);
    if ("outcome" in here) return here;
    const { answer, request, scene } = here;
    const can = words.canOf(request, words.NOT_OFFERED, scene);
    if (isAsker ? !can.takeBack : !can.refuse) {
      // The same press for the second time: that's what they wanted.
      const { takenBack, refusals } = request;
      const said = isAsker ? takenBack : refusals.findLast(({ seat, counts }) => seat === answer.me.seat && counts);
      return said != null && said.seat === answer.me.seat && (said.why ?? "") === why ? DONE : words.NOT_NOW;
    }
    const item = program.write("refused", { request: id, ...(why === "" ? {} : { why }) });
    if (item.outcome === "refused") return { outcome: "mistakes", fields: { why: item.sentence } };
    const kept = await program.add(item);
    return kept.outcome === "kept" ? DONE : words.notKept(kept);
  }

  return {
    view: glance("view", async ({ open }) => {
      const first = open === null ? null : requestNow(open);
      if (first !== null && "request" in first && words.isOffered(first.request)) {
        const { result, work } = making(first.request, first.answer);
        if (result === null) await within(work, patience, null);
      }
      // Something may have changed in the meantime.
      const here = current();
      if ("outcome" in here) return here;
      const { answer, scene } = here;
      const request = answer.requests.find(({ id }) => id === open);
      return words.viewOf(scene, request === undefined ? null : words.openedOf(request, offeredOf(request, answer, scene), scene));
    }),

    look: glance("look", async (wish) => lookAt(wish, null).looked),
    ask: press("ask", ask),
    refuse: press("refuse", (reason) => sayNo(reason, false)),
    takeBack: press("take back", (reason) => sayNo(reason, true)),

    byHand: press("by hand", async ({ payment }) => {
      const here = current();
      if ("outcome" in here) return here;
      const found = here.answer.unexplained.find((each) => each.payment === payment);
      if (found === undefined) return byHand.has(payment) ? DONE : words.NOT_NOW;
      if (!words.canBeByHand(here.scene)) return words.NOT_NOW;
      const kept = await program.byHand(found.payment);
      if (kept.outcome !== "kept") return words.byHandNotKept(kept);
      byHand.add(payment);
      return DONE;
    }),

    sign: press("sign", async ({ request: id, shown }) => {
      const before = requestNow(id);
      if ("outcome" in before) return before;
      if (!words.isOffered(before.request)) return words.NOT_NOW;
      // Both nodes are asked once more, and what comes out has to be what was on the screen, to the last byte.
      const next = making(before.request, before.answer, true);
      await next.work;
      const { result } = next;
      if (result === null) return words.NOT_NOW;
      if ("outcome" in result) return words.notMade(result);
      const after = requestNow(id);
      if ("outcome" in after) return after;
      const { request, answer, scene } = after;
      if (!words.isOffered(request)) return words.NOT_NOW;
      if (keyOf(request) !== keyOf(before.request) || result.shown !== shown) return { outcome: "changed", now: null } as const;
      if (!words.canOf(request, offeredOf(request, answer, scene), scene).sign) return words.NOT_NOW;
      const placed = await program.place(id, result.made);
      return placed.outcome === "placed" ? DONE : words.notPlaced(placed);
    }),

    load: (question, file) =>
      press("load", async () => {
        const here = requestNow(question.request);
        if ("outcome" in here) return here;
        const { request, answer } = here;
        // Ringi may have found it by itself a moment ago.
        if (request.signing?.signed.some(({ seat }) => seat === answer.me.seat)) return DONE;
        if (!words.isOffered(request)) return words.NOT_NOW;
        const loaded = await program.load(request.id, file);
        return loaded.outcome === "signed" ? DONE : words.notLoaded(loaded);
      })(question),
  };
}
