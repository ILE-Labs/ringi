// What one relay has for me: what comes from now on, and what came before. A relay gives only so many events at once, the
// newest first, and doesn't say that there are more (strfry stops at 500). So the older ones are asked for page by page,
// until nothing new comes.

import { readEvent, type NostrEvent } from "../nostr/event.ts";
import { Later, type Clock } from "./clock.ts";
import {
  AT_ONE_TIME,
  CHECKED,
  JUMP,
  JUST_NOW,
  NO_ANSWER,
  PAGE,
  RENEW,
  SOONEST,
  SPARE,
  USELESS,
  WATCH,
  doubled,
} from "./limits.ts";
import type { Filter, Relay } from "./relay.ts";
import { KEPT, PASSING } from "./wrap.ts";

/** Whoever the wraps are for. */
export interface Taker {
  readonly me: string;
  /** What the outside world has as the time now, in seconds, if it's known. */
  readonly time: () => number | undefined;
  /** Takes a wrap that a relay gave. Gives back what it cost if it was of no use, and 0 if it was. */
  readonly take: (event: NostrEvent) => number;
}

/** One time through everything that the relay has for me, from the newest to the oldest. */
interface Through {
  /** What the relay had at this moment will all have been read at the end. */
  readonly began: number | undefined;
  readonly since: number | undefined;
  /** The lowest time that has come so far, and what came with it. The next page begins there, so it brings that again. */
  until: number | undefined;
  readonly border: Set<string>;
  /** Something may have come meanwhile that nobody told me of. */
  hasGap: boolean;
}

export class Reading {
  readonly #relay: Relay;
  readonly #clock: Clock;
  readonly #taker: Taker;
  /** Everything that's asked, and what's still to be done, on this connection. */
  readonly #later: Later;
  #since: number | undefined;
  #through: Through | undefined;
  #beganAt = -Infinity;
  #isConnected = false;
  /** Whether the relay tells me what comes from now on, as far as I know. */
  #isListening = false;
  #isWhole = false;
  /** How often in a row the relay didn't answer. */
  #refusals = { passing: 0, new: 0, old: 0 };
  /** What it cost to read wraps of no use, since the last one that was. If it was too much, it rests until then. */
  #useless = 0;
  #restsUntil = -Infinity;

  constructor(relay: Relay, clock: Clock, taker: Taker, since?: number) {
    this.#relay = relay;
    this.#clock = clock;
    this.#taker = taker;
    this.#later = new Later(clock);
    this.#since = since;
  }

  /** All wraps with an earlier time have been read. That's what has to be remembered for the next start. */
  get since(): number | undefined {
    return this.#since;
  }

  /** Whether all that the relay has for me has been read, and nothing can have come unnoticed. */
  get isWhole(): boolean {
    return this.#isWhole;
  }

  /** The relay is there. */
  opened(): void {
    this.#isConnected = true;
    this.#begin();
  }

  lost(): void {
    this.#isConnected = false;
    this.#later.clear();
    this.#missesSomething();
  }

  /** A wrap with this time has to be read once more: what was in it couldn't be kept. */
  again(time: number): void {
    if (this.#since !== undefined) this.#since = Math.min(this.#since, time);
    this.#through = undefined;
    this.#beganAt = -Infinity;
    if (this.#isConnected) this.#begin();
  }

  #missesSomething(): void {
    this.#isListening = this.#isWhole = false;
    if (this.#through !== undefined) this.#through.hasGap = true;
  }

  /** Listens first, and then reads what came before: so nothing can fall in between. */
  #begin(): void {
    this.#later.clear();
    this.#missesSomething();
    this.#hear();
    this.#isListening = true;
    this.#ask("new", { kinds: [KEPT], limit: 1 }, this.#take, () => {}, () => this.#begin());
    // A connection that breaks off again and again doesn't bring the same three days each time, and doesn't end a rest.
    const soonest = this.#through === undefined ? this.#beganAt + SOONEST : 0;
    this.#later.after(Math.max(0, Math.max(soonest, this.#restsUntil) - this.#clock.now()), () => this.#page());
    this.#watch(this.#taker.time());
    // A relay can forget a question. That can't be seen from here.
    this.#later.after(RENEW, () => this.#begin());
  }

  /** While it listens, everything up to now has been read. */
  #watch(before: number | undefined): void {
    this.#later.after(WATCH, () => {
      const now = this.#taker.time();
      if (now !== undefined && before !== undefined && now - before > JUMP) {
        // The computer has slept. Who knows what came meanwhile, and whether the relay is still there.
        this.#beganAt = -Infinity;
        return this.#begin();
      }
      if (this.#isWhole) this.#readUpTo(before);
      this.#watch(now ?? before);
    });
  }

  #readUpTo(time: number | undefined): void {
    if (time !== undefined) this.#since = Math.max(this.#since ?? 0, time - SPARE);
  }

  readonly #take = (value: unknown): number => {
    const event = readEvent(value);
    return event === undefined ? 1 : this.#taker.take(event);
  };

  /** Asks for wraps for me. If there's no answer, `again` follows after a minute, then less and less often. */
  #ask(
    about: "passing" | "new" | "old",
    filter: Filter,
    event: (value: unknown) => number,
    end: () => void,
    again: () => void,
  ): () => void {
    return this.#later.add(
      this.#relay.ask(
        { ...filter, "#p": [this.#taker.me] },
        {
          event,
          end: () => {
            this.#refusals[about] = 0;
            end();
          },
          refused: () => {
            if (about === "new") this.#missesSomething();
            this.#later.after(doubled(NO_ANSWER, this.#refusals[about]), again);
            this.#refusals[about] += 1;
          },
        },
      ),
    );
  }

  /** What relays don't keep. Some still have what came in the last minutes. */
  #hear(): void {
    const time = this.#taker.time();
    const since = time === undefined ? {} : { since: time - JUST_NOW };
    this.#ask("passing", { kinds: [PASSING], ...since, limit: PAGE }, this.#take, () => {}, () => this.#hear());
  }

  #start(): Through {
    this.#beganAt = this.#clock.now();
    return { began: this.#taker.time(), since: this.#since, until: undefined, border: new Set(), hasGap: false };
  }

  /** The next page. What has come is kept in mind with every event: a relay may break off in the middle of each answer. */
  #page(): void {
    const through = (this.#through ??= this.#start());
    const { since, until, border } = through;
    let came = 0;
    let fresh = 0;
    const event = (value: unknown): number => {
      const wrap = readEvent(value);
      if (wrap === undefined) return 1;
      const { id, created_at: time } = wrap;
      // Not what was asked for: then the relay's word is worth nothing for where to go on.
      if (time > (until ?? Infinity) || time < (since ?? 0)) return 1;
      came += 1;
      if (border.has(id)) return 1;
      fresh += 1;
      if (time < (through.until ?? Infinity)) {
        through.until = time;
        border.clear();
      }
      if (time === through.until) border.add(id);
      const cost = this.#taker.take(wrap);
      this.#useless = cost === 0 ? 0 : this.#useless + cost;
      return cost;
    };
    const end = () => {
      takeAway();
      if (came === 0 || through.until === undefined) return this.#readThrough(through);
      // Nothing but what I had, or more with this very time than anybody honest writes: on with what's older.
      if (fresh === 0 || border.size > AT_ONE_TIME) {
        through.until -= 1;
        border.clear();
      }
      if (this.#useless >= USELESS.wraps * CHECKED) {
        this.#useless = 0;
        this.#restsUntil = this.#clock.now() + USELESS.rest;
      }
      this.#later.after(Math.max(0, this.#restsUntil - this.#clock.now()), () => this.#page());
    };
    const filter = { kinds: [KEPT], ...(since !== undefined && { since }), ...(until !== undefined && { until }), limit: PAGE };
    const takeAway = this.#ask("old", filter, event, end, () => this.#page());
  }

  #readThrough({ began, hasGap }: Through): void {
    this.#through = undefined;
    this.#readUpTo(began);
    if (!this.#isListening) return;
    if (hasGap) this.#later.after(Math.max(0, this.#beganAt + SOONEST - this.#clock.now()), () => this.#page());
    else this.#isWhole = true;
  }
}
