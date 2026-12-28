// While a node is silent, or this computer has no network, nothing moves that was known before.

import assert from "node:assert/strict";
import { test } from "node:test";

import type { Answer, Request } from "../src/group/answer.ts";
import type { Block, View } from "../src/program/calls.ts";
import { stillKnown } from "../src/program/known.ts";
import { plain } from "../src/words/group/text.ts";
import { FACTS, KAI, LIN, RUI, SAM, answerFor, at, no, paid, request, signing, turn } from "./screens/answers.ts";
import { ALL, strange } from "./screens/scenes.ts";
import { silenced } from "./screens/silence.ts";
import { viewFor } from "./screens/text.ts";

const both = signing(4, [[KAI, at(10)], [LIN, at(11)]]);
const over = request(0x31, { state: "over", turn: null, missing: 0 });
const refused = request(0x32, { state: "refused", turn: null, refusals: [no(KAI, at(10), "Too much."), no(SAM, at(11), null)] });
const late = request(0x33, { state: "taken back", turn: null, takenBack: { seat: RUI, time: at(11), why: null }, canStillLand: true, signing: both });
const sending = request(0x34, { signing: both, missing: 0, turn: turn([], [SAM]) });
/** Sam said no first and signed after all, so only Lin's no counts. */
const again = request(0x35, { refusals: [no(SAM, at(9, "12:00"), null, false), no(LIN, at(10), null)], signing: signing(5, [[SAM, at(10)]]), missing: 1, turn: turn([[KAI, at(10)]]) });
const every = [...ALL, over, refused, late, sending, again];

const see = (answer: Answer | null): View => viewFor({ answer: answer ?? assert.fail(), facts: FACTS, open: null });
const places = ({ blocks }: View) => blocks.map(({ kind, cards }) => [kind, cards.map((card) => card.request)]);
const cardsIn = ({ blocks }: View, ...kinds: Block["kind"][]) => blocks.filter(({ kind }) => kinds.includes(kind));

test("nothing moves on the first page while one node is silent, or both, and nothing can be signed without any", () => {
  for (const seat of [KAI, LIN, SAM, RUI]) {
    const before = answerFor(seat, every);
    const one = stillKnown(before, silenced(before, 1), []);
    const none = stillKnown(one, silenced(before, 0), []);
    const stillNone = stillKnown(none, silenced(before, 0), []);
    for (const answer of [one, none, stillNone]) {
      assert.deepEqual(places(see(answer)), places(see(before)));
      assert.deepEqual(cardsIn(see(answer), "landed", "ended"), cardsIn(see(before), "landed", "ended"));
      assert.equal(see(answer).balance, see(before).balance);
      const signed = (view: View) => view.blocks.flatMap(({ cards }) => cards.flatMap(({ seals }) => seals.filter(({ kind }) => kind !== "asked" && kind !== "free")));
      assert.deepEqual(signed(see(answer)), signed(see(before)));
    }
    // Nothing but what's offered is different without a node, however long that takes.
    const said = (answer: Answer | null) => answer?.requests.map(({ offer: _, ...rest }) => rest);
    for (const answer of [none, stillNone]) assert.deepEqual(said(answer), said(before));
    assert.deepEqual(none?.requests.filter(({ offer }) => offer?.do === "sign" || offer?.do === "build"), []);
    assert.ok(see(none).blocks.flatMap(({ cards }) => cards).every(({ button }) => button === "Open"));
    // One node is enough to sign by: the rules say so.
    assert.deepEqual(one?.requests.map(({ offer }) => offer?.do === "sign" || offer?.do === "build"), before.requests.map(({ offer }) => offer?.do === "sign" || offer?.do === "build"));
    // When both answer again, only what they say counts.
    assert.equal(stillKnown(stillNone, before, []), before);
  }
});

test("a node that's behind the other one takes nothing off the chain", () => {
  const seen = paid(1, request(1).id, at(12, "14:01"), 3n, { byBoth: false, isSettled: false });
  const before = answerFor(LIN, [request(1, { paid: seen, turn: null, missing: 0 })], { nodes: { answered: 1, tip: 9n } });
  const behind = answerFor(LIN, [request(1)], { nodes: { answered: 1, tip: 8n } });
  const [now] = stillKnown(before, behind, [])?.requests ?? [];
  assert.deepEqual([now?.paid, now?.turn, now?.offer], [seen, null, null]);
  // Both of them say that it isn't there: the chain has taken it back.
  assert.equal(stillKnown(before, answerFor(LIN, [request(1)]), [])?.requests[0]?.paid, null);
});

test("without any node, what whoever asked says counts, and nothing more is concluded", () => {
  const before = answerFor(LIN, every);
  const now = (id: string, changes: Partial<Request>, reader: number = LIN): Request => {
    const said = answerFor(reader, every.map((each) => (each.id === id ? { ...each, ...changes } : each)));
    return stillKnown(answerFor(reader, every), silenced(said, 0), [])?.requests.find((each) => each.id === id) ?? assert.fail();
  };
  const [open] = ALL as [Request];
  const taken = { seat: RUI, time: at(12), why: null };
  assert.deepEqual([now(open.id, { takenBack: taken }).state, now(open.id, { takenBack: taken }).turn], ["taken back", null]);
  assert.equal(now(open.id, { correctedBy: [over.id] }).state, "corrected");
  const landed = every.find(({ state }) => state === "landed") ?? assert.fail();
  assert.equal(now(landed.id, { takenBack: taken }).state, "landed");
  // One more no may be one too many. Without the signatures nobody can say so: Sam's own doesn't count any more.
  const more = now(again.id, { refusals: [...again.refusals, no(KAI, at(12), null)] }, RUI);
  assert.deepEqual([more.state, more.turn, more.refusals.length, more.signing], ["open", null, 3, again.signing]);
  // Sam has signed since that no, and whatever Sam says now, the signature still counts.
  const counted = (...said: Request["refusals"]) => now(again.id, { refusals: [...again.refusals, ...said] }).refusals.map(({ counts }) => counts);
  assert.deepEqual(counted(no(KAI, at(12), null)), [false, true, true]);
  assert.deepEqual(counted(no(SAM, at(12), "Too much.", false)), [false, true, false]);
  assert.deepEqual(counted(), [false, true]);
  // The same holds for a signature on another payment for the same request.
  const elsewhere = request(0x36, { refusals: [no(SAM, at(9), null, false)], signing: signing(5, [[KAI, at(10)]]), turn: turn([[LIN, at(9)]], [SAM]) });
  const later = answerFor(LIN, [{ ...elsewhere, refusals: [...elsewhere.refusals, no(LIN, at(12), null)] }]);
  assert.deepEqual(stillKnown(answerFor(LIN, [elsewhere]), silenced(later, 0), [])?.requests[0]?.refusals.map(({ counts }) => counts), [false, true]);
  // By the rules it's refused, so they tell Rui nothing, not even to wait. The page says what's the matter all the same.
  assert.equal(more.offer, null);
  const { opened } = viewFor({ answer: { ...before, nodes: { answered: 0, tip: null }, requests: [more] }, facts: FACTS, open: again.id });
  assert.equal(plain(opened?.heading ?? []), "Nothing can be signed right now");
  // What came meanwhile may have been paid already.
  const fresh = stillKnown(before, silenced(answerFor(LIN, [...every, request(0x99)]), 0), [])?.requests.find(({ id }) => id === request(0x99).id);
  assert.deepEqual([fresh?.state, fresh?.turn], ["open", null]);
});

test("until a node has answered it's said what was asked for, and of nothing whose turn it is, or that it can't be paid any more", () => {
  const before = answerFor(LIN, every, { unexplained: [strange()] });
  const start = stillKnown(null, silenced(before, 0), []);
  assert.deepEqual([start.requests.map(({ id }) => id), start.unexplained], [before.requests.map(({ id }) => id), []]);
  for (const { state, turn } of start.requests) assert.ok(turn === null && state !== "refused", state);
  const { blocks } = viewFor({ answer: start, facts: { ...FACTS, looked: null, heard: null }, open: null });
  const shown = new Map(blocks.map((block) => [block.kind, block]));
  assert.deepEqual([shown.get("yours")?.cards.length, shown.get("landed"), shown.get("unknown")?.note], [0, undefined, "Ringi has just started and is still looking."]);
  const one = silenced(before, 1);
  assert.equal(stillKnown(null, one, []), one);
});

test("a payment that nothing explains stays on top without a network, until this member has explained it", () => {
  const before = answerFor(LIN, every, { unexplained: [strange()] });
  const silent = silenced(before, 0);
  assert.deepEqual(stillKnown(before, silent, [])?.unexplained, [strange()]);
  assert.deepEqual(stillKnown(before, silent, [strange().payment])?.unexplained, []);
  assert.ok(plain(see(stillKnown(before, silent, [])).alarms[0]?.text[0] ?? []).includes("no request here explained it"));
});
