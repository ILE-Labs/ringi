// Random stories about four members and three relays: programs that end at any moment, relays that drop, refuse, hide or
// forget, and members who are never there at the same time. Whatever happens, at the end everybody holds the same items.

import assert from "node:assert/strict";

import type { Keeper } from "./keeper.ts";
import { DAY, Group, HOUR, MINUTE, SECOND, type Content, type Known, type Member } from "./member.ts";

/** What came of a story. */
export interface Told {
  readonly items: number;
  readonly kills: number;
  /** How long it took at the end until everybody had everything, in milliseconds. */
  readonly took: number;
  /** How many wraps were handed in, at all relays together. */
  readonly wraps: number;
}

/** What can be wrong with a relay, until it's mended. */
const FAULTS: readonly ((keeper: Keeper, at: Group) => void)[] = [
  // It says that it takes everything, and drops half of it.
  (keeper, { random }) => void (keeper.refuses = () => (random() < 0.5 ? "lie" : undefined)),
  (keeper) => void (keeper.refuses = () => "lie"),
  (keeper, { random }) => void (keeper.refuses = () => (random() < 0.5 ? "rate-limited: slow down" : undefined)),
  (keeper) => void (keeper.refuses = () => "blocked: not for you"),
  // It takes it, and doesn't say so.
  (keeper, { random }) => void (keeper.refuses = () => (random() < 0.5 ? "silence" : undefined)),
  // It serves everybody except one.
  (keeper, { random, members }) => {
    const { key } = members[Math.floor(random() * members.length)]!;
    keeper.hides = ({ tags }) => tags.some(([, reader]) => reader === key);
  },
  (keeper, { random }) => void (keeper.breaksOffAfter = Math.floor(random() * 5)),
  (keeper) => void (keeper.declines = () => "error: too many questions"),
  (keeper) => {
    keeper.isDown = true;
    keeper.hangUp();
  },
];

function mend(keeper: Keeper): void {
  keeper.refuses = keeper.declines = () => undefined;
  keeper.hides = () => false;
  keeper.breaksOffAfter = Infinity;
  keeper.isDown = false;
}

class Story {
  readonly at: Group;
  readonly #written: Known[];
  /** What was shown as sent, and to whom. It has to stay so. */
  readonly #shown = new Map<string, readonly string[]>();
  readonly #isIn: (member: Member) => boolean;
  #kills = 0;

  constructor(seed: number, joined: number) {
    this.at = new Group(4, { seed, joined, isOpen: false });
    this.#written = [...this.at.first];
    const [creator] = this.at.members;
    this.#isIn = ({ key }) => creator!.keys().includes(key);
  }

  one<T>(all: readonly T[]): T {
    return all[Math.floor(this.at.random() * all.length)]!;
  }

  /** So long on average, seldom much longer. */
  about(milliseconds: number): Promise<void> {
    return this.at.pass(-Math.log(1 - this.at.random()) * milliseconds);
  }

  start(member: Member): void {
    if (member.post !== undefined) return;
    member.start();
    const [creator, , , last] = this.at.members;
    // Whoever lets somebody in says it at every start.
    if (member === creator && creator.keys().includes(last!.key)) creator.post!.sendAll(last!.key);
    this.look(member);
  }

  /** Nothing that was shown as sent may ever be shown as not sent. */
  look(member: Member): void {
    for (const { id, key } of member.items.values()) {
      if (key !== member.key || member.post === undefined) continue;
      const { sent } = member.post.shown(id);
      const missing = (this.#shown.get(id) ?? []).filter((reader) => !sent.includes(reader));
      assert.deepEqual(missing, [], "it was shown as sent, and now it isn't");
      this.#shown.set(id, sent);
    }
  }

  /** Somebody asks for something, ends what they see open, or says anything else. */
  write(member: Member, content?: Content): void {
    const { random } = this.at;
    if (!this.#isIn(member) || member.items.size === 0) return;
    // Some have a clock that's wrong, by days or by years.
    const ahead = random() < 0.85 ? 0 : Math.floor((random() * 2 - 1) * (random() < 0.5 ? 5 : 3_650) * 86_400);
    const chosen = random();
    const [open] = member.open;
    const word: Content = { type: "word", word: `word ${this.#written.length}` };
    const usual: Content = chosen < 0.2 ? { type: "request" } : chosen < 0.5 && open ? { type: "end", names: [open] } : word;
    this.#written.push(member.write(content ?? usual, ahead));
  }

  async end(member: Member): Promise<void> {
    if (member.post === undefined) return;
    this.look(member);
    if (this.at.random() < 0.3) return member.close();
    member.kill();
    this.#kills += 1;
  }

  /** One thing happens. */
  async step(): Promise<void> {
    const { at } = this;
    const { random, keepers, members } = at;
    const running = members.filter(({ post }) => post !== undefined);
    const closed = members.filter(({ post }) => post === undefined);
    const chosen = random() * 100;
    if (chosen < 35 && running.length > 0) {
      const member = this.one(running);
      this.write(member);
      // Killed while it's on its way.
      if (random() < 0.3) {
        await at.pass(random() * 4 * SECOND);
        await this.end(member);
      }
    } else if (chosen < 40) {
      // Written, and killed before anybody was told.
      const member = this.one(members);
      const { post } = member;
      member.post = undefined;
      this.write(member);
      member.post = post;
      await this.end(member);
    } else if (chosen < 48 && running.length > 0) await this.end(this.one(running));
    else if (chosen < 65 && closed.length > 0) this.start(this.one(closed));
    else if (chosen < 77) this.one(FAULTS)(this.one(keepers), at);
    else if (chosen < 89) mend(this.one(keepers));
    else if (chosen < 91) this.one(keepers).hangUp();
    else if (chosen < 93) this.one(keepers).forget();
    else if (chosen < 94) this.one(keepers).forgetQuestions();
    else if (chosen < 95) for (const keeper of keepers) FAULTS.at(-1)!(keeper, at);
    else if (chosen < 98) await this.lose(running);
    else {
      const [creator, , , last] = members;
      if (creator!.post === undefined || this.#isIn(last!)) return;
      this.#written.push(creator!.write({ type: "joined", key: last!.key }));
      creator!.post.sendAll(last!.key);
    }
  }

  /** One has no network for a while. Meanwhile somebody writes something, and every relay takes it, and then loses it. */
  async lose(running: readonly Member[]): Promise<void> {
    const { keepers, random } = this.at;
    if (running.length < 2) return;
    const away = this.one(running);
    away.isOffline = true;
    keepers.forEach((keeper) => keeper.hangUp());
    await this.at.pass(5 * SECOND);
    this.write(this.one(running.filter((member) => member !== away)));
    await this.at.pass(random() * 2 * MINUTE);
    keepers.forEach((keeper) => keeper.forget());
    away.isOffline = false;
  }

  isSame(): boolean {
    return this.at.members.filter(this.#isIn).every(({ disk }) => this.#written.every(({ id }) => disk.items.has(id)));
  }

  told(took: number): Told {
    for (const member of this.at.members) this.look(member);
    const wraps = this.at.keepers.reduce((sum, { handedIn }) => sum + handedIn.length, 0);
    return { items: this.#written.length, kills: this.#kills, took, wraps };
  }
}

/** Everybody comes and goes. At the end all are there, and all relays do what they should. */
export async function together(seed: number): Promise<Told> {
  const story = new Story(seed, seed % 3 === 0 ? 3 : 4);
  const { at } = story;
  for (const member of at.members) if (at.random() < 0.7) story.start(member);
  const end = (2 + at.random() * 5) * HOUR;
  while (at.time.now() < end) {
    await story.step();
    await story.about(5 * MINUTE);
  }
  at.keepers.forEach(mend);
  at.members.forEach((member) => story.start(member));
  const until = async (isIt: () => boolean, most: number, trouble: string) => {
    const before = at.time.now();
    while (!isIt() && at.time.now() - before < most) await at.pass(10 * SECOND);
    assert.ok(isIt(), trouble);
    return at.time.now() - before;
  };
  // Whoever still has something open finds out what's lacking, and so does everybody else who has it.
  const isOpen = () => at.members.some(({ open }) => open.length > 0);
  const first = await until(() => story.isSame() || !isOpen(), 3 * HOUR, "open for somebody, and somebody lacks something");
  // The next request brings to light whatever is lacking anywhere.
  const [creator] = at.members as [Member];
  story.write(creator, { type: "request" });
  const second = await until(() => story.isSame(), 3 * HOUR, "somebody still lacks something after three hours");
  const told = story.told(Math.max(first, second));
  // Once everything has its end, nobody says anything any more.
  for (const request of creator.open) story.write(creator, { type: "end", names: [request] });
  await until(() => story.isSame() && !isOpen(), HOUR, "an end that doesn't arrive");
  await at.pass(HOUR);
  at.mail();
  await at.pass(2 * HOUR);
  assert.deepEqual(at.mail(), [], "it isn't quiet");
  return told;
}

/** Never two at the same time. One relay does what it should, the others do as they like. */
export async function apart(seed: number): Promise<Told> {
  const story = new Story(seed, 4);
  const { at } = story;
  const [, ...others] = at.keepers;
  for (let turn = 0; turn < 16; turn += 1) {
    const member = story.one(at.members);
    if (at.random() < 0.6) story.one(FAULTS)(story.one(others), at);
    if (at.random() < 0.4) mend(story.one(others));
    if (at.random() < 0.2) story.one(others).forget();
    story.start(member);
    for (let i = Math.floor(at.random() * 4); i > 0; i -= 1) {
      await story.about(MINUTE);
      story.write(member);
    }
    await story.about(20 * SECOND);
    await story.end(member);
    await story.about(5 * HOUR);
  }
  const before = at.time.now();
  for (const member of [...at.members, ...at.members]) {
    story.start(member);
    await at.pass(5 * MINUTE);
    await story.end(member);
  }
  assert.ok(at.time.now() - before < DAY);
  assert.ok(story.isSame(), "somebody lacks something, though one relay kept it all");
  return story.told(at.time.now() - before);
}
