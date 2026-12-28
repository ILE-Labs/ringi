// All groups on this computer, side by side: each has its own program, its own way to the others and its own desk. So
// nothing that a page asks about one of them is ever answered by another, whichever was opened last.
//
// Nobody waits for anybody here. A group that's still being read, or that can't be, says so, and the others go on.

import { membersOf, type Membership } from "../group/members.ts";
import { publicKeyOf } from "../nostr/event.ts";
import { findGroups, type Disk } from "../store/index.ts";
import * as words from "../words/setup/index.ts";
import type { Calls, No } from "./calls.ts";
import { faultOf } from "./fault.ts";
import type { Cannot } from "./group.ts";
import type { Running, Where } from "./run.ts";
import type { GroupCard } from "./setup-calls.ts";

export interface GroupsOptions {
  /** The folder with all groups. */
  readonly data: string;
  /** Runs one of them, with everything that it needs from outside. */
  readonly run: (where: Where) => Promise<Running | Cannot>;
  /** Looks for it again and again, until the signal says that it's over. */
  readonly keep: (running: Running, signal: AbortSignal) => Promise<void>;
  /** What answers its page. */
  readonly desk: (running: Running) => Calls;
  /** Milliseconds since some moment, by a clock that never jumps. */
  readonly passed?: () => number;
  readonly log?: (line: string) => void;
  /** For tests. */
  readonly disk?: Disk;
}

/** A group that runs, who's in it as far as this computer knows, and this Ringi's place there. */
export interface Here {
  readonly running: Running;
  /** Null as long as the group's first item isn't here. */
  readonly known: Membership | null;
  /** This Ringi's message key. */
  readonly me: string;
  /** Null as long as it hasn't been let in. */
  readonly seat: number | null;
}

export interface Groups {
  /** The calls of one group. Null if it isn't on this computer. */
  readonly of: (group: string) => Calls | null;
  readonly cards: () => GroupCard[] | No;
  readonly close: () => Promise<void>;
}

/** One that couldn't be opened is tried once more after so many milliseconds, when somebody asks for it. */
const AGAIN = 10_000;

interface One {
  readonly group: string;
  /** Null while it's being opened, and when it can't be. */
  open: { readonly running: Running; readonly calls: Calls; readonly looking: Promise<void> } | null;
  trouble: Cannot | null;
  opening: Promise<void> | null;
  triedAt: number;
  /** As it was worked out for so many items. */
  here: Here & { readonly size: number } | null;
}

/** Every call gets the same answer. */
function always(answer: No): Calls {
  const say = async () => answer;
  return { view: say, look: say, ask: say, refuse: say, takeBack: say, byHand: say, sign: say, load: say };
}

export async function openGroups(options: GroupsOptions): Promise<Groups> {
  const { data, run, keep, desk, passed = () => performance.now(), log = () => {}, disk } = options;
  const over = new AbortController();
  const all = new Map<string, One>();
  const failed = (error: unknown): void => log(`a fault in Ringi: ${faultOf(error)}`);

  async function begin(one: One): Promise<void> {
    const running = await run({ data, group: one.group });
    if (running.outcome === "can't") {
      one.trouble = running;
      return;
    }
    one.trouble = null;
    one.open = { running, calls: desk(running), looking: keep(running, over.signal).catch(failed) };
  }
  function open(one: One): void {
    if (one.opening !== null || one.open !== null || over.signal.aborted) return;
    one.triedAt = passed();
    one.opening = begin(one)
      .catch((error: unknown) => {
        failed(error);
        one.trouble = words.FAULT;
      })
      .then(() => void (one.opening = null));
  }
  function add(group: string): One {
    const one: One = { group, open: null, trouble: null, opening: null, triedAt: 0, here: null };
    all.set(group, one);
    open(one);
    return one;
  }
  /** Another Ringi may have let go of it, or somebody has put the folder right. */
  const tryAgain = (one: One): void => {
    if (one.trouble !== null && passed() - one.triedAt >= AGAIN) open(one);
  };

  function hereOf(one: One, running: Running): Here {
    const { items, store } = running;
    if (one.here === null || one.here.size !== items.size) {
      const about = [...items.values()].filter(({ type }) => type === "group" || type === "joined" || type === "removed");
      const known = membersOf(about, one.group);
      const me = publicKeyOf(store.key());
      one.here = { running, known, me, seat: known?.seats.get(me) ?? null, size: items.size };
    }
    return one.here;
  }

  const found = await findGroups(data, disk === undefined ? {} : { disk });
  if (found.outcome === "found") found.groups.forEach(add);

  return Object.freeze({
    of: (group: string) => {
      const one = all.get(group);
      if (one === undefined) return null;
      tryAgain(one);
      return one.open?.calls ?? always(one.trouble === null ? words.OPENING : words.cantOpen(one.trouble));
    },
    cards: () => {
      if (found.outcome === "can't") return words.cantFind(found);
      return Array.from(all.values(), (one): GroupCard => {
        tryAgain(one);
        if (one.open !== null) return words.openCard(one.group, hereOf(one, one.open.running));
        return one.trouble === null ? words.openingCard(one.group) : words.closedCard(one.group, one.trouble);
      });
    },
    close: async () => {
      over.abort();
      await Promise.all(
        Array.from(all.values(), async (one) => {
          await one.opening;
          // A fault in one of them keeps none of the others from their end.
          await Promise.all([one.open?.running.close().catch(failed), one.open?.looking]);
        }),
      );
    },
  });
}
