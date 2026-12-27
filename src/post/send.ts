// Handing texts in at the relays, until they're there. A text counts as sent once a relay has given it back: some say that
// they took it, and don't have it afterwards. What isn't there yet is tried again, slower and slower.

import { readEvent, type NostrEvent } from "../nostr/event.ts";
import { CHANCE, Later, type Clock } from "./clock.ts";
import {
  AHEAD,
  FRESH,
  LATER,
  LOOK,
  LOOK_FOR,
  MISSES,
  NO_ANSWER,
  REFUSED,
  STALE,
  TIME_AGAIN,
  WRAPS,
  doubled,
} from "./limits.ts";
import type { Handing, Refusal, Relay } from "./relay.ts";
import { KEPT, PASSING, canRead, wrap } from "./wrap.ts";

/** What goes first: what somebody here has just made, then what another lacks, then all that has time. */
export const URGENT = 0;
export const REPAIR = 1;
export const NO_HURRY = 2;

/** One text for one key. */
export interface Errand {
  /** There's never more than one errand with this name. */
  readonly name: string;
  readonly reader: string;
  /** Asked for when it goes out: what waits here is only a name. */
  readonly text: () => string | undefined;
  rank: number;
  /** One relay that has it is enough. Otherwise all of them get it. */
  readonly isOnce: boolean;
  /** Once one relay has it, the others are tried until this time, in seconds. */
  readonly until: number;
  /** Relays that have it already, by their place in the list, and one that didn't help before. */
  readonly there: readonly number[];
  readonly avoid?: number | undefined;
  /** This relay has given it back. */
  readonly back: (relay: number) => void;
}

interface Place {
  state: "open" | "handed" | "taken" | "there";
  tries: number;
  notBefore: number;
}

interface Job {
  readonly errand: Errand;
  readonly places: readonly Place[];
  /** The same for all relays, so that whoever gets it from three of them opens it once. */
  wrap: { readonly event: NostrEvent; readonly madeAt: number } | undefined;
}

/** A text for whoever is listening now. Nobody keeps it, and nobody asks whether it arrived. */
interface Call {
  readonly reader: string;
  readonly text: string;
  readonly end: number;
  readonly left: Set<number>;
  event: NostrEvent | undefined;
}

/** What one relay has said that it took. */
interface Taken {
  readonly job: Job;
  readonly event: NostrEvent;
  misses: number;
}

const count = (places: readonly Place[], isIt: (state: Place["state"]) => boolean): number => {
  let found = 0;
  for (const { state } of places) if (isIt(state)) found += 1;
  return found;
};

/** What goes on at one relay. */
interface Counter {
  readonly relay: Relay;
  readonly taken: Map<string, Taken>;
  isOpen: boolean;
  /** How often in a row it didn't want to say what it has. */
  silences: number;
  /** It keeps nothing: the next try, and how many there were. */
  probe: { at: number; times: number };
  /** Called off when something else comes first. */
  alarm: (() => void) | undefined;
  /** Set as long as somebody is about to look what it has. */
  look: (() => void) | undefined;
}

export class Sending {
  readonly #clock: Clock;
  readonly #time: () => number | undefined;
  readonly #random: () => number;
  readonly #later: Later;
  readonly #counters: readonly Counter[];
  readonly #jobs = new Map<string, Job>();
  readonly #calls = new Map<string, Call>();
  /** The jobs that have a wrap, the oldest first: only so many are held. */
  readonly #wrapped = new Set<Job>();

  constructor(relays: readonly Relay[], clock: Clock, time: () => number | undefined, random = CHANCE) {
    this.#clock = clock;
    this.#time = time;
    this.#random = random;
    this.#later = new Later(clock);
    this.#counters = relays.map((relay) => ({
      relay,
      taken: new Map<string, Taken>(),
      isOpen: false,
      silences: 0,
      probe: { at: 0, times: 0 },
      alarm: undefined,
      look: undefined,
    }));
  }

  // What's to be done

  add(errands: Iterable<Errand>): void {
    for (const errand of errands) {
      const there = this.#jobs.get(errand.name);
      if (there !== undefined) {
        there.errand.rank = Math.min(there.errand.rank, errand.rank);
        continue;
      }
      const places = this.#counters.map(
        (_, i): Place => ({ state: errand.there.includes(i) ? "there" : "open", tries: 0, notBefore: 0 }),
      );
      this.#jobs.set(errand.name, { errand, places, wrap: undefined });
    }
    this.#wake();
  }

  /** Nobody needs it any more. */
  drop(name: string): void {
    const job = this.#jobs.get(name);
    if (job === undefined) return;
    this.#jobs.delete(name);
    this.#wrapped.delete(job);
    for (const { taken } of this.#counters) if (job.wrap !== undefined) taken.delete(job.wrap.event.id);
  }

  /** Nobody writes to this key any more. */
  dropAll(reader: string): void {
    for (const [name, { errand }] of this.#jobs) if (errand.reader === reader) this.drop(name);
    for (const [name, call] of this.#calls) if (call.reader === reader) this.#calls.delete(name);
  }

  /** For whoever is listening now. A newer one with the same name takes the older one's place. */
  call(name: string, reader: string, text: string): void {
    const left = new Set(this.#counters.keys());
    this.#calls.delete(name);
    this.#calls.set(name, { reader, text, end: this.#clock.now() + STALE, left, event: undefined });
    this.#wake();
  }

  #wake(): void {
    for (const { relay } of this.#counters) relay.wake();
  }

  stop(): void {
    this.#later.clear();
    this.#jobs.clear();
    this.#calls.clear();
  }

  // One relay at a time

  opened(at: number): void {
    const counter = this.#counters[at]!;
    counter.isOpen = true;
    if (counter.taken.size > 0) this.#lookIn(at, LOOK);
  }

  lost(at: number): void {
    const counter = this.#counters[at]!;
    counter.isOpen = false;
    counter.look?.();
    counter.look = undefined;
    this.#wake();
  }

  /** What this relay gets next. */
  next(at: number): Handing | undefined {
    const time = this.#time();
    // Without a time from outside there's none that could stand on a wrap.
    if (time === undefined) return void this.#wakeIn(at, TIME_AGAIN);
    for (;;) {
      const job = this.#best(at, time);
      const call = job?.errand.rank === URGENT ? undefined : this.#nextCall(at, time);
      if (call !== undefined || job === undefined) return call;
      const event = this.#wrapOf(job, time);
      if (event !== undefined) return this.#hand(job, at, event);
      // The text is gone, or too long. Or its reader isn't a key, and nothing else can go there either: there may be
      // thousands of texts for it.
      const { name, reader } = job.errand;
      if (canRead(reader)) this.drop(name);
      else this.dropAll(reader);
    }
  }

  #nextCall(at: number, time: number): Handing | undefined {
    for (const [name, call] of this.#calls) {
      if (call.left.size === 0 || call.end < this.#clock.now()) this.#calls.delete(name);
      else if (call.left.delete(at)) {
        call.event ??= this.#wrap(call.text, call.reader, time + AHEAD, PASSING);
        if (call.event !== undefined) return { event: call.event, done: () => {} };
        this.#calls.delete(name);
      }
    }
    return undefined;
  }

  /** Nothing if it can't be: not every 32 bytes are a key, and whoever let somebody in may have written anything. */
  #wrap(text: string, reader: string, time: number, kind: typeof KEPT | typeof PASSING): NostrEvent | undefined {
    try {
      return wrap(text, reader, time, kind, this.#random);
    } catch {
      return undefined;
    }
  }

  /** The most urgent errand for this relay. Of those, one that the fewest others have: so each reader has a copy soon. */
  #best(at: number, time: number): Job | undefined {
    const now = this.#clock.now();
    const { relay, probe } = this.#counters[at]!;
    if (relay.keepsNothing && now < probe.at) return void this.#wakeIn(at, probe.at - now);
    const isAlone = !this.#counters.some(({ isOpen }, i) => isOpen && i !== at);
    let best: Job | undefined;
    let lowest = Infinity;
    let soonest = Infinity;
    for (const job of this.#jobs.values()) {
      const { errand, places } = job;
      if (this.#isOver(job, time)) {
        this.drop(errand.name);
        continue;
      }
      const { state, notBefore } = places[at]!;
      const others = count(places, (each) => each !== "open");
      if (state !== "open" || (errand.isOnce && others > 0) || (errand.avoid === at && !isAlone)) continue;
      if (notBefore > now) {
        soonest = Math.min(soonest, notBefore);
        continue;
      }
      const score = errand.rank * 100 + others;
      if (score < lowest) [best, lowest] = [job, score];
      if (score === 0) break;
    }
    if (best === undefined && soonest < Infinity) this.#wakeIn(at, soonest - now);
    return best;
  }

  #isOver({ errand, places }: Job, time: number): boolean {
    const there = count(places, (state) => state === "there");
    return there === places.length || (there > 0 && (errand.isOnce || errand.until < time));
  }

  #wakeIn(at: number, milliseconds: number): void {
    const counter = this.#counters[at]!;
    counter.alarm?.();
    counter.alarm = this.#later.after(milliseconds, () => counter.relay.wake());
  }

  #hand(job: Job, at: number, event: NostrEvent): Handing {
    const { relay, probe } = this.#counters[at]!;
    if (relay.keepsNothing) probe.at = this.#clock.now() + doubled(REFUSED, (probe.times += 1));
    job.places[at]!.state = "handed";
    return { event, done: (said) => this.#said(job, at, event, said) };
  }

  #wrapOf(job: Job, time: number): NostrEvent | undefined {
    // Whoever reads goes back only so far, and a wrap that has waited long looks older than it may be.
    if (job.wrap !== undefined && this.#clock.now() - job.wrap.madeAt < FRESH) return job.wrap.event;
    const text = job.errand.text();
    const event = text === undefined ? undefined : this.#wrap(text, job.errand.reader, time, KEPT);
    if (event === undefined) return undefined;
    job.wrap = { event, madeAt: this.#clock.now() };
    this.#wrapped.delete(job);
    this.#wrapped.add(job);
    const [oldest] = this.#wrapped;
    if (this.#wrapped.size > WRAPS && oldest !== undefined) {
      this.#wrapped.delete(oldest);
      oldest.wrap = undefined;
    }
    return event;
  }

  #said(job: Job, at: number, event: NostrEvent, said: "taken" | "lost" | Refusal): void {
    const place = job.places[at]!;
    if (said === "taken") {
      place.state = "taken";
      this.#counters[at]!.taken.set(event.id, { job, event, misses: 0 });
      return this.#lookIn(at, LOOK);
    }
    place.state = "open";
    // That the connection broke says nothing about this text. If the relay wants a rest, that's longer than the pause here.
    if (said === "lost") return;
    if (said === "invalid" || said === "time") job.wrap = undefined;
    this.#failed(place);
    // Now it may be another relay's turn.
    this.#wake();
  }

  #failed(place: Place): void {
    place.state = "open";
    place.notBefore = this.#clock.now() + doubled(LATER, place.tries);
    place.tries += 1;
  }

  // Whether it's there

  #lookIn(at: number, milliseconds: number): void {
    const counter = this.#counters[at]!;
    counter.look ??= this.#later.after(milliseconds, () => this.#look(at));
  }

  #look(at: number): void {
    const counter = this.#counters[at]!;
    const { relay, taken } = counter;
    const asked = [...taken.keys()].slice(0, LOOK_FOR);
    // From here on `look` stands for the question, until its answer has come.
    const over = (next: number) => {
      counter.look = undefined;
      if (taken.size > 0) this.#lookIn(at, next);
    };
    if (asked.length === 0) return over(0);
    const takeAway = relay.ask(
      { ids: asked, limit: asked.length },
      {
        event: (value) => {
          const event = readEvent(value);
          const mine = event && taken.get(event.id);
          // Only the very same counts: with another signature, nobody could open it.
          if (mine === undefined || JSON.stringify(event) !== JSON.stringify(mine.event)) return 1;
          taken.delete(mine.event.id);
          mine.job.places[at]!.state = "there";
          relay.gaveBack(true);
          counter.probe.times = 0;
          mine.job.errand.back(at);
          return 0;
        },
        end: () => {
          takeAway();
          counter.silences = 0;
          for (const id of asked) {
            const missing = taken.get(id);
            if (missing === undefined || (missing.misses += 1) < MISSES) continue;
            taken.delete(id);
            this.#failed(missing.job.places[at]!);
            relay.gaveBack(false);
            if (relay.keepsNothing) counter.probe.at = this.#clock.now() + doubled(REFUSED, counter.probe.times);
          }
          over(LOOK);
          this.#wake();
        },
        refused: () => {
          const pause = doubled(NO_ANSWER, counter.silences);
          counter.silences += 1;
          over(pause);
        },
      },
    );
  }
}
