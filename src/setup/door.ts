// The door of a group. The Ringi that has set the group up lets in whoever brings a line that it has made: each line lets in
// one message key, at one place. A Ringi into which somebody has pasted a line knocks there at every start, and once an hour,
// until it's in.
//
// Anybody who knows a message key can write to it. So what doesn't name the secret of a line costs next to nothing here: its
// signature isn't checked, and nothing of it is kept or answered.

import type { Membership } from "../group/members.ts";
import type { Json, Note } from "../store/index.ts";
import { together } from "../store/together.ts";
import type { Turned } from "../words/setup/joining.ts";
import { readLetter, writeAnswer, writeKnock, type Answer, type Knock } from "./letters.ts";
import { allMade, allOut, madeIn, madeNote, nameOf, outNote, pastedIn, pastedNote, placeIn, whyNot } from "./notes.ts";

export interface Around {
  readonly group: string;
  /** This computer's message key for the group, and the half of it that the others know. */
  readonly secret: () => Uint8Array;
  readonly me: string;
  readonly notes: ReadonlyMap<string, Json>;
  /** Says whether they're on the disk. */
  readonly note: (notes: readonly Note[]) => Promise<boolean>;
  /** Who's in the group, as far as this computer knows now. */
  readonly known: () => Membership | null;
  /** Writes that this key has this place, and the notes with it, in one go. Says whether that's on the disk. */
  readonly letIn: (seat: number, key: string, notes: readonly Note[]) => Promise<boolean>;
  /** Writes that this key is out, with all of its items that are here. Says whether that's on the disk. */
  readonly takeOut: (key: string) => Promise<boolean>;
  /** The text of an item that's on the disk. */
  readonly text: (id: string) => string | undefined;
  /** Brings a text to one key, whether it's in the group or not. `sent`: a relay has it. What this gives back ends it. */
  readonly tell: (key: string, text: string, sent?: () => void) => () => void;
  /** Everything that the group has, for a key that was let in. */
  readonly sendAll: (key: string) => void;
  /** This computer's date, in milliseconds. */
  readonly now: () => number;
  /** Milliseconds since some moment, by a clock that never jumps. */
  readonly passed: () => number;
  /** Hears of a fault that nobody has thought of. */
  readonly failed: (error: unknown) => void;
}

/** So many who have knocked wait here at most, until the disk has taken what's written about them. */
const WAITING = 100;
/** So many keys hear why a line doesn't work. Whoever reads one can bring it with any number of keys, and each answer costs. */
const ANSWERS = 10;
/** After so long the same message goes out once more: the relays may have lost it, and nobody would ever know. */
const KNOCK_AGAIN = 60 * 60_000;

export class Door {
  readonly #around: Around;
  readonly #waiting = new Map<string, Knock>();
  /** For each line, the keys that were told why it doesn't work. */
  readonly #told = new Map<string, Set<string>>();
  /** The keys that are being told that they're out. */
  readonly #telling = new Set<string>();
  /** The message that asks to be let in, and since when it's on its way. */
  #knocking: { readonly stop: () => void; readonly since: number } | null = null;

  constructor(around: Around) {
    this.#around = around;
  }

  /** The delivery begins, or begins anew. What was on its way before is lost, and the relays give again what they've kept. */
  starts(): void {
    this.#told.clear();
    this.#telling.clear();
    this.arrived();
    this.#knock();
    void this.look();
    for (const { by } of allMade(this.#around.notes).values()) if (by !== null) this.#around.sendAll(by);
  }

  /** Something has come in. */
  arrived(): void {
    const { me, notes, note, known } = this.#around;
    const pasted = pastedIn(notes);
    if (pasted === null || pasted.ticket === null || !known()?.seats.has(me)) return;
    this.#endKnock();
    void note([pastedNote({ ...pasted, ticket: null, turned: null })]);
  }

  /** A text that isn't an item, from anybody. Says whether it was of use. */
  hears(text: string): boolean {
    const letter = readLetter(text);
    if (letter?.group !== this.#around.group) return false;
    return letter.what === "knock" ? this.#hearsKnock(letter) : this.#hearsAnswer(letter);
  }

  /**
   * Answers everybody who has knocked, one after another: two can bring the same line in the same second. What the disk
   * hasn't taken stays for the next time.
   */
  look(): Promise<void> {
    if (this.#knocking !== null && this.#around.passed() - this.#knocking.since >= KNOCK_AGAIN) this.#knock();
    return this.#answerAll().catch(this.#around.failed);
  }

  readonly #answerAll = together<void>(async () => {
    await this.#mend();
    this.#tellOut();
    for (const [name, knock] of this.#waiting) if (await this.#answer(knock)) this.#waiting.delete(name);
  });

  // Whoever has made lines

  /**
   * First a note goes to the disk, and then its item. If everything has ended in between, or if the disk has lost the item
   * since, it's written again. Whoever is out comes first: nobody gets back in here because a line of the disk is gone.
   */
  async #mend(): Promise<void> {
    const { me, notes, known, letIn, takeOut } = this.#around;
    if (known() === null) return;
    // Until that's done, nobody is let in.
    for (const key of allOut(notes).keys()) if (!known()?.removed.includes(key) && !(await takeOut(key))) return;
    const own = placeIn(notes);
    const inside = [...(own === null ? [] : [{ seat: own, by: me }]), ...allMade(notes).values()];
    for (const { seat, by } of inside) if (by !== null && !known()?.seats.has(by)) await letIn(seat, by, []);
  }

  /** Whoever was taken out hears it too. They're in nobody's list any more, so nobody else would tell them. */
  #tellOut(): void {
    const { notes, note, known, text, tell } = this.#around;
    for (const [key, { isTold }] of allOut(notes)) {
      if (isTold || this.#telling.has(key)) continue;
      const texts = (known()?.items ?? []).flatMap((item) => (item.type === "removed" && item.content.key === key ? (text(item.id) ?? []) : []));
      if (texts.length === 0) continue;
      this.#telling.add(key);
      let left = texts.length;
      const sent = (): void => void ((left -= 1) === 0 && note([outNote(key, true)]));
      for (const each of texts) tell(key, each, sent);
    }
  }

  #hearsKnock(knock: Knock): boolean {
    const { key, seat, secret, isReal } = knock;
    const line = nameOf(secret);
    if (madeIn(this.#around.notes, line)?.seat !== seat || this.#waiting.size >= WAITING || !isReal()) return false;
    this.#waiting.set(`${line} ${key}`, knock);
    void this.look();
    return true;
  }

  /** Says whether this is done with. */
  async #answer({ key, secret }: Knock): Promise<boolean> {
    const { notes, note, known, letIn, sendAll, now } = this.#around;
    const [name, here, all] = [nameOf(secret), known(), allMade(notes)];
    const line = all.get(name);
    if (line === undefined) return true;
    if (here === null) return false;
    // It has knocked again: it doesn't know yet that it's in.
    if (line.by === key) {
      sendAll(key);
      return true;
    }
    const why = whyNot(line, all, now());
    if (why !== null) {
      this.#turnAway(key, name, why);
      return true;
    }
    const seat = here.seats.get(key);
    // Ringi makes a key of its own for each place, and a new one after it was taken out. So this one isn't what it seems.
    if (seat !== undefined && (seat !== line.seat || here.removed.includes(key))) return true;
    const used = [madeNote(name, { ...line, by: key })];
    const isIn = seat === undefined ? await letIn(line.seat, key, used) : await note(used);
    if (isIn) sendAll(key);
    return isIn;
  }

  #turnAway(key: string, line: string, turned: Turned): void {
    const { group, secret, tell, now } = this.#around;
    const told = this.#told.get(line) ?? new Set();
    this.#told.set(line, told);
    if (told.has(key) || told.size >= ANSWERS) return;
    told.add(key);
    tell(key, writeAnswer({ group, line, turned }, secret(), now()));
  }

  // Whoever has pasted one

  /** Somebody has pasted a line here, and nobody has answered yet. */
  get isWaiting(): boolean {
    const pasted = pastedIn(this.#around.notes);
    return pasted !== null && pasted.ticket !== null && pasted.turned === null;
  }

  #knock(): void {
    const { group, secret, me, notes, known, tell, now, passed } = this.#around;
    this.#endKnock();
    const pasted = pastedIn(notes);
    if (pasted === null || pasted.ticket === null || pasted.turned !== null || known()?.seats.has(me)) return;
    this.#knocking = { stop: tell(pasted.creator, writeKnock({ group, ...pasted.ticket }, secret(), now())), since: passed() };
  }

  #endKnock(): void {
    this.#knocking?.stop();
    this.#knocking = null;
  }

  #hearsAnswer({ key, line, turned, isReal }: Answer): boolean {
    const { me, notes, note, known } = this.#around;
    const pasted = pastedIn(notes);
    if (pasted === null || pasted.ticket === null || known()?.seats.has(me)) return false;
    if (key !== pasted.creator || line !== nameOf(pasted.ticket.secret) || !isReal()) return false;
    this.#endKnock();
    void note([pastedNote({ ...pasted, turned })]);
    return true;
  }
}
