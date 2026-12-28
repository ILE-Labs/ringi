// Weeks in the life of a group in which little is as it should be. Four members open and close Ringi as they like, their
// computers sleep or go off, and clocks are wrong by up to a day. Three relays lose things, forget everything, or are
// down (`between.ts`), and so is the chat. Each member's part for the chat is the real one. One judge knows what the chat
// has truly heard, and holds it against what every Ringi that's open and has all it needs would like to tell.

import { contentOf, webhookOf } from "../../src/chat/discord.ts";
import { postsFor, type Post } from "../../src/chat/posts.ts";
import type { Sent } from "../../src/chat/send.ts";
import { beforeAsking } from "../../src/group/index.ts";
import type { Item } from "../../src/group/items.ts";
import type { Contents } from "../../src/group/types.ts";
import type { Hex } from "../../src/engine/index.ts";
import type { Pace } from "../../src/program/loop.ts";
import { whenOf } from "../../src/words/group/when.ts";
import { CKB, PAYEE, addressOf, groupOf } from "../chain.ts";
import { groupContent } from "../group/items.ts";
import { quickTools, randomId } from "../group/quick.ts";
import type { Ringi } from "../group/stage.ts";
import type { Random } from "../random.ts";
import { quick, type Between, type Line } from "./between.ts";
import { seatsOf, webhook } from "./heard.ts";
import { DAY, HOUR, Home, MINUTE, Play, SECOND } from "./play.ts";

/** What came of some weeks. */
export interface Told {
  /** How many messages the chat has heard for the first time. */
  readonly messages: number;
  /** For how long somebody had been able to tell it, before the chat heard each of them, in milliseconds. */
  readonly waits: readonly number[];
  /** What it heard a second time, by what led to it. */
  readonly twice: { readonly crash: number; readonly unknown: number; readonly other: number };
  /** Whatever must never be. */
  readonly troubles: readonly string[];
  /** How often each thing happened, to see that it did. */
  readonly counts: ReadonlyMap<string, number>;
}

/** So long a Ringi that's open, and has all it needs, may take until the chat has heard what it would like to tell. */
const MOST = 10 * MINUTE;
/** And so much longer if it has sent it without any answer, because then it pauses for as long as that. */
const MORE = 1 * MINUTE;
/** So often the same program may send the same message without any answer. */
const TRIES = 3;

export class Computer extends Home {
  readonly weeks: Weeks;
  isAsleep = false;
  hasNetwork = true;
  /** Discord can be blocked where somebody works. */
  reachesChat = true;
  areNodesUp = true;
  /** How long it has slept, if its clock stood still meanwhile. */
  slept = 0;
  fellAsleep = 0;
  #line: Line | undefined;
  #news = -Infinity;
  #size = 0;
  /** Since when it has had all that it needs, and each of its wishes. */
  worksSince: number | null = null;
  wishes = new Map<string, number>();
  readonly complained = new Set<string>();
  /** The chat has just taken a message of it, and it knows that. */
  hasSaid = false;
  /** What its program has sent without any answer since it was started: each time all that it can have been. */
  unsure: ReadonlySet<string>[] = [];
  /** What its page says is wrong with the chat. */
  said: string | null = null;
  #seen = "";
  #wished: readonly Post[] = [];

  constructor(weeks: Weeks, ringi: Ringi) {
    super(weeks, ringi);
    this.weeks = weeks;
    ringi.nodes = () => (this.areNodesUp && this.hasNetwork ? [weeks.stage.says(), weeks.stage.says()] : [null, null]);
  }

  get line(): Line {
    return (this.#line ??= this.weeks.between.lineOf(this));
  }

  get isOpen(): boolean {
    return this.chat !== null && !this.isAsleep;
  }

  override open(): this {
    this.unsure = [];
    this.line.opens();
    return super.open();
  }

  override gives(item: Item): void {
    if (item.type === "told") this.weeks.isTold(this, item.content);
    this.line.gives(item);
  }

  protected override hears(): boolean {
    const { ringi, weeks, line } = this;
    ringi.hears(...line.hears());
    if (ringi.items.size !== this.#size) this.#news = weeks.now;
    this.#size = ringi.items.size;
    return line.isUp();
  }

  get hasOpen(): boolean {
    const { answer } = this.known;
    return answer?.outcome === "worked out" && answer.requests.some(({ state }) => state === "open" || state === "refused");
  }

  /** The requests about which it wrote something that isn't with the others yet. */
  override get onlyHere(): ReadonlySet<string> {
    return new Set(this.line.waiting().flatMap((item) => (item.type === "request" ? [item.id] : item.type === "signature" || item.type === "refused" ? [item.content.request] : [])));
  }

  protected override get passed(): number {
    return this.weeks.now - this.slept;
  }

  /** The program itself goes on soon for five minutes after any news. Nothing new comes of that here, and it takes long. */
  protected override get pace(): Pace {
    if (this.chat?.isDue() || this.known.heard === null || this.weeks.now - this.#news < MINUTE) return "soon";
    return this.hasOpen ? "later" : "seldom";
  }

  override async asksItself(): Promise<void> {
    if (!this.isOpen) return;
    await super.asksItself();
    // Its computer went off in the middle of it.
    if (this.chat === null) this.line.closes(true);
  }

  /** What it would like to tell, if it knew what the chat has truly heard. */
  wished(): readonly Post[] {
    const { weeks, ringi, known } = this;
    const now = weeks.now + this.off;
    const seen = [ringi.items.size, weeks.stage.chain.tip, ringi.byHand.length, weeks.truth.length, known.onlyHere.size, known.answer === null, this.areNodesUp, Math.floor(now / (5 * MINUTE))].join();
    if (seen !== this.#seen) {
      const items = [...ringi.items.values()].filter(({ type }) => type !== "told");
      this.#wished = postsFor({ ...known, heard: now, troubles: [] }, [...items, ...weeks.truth], whenOf(now, this.zone));
    }
    this.#seen = seen;
    return this.#wished;
  }

  /** Whether it can reach the chat that the group has now, as soon as that one works. */
  get knowsChat(): boolean {
    const { answer } = this.known;
    const chat = answer?.outcome === "worked out" ? webhookOf(answer.group.chat ?? "") : null;
    return this.isOpen && this.reachesChat && chat?.token === this.weeks.token;
  }

  /** Whether it has everything that it takes to tell the chat something. */
  get works(): boolean {
    return this.knowsChat && this.weeks.isChatUp && this.areNodesUp && this.line.isUp();
  }
}

export const nameOf = ({ state, reminder }: Pick<Post, "state" | "reminder">): string => `${state} ${reminder}`;

export class Weeks extends Play {
  readonly #random: Random;
  readonly between: Between;
  /** So much time lies between two things that somebody does. In quiet groups people have to be reminded. */
  readonly #pause: number;
  readonly #end: number;
  /** What happens next, and when: each thing says how long it takes until it happens again. */
  readonly #plan: { at: number; readonly what: () => number | null | Promise<number | null> }[] = [];
  #last = -Infinity;
  isChatUp = true;
  /** While it's down, it says so. Or it takes everything and never answers, and what it has taken is there afterwards, or it isn't. */
  #silence: "broken" | "saves" | "loses" = "broken";
  token = webhookOf(webhook())?.token ?? "";
  #version = 1;
  #asked = 0;
  #window = { from: -Infinity, count: 0 };
  readonly #sent = new Set<Hex>();
  /** What the chat has truly heard, as items that say so, and what it has lost without a word so often that nobody tells it again. */
  readonly truth: Item<"told">[] = [];
  /** What came after its last message about each thing: whoever sent it went off, or never heard that it's there. */
  readonly #how = new Map<string, "crash" | "unknown" | "other">();
  /** For how long somebody who had all that it takes has wanted to tell it. */
  readonly #wanted = new Map<string, number>();
  #judged = 0;
  readonly #waits: number[] = [];
  readonly #twice = { crash: 0, unknown: 0, other: 0 };
  readonly #troubles: string[] = [];
  readonly #counts = new Map<string, number>();
  /** The webhooks that the group ever had. */
  readonly #tokens: string[] = [this.token];
  /** Who has asked a webhook that's gone. */
  readonly #dead = new Map<string, number>();

  constructor(random: Random, weeks: number, betweenFor: typeof quick = quick) {
    super({ tools: quickTools(random) });
    this.#random = random;
    this.between = betweenFor(this, random, random.pick([0, 0.1, 0.3]));
    for (const { line, ringi } of this.computers) for (const item of ringi.items.values()) if (item.key === ringi.key) line.gives(item as Item);
    this.#pause = random.pick([2 * HOUR, 6 * HOUR, 1.5 * DAY]);
    this.#end = this.now + weeks * 7 * DAY;
    for (const home of this.computers) {
      this.#sets(home);
      home.zone = random.pick(["UTC", "Asia/Tokyo", "America/New_York"]);
      home.sends = (webhook, { content }) => this.#takes(home, webhook.token, content);
    }
    // What Discord is blocked for, it stays blocked for.
    if (random.chance(0.15)) random.pick(this.computers).reachesChat = false;
    this.#schedule();
  }

  get computers(): readonly Computer[] {
    return this.homes as readonly Computer[];
  }

  protected override homeOf(ringi: Ringi): Home {
    return new Computer(this, ringi);
  }

  count(what: string): void {
    this.#counts.set(what, (this.#counts.get(what) ?? 0) + 1);
  }

  /** Most clocks are right by a few seconds, some are wrong by minutes, and some by up to a day. */
  #sets(home: Computer): void {
    const random = this.#random;
    const most = random.pick([5 * SECOND, 5 * SECOND, 5 * SECOND, 10 * MINUTE, DAY]);
    home.off = Math.round((random.next() * 2 - 1) * most);
  }

  /** The chat, by the limits that Discord had in December. */
  async #takes(by: Computer, token: string, content: string): Promise<Sent> {
    const random = this.#random;
    if (!by.hasNetwork || !by.reachesChat) return { outcome: "silent" };
    if (!this.isChatUp && this.#silence === "broken") return { outcome: "silent" };
    if (token !== this.token) {
      const times = (this.#dead.get(`${by.ringi.seat} ${token}`) ?? 0) + 1;
      this.#dead.set(`${by.ringi.seat} ${token}`, times);
      if (times > 1) this.#wrong("a webhook that's gone was asked twice by the same computer");
      this.count("a webhook was gone");
      return { outcome: "gone" };
    }
    if (this.now - this.#window.from >= 2 * SECOND) this.#window = { from: this.now, count: 0 };
    if (this.#window.count === 5 || random.chance(0.01)) {
      this.count("too much at once");
      return { outcome: "wait", rest: random.pick([1, 2, 30, 90]) * SECOND };
    }
    this.#window.count += 1;
    by.isCrashing = this.isChatUp && random.chance(0.03);
    const about = by.posts.filter(({ words }) => contentOf(words) === content);
    if (about.length === 0) this.#wrong(`nobody would say this: ${content}`);
    by.hasSaid = this.isChatUp && !by.isCrashing;
    if (!this.isChatUp) {
      by.unsure.push(new Set(about.map(nameOf)));
      const same = by.unsure.filter((names) => about.some((post) => names.has(nameOf(post))));
      if (same.length > TRIES * new Set(same.flatMap((names) => [...names])).size) this.#wrong(`the same program sent this once more: ${content}`);
      if (this.#silence === "loses") return { outcome: "unsure" };
    }
    if (!by.hasSaid) {
      const told = new Set(this.truth.map(({ content }) => nameOf(content)));
      const post = about.find((each) => !told.has(nameOf(each))) ?? about[0];
      if (post !== undefined) this.#hears(by, post, by.isCrashing ? "crash" : "unknown");
    }
    if (!this.isChatUp) return { outcome: "unsure" };
    return { outcome: "posted", rest: this.#window.count === 5 ? 2 * SECOND : 0 };
  }

  // The judge.

  #wrong(what: string): void {
    this.count(`WRONG: ${what}`);
    if (this.#troubles.length < 20) this.#troubles.push(what);
  }

  /** Whoever hears that the chat has a message writes down which one: two alarms have the same words. */
  isTold(by: Computer, { request, state, reminder }: Contents["told"]): void {
    const what = { request: request ?? null, state, reminder };
    const name = nameOf(what);
    if (by.hasSaid) {
      by.hasSaid = false;
      return this.#hears(by, what, "other");
    }
    if (by.unsure.filter((names) => names.has(name)).length < TRIES) return this.#wrong("somebody wrote that the chat was told, and it wasn't");
    if (this.#how.has(name)) return;
    this.count("lost without a word");
    this.#knows(by, what);
  }

  #knows({ ringi: { key }, off }: Computer, { request, state, reminder }: Pick<Post, "request" | "state" | "reminder">): void {
    const content = { ...(request === null ? {} : { request }), state, reminder };
    this.truth.push({ id: randomId(this.#random), key, time: this.now + off, group: this.stage.id, type: "told", content });
  }

  #hears(by: Computer, what: Pick<Post, "request" | "state" | "reminder">, end: "crash" | "unknown" | "other"): void {
    this.#knows(by, what);
    const { request, reminder } = what;
    const name = nameOf(what);
    const how = this.#how.get(name);
    if (how !== undefined) {
      this.#twice[how] += 1;
    } else {
      this.#waits.push(this.#wanted.get(name) ?? 0);
      this.count(reminder > 0 ? "reminders" : request === null ? "alarms" : "states");
    }
    this.#how.set(name, end);
  }

  /** The address is the group's secret. Its last four characters may be seen. */
  #checks(where: string, text: string): void {
    if (this.#tokens.some((token) => text.includes(token.slice(0, -4)))) this.#wrong(`the chat's address stands in ${where}`);
  }

  /** What each of them would like to tell, how long it has, and whether it could. */
  #judges(): void {
    const { now } = this;
    const wanted = new Set(this.computers.filter(({ worksSince }) => worksSince !== null).flatMap(({ wishes }) => [...wishes.keys()]));
    for (const name of wanted) this.#wanted.set(name, (this.#wanted.get(name) ?? 0) + now - this.#judged);
    this.#judged = now;
    for (const home of this.computers) {
      home.worksSince = home.works ? (home.worksSince ?? now) : null;
      const wished = home.isOpen ? home.wished() : [];
      const trouble = home.chat?.trouble() ?? null;
      if (trouble !== null) this.#checks("what the page says", trouble.sentence);
      if (trouble !== null && trouble.reason !== home.said) this.count(`the page says ${trouble.reason}`);
      home.said = trouble?.reason ?? null;
      home.wishes = new Map(wished.map((post) => [nameOf(post), home.wishes.get(nameOf(post)) ?? now]));
      if (home.worksSince === null) continue;
      for (const [name, since] of home.wishes) {
        const most = home.unsure.some((names) => names.has(name)) ? MOST + MORE : MOST;
        if (now - Math.max(since, home.worksSince) <= most || home.complained.has(name)) continue;
        home.complained.add(name);
        this.#wrong(`${home.ringi.seat} had ten minutes, and the chat doesn't know: ${contentOf(wished.find((post) => nameOf(post) === name)?.words ?? [])}`);
      }
    }
  }

  // What happens.

  #in(time: number, what: () => number | null | Promise<number | null>): void {
    this.#plan.push({ at: this.now + time, what });
  }

  /** So long on average, seldom much longer. */
  #about(time: number): number {
    return -Math.log(1 - this.#random.next()) * time;
  }

  #schedule(): void {
    const random = this.#random;
    for (const home of this.computers) {
      this.#in(random.next() * 6 * HOUR, () => this.#opens(home));
      this.#in(this.#about(4 * DAY), () => {
        home.hasNetwork = !home.hasNetwork;
        home.line.network(home.hasNetwork);
        return home.hasNetwork ? this.#about(4 * DAY) : this.#about(HOUR);
      });
      this.#in(this.#about(3 * DAY), () => ((home.areNodesUp = !home.areNodesUp), home.areNodesUp ? this.#about(3 * DAY) : this.#about(HOUR)));
      this.#in(this.#about(10 * DAY), () => (this.#sets(home), this.#about(10 * DAY)));
    }
    for (const relay of this.between.relays) {
      let isUp = true;
      this.#in(this.#about(2 * DAY), () => {
        relay.goes((isUp = !isUp));
        this.count(isUp ? "a relay came back" : "a relay was down");
        if (isUp && random.chance(0.2)) relay.forgets();
        return isUp ? this.#about(2 * DAY) : this.#about(4 * HOUR);
      });
    }
    this.#in(this.#about(2 * DAY), () => {
      this.isChatUp = !this.isChatUp;
      const chosen = random.next();
      this.#silence = chosen < 0.3 ? "saves" : chosen < 0.5 ? "loses" : "broken";
      this.count(this.isChatUp ? "the chat came back" : "the chat was down for an hour");
      return this.isChatUp ? this.#about(2 * DAY) : HOUR;
    });
    this.#in(this.#about(20 * DAY), () => this.#losesWebhook());
    this.#in(HOUR, () => (this.#acts(), this.#about(this.#pause)));
  }

  /** Somebody opens Ringi, or closes it, or their computer goes off or falls asleep. */
  async #opens(home: Computer): Promise<number> {
    const random = this.#random;
    const open = (): number => random.pick([MINUTE, 10 * MINUTE, 40 * MINUTE, 3 * HOUR, 10 * HOUR, 2 * DAY]) * (0.5 + random.next());
    const closed = (): number => random.pick([MINUTE, 30 * MINUTE, 4 * HOUR, 12 * HOUR, DAY]) * (0.5 + random.next());
    if (home.isAsleep) {
      home.isAsleep = false;
      if (random.chance(0.5)) home.slept += this.now - home.fellAsleep;
      home.line.opens();
      return open();
    }
    if (home.chat === null) {
      home.open();
      this.count("opened");
      return open();
    }
    if (random.chance(0.3)) {
      [home.isAsleep, home.fellAsleep] = [true, this.now];
      home.line.closes(false);
      return closed();
    }
    const isSudden = random.chance(0.4);
    if (!isSudden) await home.chat.close();
    home.chat = null;
    home.line.closes(isSudden);
    return closed();
  }

  /** Somebody deletes the webhook in Discord. A day or so later whoever set up the group puts another one in. */
  #losesWebhook(): null {
    this.token = `another-${this.#version}`;
    this.#tokens.push(this.token);
    const [kai] = this.computers as [Computer];
    const puts = (): number | null => {
      if (!kai.isOpen || !kai.hasNetwork) return HOUR;
      this.#version += 1;
      this.#writes(kai, ({ writes }) => writes.call(kai.ringi, "group", { ...groupContent(groupOf(), { seats: seatsOf() }), version: this.#version, chat: webhook(this.token) }, []));
      return null;
    };
    this.#in(this.#about(DAY), puts);
    return null;
  }

  /** It's written with the time that this computer shows. */
  #writes(home: Computer, what: (ringi: Ringi) => Item): void {
    const { stage } = this;
    const { now } = stage;
    // A stage takes a minute for each thing.
    stage.now = now + home.off - MINUTE;
    const item = what(home.ringi);
    stage.now = now;
    home.gives(item);
  }

  #acts(): void {
    const random = this.#random;
    const { stage } = this;
    const awake = this.computers.filter((home) => home.isOpen && home.known.answer?.outcome === "worked out" && home.areNodesUp && home.hasNetwork);
    if (random.chance(0.04)) stage.fund(random.pick([200, 300, 500]));
    if (random.chance(0.03)) this.#paysByHand();
    if (awake.length === 0) return;
    const home = random.pick(awake);
    const { ringi } = home;
    const { requests, unexplained } = ringi.look();
    for (const { payment } of unexplained) if (random.chance(0.5)) ringi.byHand.push(payment);
    const own = requests.filter(({ key, state, paid }) => key === ringi.key && state === "open" && paid === null);
    const offered = requests.filter(({ offer }) => offer?.do === "sign" || offer?.do === "build");
    const chosen = random.next();
    if (chosen < 0.5) {
      if (offered.length === 0) return;
      const { id } = random.pick(offered);
      this.#writes(home, () => ringi.signs({ id } as Item, []));
      this.count("signed");
    } else if (chosen < 0.58) {
      if (offered.length === 0) return;
      const { id } = random.pick(offered);
      this.#writes(home, () => ringi.refuses({ id } as Item, null, []));
      this.count("refused");
    } else if (chosen < 0.62) {
      if (own.length === 0) return;
      const { id } = random.pick(own);
      this.#writes(home, () => ringi.refuses({ id } as Item, null, []));
      this.count("taken back");
    } else if (requests.filter(({ state }) => state === "open").length < 6) {
      const amount = random.pick([100n, 150n, 200n]) * CKB;
      const corrects = chosen > 0.9 && own.length > 0 ? random.pick(own).id : null;
      if (beforeAsking(ringi.known(), { payee: addressOf(PAYEE), amount, link: null, corrects }).outcome !== "can ask") return;
      this.#asked += 1;
      this.#writes(home, () => ringi.asks({ purpose: `Thing ${this.#asked}`, amount, ...(corrects === null ? {} : { corrects: { id: corrects } as Item }) }, []));
      this.count(corrects === null ? "asked" : "corrected");
    }
  }

  #paysByHand(): void {
    const { stage } = this;
    const cell = stage.says().cells[0];
    if (cell === undefined) return;
    const rest = BigInt(cell.output.capacity) - 61n * CKB;
    if (rest < 61n * CKB) return;
    stage.paysByHand([cell.out_point], { lock: PAYEE, shannons: 61n * CKB }, { lock: stage.settings.lock, shannons: rest });
    this.count("paid by hand");
    this.#lands();
  }

  /** The next block takes what was sent. After some minutes it counts. */
  #lands(): void {
    const { stage } = this;
    this.#in(10 * SECOND + this.#random.next() * MINUTE, () => {
      stage.land(2);
      this.#in(4 * MINUTE, () => (stage.chain.mine(24), null));
      return null;
    });
  }

  #sends(): void {
    for (const home of this.computers) {
      const { answer } = home.known;
      if (!home.isOpen || !home.areNodesUp || !home.hasNetwork || answer?.outcome !== "worked out") continue;
      const fresh = answer.send.filter(({ payment }) => !this.#sent.has(payment));
      if (fresh.length === 0) continue;
      for (const payment of home.ringi.sends()) this.#sent.add(payment);
      this.#lands();
    }
  }

  /** Time passes in small steps while there's something to tell, and otherwise in leaps. */
  async lives(): Promise<Told> {
    while (this.now < this.#end) {
      for (const each of this.#plan.filter(({ at }) => at <= this.now)) {
        this.#plan.splice(this.#plan.indexOf(each), 1);
        const again = await each.what();
        if (again !== null) this.#plan.push({ at: this.now + again, what: each.what });
        this.#last = this.now;
      }
      for (const home of this.#random.shuffled(this.computers)) await home.asksItself();
      this.#sends();
      this.#judges();
      const next = Math.min(...this.#plan.map(({ at }) => at));
      const isBusy = this.now - this.#last < 2 * MINUTE || this.computers.some((home) => home.works && (home.wishes.size > 0 || home.known.onlyHere.size > 0));
      // The chat may have heard what somebody still waits to tell, because they don't know it.
      const isWaiting = !isBusy && this.computers.some((home) => home.knowsChat && (home.wishes.size > 0 || home.posts.length > 0));
      const step = isBusy ? 10 * SECOND : isWaiting ? MINUTE : HOUR;
      await this.between.passes(Math.max(SECOND, Math.min(next - this.now, step)));
    }
    for (const { ringi, gone } of this.computers) {
      const told = [...ringi.items.values()].filter(({ type }) => type === "told");
      this.#checks("what's written", JSON.stringify([told, gone]));
    }
    return { messages: this.#waits.length, waits: this.#waits, twice: this.#twice, troubles: this.#troubles, counts: this.#counts };
  }
}
