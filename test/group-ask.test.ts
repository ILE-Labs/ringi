// What a request has to say before anybody hears of it, and what whoever asks has to see first.

import assert from "node:assert/strict";
import { test } from "node:test";

import { paidBefore, beforeAsking } from "../src/group/index.ts";
import type { Wish } from "../src/group/answer.ts";
import { LIMITS } from "../src/group/limits.ts";
import { nameOf } from "../src/group/path.ts";
import type { OutPoint } from "../src/engine/index.ts";
import { singleKey } from "./build.ts";
import { CKB, PAYEE, addressOf } from "./chain.ts";
import { cellAt, itemAs, requestContent } from "./group/items.ts";
import { eitherWay, hidingCells, notListing } from "./group/nodes.ts";
import { Ringi, Stage, people } from "./group/stage.ts";

const NOA = addressOf(singleKey(201));
const ckb = (amount: number): bigint => BigInt(amount) * CKB;
const WISH: Wish = { payee: addressOf(PAYEE), amount: ckb(100), link: null, corrects: null };

function group(...money: number[]) {
  const stage = new Stage();
  if (money.length > 0) stage.fund(...money);
  const [kai, lin, sam] = people(stage);
  const reasonOf = (ringi: Ringi, wish: Partial<Wish> = {}): string => {
    const answer = beforeAsking(ringi.known(), { ...WISH, ...wish });
    return answer.outcome === "can ask" ? "can ask" : `${answer.outcome}: ${answer.reason}`;
  };
  return { stage, kai, lin, sam, reasonOf };
}

test("a request starts at the oldest cell that both nodes list, also if it's young", () => {
  const { stage, kai } = group();
  const [old, young] = [stage.chain.pay({ lock: stage.settings.lock, shannons: ckb(200) }), stage.chain.pay({ lock: stage.settings.lock, shannons: ckb(300) })];
  const answer = kai.beforeAsking();
  assert.deepEqual(answer.first, old[0]);
  assert.deepEqual([answer.earlier, answer.same, answer.paidBefore, answer.askedBefore], [[], [], [], []]);
  assert.deepEqual([answer.now?.reason, answer.now?.block], ["money.too-new", stage.chain.tip + 23n], "it can be asked, and paid later");
  const isOld = (point: OutPoint): boolean => nameOf(point) === nameOf(old[0] as OutPoint);
  kai.nodes = () => [stage.says(), hidingCells(stage.says(), isOld)];
  assert.deepEqual(kai.beforeAsking().first, young[0]);
  stage.chain.mine(24);
  assert.equal(kai.beforeAsking().now, null);
});

test("asking takes both nodes, and money", () => {
  const { stage, kai, reasonOf } = group();
  assert.equal(reasonOf(kai), "can't: ask.no-money");
  const [one] = stage.fund(300);
  kai.nodes = () => [stage.says(), null];
  assert.equal(reasonOf(kai), "wait: ask.nodes");
  kai.nodes = () => [stage.says(), hidingCells(stage.says(), () => true)];
  assert.equal(reasonOf(kai), "wait: wait.nodes-apart");
  kai.nodes = () => [stage.says(), stage.says()];
  assert.deepEqual(kai.beforeAsking().first, one);
  // Tokens lie in cells of their own, and data does too: no payment spends those.
  const bare = new Stage();
  bare.chain.pay({ lock: bare.settings.lock, shannons: ckb(300), type: singleKey(9) }, { lock: bare.settings.lock, shannons: ckb(300), data: "0x01" });
  bare.chain.mine(24);
  assert.equal(reasonOf(bare.ringis[0] as Ringi), "can't: ask.no-money");
});

test("what couldn't be paid now can be asked for all the same, and it says why", () => {
  const { stage, kai } = group(300);
  const hall = kai.asks();
  const { now } = kai.beforeAsking({ amount: ckb(290) });
  assert.equal(now?.reason, "money.left-over");
  assert.equal(now?.block, null);
  assert.equal(kai.beforeAsking({ amount: ckb(9_000) }).now?.reason, "money.not-enough");
  assert.equal(kai.asks({ amount: ckb(9_000) }).content.amount, ckb(9_000));
  // A payment that spends the same cell is on its way, by what one of the nodes says.
  for (const nodes of eitherWay(stage.says(), notListing(stage.says(), () => true))) {
    kai.nodes = () => nodes;
    assert.equal(kai.beforeAsking({ corrects: hall.id }).now?.reason, "wait.on-its-way");
  }
});

test("nobody can ask for what could never be paid", () => {
  const { stage, kai, reasonOf } = group(300);
  assert.equal(reasonOf(kai, { payee: "ckt1nothing" }), "can't: payee.not-address");
  assert.equal(reasonOf(kai, { payee: addressOf(stage.settings.lock) }), "can't: payee.own");
  assert.equal(reasonOf(kai, { amount: 0n }), "can't: amount.zero");
  assert.equal(reasonOf(kai, { amount: ckb(60) }), "can't: amount.too-small");
});

test("every program that was let in and not taken out can ask, also without a key", () => {
  const stage = new Stage({ helpers: 1 });
  stage.fund(300);
  const [kai, lin, , helper] = people(stage) as [Ringi, Ringi, Ringi, Ringi];
  const outcome = (ringi: Ringi): string => {
    const answer = beforeAsking(ringi.known(), WISH);
    return answer.outcome === "can ask" ? answer.outcome : answer.reason;
  };
  assert.equal(outcome(helper), "can ask");
  const stranger = new Ringi(stage, 9, 1);
  stranger.hears(...stage.items.values());
  assert.equal(outcome(stranger), "ask.no-seat");
  kai.writes("removed", { key: lin.key, items: [] });
  assert.equal(outcome(lin), "ask.no-seat");
  const empty = new Ringi(stage, 1, 0);
  assert.equal(outcome(empty), "group.absent");
});

test("a program with as many items as the others take can't ask, nor sign", () => {
  const { stage, kai, lin } = group(300);
  const some = Array.from({ length: LIMITS.itemsOfKey }, (_, i) =>
    itemAs(0x1000 + i, lin.person, "refused", { request: "0".repeat(64) }, { group: stage.id }),
  );
  for (const ringi of [kai, lin]) ringi.hears(...some);
  const answer = beforeAsking(lin.known(), WISH);
  assert(answer.outcome === "can't" && answer.reason === "me.full");
  assert.deepEqual(kai.look().group.full, [lin.key]);
  const hall = kai.asks();
  const { offer } = lin.of(hall);
  assert(offer?.do === "wait" && offer.reason === "me.full", "nobody would hear of its signature");
  assert.equal(kai.of(hall).offer?.do, "build");
});

test(`"the same, or one more?" is asked for every other request that one payment would end too, whatever became of it`, () => {
  const { stage, kai, lin, sam } = group(500);
  const first = kai.asks();
  const second = kai.asks({ corrects: first, amount: ckb(110) });
  const back = lin.asks({ amount: ckb(100) + 1n });
  lin.refuses(back);
  assert.deepEqual(sam.beforeAsking().same, [{ request: first.id }], "a version that was corrected can still land");
  assert.deepEqual(sam.beforeAsking({ amount: ckb(110) }).same, [{ request: second.id }]);
  assert.deepEqual(sam.beforeAsking({ amount: ckb(100) + 1n }).same, [{ request: back.id }], "and so can one that was taken back");
  assert.equal(sam.beforeAsking().oneMore, ckb(100) + 2n, "the next one that nobody has");
  assert.equal(sam.beforeAsking({ amount: ckb(110) }).oneMore, ckb(110) + 1n);
  assert.deepEqual(sam.beforeAsking({ payee: NOA }).same, []);
  void stage;
});

test(`"the same, or one more?" isn't asked any more once that one has landed, and not one block earlier`, () => {
  const { stage, kai, lin, sam } = group(500);
  const hall = kai.asks();
  for (const ringi of [lin, sam]) ringi.signs(hall);
  kai.sends();
  stage.land(23);
  assert.deepEqual(kai.beforeAsking().same, [{ request: hall.id }]);
  stage.chain.mine(1);
  assert.deepEqual([kai.beforeAsking().same, kai.beforeAsking().oneMore], [[], ckb(100) + 1n]);
});

test(`"the same, or one more?" is asked for a correction too, and for a payment that its path has seen already`, () => {
  const { stage, kai, lin, sam } = group(500);
  const lamps = kai.asks({ payee: NOA, amount: ckb(70) });
  const hall = lin.asks();
  for (const ringi of [lin, sam]) ringi.signs(hall);
  assert.deepEqual(kai.beforeAsking({ corrects: lamps.id }).same, [{ request: hall.id }]);
  kai.sends();
  const [payment] = stage.land();
  assert.equal(kai.of(hall).state, "landed");
  // Corrected to the same, Kai's request would read "landed" at once, though nobody has paid it.
  const { same, oneMore } = kai.beforeAsking({ corrects: lamps.id });
  assert.deepEqual([same, oneMore], [[{ payment }], ckb(100) + 1n]);
  assert.equal(kai.beforeAsking({ corrects: lamps.id, amount: ckb(100) - 1n }).oneMore, ckb(100) + 1n, "nor would one more");
  assert.deepEqual(kai.beforeAsking().same, [], "a new one starts behind it");
});

test(`"the same, or one more?" isn't asked for the earlier versions of the same request`, () => {
  const { kai } = group(500);
  const hall = kai.asks();
  assert.deepEqual(kai.beforeAsking({ corrects: hall.id }).same, []);
});

test("a correction is only for the program that asked, and names every version that it knows of", () => {
  const { kai, lin, reasonOf } = group(500);
  const first = kai.asks({}, []);
  const second = kai.asks({ corrects: first }, []);
  const third = kai.asks({ corrects: second });
  assert.deepEqual(third.content.earlier, [first.id, second.id].sort());
  // Kai's folder has lost the one in between, and the last one still names it. Nobody else has it either.
  kai.items.delete(second.id);
  assert.equal(reasonOf(kai, { corrects: third.id }), "wait: wait.version");
  kai.hears(second);
  const fourth = kai.asks({ corrects: first });
  assert.deepEqual(fourth.content.earlier, [first.id, second.id, third.id].sort());
  assert.equal(reasonOf(lin, { corrects: fourth.id }), "can't: ask.not-own");
  assert.equal(reasonOf(kai, { corrects: "0".repeat(64) }), "can't: ask.not-own");
});

test("a correction starts where the version before did, and stays on its path", () => {
  const { stage, kai, lin, sam } = group(500, 300);
  const [lamps, hall] = [kai.asks({ payee: NOA, amount: ckb(70) }), kai.asks()];
  for (const ringi of [lin, sam]) ringi.signs(lamps);
  kai.sends();
  stage.land();
  assert.notDeepEqual(kai.beforeAsking().first, hall.content.first, "a new one starts with the oldest cell there is");
  const again = kai.asks({ corrects: hall, amount: ckb(90) });
  assert.deepEqual(again.content.first, hall.content.first);
  assert.equal(lin.of(again).offer?.do, "build");
});

test("a correction waits while the nodes have the request at different places", () => {
  const { stage, kai, lin, sam, reasonOf } = group(500, 300);
  const [lamps, hall] = [kai.asks({ payee: NOA, amount: ckb(70) }), kai.asks()];
  for (const ringi of [lin, sam]) ringi.signs(lamps);
  kai.sends();
  stage.land(3);
  for (const nodes of eitherWay(stage.says(), stage.says(stage.chain.tip - 4n))) {
    kai.nodes = () => nodes;
    assert.equal(reasonOf(kai, { corrects: hall.id, amount: ckb(90) }), "wait: wait.nodes-apart");
  }
  kai.nodes = () => [stage.says(), stage.says()];
  assert.deepEqual(kai.beforeAsking({ corrects: hall.id, amount: ckb(90) }).first, hall.content.first);
});

test("a correction starts with the oldest cell once that path has ended, and not a block earlier", () => {
  const { stage, kai } = group(500, 300);
  const hall = kai.asks();
  const [first, second] = stage.cells as [OutPoint, OutPoint];
  const payment = stage.paysByHand([first], { lock: singleKey(201), shannons: ckb(500) });
  kai.byHand.push(payment);
  stage.land(23);
  const early = kai.beforeAsking({ corrects: hall.id, amount: ckb(90) });
  assert.deepEqual([early.first, early.now?.reason], [first, "wait.ended"]);
  stage.chain.mine(1);
  assert.deepEqual([kai.of(hall).state, kai.beforeAsking({ corrects: hall.id }).first], ["over", second]);
  // As long as nobody has said what that payment was, it may have been for this very request.
  kai.byHand.length = 0;
  assert.deepEqual(kai.beforeAsking({ corrects: hall.id }).first, first);
});

test("a correction comes too late once anything has paid it", () => {
  const { stage, kai, lin, sam, reasonOf } = group(500);
  const hall = kai.asks();
  for (const ringi of [lin, sam]) ringi.signs(hall);
  kai.sends();
  stage.land(0);
  assert.equal(reasonOf(kai, { corrects: hall.id }), "can't: ask.paid");
});

test("whoever asks sees every payment to this address, whoever made it and whatever for", () => {
  const { stage, kai, lin, sam } = group(500);
  const hall = kai.asks();
  for (const ringi of [lin, sam]) ringi.signs(hall);
  kai.sends();
  const [one] = stage.land(5);
  const two = stage.paysByHand(stage.cells, { lock: PAYEE, shannons: ckb(80) }, { lock: PAYEE, shannons: ckb(70) }, { lock: stage.settings.lock, shannons: ckb(200) });
  stage.land(2);
  const { paidBefore: seen } = kai.beforeAsking();
  assert.deepEqual(
    seen.map(({ payment, amount, depth, byBoth }) => [payment, amount, depth, byBoth]),
    [[two, ckb(150), 2n, true], [one, ckb(100), 8n, true]],
  );
  assert.deepEqual(paidBefore(kai.known(), addressOf(PAYEE)), seen);
  assert.deepEqual(paidBefore(kai.known(), NOA), []);
  assert.deepEqual(paidBefore(kai.known(), "no address"), []);
  kai.nodes = () => [stage.says(), stage.says(stage.chain.tip - 4n)];
  assert.deepEqual(paidBefore(kai.known(), addressOf(PAYEE)).map(({ byBoth }) => byBoth), [false, true]);
});

test("whoever asks sees every request for the same payee or with the same link", () => {
  const { kai, lin, sam } = group(500);
  const link = "https://shop.example/bill/3";
  const both = kai.asks({ link, amount: ckb(90) });
  const same = lin.asks({ payee: NOA, link });
  const payee = lin.asks({ amount: ckb(95) });
  const neither = lin.asks({ payee: NOA, amount: ckb(75) });
  const found = beforeAsking(sam.known(), { ...WISH, link });
  assert(found.outcome === "can ask");
  const expected = [
    { request: both.id, samePayee: true, sameLink: true },
    { request: same.id, samePayee: false, sameLink: true },
    { request: payee.id, samePayee: true, sameLink: false },
  ].sort((a, b) => (a.request < b.request ? -1 : 1));
  assert.deepEqual(found.askedBefore, expected);
  assert(!found.askedBefore.some(({ request }) => request === neither.id));
  // Without a link in the wish, no link is the same.
  assert.equal(sam.beforeAsking().askedBefore.length, 2);
});
void [cellAt, requestContent];
