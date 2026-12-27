// What the page says of groups whose history chance has written (`group/world.ts`). The rules work out answers there that
// nobody has thought of, so nobody has looked at the sentences that come of them. More of them: RINGI_GROUPS=500
// RINGI_SEED=1000. One of them again: RINGI_GROUPS=1 and its number.

import assert from "node:assert/strict";
import { test } from "node:test";

import type { Answer, Request } from "../src/group/answer.ts";
import type { Card, Seal, View } from "../src/program/calls.ts";
import { plain } from "../src/words/group/text.ts";
import { AT, MINUTE } from "./group/items.ts";
import type { Ringi } from "./group/stage.ts";
import { World } from "./group/world.ts";
import { Random } from "./random.ts";
import { FACTS, fileFor } from "./screens/answers.ts";
import { homeText, openedText, viewFor } from "./screens/text.ts";

const GROUPS = Number(process.env["RINGI_GROUPS"] ?? 40);
/** In number 66 the page once said that nobody had asked for a payment yet, and somebody had. */
const FIRST = Number(process.env["RINGI_SEED"] ?? 66);

const isOffered = ({ offer }: Request): boolean => offer?.do === "sign" || offer?.do === "build";

/** Everybody whom these seals name. Whoever reads them is "you". */
const named = (seals: readonly Seal[]): string[] =>
  seals.flatMap(({ text }) => text.flatMap((part) => (typeof part === "string" ? (/\byour?\b/i.test(part) ? ["you"] : []) : [part.theirs])));

/** What this Ringi shows now: the first page, and every request opened. */
function pagesOf(ringi: Ringi, random: Random) {
  const { stage } = ringi;
  const answer = ringi.look();
  const now = Math.max(stage.now, AT + 10_000 * Number(stage.chain.tip)) + MINUTE;
  const own = new Set([...stage.items.values()].flatMap((item) => (item.type === "request" && item.key === ringi.key ? [item.id] : [])));
  const sent = new Map(answer.send.filter(() => random.chance(0.5)).map(({ payment }) => [payment, now]));
  // Files that were put into "Sign here" at some time, for what's offered now or for something else.
  const atNeuron = answer.requests.filter(() => random.chance(0.3)).map(({ id, offer, signing }) => {
    const right = offer?.do === "sign" ? offer.payment : signing?.payment;
    return { ...fileFor(1), request: id, ...(right !== undefined && random.chance(0.7) ? { payment: right } : {}) };
  });
  const facts = { ...FACTS, answer, looked: now, heard: now, own, sent, atNeuron };
  const home = viewFor({ answer, facts, open: null, now });
  const opened = answer.requests.map((request) => ({ request, page: viewFor({ answer, facts, open: request.id, now }).opened ?? assert.fail("it can't be opened") }));
  return { answer, home, opened };
}

function checkHome(answer: Answer, { alarms, blocks }: View, hasRequest: boolean): void {
  const cards = blocks.flatMap(({ kind, cards: all }) => all.map((card) => ({ kind, card })));
  const cardOf = new Map<string, { kind: string; card: Card }>(cards.map((each) => [each.card.request, each]));
  assert.equal(cardOf.size, cards.length, "a request stands there twice");
  assert.equal(alarms.length, answer.unexplained.length, "the payments that nothing explains");
  for (const story of new Set(answer.requests.map((each) => each.story))) {
    assert.ok(answer.requests.some((each) => each.story === story && cardOf.has(each.id)), "a request isn't there at all");
  }
  let waits = alarms.length;
  for (const request of answer.requests) {
    const { id, paid, turn, signing, state } = request;
    const its = cardOf.get(id);
    if (its === undefined) continue;
    const { kind, card } = its;
    const text = card.notes.map(plain).join("\n");
    const isTheirs = turn?.me === "asked" && isOffered(request) && paid === null;
    if (isTheirs) waits += 1;
    if (isTheirs) assert.deepEqual([kind, card.button], ["yours", "Check and sign"], "it's their turn");
    if (card.button === "Check and sign") assert.ok(isOffered(request) && paid === null && state === "open", "it can't be signed");
    assert.equal(card.isLanded, paid?.isSettled === true, "the check mark");
    assert.equal(/^Landed /m.test(text), paid?.isSettled === true, `landed: ${text}`);
    assert.equal(kind === "landed", paid !== null, "among those that landed");
    assert.deepEqual(named(card.seals), [...new Set(named(card.seals))], `somebody stands there twice: ${card.seals.map((seal) => plain(seal.text)).join(", ")}`);
    if (signing?.isComplete === true) assert.doesNotMatch(card.seals.map((seal) => plain(seal.text)).join("\n"), /backup|turn/, "nobody has to sign any more");
    // Two that say "Landed", and only one payment.
    const twins = answer.requests.filter((other) => other.story !== request.story && other.paid !== null && other.paid.payment === paid?.payment && cardOf.has(other.id));
    assert.equal(/^One payment was for /m.test(text), twins.length > 0, `paid with one payment: ${text}`);
  }
  const [yours] = blocks;
  if (yours?.cards.length !== 0) return;
  if (yours.note.startsWith("Nobody has asked")) assert.ok(!hasRequest, "somebody has asked");
  if (yours.note.startsWith("Nothing waits")) assert.equal(waits, 0, "something waits");
}

function checkOpened({ group, me }: Answer, request: Request, page: NonNullable<View["opened"]>): void {
  const { paid, signing, refusals, state } = request;
  const says = page.says.map(({ text }) => plain(text));
  // Whoever has to check and sign goes straight to the payment. Everybody else needs to know how it stands.
  assert.ok(says.length > 0 || page.can.sign, "it says nothing");
  for (const each of says) assert.match(each, /[.”?]$/, "half a sentence");
  assert.equal(page.can.sign, isOffered(request) && paid === null, "whether it can be signed");
  assert.deepEqual(named(page.seals), [...new Set(named(page.seals))], "somebody stands there twice");
  if (signing?.isComplete === true && paid === null && state === "open") assert.match(plain(page.heading), /^(Sent|Enough have signed)$/);
  // Whoever can sign it reads who has said no.
  if (!page.can.sign) return;
  for (const { seat, counts } of refusals) {
    const who = seat === me.seat ? "You" : (group.members.find((each) => each.seat === seat)?.name ?? "");
    if (seat === me.seat && !counts) continue;
    assert.ok(says.some((each) => each.startsWith(who) && each.includes("said no")), `nobody reads that ${who} said no`);
  }
}

/** Every text of a view, its own words and somebody's. */
const textsIn = (value: unknown): string[] =>
  typeof value === "string" ? [value] : typeof value === "object" && value !== null ? Object.values(value).flatMap(textsIn) : [];

/** What has to come up, each at least once. */
const TOLD = [
  ...["Landed", "Taken back", "Corrected", "Refused", "Over", "can still land", "One payment was for"],
  ...["Signed this already?", "also said no", "is the backup", "Somebody has to look", "Another version", "Don't sign"],
];

test("in groups whose history chance has written, the page says nothing that isn't so", () => {
  const told = new Set<string>();
  for (let seed = FIRST; seed < FIRST + GROUPS; seed++) {
    const random = new Random(seed + 5_000_000);
    const world = new World(new Random(seed));
    for (const steps of [10, 20, 30, 40, "the end"] as const) {
      // At the end it gets quiet, and everybody does what they're asked for.
      if (steps === "the end") world.play();
      else world.storms(steps);
      for (const { ringi, name } of world.players) {
        const where = `group ${seed}, step ${steps}, ${name}`;
        const { answer, home, opened } = pagesOf(ringi, random);
        const text = [...homeText(home), ...opened.flatMap(({ page }) => openedText(page))].join("\n").replace(/[‹›]/g, "");
        try {
          checkHome(answer, home, [...ringi.items.values()].some(({ type }) => type === "request"));
          for (const { request, page } of opened) checkOpened(answer, request, page);
          for (const each of textsIn([home, opened.map(({ page }) => page)])) assert.doesNotMatch(each, /undefined|\bnull\b|NaN|Infinity|\[object|“”| {2}| [.,:]|-\d+ days?\b/);
        } catch (error) {
          throw new Error(`${where}: ${(error as Error).message}\n${text}`, { cause: error });
        }
        for (const each of TOLD) if (text.includes(each)) told.add(each);
      }
    }
  }
  // Groups in which nothing happens would prove nothing. A few of them can't show it all.
  if (GROUPS >= 40) assert.deepEqual(TOLD.filter((each) => !told.has(each)), [], "never said");
});
