// What the group's chat should hear now. That comes from where things stand and from what it was told already, never from
// what just happened. So every open Ringi comes to the same, nobody tells old news, and nothing is lost if nobody was there.

import { DEPTH } from "../engine/rules.ts";
import type { Hex } from "../engine/sheet.ts";
import type { Answer, Request } from "../group/answer.ts";
import type { Item, Newer } from "../group/items.ts";
import type { Words } from "../program/calls.ts";
import type { Facts } from "../program/group.ts";
import { UNEXPLAINED, codesOf, reminderWords, type ChatScene } from "../words/group/chat.ts";
import { peopleOf } from "../words/group/people.ts";
import { isCurrent } from "../words/group/scene.ts";
import type { When } from "../words/group/when.ts";
import { contentOf, numberIn, webhookOf } from "./discord.ts";
import { LIMITS } from "./limits.ts";
import { fingerprint, standingOf, type Standing } from "./standing.ts";

/** Where everything stands, as this program knows it. */
export type Known = Pick<Facts, "answer" | "heard" | "isAllHere" | "onlyHere" | "troubles">;

/** One message that the chat should hear. */
export interface Post extends Pick<Standing, "state" | "from"> {
  /** The version of the request that it's about. Null: it's about the whole group. */
  readonly request: string | null;
  /** 0 for the first word about it, then the number of the reminder. */
  readonly reminder: number;
  readonly words: Words;
}

/** Since when the group has had this chat, or one like it. */
const chatSince = (versions: readonly Item<"group">[]): number =>
  Math.min(...versions.filter(({ content }) => webhookOf(content.chat ?? "") !== null).map(({ time }) => time));

/** The next reminder, if the chat has heard nothing new about a request for so long that it's time for one. */
function reminderFor({ turn, offer }: Request, told: readonly Item<"told">[], state: Hex, when: When): { readonly number: number; readonly isForBackup: boolean } | null {
  // Nobody is reminded of what they can't do.
  if (turn === null || offer?.do === "wait" || offer?.do === "explain") return null;
  const last = Math.max(...told.filter(({ content }) => content.state === state).map(({ content }) => content.reminder));
  const isForBackup = last === 1 && turn.backup.length > 0;
  const pause = last === 0 ? LIMITS.quiet : isForBackup ? LIMITS.backup : LIMITS.again;
  // A time that's later than now is from a wrong clock.
  const times = [...told.map(({ time }) => time), ...turn.asked.map(({ since }) => since.time)].filter((time) => time <= when.now);
  if (times.length === 0 || when.now - Math.max(...times) < pause) return null;
  const [hour, { night }] = [Number(when.clock(when.now).slice(0, 2)), LIMITS];
  if (hour >= night.from || hour < night.until) return null;
  return { number: Math.min(last + 1, LIMITS.reminders), isForBackup };
}

/** What landed comes first: often it's why another one has to be signed again. Otherwise in the order in which they were asked. */
const inOrder = (a: Request, b: Request): number =>
  Number(b.state === "landed") - Number(a.state === "landed") || a.time - b.time || (a.id < b.id ? -1 : 1);

/**
 * Whether this program knows what the others and the nodes do, and gets through to the others. At a start it sees at
 * once what has landed meanwhile, and only then the relays bring what explains it, and what the chat was told of it.
 * If items were lost on this computer's disk, what the chat was told can be among them: first most relays have to have
 * given back all they have.
 */
function isUpToDate({ nodes }: Answer, { heard, isAllHere, troubles }: Known, now: number): boolean {
  const isLost = !isAllHere && troubles.some(({ reason }) => reason === "files.items");
  return nodes.answered > 0 && heard !== null && now - heard <= LIMITS.fresh && !isLost && troubles.every(({ about }) => about !== "relays");
}

/**
 * Every message that's called for. `items` are all that this program has: what the chat was told is among them, by
 * whichever Ringi told it.
 */
export function postsFor(known: Known, items: Iterable<Item | Newer>, when: When): readonly Post[] {
  const { answer, onlyHere, troubles } = known;
  if (answer?.outcome !== "worked out" || !isUpToDate(answer, known, when.now)) return [];
  const { group: { members }, requests, unexplained } = answer;
  const ignored = new Set(answer.ignored.map(({ id }) => id));
  const counted = [...items].filter((item): item is Item => item.type !== "newer" && !ignored.has(item.id));
  const told = counted.filter((item) => item.type === "told");
  const states = new Set(told.map(({ content }) => content.state));
  const storyOf = new Map(requests.map(({ id, story }) => [id, story]));
  const byStory = Map.groupBy(told, ({ content }) => storyOf.get(content.request ?? ""));
  const signatures = Map.groupBy(counted.filter((item) => item.type === "signature"), ({ content }) => content.request);
  const noes = Map.groupBy(counted.filter((item) => item.type === "refused"), ({ content }) => content.request);
  const since = chatSince(counted.filter((item) => item.type === "group")) - LIMITS.before;
  const [people, codes] = [peopleOf(answer), codesOf(requests)];

  // Before that, the page doesn't let anybody say that it was by hand either (`canBeByHand`).
  const alarms = unexplained
    .filter(({ byBoth, depth }) => known.isAllHere && byBoth && depth >= DEPTH)
    .map(({ payment }): Post => ({ request: null, state: fingerprint("unexplained", payment), reminder: 0, words: UNEXPLAINED, from: null }))
    .filter(({ state }) => !states.has(state));
  // Whatever the others can't have yet, they couldn't find in their Ringi either.
  const here = new Set([...onlyHere].map((id) => storyOf.get(id)));
  const isClockRight = troubles.every(({ about }) => about !== "clock");
  const posts = requests.filter((request) => isCurrent(request) && !here.has(request.story)).toSorted(inOrder).flatMap((request): Post[] => {
    const { id, story, state, time } = request;
    const about = byStory.get(story) ?? [];
    const isNew = about.length === 0;
    // Without this, a chat that comes later would hear of everything that ever was.
    if (isNew && state !== "open" && time < since) return [];
    const standing = standingOf(request, { signatures: signatures.get(id) ?? [], noes: noes.get(id) ?? [], told: about }, answer);
    if (standing === null) return [];
    const post = (reminder: number, words: (scene: ChatScene) => Words): Post[] => {
      const numberOf = (seat: number) => numberIn(members[seat]?.chat ?? null);
      const scene = { people, when, code: codes.get(story) as string, isNew, numberOf };
      let most: number = LIMITS.called;
      let made = words({ ...scene, most });
      while (contentOf(made).length > LIMITS.characters && most > 1) made = words({ ...scene, most: (most -= 1) });
      return [{ request: id, state: standing.state, reminder, words: made, from: reminder === 0 ? standing.from : null }];
    };
    if (!states.has(standing.state)) return post(0, standing.words);
    const reminder = isClockRight ? reminderFor(request, about, standing.state, when) : null;
    return reminder === null ? [] : post(reminder.number, (scene) => reminderWords(request, reminder.isForBackup, scene));
  });
  return [...alarms, ...posts];
}
