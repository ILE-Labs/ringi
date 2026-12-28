// All groups on this computer, side by side: each has its own program, its own way to the others and its own desk. So
// nothing that a page asks about one of them is ever answered by another, whichever was opened last.
//
// Nobody waits for anybody here. A group that's still being read, or that can't be, says so, and the others go on.

import { membersIn, type Membership } from "../group/members.ts";
import { publicKeyOf } from "../nostr/event.ts";
import { pastedIn, placeIn } from "../setup/notes.ts";
import { findGroups, type Disk } from "../store/index.ts";
import * as words from "../words/setup/index.ts";
import type { Calls, No } from "./calls.ts";
import { faultOf } from "./fault.ts";
import type { Cannot } from "./group.ts";
import type { Connected } from "./others.ts";
import type { Running, Where } from "./run.ts";
import type { GroupCard } from "./setup-calls.ts";

export interface GroupsOptions {
  /** The folder with all groups. */
  readonly data: string;
  /** Runs one of them, with everything that it needs from outside. Without the delivery nobody says whether it's alone. */
  readonly run: (where: Where) => Promise<(Running & Partial<Connected>) | Cannot>;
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
  /** What there is to say of the line with which it's joining. Null once it's in, and for whoever has set the group up. */
  readonly joining: words.Joining | null;
}

export interface Groups {
  /** The folder with all groups, and the disk that it's on. */
  readonly place: { readonly data: string; readonly disk?: Disk };
  /** The calls of one group. Null if it isn't on this computer. */
  readonly of: (group: string) => Calls | null;
  readonly cards: () => GroupCard[] | No;
  /** What this computer knows of one group, or what a page can say meanwhile. Null if it isn't on this computer. */
  readonly here: (group: string) => Here | No | null;
  /** All that are open now. */
  readonly all: () => Here[];
  /**
   * Opens a group's folder once more, or for the first time, after `prepare` has made it or done something with it.
   * Until then no program of this Ringi uses it. Gives back why it can't be prepared or opened.
   */
  readonly reopen: (group: string, prepare: () => Promise<Cannot | null>) => Promise<Cannot | null>;
  readonly close: () => Promise<void>;
}

/** One that couldn't be opened is tried once more after so many milliseconds, when somebody asks for it. */
const AGAIN = 10_000;

interface One {
  readonly group: string;
  /** Null while it's being opened, and when it can't be. */
  open: Open | null;
  trouble: Cannot | null;
  opening: Promise<void> | null;
  triedAt: number;
}

interface Open {
  readonly running: Running & Partial<Connected>;
  readonly calls: Calls;
  readonly looking: Promise<void>;
  readonly over: AbortController;
  readonly known: () => Membership | null;
  readonly me: string;
}

/**
 * Somebody has begun to set up or to join a group, and everything has ended in the middle. Nobody was told that the group is
 * there, so it isn't shown. If its files were damaged it can be another one, and that's said.
 */
const isUnfinished = ({ known, me, seat }: Here, { store: { notes, damage } }: Running): boolean =>
  seat === null && (known === null || known.creator === me) && pastedIn(notes) === null && placeIn(notes) === null && !damage.some(({ bad }) => bad > 0);

/** Every call gets the same answer. */
function always(answer: No): Calls {
  const say = async () => answer;
  return { view: say, look: say, ask: say, refuse: say, takeBack: say, byHand: say, sign: say, load: say };
}

export async function openGroups(options: GroupsOptions): Promise<Groups> {
  const { data, run, keep, desk, passed = () => performance.now(), log = () => {}, disk } = options;
  let isOver = false;
  const all = new Map<string, One>();
  const failed = (error: unknown): void => log(`a fault in Ringi: ${faultOf(error)}`);

  async function begin(one: One): Promise<void> {
    const running = await run({ data, group: one.group });
    if (running.outcome === "can't") {
      one.trouble = running;
      // Nothing was ever saved there: everything has ended while the folder was made.
      if (running.reason === "folder.missing") all.delete(one.group);
      return;
    }
    one.trouble = null;
    const [me, over] = [publicKeyOf(running.store.key()), new AbortController()];
    const open = { running, over, known: membersIn(running.items, one.group), me };
    if (isUnfinished(hereOf(open), running)) {
      all.delete(one.group);
      return running.close();
    }
    if (isOver) over.abort();
    one.open = { ...open, calls: desk(running), looking: keep(running, over.signal).catch(failed) };
  }
  async function end(one: One): Promise<void> {
    const { open } = one;
    one.open = null;
    open?.over.abort();
    await Promise.all([open?.running.close(), open?.looking]);
  }
  /** Nobody else does anything with its folder until this work is done. */
  function busy(one: One, work: () => Promise<void>): Promise<void> {
    one.triedAt = passed();
    one.opening = work()
      .catch((error: unknown) => {
        failed(error);
        one.trouble = words.FAULT;
      })
      .then(() => void (one.opening = null));
    return one.opening;
  }
  function open(one: One): void {
    if (one.opening === null && one.open === null && !isOver) void busy(one, () => begin(one));
  }
  const closed = (group: string): One => ({ group, open: null, trouble: null, opening: null, triedAt: 0 });
  function add(group: string): void {
    const one = closed(group);
    all.set(group, one);
    open(one);
  }
  /** Another Ringi may have let go of it, or somebody has put the folder right. */
  const tryAgain = (one: One): void => {
    if (one.trouble !== null && passed() - one.triedAt >= AGAIN) open(one);
  };

  function hereOf({ running, known: worksOut, me }: Pick<Open, "running" | "known" | "me">): Here {
    const known = worksOut();
    const seat = known?.seats.get(me) ?? null;
    const pasted = pastedIn(running.store.notes);
    const isJoining = seat === null && pasted !== null && pasted.ticket !== null;
    const joining = isJoining ? { from: pasted.from, turned: pasted.turned, isAlone: running.isAlone?.() ?? false } : null;
    return { running, known, me, seat, joining };
  }

  /** What a page can say of a group that isn't open. */
  const instead = ({ trouble }: One): No => (trouble === null ? words.OPENING : words.cantOpen(trouble));

  const found = await findGroups(data, disk === undefined ? {} : { disk });
  if (found.outcome === "found") found.groups.forEach(add);

  return Object.freeze({
    place: { data, ...(disk === undefined ? {} : { disk }) },
    of: (group: string) => {
      const one = all.get(group);
      if (one === undefined) return null;
      tryAgain(one);
      return one.open?.calls ?? always(instead(one));
    },
    cards: () => {
      if (found.outcome === "can't") return words.cantFind(found);
      return Array.from(all.values(), (one): GroupCard => {
        tryAgain(one);
        if (one.open === null) return one.trouble === null ? words.openingCard(one.group) : words.closedCard(one.group, one.trouble);
        const here = hereOf(one.open);
        return here.joining === null ? words.openCard(one.group, here) : words.waitingCard(one.group, here.joining);
      });
    },
    here: (group: string) => {
      const one = all.get(group);
      if (one === undefined) return null;
      tryAgain(one);
      return one.open === null ? instead(one) : hereOf(one.open);
    },
    all: () => [...all.values()].flatMap(({ open }) => (open === null ? [] : [hereOf(open)])),
    reopen: async (group: string, prepare: () => Promise<Cannot | null>) => {
      const one = all.get(group) ?? closed(group);
      while (one.opening !== null) await one.opening;
      const isNew = !all.has(group);
      all.set(group, one);
      let unprepared: Cannot | null = null;
      await busy(one, async () => {
        await end(one);
        unprepared = await prepare();
        if (unprepared !== null && isNew) all.delete(group);
        else await begin(one);
      });
      return unprepared ?? one.trouble;
    },
    close: async () => {
      isOver = true;
      for (const { open } of all.values()) open?.over.abort();
      await Promise.all(
        Array.from(all.values(), async (one) => {
          await one.opening;
          // A fault in one of them keeps none of the others from their end.
          await end(one).catch(failed);
        }),
      );
    },
  });
}
