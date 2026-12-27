// A relay on this computer that does what strfry 1.1.3 does, the program that all of Ringi's usual relays run. Its rules
// are read from its source (github.com/hoytech/strfry, tag 1.1.3), and `post-real.test.ts` holds it against a running one.
// And it can misbehave.

import type { NostrEvent } from "../../src/nostr/event.ts";
import type { Clock } from "../../src/post/clock.ts";
import type { Dial } from "../../src/post/socket.ts";

/** strfry.conf: maxFilterLimit, maxEventSize, rejectEventsNewerThanSeconds and the three below it. */
const MOST_AT_ONCE = 500;
const LARGEST = 65_536;
const AHEAD = 900;
const PASSING_FOR = 60;
const OLDEST = 94_608_000;
/** ephemeralEventsLifetimeSeconds: so long after their time, passing ones are still handed out. */
const LINGERS = 300;

export interface Filter {
  readonly ids?: readonly string[];
  readonly kinds?: readonly number[];
  readonly "#p"?: readonly string[];
  readonly since?: number;
  readonly until?: number;
  readonly limit?: number;
}

/** Somebody who's connected, from the relay's side. */
export interface Guest {
  /** What they've said: read as JSON, if it can be. */
  readonly hear: (text: string) => void;
  readonly gone: () => void;
}

interface Client {
  readonly say: (message: readonly unknown[]) => void;
  readonly hangUp: () => void;
  readonly questions: Map<string, Filter>;
}

const isPassing = ({ kind }: NostrEvent) => kind >= 20_000 && kind < 30_000;
export const readerOf = ({ tags }: NostrEvent): string | undefined => tags.find(([name]) => name === "p")?.[1];

function fits(event: NostrEvent, { ids, kinds, "#p": keys, since = 0, until = Infinity }: Filter): boolean {
  return (
    (ids === undefined || ids.includes(event.id)) &&
    (kinds === undefined || kinds.includes(event.kind)) &&
    (keys === undefined || event.tags.some(([name, key]) => name === "p" && keys.includes(key ?? ""))) &&
    event.created_at >= since &&
    event.created_at <= until
  );
}

export class Keeper {
  readonly address: string;
  readonly #clock: Clock;
  readonly #date: () => number;
  /** How long everything takes on its way, there and back, in milliseconds. */
  delay: () => number;
  readonly #clients = new Set<Client>();
  /** In the order in which they came. */
  readonly #kept = new Map<string, NostrEvent>();

  // How it misbehaves

  /** Nobody gets in. */
  isDown = false;
  /**
   * What it says to an event instead of taking it: a reason. Or "lie": it says that it took it. Or "silence": it takes it
   * and says nothing.
   */
  refuses: (event: NostrEvent) => string | undefined = () => undefined;
  /** What it leaves out when somebody asks, and when it's passed on. */
  hides: (event: NostrEvent) => boolean = () => false;
  /** Every connection ends after so many events of an answer. */
  breaksOffAfter = Infinity;
  /** What it says to a question instead of answering. */
  declines: (filter: Filter) => string | undefined = () => undefined;
  /** What it makes up for an answer. */
  invents: ((filter: Filter) => readonly NostrEvent[]) | undefined;
  /** What it does to an answer before it gives it: other events, more of them, another order. */
  twists: (events: readonly NostrEvent[], filter: Filter) => readonly NostrEvent[] = (events) => events;
  /** How long it keeps something new to itself before it passes it on, in milliseconds. */
  holdsBack: (event: NostrEvent) => number = () => 0;

  // What there was

  readonly handedIn: NostrEvent[] = [];
  readonly asked: Filter[] = [];
  /** The events that went out, each time that one did. */
  handedOut = 0;

  constructor(address: string, clock: Clock, date: () => number, delay: () => number = () => 10) {
    this.address = address;
    this.#clock = clock;
    this.#date = date;
    this.delay = delay;
  }

  /** Everything that it has, in the order in which it came. */
  get kept(): readonly NostrEvent[] {
    return [...this.#kept.values()];
  }

  put(...events: readonly NostrEvent[]): void {
    for (const event of events) this.#kept.set(event.id, event);
  }

  /** Takes an event from somebody who isn't one of the programs here, and passes it on. */
  hand(event: NostrEvent): void {
    this.#take(event, undefined);
  }

  /** Loses all it had. */
  forget(): void {
    this.#kept.clear();
  }

  /** Ends every connection. */
  hangUp(): void {
    for (const client of [...this.#clients]) client.hangUp();
  }

  /** Doesn't know any more what anybody has asked, and doesn't say so. */
  forgetQuestions(): void {
    for (const { questions } of this.#clients) questions.clear();
  }

  meet(say: (message: readonly unknown[]) => void, hangUp: () => void): Guest {
    const client: Client = { say, hangUp, questions: new Map() };
    this.#clients.add(client);
    return {
      hear: (text) => this.#heard(client, JSON.parse(text)),
      gone: () => void this.#clients.delete(client),
    };
  }

  #heard(client: Client, [type, first, ...more]: readonly unknown[]): void {
    if (type === "EVENT") {
      const event = first as NostrEvent;
      const refusal = this.refuses(event);
      const said = this.#take(event, refusal === "silence" ? undefined : refusal);
      return refusal === "silence" ? undefined : client.say(["OK", ...said]);
    }
    if (type === "CLOSE") return void client.questions.delete(first as string);
    if (type === "REQ") this.#answer(client, first as string, more[0] as Filter);
  }

  /** What `OK` says after its first word. */
  #take(event: NostrEvent, refusal: string | undefined): readonly [string, boolean, string] {
    this.handedIn.push(event);
    const { id, created_at } = event;
    const size = JSON.stringify(event).length;
    const now = this.#date();
    if (size > LARGEST) return [id, false, `invalid: event too large: ${size}`];
    if (created_at > now + AHEAD) return [id, false, "invalid: created_at too late"];
    if (created_at < now - OLDEST) return [id, false, "invalid: created_at too early"];
    if (isPassing(event) && created_at < now - PASSING_FOR) return [id, false, "invalid: ephemeral event expired"];
    if (refusal === "lie") return [id, true, ""];
    if (refusal !== undefined) return [id, false, refusal];
    if (this.#kept.has(id)) return [id, true, "duplicate: have this event"];
    this.#kept.set(id, event);
    for (const client of this.#clients) {
      for (const [name, filter] of client.questions) {
        if (!fits(event, filter) || this.hides(event)) continue;
        const later = this.holdsBack(event);
        if (later === 0) this.#give(client, name, event);
        else this.#clock.after(later, () => client.questions.has(name) && this.#give(client, name, event));
      }
    }
    return [id, true, ""];
  }

  #give(client: Client, name: string, event: NostrEvent): void {
    this.handedOut += 1;
    client.say(["EVENT", name, event]);
  }

  #answer(client: Client, name: string, filter: Filter): void {
    this.asked.push(filter);
    const refusal = this.declines(filter);
    if (refusal !== undefined) return client.say(["CLOSED", name, refusal]);
    const now = this.#date();
    for (const event of this.#kept.values()) {
      if (isPassing(event) && event.created_at < now - LINGERS) this.#kept.delete(event.id);
    }
    // The newest first. Of those with the same time, the one that came last.
    const kept = () =>
      [...this.#kept.values()]
        .filter((event) => fits(event, filter) && !this.hides(event))
        .reverse()
        .sort((a, b) => b.created_at - a.created_at)
        .slice(0, Math.min(filter.limit ?? MOST_AT_ONCE, MOST_AT_ONCE));
    const events = this.invents?.(filter) ?? this.twists(kept(), filter);
    for (const [i, event] of events.entries()) {
      if (i >= this.breaksOffAfter) return client.hangUp();
      this.#give(client, name, event);
    }
    client.say(["EOSE", name]);
    client.questions.set(name, filter);
  }

  /** A connection to it without a network. Everything takes its time, and arrives in order. */
  readonly dial: Dial = (_address, ears) => {
    let isOver = false;
    let guest: Guest | undefined;
    const lane = () => {
      let free = 0;
      return (what: () => void) => {
        free = Math.max(free, this.#clock.now() + this.delay());
        this.#clock.after(free - this.#clock.now(), what);
      };
    };
    const [there, back] = [lane(), lane()];
    const end = () => {
      guest?.gone();
      guest = undefined;
      back(() => {
        if (isOver) return;
        isOver = true;
        ears.closed();
      });
    };
    there(() => {
      if (isOver) return;
      if (this.isDown) return end();
      guest = this.meet(
        (message) => {
          const text = JSON.stringify(message);
          back(() => isOver || ears.text(text));
        },
        () => end(),
      );
      back(() => isOver || ears.opened());
    });
    return {
      send: (text) => there(() => guest?.hear(text)),
      ping: () => there(() => guest && back(() => isOver || ears.text(""))),
      hold: () => {},
      release: () => {},
      cut: () => {
        isOver = true;
        there(() => guest?.gone());
      },
    };
  };
}
