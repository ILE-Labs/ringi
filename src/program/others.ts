// Where a group's program and the delivery meet. What this member writes goes to the others over the group's relays, and
// what comes from them goes into the program by its one door, `take`: it's checked, on the disk and counted in before the
// delivery hears that it's saved. The disk and the message key are the program's, and the delivery only borrows them.
//
// At each start the disk is read first, then what the relays have kept, and then the chain: whatever landed while Ringi
// was closed is explained by what the others wrote meanwhile. At the end the delivery stops first, because it still has
// notes to write.

import { LIMITS, readItem, writeItem, type Item, type Newer } from "../group/index.ts";
import { membersIn, membersOf } from "../group/members.ts";
import { publicKeyOf } from "../nostr/event.ts";
import { CLOCK } from "../post/clock.ts";
import { Post, type Item as Mail, type Outside as Around } from "../post/index.ts";
import { Door } from "../setup/door.ts";
import { isNotedOut, pastedIn, type Pasted } from "../setup/notes.ts";
import { takeOut } from "../setup/out.ts";
import { together } from "../store/together.ts";
import { faultOf } from "./fault.ts";
import type { Cannot } from "./group.ts";
import { newlyBad } from "./notes.ts";
import type { Heard, Nodes, Others, Outside } from "./outside.ts";
import { runGroup, type Running, type Where } from "./run.ts";

/** This computer's two clocks don't go so far apart by themselves, in milliseconds. While it sleeps, one may stand still. */
const APART = 60_000;
/** A program that runs looks more often than that. So it didn't run: the computer slept, and its connections are dead. */
const ASLEEP = 10 * 60_000;
/**
 * So long a look waits for what the relays have kept, before it sees the chain. A relay that hasn't said a word after three
 * seconds isn't waited for, if another one has given all it has. Whoever is in the middle of it gets more time, but less
 * than the 30 seconds that the program has for all this.
 */
const PATIENCE = { silent: 3_000, slow: 20_000 };
/** So often it's seen whether that's done. */
const OFTEN = 50;
/** Nobody waits for a relay that's like this. */
const OUT: ReadonlySet<string> = new Set(["unreachable", "refuses", "wants-login"]);

/** Only for tests, which have relays and a time of their own. */
export type Own = Partial<Pick<Around, "dial" | "clock" | "random">>;

/** Whose items are taken: of the keys that count all, and of those that were taken out what still counts. */
interface Who {
  readonly keys: ReadonlySet<string>;
  readonly removed: ReadonlyMap<string, ReadonlySet<string>>;
  readonly relays: readonly string[];
}

/** Before the group's first item is here, there's only the line that was pasted: it names the relays, and who made it. */
function whoIn(items: Iterable<Item | Newer>, group: string, pasted: Pasted | null): Who {
  const about = [...items].filter(({ type }) => type === "group" || type === "joined" || type === "removed");
  const known = membersOf(about, group);
  if (known === null) return { keys: new Set(pasted === null ? [] : [pasted.creator]), removed: new Map(), relays: pasted?.relays ?? [] };
  const removed = new Map(known.removed.map((key) => [key, new Set<string>()]));
  for (const item of known.items) {
    if (item.type === "removed") for (const id of item.content.items) removed.get(item.content.key)?.add(id);
  }
  return { keys: new Set([known.creator, ...known.members.flatMap(({ keys }) => keys)]), removed, relays: known.group.relays };
}

/** What the delivery has to know of an item, and its type. */
interface Letter extends Mail {
  readonly type?: string;
}

function letterOf(item: Item | Newer): Letter {
  const { id, key, time, type } = item;
  if (item.type === "request") return { id, key, time, type, names: item.content.earlier };
  if (item.type === "told") return { id, key, time, type, names: item.content.request === undefined ? [] : [item.content.request] };
  return item.type === "signature" || item.type === "refused" ? { id, key, time, type, names: [item.content.request] } : { id, key, time, type };
}

export interface Connected extends Running {
  /** None of the group's relays can be reached. */
  readonly isAlone: () => boolean;
}

/** Runs a group as `runGroup` does, takes its items to the others and theirs here, and opens its door. */
export async function runWithOthers(where: Where, outsideWith: (others: Others) => Outside, own: Own = {}): Promise<Connected | Cannot> {
  const { group } = where;
  const outside = outsideWith({ give: async (text) => give(text), ask: () => ask() });
  const { clocks } = outside;
  const { clock = CLOCK } = own;
  const pause = (milliseconds: number) => new Promise<void>((resolve) => void clock.after(milliseconds, resolve));
  const failed = (error: unknown): void => outside.log?.(`a fault in Ringi: ${faultOf(error)}`);

  /** The time in the world outside, in milliseconds, and what this computer's clocks said then. */
  let heard: { readonly time: number; readonly now: number; readonly passed: number } | undefined;
  /** The program asks for them every ten minutes, and whenever the clock has jumped. That's enough for this too. */
  const newestBlocks: Nodes["newestBlocks"] = async () => {
    const said = await outside.nodes.newestBlocks();
    const [now, times] = [clocks.now(), said.flatMap((each) => (each.ok ? [each.block.time] : []))];
    // One node can be far behind, or make a block up. With this computer's clock there are three, and the middle one counts.
    const time = times.length === 2 ? [...times, now].sort((a, b) => a - b)[1] : times[0];
    if (time !== undefined) heard = { time, now, passed: clocks.passed() };
    return said;
  };
  const time = (): number | undefined => {
    if (heard === undefined) return undefined;
    const passed = clocks.passed() - heard.passed;
    // The computer slept, or its clock was set. What time it is, a node has to say again.
    return Math.abs(clocks.now() - heard.now - passed) > APART ? undefined : (heard.time + passed) / 1000;
  };

  const started = await runGroup(where, { ...outside, nodes: { ...outside.nodes, newestBlocks } });
  if (started.outcome === "can't") return started;
  const running = started;
  const { items, store } = running;
  const me = publicKeyOf(store.key());
  const pasted = pastedIn(store.notes);

  let post: Post | undefined;
  let isOver = false;
  /** Worked out anew after every item that was written or has come. */
  let known: Who | undefined;
  const who = (): Who => (known ??= whoIn(items.values(), group, pasted));

  /** Many come at once, and each time the rules work everything out. */
  const takeIn = together(running.take);
  let taken: Promise<void> = Promise.resolve();
  /** What has come and couldn't be kept. The relays bring it once more. */
  const missed = new Set<string>();
  const add: Around["store"]["add"] = async (some) => {
    taken = Promise.all(some.map(({ text }) => takeIn(text))).then(() => {}, failed);
    await taken;
    for (const { id } of some) {
      if (items.has(id)) missed.delete(id);
      else missed.add(id);
    }
    return { outcome: some.every(({ id }) => items.has(id)) ? "saved" : "can't" };
  };

  /** What was written here, as long as the program doesn't know that all the others can have it. */
  const waiting = new Set<string>();
  function isOut(id: string): boolean {
    const others = [...who().keys].filter((key) => key !== me);
    const { sent, has } = post?.shown(id) ?? { sent: [], has: [] };
    return others.length > 0 && others.every((key) => sent.includes(key) || has.includes(key));
  }
  /** The program believes it once it gets it back. */
  const giveBack = together<void>(async () => {
    const out = [...waiting].filter(isOut);
    for (const id of out) waiting.delete(id);
    if (out.length > 0) await running.take(out.flatMap((id) => store.items.get(id) ?? []));
  });
  const changed = (): void => void giveBack().catch(failed);

  function give(text: string): void {
    const item = items.get(JSON.parse(text).id);
    if (item === undefined) return;
    known = undefined;
    waiting.add(item.id);
    post?.send(letterOf(item));
    // Whoever is out now is nobody's reader any more.
    if (item.type === "removed") void door.look();
    changed();
  }

  const door = new Door({
    group,
    secret: store.key,
    me,
    notes: store.notes,
    note: async (notes) => (await store.note(notes)).outcome === "saved",
    known: membersIn(items, group),
    letIn: async (seat, key, notes) => {
      const written = writeItem({ type: "joined", group, content: { seat, key } }, store.key(), clocks.now());
      return written.outcome === "written" && (await running.addAll([written], notes)).outcome === "kept";
    },
    takeOut: async (key) => (await takeOut(running, group, key, clocks.now())).outcome === "kept",
    text: (id) => store.items.get(id),
    tell: (key, text, sent) => post?.tell(key, text, sent) ?? (() => {}),
    sendAll: (key) => post?.sendAll(key),
    now: clocks.now,
    passed: clocks.passed,
    failed,
  });

  async function stop(): Promise<void> {
    const last = post;
    post = undefined;
    await last?.stop();
  }

  /** Whether all that the relays have kept has been read, or has had its time. */
  const isRead = (relays: Post["relays"], waited: number): boolean =>
    isOver ||
    waited >= PATIENCE.slow ||
    relays.every(
      ({ isRead, standing: { state } }) =>
        isRead || OUT.has(state) || (state === "starting" && waited >= PATIENCE.silent && relays.some((relay) => relay.isRead)),
    );

  /** Connects, and comes back once what the relays have kept is in the program. */
  async function startPost(): Promise<void> {
    await stop();
    // Without a time, nobody could note how far the relays have been read, and the next start would read it all again.
    if (time() === undefined) await Promise.race([newestBlocks(), pause(PATIENCE.silent)]);
    if (isOver) return;
    const fresh = new Post({
      ...own,
      secret: store.key(),
      group,
      relays: who().relays,
      store: { items: store.items, notes: store.notes, note: store.note, add },
      items: Array.from(items.values(), letterOf),
      isDamaged: newlyBad(store.damage, store.notes).includes("items"),
      read: (text) => {
        const read = readItem(text);
        return read.outcome === "refused" || read.item.group !== group ? { outcome: "refused" } : { item: letterOf(read.item) };
      },
      takes: ({ id, key, type }: Letter) => {
        const { keys, removed } = who();
        // Whoever has pasted a line takes the group only from the one who made it.
        if (id === group) return pasted === null || key === pasted.creator ? "yes" : "no";
        // Should the disk have lost that somebody is out, the note still knows it, and the door soon writes it again.
        if (keys.has(key)) return isNotedOut(store.notes, key) ? "later" : "yes";
        const counting = removed.get(key);
        if (counting === undefined) return "later";
        // Signatures prove themselves, so they count whoever they come from.
        return type === "signature" || counting.has(id) ? "yes" : "no";
      },
      itemsOfKey: LIMITS.itemsOfKey,
      keys: () => [...who().keys],
      time,
      date: () => clocks.now() / 1000,
      // Whoever waits for the group lacks it for sure.
      isOpen: () => door.isWaiting || running.pace() !== "seldom",
      arrived: () => {
        known = undefined;
        door.arrived();
      },
      changed,
      other: (text) => door.hears(text),
    });
    post = fresh;
    const since = clock.now();
    fresh.start();
    door.starts();
    while (!isRead(fresh.relays, clock.now() - since)) await pause(OFTEN);
  }

  /** Comes back once everything that has come is in the program. It may have let somebody in whose items were there already. */
  async function settled(): Promise<void> {
    let before: Promise<void>;
    do {
      before = taken;
      await before;
      await pause(OFTEN);
    } while (before !== taken);
  }

  /** Whether any relay is there, and whether one has given all it has and nothing can have been missed since. */
  function reach(): "nobody" | "somebody" | "all" {
    const relays = post?.relays ?? [];
    if (relays.some((relay) => relay.isRead)) return "all";
    return relays.every(({ standing }) => standing.state === "unreachable") ? "nobody" : "somebody";
  }
  /** When this was last asked, by both clocks, and what was reached then. */
  let last = { now: clocks.now(), passed: clocks.passed() };
  let reached: ReturnType<typeof reach> = "somebody";
  let connected = startPost().catch(failed);
  /**
   * The delivery brings everything by itself. Here a look only waits for it, before it sees the chain: a payment that has
   * landed, and of which nothing is known here, looks as if somebody had made it by hand.
   */
  async function ask(): Promise<Heard | null> {
    const at = { now: clocks.now(), passed: clocks.passed() };
    const gone = Math.max(at.passed - last.passed, Math.abs(at.now - last.now));
    last = at;
    // The computer slept, or it had no network. By themselves relays are tried again, and read again, only after minutes.
    if (gone > ASLEEP || (reached !== "somebody" && reach() !== "all")) connected = connected.then(startPost).catch(failed);
    await connected;
    await settled();
    await door.look();
    reached = reach();
    const relays = post?.relays ?? [];
    if (reached !== "all" || !relays.some(({ standing }) => standing.state === "fine")) return null;
    return { texts: [], isAll: missed.size === 0 && relays.filter(({ isRead }) => isRead).length > relays.length / 2 };
  }

  return Object.freeze({
    ...running,
    isAlone: () => (post?.relays.length ?? 0) > 0 && post!.relays.every(({ standing }) => OUT.has(standing.state)),
    close: async () => {
      isOver = true;
      await stop();
      await connected;
      await running.close();
    },
  });
}
