// Finding out what somebody lacks, and getting it to them. Everybody tells the others now and then what they hold, in
// short (see `sums.ts`). Whoever may lack something asks one other at a time, and only the one who's asked sends it: so one
// missing item is sent once, however many are there. Whoever tells lies costs little: each pause is longer than the last.

import { Later, type Clock } from "./clock.ts";
import {
  ASK,
  ASK_AGAIN,
  ASK_FOR,
  CHECKED,
  HEAR,
  LIST_EVERY,
  RECENT,
  TELL_AGAIN,
  TELL_WITHIN,
  doubled,
} from "./limits.ts";
import type { Item } from "./outside.ts";
import type { Owed } from "./owed.ts";
import type { Sending } from "./send.ts";
import {
  MOST_FULL,
  compare,
  cutFor,
  isIn,
  rangeOf,
  readMessage,
  split,
  sumsOf,
  writeMessage,
  type Ask,
  type Cut,
  type Difference,
  type List,
  type Message,
} from "./sums.ts";

/** What this part works with. */
export interface Around {
  readonly me: string;
  readonly secret: Uint8Array;
  readonly group: string;
  readonly clock: Clock;
  /** Between 0 and 1. */
  readonly random: () => number;
  /** What the outside world has as the time now, in seconds, if it's known. */
  readonly time: () => number | undefined;
  /** Every item that's on the disk. */
  readonly items: ReadonlyMap<string, Item>;
  /** Whether an item would be taken now: what somebody has who was put out isn't compared. */
  readonly isTaken: (item: Item) => boolean;
  /** Keys of which something was turned away because they've made too much. */
  readonly full: ReadonlySet<string>;
  readonly sending: Sending;
  readonly owed: Owed;
  /** Whether something is open in the group: then a list goes out every ten minutes. */
  readonly isOpen: () => boolean;
}

/** A pause that gets longer each time in a row that it was of no use. */
interface Pause {
  times: number;
  until: number;
}
const NONE: Readonly<Pause> = { times: 0, until: -Infinity };

/** Another key that counts, and how it stands with it. */
interface Other {
  /** What they told me last, as long as there's something in it that I may lack. */
  list: List | undefined;
  /** Items that they named and I don't have: they have more elsewhere, or their list wouldn't have told me. */
  offers: readonly string[];
  /** When something last came from them. The time that their last list has, and the lists of this time that were heard. */
  heardAt: number;
  listAt: number;
  readonly lists: Set<string>;
  /** The keys that they leave out. */
  full: readonly string[];
  /** Up to when I'm busy with their messages. If that's too far ahead, no more of them are looked at. */
  readonly busyUntil: Record<Message["type"], number>;
  /** When I last asked them. */
  askedAt: number;
  asks: Pause;
  tells: Pause;
  /** An answer to them is on its way, or waits until the pause is over. */
  isAnswered: boolean;
}

/** Where I lack something, and how much about. */
interface Lack {
  readonly cut: Cut;
  readonly ranges: ReadonlySet<number>;
  readonly expected: number;
}

/** What I've asked somebody for, until it's there or takes too long. */
interface Asking extends Lack {
  readonly other: Other;
  got: number;
  readonly later: Later;
  stop: () => void;
}

export class Lists {
  readonly #around: Around;
  readonly #later: Later;
  readonly #others = new Map<string, Other>();
  /** The ids of all items, in order. */
  readonly #ids: string[];
  #asking: Asking | undefined;
  /** The next round, and the next time to ask. */
  #round: (() => void) | undefined;
  #alarm: (() => void) | undefined;
  #isReady = false;

  constructor(around: Around) {
    this.#around = around;
    this.#later = new Later(around.clock);
    this.#ids = [...around.items.keys()].sort();
  }

  /** The keys that count now, without mine. */
  counts(readers: readonly string[]): void {
    for (const key of this.#others.keys()) if (!readers.includes(key)) this.#others.delete(key);
    for (const key of readers) {
      if (this.#others.has(key)) continue;
      const never = { heardAt: -Infinity, listAt: -Infinity, askedAt: -Infinity };
      const nothing = { list: undefined, offers: [], full: [], lists: new Set<string>(), isAnswered: false };
      const busyUntil = { list: -Infinity, ask: -Infinity };
      this.#others.set(key, { ...nothing, ...never, busyUntil, asks: NONE, tells: NONE });
    }
  }

  /** What the relays had has been read: now it can be seen what's lacking. */
  begin(): void {
    this.#isReady = true;
    this.#tellAll(true);
    this.#goRound();
    this.#ask();
  }

  /** The relays aren't there. What comes from them first is read before anybody is asked. */
  wait(): void {
    this.#isReady = false;
  }

  stop(): void {
    this.#asking?.later.clear();
    this.#later.clear();
  }

  #goRound(): void {
    this.#round?.();
    this.#round = this.#later.after(LIST_EVERY * (0.9 + 0.2 * this.#around.random()), () => {
      if (this.#around.isOpen()) this.#tellAll(false);
      this.#goRound();
    });
  }

  /** What I hold, as far as it's compared in a message of this time. */
  #heldAt(time: number, full: Iterable<string>): string[] {
    const { items, isTaken } = this.#around;
    const without = new Set(full);
    return this.#ids.filter((id) => {
      const item = items.get(id)!;
      return !without.has(item.key) && isIn(item, time) && isTaken(item);
    });
  }

  /** The keys that are left out between me and somebody: whoever is full here, and whoever they say is full there. */
  #leftOut(other: Other): readonly string[] {
    return [...new Set([...this.#around.full, ...other.full])].sort().slice(0, MOST_FULL);
  }

  // Telling

  #tellAll(isFirst: boolean): void {
    const texts = new Map<string, string>();
    for (const [key, other] of this.#others) this.#tell(key, other, isFirst, texts);
  }

  #tell(key: string, other: Other, isFirst: boolean, texts = new Map<string, string>()): void {
    const { group, random, secret, sending, time: outside } = this.#around;
    const time = outside();
    if (time === undefined) return;
    const full = this.#leftOut(other);
    const write = () => {
      const ids = this.#heldAt(time, full);
      const cut = cutFor(ids.length, random());
      return writeMessage({ type: "list", time, group, full, cut, isFirst, sums: sumsOf(ids, cut) }, secret);
    };
    const text = texts.get(full.join()) ?? write();
    texts.set(full.join(), text);
    sending.call(`list ${key}`, key, text);
  }

  /**
   * Tells one of them, soon. If they keep lacking something, less and less often; but late rather than never, for they may
   * have been gone when the last answer came. The pauses are short again after ten minutes without a need, not as soon as
   * their sums are right: whoever wants to be told again and again could send right ones in between.
   */
  #answer(key: string, other: Other): void {
    const { clock, random } = this.#around;
    // Until then I don't know myself what I have. And then everybody is told.
    if (!this.#isReady || other.isAnswered) return;
    const now = clock.now();
    const { times, until } = now - other.tells.until > TELL_AGAIN.most ? NONE : other.tells;
    const wait = Math.max(0, until - now) + random() * TELL_WITHIN;
    other.tells = { times: times + 1, until: now + wait + doubled(TELL_AGAIN, times) };
    other.isAnswered = true;
    this.#later.after(wait, () => {
      other.isAnswered = false;
      if (this.#others.get(key) === other) this.#tell(key, other, false);
    });
  }

  // Hearing

  /**
   * Whether a message is looked at: only so many of one key in a while. A list that was heard before, or an older one,
   * doesn't count as theirs: a member gives it to everybody, and any of these can hand it on as often as they like.
   */
  #isNew({ id, from, type, time }: Message): boolean {
    const other = this.#others.get(from);
    if (other === undefined || other.busyUntil[type] > this.#around.clock.now() + HEAR.ahead) return false;
    return type === "ask" || time > other.listAt || (time === other.listAt && !other.lists.has(id));
  }

  /** Reads what somebody may have sent as a list. Gives back what it cost if it was of no use, and 0 if it was. */
  take(text: string): number {
    const { clock, group, me, time } = this.#around;
    const now = clock.now();
    const message = readMessage(text, (each) => this.#isNew(each));
    const outside = time();
    if (message === undefined || message.group !== group || outside === undefined) return CHECKED;
    if (Math.abs(message.time - outside) > RECENT || (message.type === "ask" && message.to !== me)) return CHECKED;
    const other = this.#others.get(message.from)!;
    other.busyUntil[message.type] = Math.max(now, other.busyUntil[message.type]) + HEAR.every;
    other.heardAt = now;
    other.full = message.full;
    if (message.type === "ask") this.#asked(message, other);
    else this.#told(message, other);
    return 0;
  }

  #told(list: List, other: Other): void {
    const { isOpen, owed } = this.#around;
    if (list.time > other.listAt) other.lists.clear();
    other.lists.add(list.id);
    other.listAt = list.time;
    other.list = list;
    const { same, different } = compare(this.#heldAt(list.time, list.full), list);
    owed.shows(list.from, same);
    // They lack something, and only my list tells them. Whoever has just started hasn't heard my last one, and if nothing
    // is open for me, there's no next one: it may be the very end of a request that they still see open.
    if ((list.isFirst || !isOpen()) && different.some(({ mine, theirs }) => mine > theirs)) this.#answer(list.from, other);
    this.#ask();
  }

  /** Somebody names what they have, and would like the rest. */
  #asked({ from, time, full, cut, ranges, ids }: Ask, other: Other): void {
    const { full: mine, items, owed } = this.#around;
    owed.shows(from, ids);
    const [theirs, wanted] = [new Set(ids), new Set(ranges)];
    for (const id of this.#heldAt(time, [...full, ...mine])) {
      if (wanted.has(rangeOf(id, cut)) && !theirs.has(id)) owed.repair(id, from);
    }
    other.offers = ids.filter((id) => !items.has(id));
    this.#ask();
  }

  // Asking

  /** What somebody may have that I lack, by what they told me last. */
  #lackingFrom(other: Other, time: number): Lack | undefined {
    const { clock, items, random } = this.#around;
    const { list, heardAt } = other;
    const isRecent = clock.now() - heardAt <= RECENT * 1_000;
    other.offers = isRecent ? other.offers.filter((id) => !items.has(id)) : [];
    if (other.offers.length > 0) {
      const ids = this.#heldAt(time, this.#leftOut(other));
      const cut = cutFor(ids.length, random());
      const [here, there] = [split(ids, cut), split(other.offers, cut)];
      const all = there.map(({ length }, i) => ({ range: i, mine: here[i]!.length, theirs: here[i]!.length + length }));
      return this.#asMuch(cut, all.filter(({ mine, theirs }) => theirs > mine));
    }
    other.list = undefined;
    if (list === undefined || !isRecent) return undefined;
    const { different } = compare(this.#heldAt(list.time, list.full), list);
    // Whoever has fewer there than I do will ask me.
    const more = different.filter(({ mine, theirs }) => theirs >= mine);
    if (more.length === 0) return undefined;
    // There may be more in it than one question can be about.
    other.list = list;
    return this.#asMuch(list.cut, more);
  }

  /** As many of these ranges as one question can be about. */
  #asMuch(cut: Cut, all: readonly Difference[]): Lack | undefined {
    // Not always the same ones first: one that can't be mended doesn't keep the others waiting.
    const start = Math.floor(this.#around.random() * all.length);
    const ranges = new Set<number>();
    let expected = 0;
    let named = 0;
    for (const { range, mine, theirs } of [...all.slice(start), ...all.slice(0, start)]) {
      if (expected >= ASK.items) break;
      if (named + mine > ASK.ids) continue;
      ranges.add(range);
      expected += Math.max(1, theirs - mine);
      named += mine;
    }
    return ranges.size === 0 ? undefined : { cut, ranges, expected };
  }

  /** Asks the one who was asked the longest ago, of those who may have something. One at a time. */
  #ask(): void {
    if (!this.#isReady || this.#asking !== undefined) return;
    const { clock, group, secret, sending, time: outside } = this.#around;
    const [now, time] = [clock.now(), outside()];
    if (time === undefined) return;
    this.#alarm?.();
    let soonest = Infinity;
    for (const [key, other] of [...this.#others].sort(([, a], [, b]) => a.askedAt - b.askedAt)) {
      if (other.list === undefined && other.offers.length === 0) continue;
      if (now < other.asks.until) {
        soonest = Math.min(soonest, other.asks.until);
        continue;
      }
      const lack = this.#lackingFrom(other, time);
      if (lack === undefined) continue;
      const { cut, ranges } = lack;
      const full = this.#leftOut(other);
      const ids = this.#heldAt(time, full).filter((id) => ranges.has(rangeOf(id, cut))).slice(0, ASK.ids);
      const question = { type: "ask", time, group, full, cut, to: key, ranges: [...ranges], ids } as const;
      sending.call(`ask ${key}`, key, writeMessage(question, secret));
      other.askedAt = now;
      const later = new Later(clock);
      later.after(ASK_FOR.all, () => this.#over());
      this.#asking = { ...lack, other, got: 0, later, stop: later.after(ASK_FOR.first, () => this.#over()) };
      return;
    }
    if (soonest < Infinity) this.#alarm = this.#later.after(soonest - now, () => this.#ask());
  }

  /** These are on the disk now. Whatever I hold already isn't among them, so no id gets in here twice. */
  arrived(items: readonly Item[]): void {
    for (const { id } of items) {
      let [from, to] = [0, this.#ids.length];
      while (from < to) {
        const middle = (from + to) >> 1;
        if (this.#ids[middle]! < id) from = middle + 1;
        else to = middle;
      }
      this.#ids.splice(from, 0, id);
    }
    const asking = this.#asking;
    const came = items.filter(({ id }) => asking?.ranges.has(rangeOf(id, asking.cut))).length;
    if (asking === undefined || came === 0) return;
    asking.got += came;
    asking.stop();
    asking.stop = asking.later.after(asking.got < asking.expected ? ASK_FOR.next : ASK_FOR.rest, () => this.#over());
  }

  /** It's all there, or nothing more comes. */
  #over(): void {
    const { other, got, later } = this.#asking!;
    later.clear();
    this.#asking = undefined;
    if (got > 0) other.asks = NONE;
    else {
      const { times } = other.asks;
      other.asks = { times: times + 1, until: this.#around.clock.now() + doubled(ASK_AGAIN, times) };
      // They named something and don't give it: it may be by a key that's full here. That's enough.
      if (times + 1 >= ASK_AGAIN.offered) other.offers = [];
    }
    this.#ask();
  }
}
