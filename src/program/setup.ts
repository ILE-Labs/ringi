// Answers what the pages ask about the groups on this computer (`setup-calls.ts`). Every sentence comes from
// `src/words/setup`, everything that's kept goes through `src/setup`, and nothing is called done before it's on the disk.

import { createHash, randomBytes } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import { isSameScript } from "../engine/request.ts";
import { writeItem, type Contents } from "../group/index.ts";
import type { Membership } from "../group/members.ts";
import { settingsForNeuron } from "../neuron/index.ts";
import { USUAL_RELAYS } from "../post/limits.ts";
import { typedCode } from "../setup/code.ts";
import { keepLine, makeGroup } from "../setup/folder.ts";
import { keyOf, lockIn } from "../setup/keys.ts";
import { readLine, writeLine } from "../setup/line.ts";
import { LINE_WORKS, allMade, endLines, madeNote, nameOf, pastedIn, whyNot } from "../setup/notes.ts";
import { takeOut } from "../setup/out.ts";
import { readSettings } from "../setup/settings.ts";
import type { Note } from "../store/index.ts";
import { addressIn, asWritten } from "../words/group/asking.ts";
import { no, noAnswer } from "../words/group/noes.ts";
import { peopleOf } from "../words/group/people.ts";
import { whenOf } from "../words/group/when.ts";
import * as words from "../words/setup/index.ts";
import type { Done, No, Say, Words } from "./calls.ts";
import { comparedIn, comparedNote, toCompare, type Its } from "./compared.ts";
import type { Groups, Here as Open } from "./groups.ts";
import type { GroupForm, Here, SetupCalls } from "./setup-calls.ts";

export interface SetupOptions {
  /** For tests: this computer's date, in milliseconds, and its time zone. */
  readonly now?: () => number;
  readonly zone?: string;
}

/** What a page has looked at before it's set up. */
interface Draft {
  readonly content: Contents["group"];
  readonly me: number;
  /** What the press came to. Null before it, and after one that came to nothing. */
  made: Here | null;
}
/** So many of them are kept, the newest. */
const DRAFTS = 20;

/** Before anybody has typed. */
const EMPTY: GroupForm = {
  name: "",
  people: [{ name: "", address: "", chat: "" }],
  threshold: "",
  first: 0,
  lock: "multisig-v2",
  me: null,
  chat: "",
  relays: USUAL_RELAYS.map(asWritten).join("\n"),
};

/** A group that this Ringi is in, or was. */
type In = Open & { readonly known: Membership; readonly seat: number };

const DONE: Done = Object.freeze({ outcome: "done" });

/** What this member can compare in this group. */
const itsOf = (id: string, { known: { group, members }, seat }: In): Its => ({ id, lock: group.lock, signer: members[seat]?.signer ?? null });

export function setupOf(groups: Groups, { now = Date.now, zone }: SetupOptions = {}): SetupCalls {
  const when = (at: number) => whenOf(at, zone);
  const drafts = new Map<string, Draft>();

  let last: Promise<unknown> = Promise.resolve();
  /** One press after another: a second one finds what the first has done. */
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const done = last.then(work);
    last = done.catch(() => {});
    return done;
  };

  const isIn = (here: Open): here is In => here.known !== null && here.seat !== null;
  const isOut = ({ known, me }: Open): boolean => known?.removed.includes(me) ?? false;
  /** A group for whatever only its members can ask. */
  function inside(group: string): In | No {
    const here = groups.here(group);
    if (here === null) return words.NOT_HERE;
    if ("outcome" in here || isIn(here)) return here;
    return noAnswer({ reason: "group.absent", sentence: "" });
  }
  /** The same for whatever only the Ringi can do that has set the group up. */
  function atCreator(group: string): In | No {
    const here = inside(group);
    return "outcome" in here || here.known.creator === here.me ? here : words.NOT_YOURS;
  }
  const nameIn = ({ known: { members } }: In, seat: number): Words => peopleOf({ group: { members }, me: { seat: null } }).name(seat);

  /** The names of the other groups here that have the same address. */
  function twinsOf(group: string): string[] {
    const own = groups.here(group);
    if (own === null || "outcome" in own || own.known === null) return [];
    const { lock } = own.known.group;
    return groups.all().flatMap(({ running, known }) => (running !== own.running && known !== null && isSameScript(known.group.lock, lock) ? [known.group.name] : []));
  }
  const saysOfTwins = (group: string): Say[] => {
    const twins = twinsOf(group);
    return twins.length === 0 ? [] : [words.twinWords(twins)];
  };

  function linesOf({ running }: Open): { readonly seat: number; readonly until: number }[] {
    const all = allMade(running.store.notes);
    return [...all.values()].flatMap((made) => (whyNot(made, all, now()) === null ? [{ seat: made.seat, until: made.at + LINE_WORKS }] : []));
  }

  /** Keeps notes about a group that's open. Null, or why that can't be done. */
  async function note({ running }: Open, notes: readonly Note[]): Promise<No | null> {
    const kept = await running.store.note(notes);
    return kept.outcome === "can't" ? words.notChanged(kept) : null;
  }

  return {
    groups: async () => {
      const cards = groups.cards();
      if ("outcome" in cards) return cards;
      return { outcome: "groups", groups: cards.map((card) => ({ ...card, says: [...card.says, ...saysOfTwins(card.group)] })), form: EMPTY };
    },

    settings: async (_, file) => {
      const found = readSettings(file, EMPTY.relays);
      return typeof found === "string" ? words.badSettings(found) : { outcome: "settings", groups: found };
    },

    plan: async (form) => {
      const read = words.readGroupForm(form);
      if ("outcome" in read) return read;
      const { content, me } = read;
      // The same group once more has the same draft. So whoever goes back and presses again doesn't get two of them.
      const id = createHash("sha256").update(JSON.stringify([content, me])).digest("hex");
      const draft = drafts.get(id) ?? { content, me, made: null };
      drafts.delete(id);
      drafts.set(id, draft);
      const [oldest] = drafts.keys();
      if (drafts.size > DRAFTS) drafts.delete(oldest!);
      const others = groups.all().flatMap(({ known }) => (known !== null && isSameScript(known.group.lock, content.lock) ? [known.group.name] : []));
      return words.planWords(content, me, id, others);
    },

    setUp: ({ draft: id }) =>
      inTurn(async () => {
        const draft = drafts.get(id);
        if (draft === undefined) return words.PLAN_GONE;
        if (draft.made !== null) return draft.made;
        const made = await makeGroup(groups.place, draft.content, draft.me, now());
        if (made.outcome === "can't") return words.notSetUp(made);
        draft.made = { outcome: "here", group: made.group };
        await groups.reopen(made.group, async () => null);
        return draft.made;
      }),

    forNeuron: async ({ group }) => {
      const here = inside(group);
      if ("outcome" in here) return here;
      const { name, lock, config } = here.known.group;
      const written = settingsForNeuron([{ group: { lock, config }, name }]);
      if (written.outcome === "can't") return no([written.sentence]);
      return { outcome: "file", name: `multisig-config_${lock.args.slice(2, 6)}.json`, text: new TextDecoder().decode(written.file), steps: words.IMPORT };
    },

    people: async ({ group }) => {
      const here = groups.here(group);
      if (here !== null && !("outcome" in here) && here.joining !== null) return words.waitingWords(here.joining);
      const it = inside(group);
      if ("outcome" in it) return it;
      const people = words.peopleWords({ ...it, id: group, lines: linesOf(it), compared: comparedIn(it.running.store.notes, itsOf(group, it)) }, when, now());
      return { ...people, says: [...saysOfTwins(group), ...people.says] };
    },

    compare: async ({ group, what, address }) => {
      const here = inside(group);
      if ("outcome" in here) return here;
      const wanted = toCompare(what, itsOf(group, here));
      if (wanted === null) return words.NO_PLACE;
      let isSame: boolean;
      if (what === "code") {
        const typed = typedCode(address);
        if (typed === null) return words.BAD_CODE;
        isSame = typed === wanted;
      } else {
        const found = lockIn(addressIn(address));
        if (found === null || found.network === "mainnet") return words.badAddress(found !== null);
        isSame = what === "group" ? isSameScript(found.script, here.known.group.lock) : keyOf(found.script) === wanted;
      }
      const failed = isSame ? await note(here, [comparedNote(what, wanted)]) : null;
      const isOwn = here.known.seats.get(here.known.creator) === here.seat;
      return failed ?? words.comparedWords(what, isSame, isOwn ? null : words.creatorIn(here.known, { name: (seat) => nameIn(here, seat) }));
    },

    invite: ({ group, seat }) =>
      inTurn(async () => {
        const here = atCreator(group);
        if ("outcome" in here) return here;
        const { known, me: creator, running } = here;
        const member = known.members[seat];
        const me = known.members[here.seat];
        if (member === undefined || me === undefined) return words.NO_PLACE;
        const secret = randomBytes(16).toString("hex");
        const isAnother = linesOf(here).some((line) => line.seat === seat);
        // The day begins now. A note holds whole numbers.
        const at = Math.floor(now());
        const before = [...allMade(running.store.notes).values()].filter((made) => made.seat === seat).map(({ nth }) => nth);
        const failed = await note(here, [madeNote(nameOf(secret), { seat, nth: Math.max(0, ...before) + 1, at, by: null })]);
        if (failed !== null) return failed;
        const line = writeLine({ group, creator, secret, seat, relays: known.group.relays, from: me.name });
        return words.invitationWords(line, nameIn(here, seat), { signs: member.signer !== null, isAnother }, at + LINE_WORKS, when);
      }),

    takeOut: ({ group, key }) =>
      inTurn(async () => {
        const here = atCreator(group);
        if ("outcome" in here) return here;
        const { known, me, running } = here;
        if (known.removed.includes(key)) return DONE;
        const seat = known.seats.get(key);
        if (seat === undefined || key === me) return words.NO_PLACE;
        const kept = await takeOut(running, group, key, now(), endLines(running.store.notes, seat));
        return kept.outcome === "can't" ? words.notChanged(kept) : DONE;
      }),

    change: ({ group, form }) =>
      inTurn(async () => {
        const here = atCreator(group);
        if ("outcome" in here) return here;
        const { known, running } = here;
        const read = words.readChangeForm(form, known.group);
        if ("outcome" in read) return read;
        const { content } = read;
        if (isDeepStrictEqual({ ...content, version: 0 }, { ...known.group, version: 0 })) return DONE;
        const written = writeItem({ type: "group", group, content }, running.store.key(), now());
        if (written.outcome === "refused") return no([written.sentence]);
        const kept = await running.addAll([written], []);
        return kept.outcome === "can't" ? words.notChanged(kept) : DONE;
      }),

    join: ({ line: typed }) =>
      inTurn(async () => {
        const line = readLine(typed);
        if (typeof line === "string") return words.badLine(line);
        const { group } = line;
        const here = groups.here(group);
        if (here !== null && !("outcome" in here)) {
          if (here.me === line.creator) return words.OWN_LINE;
          if (isIn(here) && !isOut(here)) return here.seat === line.seat ? { outcome: "here", group } : words.otherSeat(nameIn(here, here.seat));
          // Pressed twice: it's knocking with this one already.
          if (here.joining?.turned === null && pastedIn(here.running.store.notes)?.ticket?.secret === line.secret) return { outcome: "here", group };
        }
        const wasOut = here !== null && !("outcome" in here) && isOut(here);
        const cannot = await groups.reopen(group, () => keepLine(groups.place, line, wasOut));
        return cannot === null ? { outcome: "here", group } : words.notJoined(cannot);
      }),
  };
}
