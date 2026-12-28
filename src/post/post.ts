// Brings the group's items to every member, over relays that nobody has to trust. An item goes to each other key of the
// group in an envelope of its own, to all relays. What a relay hands out is taken only after it was opened and checked,
// and what got lost on the way is found out by comparing lists. What an item means isn't known here.

import { publicKeyOf, type NostrEvent } from "../nostr/event.ts";
import { CHANCE, CLOCK, Desk, Later, type Clock } from "./clock.ts";
import {
  AS_LONG_AS,
  ASIDE,
  CHECKED,
  KEEP_AGAIN,
  LISTS_AFTER,
  NOTE_READ,
  OUT_OF_TOUCH,
  RELAYS,
  REMEMBERED,
  TICK,
  doubled,
} from "./limits.ts";
import { Lists } from "./lists.ts";
import { Notebook } from "./notebook.ts";
import { isSaved, type Item, type Outside } from "./outside.ts";
import { Owed, type Shown } from "./owed.ts";
import { Reading } from "./read.ts";
import { Relay, type Standing } from "./relay.ts";
import { Sending, URGENT } from "./send.ts";
import { dial } from "./socket.ts";
import { PASSING, open } from "./wrap.ts";

/** Something that was opened and can't be taken yet, because its key hasn't joined as far as anybody here knows. */
interface Aside {
  readonly item: Item;
  readonly text: string;
  /** The time on its wrap: from there it can be read once more. */
  readonly time: number;
}

/** A set of ids that forgets the oldest when it holds too many. */
class Remembered {
  readonly #ids = new Set<string>();

  has(id: string): boolean {
    return this.#ids.has(id);
  }

  add(id: string): void {
    this.#ids.add(id);
    const [oldest] = this.#ids;
    if (this.#ids.size > REMEMBERED.wraps) this.#ids.delete(oldest!);
  }

  delete(id: string): void {
    this.#ids.delete(id);
  }
}

export class Post {
  readonly #outside: Outside;
  readonly #me: string;
  readonly #clock: Clock;
  readonly #later: Later;
  readonly #desk: Desk;
  readonly #relays: readonly Relay[];
  readonly #readings: readonly Reading[];
  readonly #sending: Sending;
  readonly #notebook: Notebook;
  readonly #owed: Owed;
  readonly #lists: Lists;

  /** Every item that's on the disk, in the order in which they were written. */
  readonly #items = new Map<string, Item>();
  /** The ids of each key's items, with those that are on their way to the disk. */
  readonly #byKey = new Map<string, Set<string>>();
  /** Keys of which something was turned away, because they've made too much. */
  readonly #full: Set<string>;
  /** Wraps that nothing more has to be done with: their item is on the disk or on its way, or they're of no use. */
  readonly #seen = new Remembered();
  readonly #aside = new Map<string, Aside>();
  /** The items on their way to the disk, by their ids: the wraps that brought each of them, with their times. */
  readonly #coming = new Map<string, Map<string, number>>();
  /** Items that are on the disk, and that nobody was told of yet. */
  #fresh: Item[] = [];
  /** What has to be read once more begins here: what there was no room for aside, and what couldn't be written. */
  #dropped = Infinity;
  #unwritten = Infinity;
  /** How often in a row that failed. */
  #failures = 0;

  #readers: readonly string[] = [];
  /** When a relay was last read to the end, and since when there's one again. */
  #inTouchAt = -Infinity;
  #backAt = 0;
  #hasBegun = false;
  #notedAt = -Infinity;
  #standings = "";
  #isOver = false;

  constructor(outside: Outside) {
    const { secret, group, store, clock = CLOCK, random = CHANCE } = outside;
    this.#outside = outside;
    this.#me = publicKeyOf(secret);
    this.#clock = clock;
    this.#later = new Later(clock);
    this.#desk = new Desk(clock);
    this.#notebook = new Notebook(store, clock);
    for (const item of outside.items) this.#keep(item);

    const addresses = [...new Set(outside.relays)].slice(0, RELAYS);
    this.#relays = addresses.map((address) => new Relay(address, outside.dial ?? dial, clock, this.#desk, random));
    // Events have whole seconds.
    const time = () => {
      const now = outside.time();
      return now === undefined ? undefined : Math.floor(now);
    };
    // Where reading goes on is worked out from the earlier of two clocks: if one of them is ahead, nothing is skipped.
    const date = outside.date ?? (() => Date.now() / 1000);
    const earlier = () => {
      const now = time();
      return now === undefined ? undefined : Math.floor(Math.min(now, date()));
    };
    this.#readings = this.#relays.map((relay) => {
      const name = `read ${relay.address}`;
      // Should this program end before everything has been read once more, the next one does it.
      if (outside.isDamaged) this.#notebook.write(name, () => null);
      const since = outside.isDamaged ? undefined : this.#notebook.read(name);
      const taker = { me: this.#me, time: earlier, take: this.#take };
      return new Reading(relay, clock, taker, typeof since === "number" ? since : undefined);
    });

    this.#sending = new Sending(this.#relays, clock, time, random);
    this.#owed = new Owed({
      me: this.#me,
      relays: addresses,
      sending: this.#sending,
      notebook: this.#notebook,
      clock,
      time,
      items: this.#items,
      text: (id) => store.items.get(id),
      changed: outside.changed,
    });
    const full = this.#notebook.read("full");
    this.#full = new Set(Array.isArray(full) ? (full as string[]) : []);
    this.#lists = new Lists({
      me: this.#me,
      secret,
      group,
      clock,
      random,
      time,
      items: this.#items,
      isTaken: (item) => outside.takes(item) === "yes",
      full: this.#full,
      sending: this.#sending,
      owed: this.#owed,
      isOpen: outside.isOpen,
    });
  }

  // From outside

  start(): void {
    this.#readers = this.#others();
    this.#lists.counts(this.#readers);
    this.#owed.start(this.#readers);
    for (const [i, relay] of this.#relays.entries()) {
      relay.start({
        opened: () => {
          this.#readings[i]!.opened();
          this.#sending.opened(i);
        },
        lost: () => {
          this.#readings[i]!.lost();
          this.#sending.lost(i);
        },
        next: () => this.#sending.next(i),
      });
    }
    this.#tick();
  }

  /** Ends everything. What still has to be noted is on the disk afterwards. */
  async stop(): Promise<void> {
    this.#isOver = true;
    this.#later.clear();
    this.#lists.stop();
    this.#owed.stop();
    this.#sending.stop();
    for (const reading of this.#readings) reading.lost();
    for (const relay of this.#relays) relay.stop();
    this.#desk.close();
    this.#noteRead();
    await this.#notebook.close();
  }

  /** An item of mine that has just been written, and is on the disk. */
  send(item: Item): void {
    if (this.#items.has(item.id)) return;
    this.#keep(item);
    this.#lists.arrived([item]);
    this.#owed.send(item);
    this.look();
  }

  /** Everything there is, for a key that has been let in. It's done once, however often this is called. */
  sendAll(key: string): void {
    this.look();
    this.#owed.sendAll(key);
  }

  /**
   * A text that isn't an item, for one key, that may not count yet. It's tried until this program ends, or until what this
   * gives back is called. `sent` hears of it once a relay has given it back.
   */
  tell(key: string, text: string, sent: () => void = () => {}): () => void {
    const name = `tell ${key} ${text}`;
    const until = (this.#outside.time() ?? 0) + AS_LONG_AS;
    let isSent = false;
    const back = () => {
      if (!isSent) sent();
      isSent = true;
    };
    this.#sending.add([{ name, reader: key, text: () => text, rank: URGENT, isOnce: false, until, there: [], back }]);
    return () => this.#sending.drop(name);
  }

  /** Something may be different now: who counts, or what's taken. */
  look(): void {
    const { takes, time } = this.#outside;
    const readers = this.#others();
    const isNew = readers.some((key) => !this.#readers.includes(key));
    this.#readers = readers;
    this.#owed.counts(readers);
    this.#lists.counts(readers);
    const oldest = (time() ?? 0) - ASIDE.age;
    for (const [id, aside] of this.#aside) {
      const taken = takes(aside.item);
      if (taken === "later" && aside.time >= oldest) continue;
      this.#aside.delete(id);
      this.#seen.add(id);
      if (taken === "yes") this.#write(id, aside);
    }
    // What there was no room for may have come from a key that counts now.
    if (!isNew || this.#dropped === Infinity) return;
    this.#readAgain(this.#dropped);
    this.#dropped = Infinity;
  }

  #others(): readonly string[] {
    return [...new Set(this.#outside.keys())].filter((key) => key !== this.#me);
  }

  // For the screen

  /** Which keys have an item, as far as that has been shown. */
  shown(id: string): Shown {
    return this.#owed.shown(id);
  }

  /** How each of them is doing, and whether all that it had for me has been read. */
  get relays(): readonly { readonly address: string; readonly standing: Standing; readonly isRead: boolean }[] {
    return this.#relays.map(({ address, standing }, i) => ({ address, standing, isRead: this.#readings[i]!.isWhole }));
  }

  /** The keys of which nothing more is taken, because they've made too much. */
  get full(): readonly string[] {
    return [...this.#full];
  }

  // What comes in

  /** Takes a wrap that a relay gave. Gives back what it cost if it was of no use, and 0 if it was. */
  readonly #take = (event: NostrEvent): number => {
    const { id, created_at: time, kind } = event;
    if (this.#seen.has(id) || this.#aside.has(id)) return 1;
    const { read, secret, takes, other } = this.#outside;
    const opened = open(event, secret, this.#me);
    if ("trouble" in opened) {
      if (opened.trouble === "not-mine") return 1;
      // A real wrap may have this very id. Only what's rubbish for good is remembered.
      if (opened.trouble !== "forged") this.#seen.add(id);
      return CHECKED;
    }
    const { text } = opened;
    if (kind === PASSING) {
      this.#seen.add(id);
      return this.#lists.take(text);
    }
    const it = read(text);
    if (!("item" in it)) {
      this.#seen.add(id);
      return other?.(text) ? 0 : CHECKED;
    }
    const { item } = it;
    const taken = takes(item);
    if (taken === "later") this.#putAside(id, { item, text, time });
    else this.#seen.add(id);
    return taken === "yes" && this.#write(id, { item, text, time }) ? 0 : CHECKED;
  };

  #keep(item: Item): void {
    this.#items.set(item.id, item);
    this.#idsOf(item.key).add(item.id);
  }

  #idsOf(key: string): Set<string> {
    const ids = this.#byKey.get(key) ?? new Set();
    this.#byKey.set(key, ids);
    return ids;
  }

  /**
   * Brings an item to the disk, unless it's there already or its key has made too many. It can come in several wraps:
   * from whoever wrote it, and from whoever let me in. It's written once all the same, and if that fails, each of them is
   * read again. Says whether the wrap was of use.
   */
  #write(wrap: string, { item, text, time }: Aside): boolean {
    const { id, key } = item;
    const others = this.#coming.get(id)?.set(wrap, time);
    if (others !== undefined || this.#items.has(id)) return false;
    const ids = this.#idsOf(key);
    if (ids.size >= this.#outside.itemsOfKey) {
      this.#full.add(key);
      this.#notebook.write("full", () => [...this.#full]);
      return false;
    }
    ids.add(id);
    const wraps = new Map([[wrap, time]]);
    this.#coming.set(id, wraps);
    void this.#outside.store.add([{ id, text }]).then((outcome) => {
      if (this.#isOver) return;
      if (!isSaved(outcome)) {
        ids.delete(id);
        this.#coming.delete(id);
        for (const each of wraps.keys()) this.#seen.delete(each);
        return this.#readLater(Math.min(...wraps.values()));
      }
      this.#failures = 0;
      // Many are on the disk at the same moment: then they're told together.
      if (this.#fresh.push(item) === 1) this.#later.after(0, () => this.#arrived());
    });
    return true;
  }

  #arrived(): void {
    for (const { id } of this.#fresh) this.#coming.delete(id);
    const items = this.#fresh.filter(({ id }) => !this.#items.has(id));
    this.#fresh = [];
    for (const item of items) this.#keep(item);
    this.#outside.arrived(items);
    this.#lists.arrived(items);
    for (const { id, key, names = [] } of items) this.#owed.shows(key, [id, ...names]);
    this.look();
  }

  /** Something isn't on the disk. A little later, all from there on is read again. */
  #readLater(time: number): void {
    if (this.#unwritten === Infinity) {
      this.#later.after(doubled(KEEP_AGAIN, this.#failures), () => {
        const from = this.#unwritten;
        this.#unwritten = Infinity;
        this.#readAgain(from);
      });
      this.#failures += 1;
    }
    this.#unwritten = Math.min(this.#unwritten, time);
  }

  #readAgain(time: number): void {
    for (const reading of this.#readings) reading.again(time);
  }

  /** Keeps something for later, but not much: a stranger who knows my key could send any number. */
  #putAside(wrap: string, aside: Aside): void {
    this.#aside.set(wrap, aside);
    let size = 0;
    for (const { text } of this.#aside.values()) size += text.length;
    for (const [id, { text, time }] of this.#aside) {
      if (this.#aside.size <= ASIDE.items && size <= ASIDE.characters) return;
      this.#aside.delete(id);
      this.#dropped = Math.min(this.#dropped, time);
      size -= text.length;
    }
  }

  // Now and then

  #tick(): void {
    const now = this.#clock.now();
    if (now - this.#inTouchAt > OUT_OF_TOUCH) {
      // At the start, and after a long time without any relay: the lists begin once it's known what the relays have.
      this.#backAt = now;
      this.#hasBegun = false;
      this.#lists.wait();
    }
    if (this.#readings.some(({ isWhole }) => isWhole)) {
      this.#inTouchAt = now;
      const isRead = this.#readings.every(({ isWhole }, i) => isWhole || this.#isOut(this.#relays[i]!));
      const isTimeKnown = this.#outside.time() !== undefined;
      if (!this.#hasBegun && isTimeKnown && (isRead || now - this.#backAt >= LISTS_AFTER)) {
        this.#hasBegun = true;
        this.#lists.begin();
      }
    }
    if (now - this.#notedAt >= NOTE_READ) {
      // Nobody waits for ever for a key that isn't in, also when nothing else comes.
      this.look();
      this.#noteRead();
    }
    const standings = JSON.stringify(this.relays);
    if (standings !== this.#standings) this.#outside.changed();
    this.#standings = standings;
    this.#later.after(this.#hasBegun ? TICK.then : TICK.first, () => this.#tick());
  }

  #isOut({ standing: { state } }: Relay): boolean {
    return state === "unreachable" || state === "refuses" || state === "wants-login";
  }

  /** Notes from where each relay has to be read at the next start. What isn't on the disk yet has to come again. */
  #noteRead(): void {
    this.#notedAt = this.#clock.now();
    const waiting = [...this.#aside.values()].map(({ time }) => time);
    const coming = [...this.#coming.values()].flatMap((wraps) => [...wraps.values()]);
    const open = Math.min(this.#dropped, this.#unwritten, ...coming, ...waiting);
    for (const [i, { since }] of this.#readings.entries()) {
      if (since === undefined) continue;
      const value = Math.min(since, open);
      this.#notebook.write(`read ${this.#relays[i]!.address}`, () => value);
    }
  }
}
