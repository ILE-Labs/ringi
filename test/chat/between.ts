// What lies between the members in the long weeks: three relays that lose things, forget everything, or are down, and
// what each program has to do with them. Here it's a few lines that stand for it, and `posted.ts` is the real delivery.

import type { Item } from "../../src/group/items.ts";
import type { Random } from "../random.ts";
import { MINUTE, SECOND } from "./play.ts";
import type { Computer, Weeks } from "./weeks.ts";

/** One program's side of it. */
export interface Line {
  readonly opens: () => void;
  /** `isSudden`: the computer goes off, and nothing more is written down. */
  readonly closes: (isSudden: boolean) => void;
  /** This was written here, and it's on the disk. */
  readonly gives: (item: Item) => void;
  /** What has come from the others since the last time. */
  readonly hears: () => readonly Item[];
  /** Whether a relay is there, and everything that it had has been read. */
  readonly isUp: () => boolean;
  /** What was written here, and the others can't have yet. */
  readonly waiting: () => readonly Item[];
  /** The computer's network has gone, or it's back. */
  readonly network: (isThere: boolean) => void;
}

export interface Between {
  readonly relays: readonly { goes(isUp: boolean): void; forgets(): void }[];
  readonly lineOf: (home: Computer) => Line;
  /** So much time passes. */
  readonly passes: (milliseconds: number) => Promise<void>;
}

/** So long it takes until the others have something, if no relay loses it. */
const WAY = 10 * SECOND;
/** So often they compare what they have, while something is open. */
const OFTEN = 10 * MINUTE;

class QuickRelay {
  isUp = true;
  /** What it has for each member, and from when on. */
  readonly kept = new Map<Computer, { readonly item: Item; readonly at: number }[]>();
  /** How much of that each of them has read. */
  readonly read = new Map<Computer, number>();

  goes(isUp: boolean): void {
    this.isUp = isUp;
  }

  forgets(): void {
    this.kept.clear();
    this.read.clear();
  }
}

/** A relay takes everything while it's up. Some of it is never there for one of the others, and nobody is told. */
export function quick(weeks: Weeks, random: Random, loss: number): Between {
  const relays = Array.from({ length: 3 }, () => new QuickRelay());
  const hand = (relay: QuickRelay, to: Computer, item: Item): void => {
    if (random.chance(loss)) return weeks.count("lost by a relay");
    relay.kept.set(to, [...(relay.kept.get(to) ?? []), { item, at: weeks.now + WAY }]);
  };

  const lineOf = (home: Computer): Line => {
    /** What was written here, and the relays that don't have it yet. */
    const owed = new Map<string, { readonly item: Item; readonly left: Set<QuickRelay> }>();
    let hasNetwork = true;
    let compared = -Infinity;
    const up = () => (hasNetwork ? relays.filter(({ isUp }) => isUp) : []);
    const others = () => weeks.computers.filter((each) => each !== home);

    const sends = (): void => {
      for (const [id, { item, left }] of owed) {
        for (const relay of up()) if (left.delete(relay)) for (const other of others()) hand(relay, other, item);
        if (left.size === 0) owed.delete(id);
      }
    };
    /** Whatever somebody lacks they get from those who have it. */
    const compares = (): void => {
      if (weeks.now - compared < OFTEN || up().length === 0 || !home.hasOpen) return;
      compared = weeks.now;
      for (const other of others()) {
        const coming = new Set(relays.flatMap(({ kept }) => kept.get(other) ?? []).map(({ item }) => item.id));
        for (const item of home.ringi.items.values()) {
          if (item.type === "newer" || other.ringi.items.has(item.id) || coming.has(item.id)) continue;
          hand(random.pick(up()), other, item);
          weeks.count("handed on by somebody else");
        }
      }
    };

    return {
      opens: () => {},
      closes: () => {},
      gives: (item) => {
        owed.set(item.id, { item, left: new Set(relays) });
        sends();
      },
      hears: () => {
        sends();
        compares();
        return up().flatMap((relay) => {
          const kept = (relay.kept.get(home) ?? []).filter(({ at }) => at <= weeks.now);
          const fresh = kept.slice(relay.read.get(home) ?? 0);
          relay.read.set(home, kept.length);
          return fresh.map(({ item }) => item);
        });
      },
      isUp: () => up().length > 0,
      waiting: () => [...owed.values()].filter(({ left }) => left.size === relays.length).map(({ item }) => item),
      network: (isThere) => void (hasNetwork = isThere),
    };
  };
  return { relays, lineOf, passes: async (milliseconds) => void (weeks.stage.now += milliseconds) };
}
