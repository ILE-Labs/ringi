// One relay. Connects to it, and connects again; asks it questions; hands in events at a pace that it takes; and knows
// how it behaves. Nothing that it sends can stop the program, and what it says in words is compared, never shown.

import type { NostrEvent } from "../nostr/event.ts";
import type { Clock, Desk } from "./clock.ts";
import {
  AGAIN,
  ANSWER,
  DEAD,
  EVERY,
  OPENING,
  PATIENCE,
  QUIET,
  REFUSED,
  REPLY,
  TOO_MUCH,
  WAITING,
  doubled,
} from "./limits.ts";
import type { Dial, Line } from "./socket.ts";

/** What can be asked: https://github.com/nostr-protocol/nips/blob/master/01.md, "Communication between clients and relays". */
export interface Filter {
  readonly ids?: readonly string[];
  readonly kinds?: readonly number[];
  readonly "#p"?: readonly string[];
  readonly since?: number;
  readonly until?: number;
  readonly limit: number;
}

/** Why a relay refuses something: the words that Nostr has for it, and what else there is. */
const WORDS = ["auth-required", "blocked", "error", "invalid", "pow", "rate-limited", "restricted"] as const;
export type Refusal = (typeof WORDS)[number] | "other" | "time" | "floods" | "silent";

/** How a relay is doing, for the screen. */
export type Standing =
  | { readonly state: "starting" | "fine" | "unreachable" | "wants-login" | "keeps-nothing" }
  | { readonly state: "refuses"; readonly reason: Refusal };

/** The answer to a question, while it comes. */
export interface Asking {
  /** What the relay gives as an event. Gives back what it cost if it was of no use, and 0 if it was. */
  readonly event: (value: unknown) => number;
  /** That's all that the relay has now. What comes later still goes to `event`. */
  readonly end: () => void;
  /** There won't be an answer, or no more of it. */
  readonly refused: (reason: Refusal) => void;
}

/** One event to hand in, and what became of it. */
export interface Handing {
  readonly event: NostrEvent;
  readonly done: (said: "taken" | "lost" | Refusal) => void;
}

/** Whoever uses the relay. */
export interface Owner {
  /** Connected: the time for questions. All earlier ones are forgotten. */
  readonly opened: () => void;
  readonly lost: () => void;
  /** The next event to hand in. It's asked for only when the relay can take one. */
  readonly next: () => Handing | undefined;
}

interface Question {
  readonly asking: Asking;
  /** How many events the relay may still send before it says that this is all. */
  left: number;
  isLive: boolean;
  stop: () => void;
}

/** The reason in what a relay said. strfry puts "ERROR: " before it in some places. */
export function refusalIn(text: unknown): Refusal {
  if (typeof text !== "string") return "other";
  const [, word] = /^(?:ERROR: )?([a-z-]{1,20}):/.exec(text.slice(0, 40)) ?? [];
  if (word === "invalid" && /created_at|timestamp|future|expired/.test(text.slice(0, 200))) return "time";
  return WORDS.find((each) => each === word) ?? "other";
}

/** Refusals that are about me, not about this one event. */
const ABOUT_ME: ReadonlySet<Refusal | "taken" | "lost"> = new Set<Refusal>([
  "auth-required",
  "blocked",
  "other",
  "pow",
  "rate-limited",
  "restricted",
]);

export class Relay {
  readonly address: string;
  readonly #dial: Dial;
  readonly #clock: Clock;
  readonly #desk: Desk;
  readonly #random: () => number;
  #owner: Owner | undefined;

  #line: Line | undefined;
  #isOpen = false;
  #isClosed = false;
  #openedAt = 0;
  #aliveAt = 0;
  /** Connections in a row that came to nothing. */
  #fails = 0;
  #stops = new Set<() => void>();

  /** What came and wasn't worked through yet: from `#at` on. Taking the first one off a long list would be slow. */
  #texts: string[] = [];
  #at = 0;
  #characters = 0;
  #isHeld = false;
  readonly #mostPatience: number;
  #patience: number;
  #wasUseful = false;

  #questions = new Map<string, Question>();
  #asked = 0;

  #handed = new Map<string, (said: "taken" | "lost" | Refusal) => void>();
  #isPacing = false;
  #restUntil = 0;
  #refusals = 0;

  #isAnswering = false;
  #reading: Refusal | undefined;
  #writing: Refusal | undefined;
  #misses = 0;

  constructor(address: string, dial: Dial, clock: Clock, desk: Desk, random: () => number, patience = PATIENCE) {
    this.address = address;
    this.#dial = dial;
    this.#clock = clock;
    this.#desk = desk;
    this.#random = random;
    this.#mostPatience = this.#patience = patience;
  }

  start(owner: Owner): void {
    this.#owner = owner;
    this.#call();
  }

  stop(): void {
    this.#owner = undefined;
    this.#line?.cut();
    this.#forget();
  }

  get standing(): Standing {
    const refusal = this.#reading ?? this.#writing;
    if (refusal === undefined && !this.#isAnswering) return { state: this.#fails === 0 ? "starting" : "unreachable" };
    if (refusal === "auth-required") return { state: "wants-login" };
    if (refusal !== undefined) return { state: "refuses", reason: refusal };
    return { state: this.keepsNothing ? "keeps-nothing" : "fine" };
  }

  /** Whether it's connected, and has answered a question on this connection. */
  get isAnswering(): boolean {
    return this.#isAnswering;
  }

  /** When something last came from it. */
  get aliveAt(): number {
    return this.#aliveAt;
  }

  // The connection

  /** Something later, unless the connection is over by then. */
  #after(milliseconds: number, what: () => void): () => void {
    const stop = this.#clock.after(milliseconds, () => {
      this.#stops.delete(stop);
      what();
    });
    this.#stops.add(stop);
    return () => {
      this.#stops.delete(stop);
      stop();
    };
  }

  #call(): void {
    const stopWaiting = this.#after(OPENING, () => {
      line.cut();
      this.#lost();
    });
    const line = this.#dial(this.address, {
      opened: () => {
        stopWaiting();
        this.#isOpen = true;
        this.#openedAt = this.#aliveAt = this.#clock.now();
        this.#watch();
        this.#owner?.opened();
        this.wake();
      },
      text: (text) => this.#came(text),
      // What it said before is still heard.
      closed: () => {
        this.#isClosed = true;
        if (this.#texts.length === 0) this.#lost();
      },
    });
    this.#line = line;
  }

  /** Forgets everything that belongs to this connection. */
  #forget(): void {
    for (const stop of this.#stops) stop();
    this.#stops.clear();
    this.#line = undefined;
    this.#isOpen = this.#isClosed = this.#isHeld = this.#isPacing = this.#isAnswering = false;
    this.#texts = [];
    this.#at = this.#characters = 0;
    this.#questions.clear();
    const handed = [...this.#handed.values()];
    this.#handed.clear();
    for (const done of handed) done("lost");
  }

  #lost(): void {
    // A connection that was of use, or that lasted, wasn't for nothing: the next one may come soon.
    const lasted = this.#isOpen && this.#clock.now() - this.#openedAt >= QUIET;
    if (this.#reading === "floods") this.#fails = Math.max(this.#fails + 1, 6);
    else this.#fails = this.#wasUseful || lasted ? 0 : this.#fails + 1;
    // What it said before is worth nothing any more once it isn't there at all.
    if (!this.#isOpen || this.#reading === "silent") this.#reading = this.#writing = undefined;
    this.#wasUseful = false;
    this.#patience = this.#mostPatience;
    this.#forget();
    this.#owner?.lost();
    if (this.#owner === undefined) return;
    this.#after(doubled(AGAIN, this.#fails) * (0.5 + this.#random()), () => this.#call());
  }

  /** Hangs up. */
  #cut(): void {
    this.#line?.cut();
    this.#lost();
  }

  /** A connection can be dead without anybody saying so: the computer slept, or the network changed. */
  #watch(): void {
    this.#after(QUIET / 3, () => {
      const quiet = this.#clock.now() - this.#aliveAt;
      if (this.#isHeld) this.#aliveAt = this.#clock.now();
      else if (quiet >= DEAD) return this.#cut();
      else if (quiet >= QUIET) this.#line?.ping();
      this.#watch();
    });
  }

  // What comes in

  #came(text: string): void {
    this.#aliveAt = this.#clock.now();
    this.#texts.push(text);
    this.#characters += text.length;
    if (this.#texts.length === 1) this.#desk.add(this);
    if (this.#texts.length >= WAITING.texts || this.#characters >= WAITING.characters) {
      this.#isHeld = true;
      this.#line?.hold();
    }
  }

  /** Works through one message. */
  work(): boolean {
    const text = this.#texts[this.#at];
    if (text === undefined) return false;
    this.#texts[this.#at] = "";
    this.#at += 1;
    this.#characters -= text.length;
    const cost = this.#read(text);
    if (cost === 0) {
      this.#wasUseful = true;
      this.#patience = this.#mostPatience;
    } else {
      this.#patience -= cost + Math.floor(text.length / 1_000);
      if (this.#patience <= 0) {
        this.#reading = "floods";
        this.#cut();
        return false;
      }
    }
    if (this.#at < this.#texts.length) return true;
    this.#texts = [];
    this.#at = 0;
    if (this.#isClosed) this.#lost();
    else if (this.#isHeld) {
      this.#isHeld = false;
      this.#line?.release();
    }
    return false;
  }

  /** Reads one message. Gives back what it cost if it was of no use, and 0 if it was. */
  #read(text: string): number {
    let message: unknown;
    try {
      message = JSON.parse(text);
    } catch {
      return 1;
    }
    if (!Array.isArray(message)) return 1;
    const [type, about, value, words, wait] = message as readonly unknown[];
    if (typeof about !== "string") return 1;
    if (type === "OK") return this.#replied(about, value === true ? "taken" : refusalIn(words), wait);

    const question = this.#questions.get(about);
    if (question === undefined) return 1;
    if (type === "EVENT") {
      if (question.isLive) return question.asking.event(value);
      // The relay was told how many at most.
      if (question.left === 0) return 1;
      question.left -= 1;
      this.#expect(about, question);
      // However much work these are, the question said how many there can be.
      return Math.min(1, question.asking.event(value));
    }
    if (type === "EOSE" && !question.isLive) {
      question.stop();
      question.isLive = true;
      this.#isAnswering = true;
      this.#reading = undefined;
      question.asking.end();
    } else if (type === "CLOSED") {
      this.#end(about, question, refusalIn(value));
    }
    return 1;
  }

  // Questions

  /** Asks. What it gives back takes the question away again. */
  ask(filter: Filter, asking: Asking): () => void {
    const name = String((this.#asked += 1));
    const question: Question = { asking, left: filter.limit, isLive: false, stop: () => {} };
    this.#questions.set(name, question);
    this.#line?.send(JSON.stringify(["REQ", name, filter]));
    this.#expect(name, question);
    return () => {
      if (this.#questions.get(name) !== question) return;
      question.stop();
      this.#questions.delete(name);
      this.#line?.send(JSON.stringify(["CLOSE", name]));
    };
  }

  /** The answer has to begin, or to go on, in time. */
  #expect(name: string, question: Question): void {
    question.stop();
    question.stop = this.#after(ANSWER, () => this.#end(name, question, "silent"));
  }

  #end(name: string, question: Question, reason: Refusal): void {
    question.stop();
    this.#questions.delete(name);
    this.#reading = reason;
    question.asking.refused(reason);
  }

  // Handing in

  /** There may be something to hand in. */
  wake(): void {
    if (this.#isPacing || !this.#isOpen) return;
    const rest = this.#restUntil - this.#clock.now();
    const handing = rest > 0 ? undefined : this.#owner?.next();
    if (rest <= 0 && handing === undefined) return;
    this.#isPacing = true;
    this.#after(Math.max(rest, EVERY), () => {
      this.#isPacing = false;
      this.wake();
    });
    if (handing === undefined) return;
    const { event, done } = handing;
    const stop = this.#after(REPLY, () => void this.#replied(event.id, "silent"));
    this.#handed.set(event.id, (said) => {
      stop();
      done(said);
    });
    this.#line?.send(JSON.stringify(["EVENT", event]));
  }

  #replied(id: string, said: "taken" | Refusal, wait?: unknown): number {
    const done = this.#handed.get(id);
    if (done === undefined) return 1;
    this.#handed.delete(id);
    if (said === "taken") {
      this.#refusals = 0;
      this.#writing = undefined;
    } else if (said !== "silent") {
      this.#writing = said;
    }
    if (ABOUT_ME.has(said)) {
      const isTooMuch = said === "rate-limited";
      // Some say how long to wait. That's heard, within reason.
      const asked = isTooMuch && typeof wait === "string" && /^\d{1,9}$/.test(wait) ? Number(wait) : 0;
      const pause = doubled(isTooMuch ? TOO_MUCH : REFUSED, this.#refusals);
      this.#refusals += 1;
      this.#restUntil = this.#clock.now() + Math.min(Math.max(pause, asked), REFUSED.most);
    }
    done(said);
    return 0;
  }

  /** Whether it gave back what it had taken. */
  gaveBack(isThere: boolean): void {
    this.#misses = isThere ? 0 : this.#misses + 1;
  }

  /** It says that it takes what's handed in, and then it doesn't have it: three times in a row. */
  get keepsNothing(): boolean {
    return this.#misses >= 3;
  }
}
