// Runs one group on this computer: looks at the chain and asks the other members' programs, hands both to the group's
// rules, and does what they say, and nothing else. Whatever is said or done here is on the disk first.
//
// This is the one place where the parts meet: the store, the chain, the rules, Neuron and the others. Nothing in here
// decides whose turn it is, what may be signed, or what became of a payment.

import { join } from "node:path";
import { setImmediate as nextTurn, setTimeout as sleep } from "node:timers/promises";

import type { Both, History } from "../chain/index.ts";
import { DEPTH } from "../engine/rules.ts";
import { readItem, writeItem } from "../group/index.ts";
import type { Answer, Draft, Item, Missing, Newer, NoAnswer, NodeSays, Written } from "../group/index.ts";
import { publicKeyOf } from "../nostr/event.ts";
import { openStore, type Damage, type Note, type Store } from "../store/index.ts";
import { ClockCheck } from "./clock.ts";
import { faultOf } from "./fault.ts";
import type { Cannot, Facts, GroupProgram, Kept, Trouble } from "./group.ts";
import { stillKnown } from "./known.ts";
import type { Pace } from "./loop.ts";
import { Memory } from "./memory.ts";
import { comparedIn } from "./compared.ts";
import { backNote, byHandNote, damageNote, missingNote, newlyBad, readNotes } from "./notes.ts";
import type { Heard, Outside } from "./outside.ts";
import { PaymentFiles } from "./payments.ts";
import { Sending } from "./sending.ts";
import { Signing } from "./signing.ts";

/** Milliseconds of work without a pause, while many items are read. */
const SLICE = 25;
/** So often the rules may ask for more transactions within one look. */
const ROUNDS = 6;
/** For so many milliseconds after something was written or has come in, more is likely to follow. */
const FRESH = 5 * 60_000;
/** So long the others have to answer. Then the chain is looked at all the same. */
const PATIENCE = 30_000;
const KEPT: Kept = Object.freeze({ outcome: "kept" });

const FAILED: Trouble = Object.freeze({
  about: "nodes",
  reason: "look.failed",
  sentence: "Something went wrong while Ringi looked. It tries again.",
});
/** The balance is what both list. With a node that starts anew and has nothing yet, the page says "In the wallet: 0 CKB". */
const BEHIND: Trouble = Object.freeze({
  about: "nodes",
  reason: "nodes.behind",
  sentence:
    "One of the two public nodes doesn't know the newest blocks yet. Until it has caught up, the wallet can seem to hold less than it does, and what has landed can look as if it hadn't.",
});

/** What a person has to know of files that weren't in order at the start. */
const DAMAGED: Readonly<Record<Damage["file"], Trouble>> = {
  items: {
    about: "files",
    reason: "files.items",
    sentence: "Some of what Ringi keeps on this computer was damaged. It gets it back from the others' Ringis, as soon as they're open.",
  },
  notes: {
    about: "files",
    reason: "files.notes",
    sentence: "Some of Ringi's own notes on this computer were damaged. If it asks about a payment that you've explained before, explain it once more.",
  },
};

export interface Running {
  readonly outcome: "running";
  /** What the page's desk gets. */
  readonly program: GroupProgram;
  /** What `program.facts` gives, for whoever isn't a page: no person has been told of anything in it. */
  readonly facts: () => Facts;
  /**
   * Looks at the chain, asks the others, and does what's to be done now. One at a time: a second call waits for the
   * first. It never throws: what nobody has thought of is told as a trouble, and the next look tries again.
   */
  readonly look: () => Promise<void>;
  /** How soon the next look should come. */
  readonly pace: () => Pace;
  /** `program.add` for several items, with notes that belong to them: those go to the disk first, and all of it in one go. */
  readonly addAll: (all: readonly Written[], notes: readonly Note[]) => Promise<Kept | Cannot>;
  /** Items that come from the others at any moment. It comes back when `facts` counts them in. */
  readonly take: (texts: readonly string[]) => Promise<void>;
  /** All items on this computer's disk, for the others. */
  readonly texts: () => string[];
  /** The same as they were read, by their ids. */
  readonly items: ReadonlyMap<string, Item | Newer>;
  /** The group's folder, for whoever brings the items to the others: the message key, and room for notes. Items only come in by `take`. */
  readonly store: Pick<Store, "items" | "notes" | "note" | "key" | "damage">;
  /** Ends it, once everything that has begun is on the disk. */
  readonly close: () => Promise<void>;
}

export interface Where {
  /** The folder with all groups. */
  readonly data: string;
  /** The group's id. */
  readonly group: string;
  /** Makes the group's folder if there's none: for whoever has just joined. */
  readonly create?: boolean;
}

export async function runGroup({ data, group, create = false }: Where, outside: Outside): Promise<Running | Cannot> {
  const { nodes, others, clocks, disk, engine } = outside;
  const read: (Item | Newer)[] = [];
  const idOf = (text: string): string | null => {
    const answer = readItem(text);
    if (answer.outcome === "refused") return null;
    read.push(answer.item);
    return answer.item.id;
  };
  const opened = await openStore(data, group, idOf, { create, ...(disk === undefined ? {} : { disk }) });
  if (opened.outcome === "can't") return opened;
  const store: Store = opened;
  const memory = new Memory(group, publicKeyOf(store.key()), engine);
  for (const item of read) memory.items.set(item.id, item);
  const notes = readNotes(store.notes);
  for (const payment of notes.byHand) memory.byHand.add(payment);
  memory.missing = notes.missing;
  /** This program's own items that somebody else has shown to have. */
  const back = new Set(notes.back);
  /** Items on the disk whose signatures are being checked right now. Then they count. */
  const counting = new Set<string>();

  const damaged = newlyBad(store.damage, store.notes);
  let isTold = damaged.length === 0;

  let said: Both<History> | undefined;
  let hasLooked = false;
  /** When both nodes and the others last answered. */
  let looked: number | null = null;
  let heard: number | null = null;
  let isAllHere = false;
  /** The same for what was last handed out: a new time never stands with an old answer. */
  let times: Pick<Facts, "looked" | "heard" | "isAllHere"> = { looked, heard, isAllHere };
  let isDeaf = false;
  let notSaved: Cannot | null = null;
  let isClosed = false;
  let hasFailed = false;
  /** When something was last written here or came in, by the clock that never jumps. */
  let news = clocks.passed();
  /** What was last handed out. What had landed stays there while a node is silent. */
  let shown: Answer | NoAnswer | null = null;
  let own: ReadonlySet<string> = new Set();
  let onlyHere: ReadonlySet<string> = new Set();

  /** For what nobody waits for: a fault in it mustn't end the program. */
  const aside = (work: Promise<unknown>): void => void work.catch((error: unknown) => failed(error));
  const failed = (error: unknown): void => outside.log?.(`a fault in Ringi: ${faultOf(error)}`);

  const note: Store["note"] = async (all: readonly Note[]) => {
    const answer = await store.note(all);
    notSaved = answer.outcome === "can't" ? answer : null;
    return answer;
  };

  /** Everything from here to the next `await` is one step, so `facts` never sees a half of it. */
  function workOut(): Answer | null {
    const answer = memory.workOut();
    own = memory.own();
    const unheard = [...memory.items.values()].filter((item) => memory.isOwn(item) && !back.has(item.id));
    onlyHere = new Set(unheard.flatMap(requestsOf));
    const before = shown?.outcome === "worked out" ? shown : null;
    shown = answer.outcome === "worked out" ? stillKnown(before, answer, [...memory.byHand]) : answer;
    times = { looked, heard, isAllHere };
    return answer.outcome === "worked out" ? answer : null;
  }

  const isSame = (a: readonly Missing[], b: readonly Missing[]): boolean =>
    JSON.stringify(missingNote(a).value) === JSON.stringify(missingNote(b).value);

  /** Works it out, and fetches the transactions that the rules want for it, until they want no more. */
  async function settle(): Promise<Answer | null> {
    let answer = workOut();
    for (let round = 0; answer !== null && round < ROUNDS; round += 1) {
      if (!isSame(answer.remember, memory.missing)) {
        memory.missing = answer.remember;
        await note([missingNote(answer.remember)]);
      }
      const wanted = answer.wanted.filter((hash) => !memory.transactions.has(hash));
      if (wanted.length === 0) break;
      const { transactions } = await nodes.transactionsOf(wanted);
      if (transactions.size === 0) break;
      for (const [hash, transaction] of transactions) memory.transactions.set(hash, transaction);
      answer = workOut();
    }
    return answer;
  }

  /** Items that came from the others: on the disk first, and then they count. */
  async function take(texts: readonly string[]): Promise<void> {
    const fresh = new Map<string, { readonly text: string; readonly item: Item | Newer }>();
    const theirs: string[] = [];
    let since = performance.now();
    for (const text of texts) {
      // Each one's signature is checked, and thousands can come at once. The page has to stay quick meanwhile.
      if (performance.now() - since > SLICE) {
        await nextTurn();
        since = performance.now();
      }
      const id = /"id":"([0-9a-f]{64})"/.exec(text)?.[1];
      if (id !== undefined && store.items.get(id) === text) {
        const held = memory.items.get(id);
        if (held !== undefined && memory.isOwn(held) && !back.has(id)) theirs.push(id);
        // It may have come a moment ago, and is being counted in. If that failed, it's on the disk only: once more.
        if (held !== undefined || counting.has(id)) continue;
      }
      const answer = readItem(text);
      if (answer.outcome === "refused") continue;
      const { item } = answer;
      if (item.group !== group && item.id !== group) continue;
      if (memory.isOwn(item) && !back.has(item.id)) theirs.push(item.id);
      if (!memory.items.has(item.id)) fresh.set(item.id, { text, item });
    }
    const more = memory.room([...fresh.values()]);
    if (more.length === 0 && theirs.length === 0) return;
    const kept = await store.add(more.map(({ text, item }) => ({ id: item.id, text })), theirs.map(backNote));
    notSaved = kept.outcome === "can't" ? kept : null;
    if (kept.outcome === "can't") return;
    for (const { item } of more) counting.add(item.id);
    try {
      await memory.prepare(more.map(({ item }) => item), nextTurn);
      for (const { item } of more) memory.items.set(item.id, item);
    } finally {
      for (const { item } of more) counting.delete(item.id);
    }
    if (more.length > 0) news = clocks.passed();
    for (const id of theirs) back.add(id);
  }

  /** Keeps items of this program's own, counts them in, and only then gives them to the others. */
  async function addAll(all: readonly Written[], some: readonly Note[]): Promise<Kept | Cannot> {
    const kept = await store.add(all.map(({ item, text }) => ({ id: item.id, text })), some);
    if (kept.outcome === "can't") return kept;
    for (const { item } of all) memory.items.set(item.id, item);
    workOut();
    news = clocks.passed();
    for (const { text } of all) aside(others.give(text));
    soon();
    return KEPT;
  }
  const add = (written: Written): Promise<Kept | Cannot> => addAll([written], []);

  const write = (draft: Draft) => writeItem(draft, store.key(), clocks.now());

  const files = new PaymentFiles(join(data, group), disk);
  const sending = new Sending(memory, outside, files);
  const clock = new ClockCheck(outside);
  const signing = new Signing(memory, outside, {
    note,
    sign: async (content) => {
      const written = write({ type: "signature", group, content });
      if (written.outcome === "refused") return { outcome: "can't", reason: written.reason, sentence: written.sentence };
      const kept = await add(written);
      return kept.outcome === "can't" ? kept : null;
    },
  }, notes.given);

  /** What the others have. Null if they can't be reached, if they take too long, or if asking them fails. */
  async function heardFromOthers(): Promise<Heard | null> {
    const over = new AbortController();
    const asked = others.ask().catch((error: unknown) => {
      failed(error);
      return null;
    });
    const tooLate = sleep(outside.patience ?? PATIENCE, null, { signal: over.signal }).catch(() => null);
    const answer = await Promise.race([asked, tooLate]);
    over.abort();
    return answer;
  }

  async function askOthers(): Promise<void> {
    const answer = await heardFromOthers();
    isDeaf = answer === null;
    isAllHere = answer?.isAll ?? false;
    if (answer === null) return;
    await take(answer.texts);
    heard = clocks.now();
    // What nobody has shown to have may have got lost on its way.
    for (const [id, text] of store.items) {
      const item = memory.items.get(id);
      if (item !== undefined && memory.isOwn(item) && !back.has(id)) aside(others.give(text));
    }
  }

  async function askChain(): Promise<void> {
    // Whoever has just joined may not have it yet. No later version of the group can change its lock. So this doesn't
    // depend on the rules' last answer: if they fail once, the chain is asked all the same, and they get another try.
    const first = memory.items.get(group);
    if (first?.type !== "group") return;
    said = await nodes.historyAt(first.content.lock, said);
    const [one, two] = said.map((each): NodeSays | null => (each.ok ? each : null));
    memory.nodes = [one ?? null, two ?? null];
    if (one !== null && two !== null) looked = clocks.now();
  }

  async function lookOnce(): Promise<void> {
    await askOthers();
    await askChain();
    await memory.prepare([], nextTurn);
    await clock.check();
    await settle();
    hasLooked = true;
    await signing.resume();
    await signing.askNodes();
    if (memory.nodes.every((node) => node !== null)) await signing.tend();
    await sending.all();
  }

  let looking: Promise<void> | null = null;
  const look = (): Promise<void> =>
    (looking ??= isClosed
      ? Promise.resolve()
      : lookOnce()
          .then(
            () => (hasFailed = false),
            (error: unknown) => {
              hasFailed = true;
              failed(error);
            },
          )
          .then(() => void (looking = null)));
  /** Something was written here, and it may be what a payment was waiting for. */
  const soon = (): void => {
    const { answer } = memory;
    if (hasLooked && answer?.outcome === "worked out" && answer.send.length > 0) aside(sending.all());
  };

  /** Only an open page asks for the facts. So once they were asked for, somebody has been told, and the next start is silent. */
  const tellDamage = (): void => {
    if (isTold || !hasLooked) return;
    isTold = true;
    aside(note([damageNote(store.damage)]));
  };

  const comparedHere = (): Facts["compared"] => {
    if (shown?.outcome !== "worked out") return new Set();
    const { group: { id, lock, members }, me } = shown;
    return comparedIn(store.notes, { id, lock, signer: members[me.seat ?? -1]?.signer ?? null });
  };

  const facts = (): Facts => ({
    answer: shown,
    ...times,
    sent: new Map(sending.waiting),
    own,
    onlyHere,
    atNeuron: signing.atNeuron(),
    compared: comparedHere(),
    troubles: [
      ...(hasFailed ? [FAILED] : []),
      ...troublesOf(memory.nodes, hasLooked, isDeaf, clock.trouble, notSaved ?? sending.trouble),
      ...damaged.map((file) => DAMAGED[file]),
    ],
  });

  const program: GroupProgram = {
    facts: () => {
      tellDamage();
      return facts();
    },
    before: (wish) => memory.before(wish),
    paidBefore: (address) => memory.paidBefore(address),
    tryOut: (item) => memory.tryOut(item),
    write: (type, content) => write({ type, group, content } as Draft) as ReturnType<GroupProgram["write"]>,
    add,
    byHand: async (payment) => {
      const kept = await note([byHandNote(payment)]);
      if (kept.outcome === "can't") return kept;
      memory.byHand.add(payment);
      news = clocks.passed();
      workOut();
      return KEPT;
    },
    make: (offer) => signing.make(offer),
    place: (request, made) => signing.place(request, made),
    load: (request, file) => signing.load(request, file),
  };

  // Nobody has to wait for a node or a relay to see what's on this computer's disk.
  workOut();
  return Object.freeze({
    outcome: "running",
    program,
    facts,
    addAll,
    look,
    take: async (texts: readonly string[]) => {
      await take(texts);
      await settle();
      soon();
    },
    pace: (): Pace => {
      const { answer } = memory;
      const { requests, send } = answer?.outcome === "worked out" ? answer : { requests: [], send: [] };
      const isOnItsWay = send.length > 0 || sending.waiting.size > 0;
      // While one node is silent or far behind, nothing counts as settled, whatever has landed long ago. That can take
      // days. So the blocks are counted by the other one, with time enough for a node that's a little behind.
      const newest = memory.nodes.reduce((tip, node) => (node !== null && node.tip > tip ? node.tip : tip), 0n);
      const isSettling = requests.some(({ paid }) => paid !== null && !paid.isSettled && newest - paid.block.number < 2n * DEPTH);
      if (isOnItsWay || isSettling || signing.isWaiting || clocks.passed() - news < FRESH) return "soon";
      return requests.some(({ state }) => state === "open" || state === "refused") ? "later" : "seldom";
    },
    texts: () => Array.from(store.items, ([, text]) => text),
    items: memory.items,
    store,
    close: async () => {
      isClosed = true;
      signing.close();
      await looking;
      await store.close();
    },
  });
}

/** The requests that an item says something about. */
function requestsOf(item: Item | Newer): string[] {
  if (item.type === "request") return [item.id];
  return item.type === "signature" || item.type === "refused" ? [item.content.request] : [];
}

/** Whether one of them lacks the other's last 24 blocks or more, which take about four minutes. A few are nothing unusual. */
const isFarBehind = ([one, two]: Memory["nodes"]): boolean =>
  one !== null && two !== null && (one.tip > two.tip ? one.tip - two.tip : two.tip - one.tip) >= DEPTH;

function troublesOf(nodes: Memory["nodes"], hasLooked: boolean, isDeaf: boolean, clock: Trouble | null, notSaved: Cannot | null): Trouble[] {
  const silent = nodes.filter((node) => node === null).length;
  return [
    ...(notSaved === null ? [] : [{ about: "files", reason: notSaved.reason, sentence: notSaved.sentence } as const]),
    ...(!hasLooked || silent === 0
      ? []
      : [
          silent === 2
            ? ({ about: "nodes", reason: "nodes.silent", sentence: "Neither of the two public nodes answers, so Ringi can't see the group's money. It keeps asking." } as const)
            : ({ about: "nodes", reason: "nodes.one", sentence: "One of the two public nodes doesn't answer. Until it does, nothing counts as landed." } as const),
        ]),
    ...(isFarBehind(nodes) ? [BEHIND] : []),
    ...(isDeaf ? [{ about: "relays", reason: "relays.silent", sentence: "The others can't be reached right now, so nothing from here gets to them. Ringi keeps trying." } as const] : []),
    ...(clock === null ? [] : [clock]),
  ];
}

