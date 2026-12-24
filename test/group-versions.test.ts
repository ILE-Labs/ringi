// Versions of one request that start from different money. An honest program starts a correction where the version
// before stands, or from other money once that path is over. But who asks can write what they like, and a program that
// was copied from an old folder has forgotten a version. Then there are two paths, and a payment on each could land.

import assert from "node:assert/strict";
import { test } from "node:test";

import type { Hex, OutPoint } from "../src/engine/index.ts";
import type { Request } from "../src/group/answer.ts";
import { beforeAsking } from "../src/group/index.ts";
import type { Item } from "../src/group/items.ts";
import { nameOf } from "../src/group/path.ts";
import { singleKey } from "./build.ts";
import { CKB, PAYEE, addressOf, groupOf } from "./chain.ts";
import { requestContent } from "./group/items.ts";
import { eitherWay, hidingCells, withPayment } from "./group/nodes.ts";
import { hashOf, outputs } from "./group/past.ts";
import { Stage, people, type Ringi } from "./group/stage.ts";

const ckb = (amount: number): bigint => BigInt(amount) * CKB;

/** What a member is offered, with the block from which it goes on. */
const offered = ({ offer }: Request): readonly unknown[] =>
  offer?.do === "wait" ? [offer.reason, offer.block] : [offer?.do ?? null];

/** Two of three, with two cells. */
function group() {
  const stage = new Stage();
  const cells = stage.fund(500, 300) as [OutPoint, OutPoint];
  const [kai, lin, sam] = people(stage);
  /** What no honest program would write. */
  const strays = (first: OutPoint, earlier: readonly Item[], hearers?: readonly Ringi[]) =>
    kai.writes("request", requestContent({ amount: ckb(90), first, earlier: earlier.map(({ id }) => id).sort() }), hearers);
  /** The members pay the whole first cell to somebody, without Ringi, and say so. */
  const spendsFirst = (): Hex => {
    const payment = stage.paysByHand([cells[0]], { lock: singleKey(201), shannons: ckb(500) });
    for (const ringi of stage.ringis) ringi.byHand.push(payment);
    return payment;
  };
  return { stage, cells, kai, lin, sam, strays, spendsFirst };
}

test("a correction that starts from other money isn't offered while the version before can still be paid", () => {
  const { stage, cells, kai, lin, sam, strays } = group();
  const one = kai.asks();
  for (const ringi of [lin, sam]) ringi.signs(one);
  lin.sends();
  const two = strays(cells[1], [one]);
  for (const ringi of [kai, lin, sam]) {
    assert.deepEqual([ringi.of(one).state, ringi.of(one).canStillLand], ["corrected", true]);
    assert.deepEqual([ringi.of(two).state, ...offered(ringi.of(two))], ["open", "wait.elsewhere", null]);
  }
  stage.land();
  assert.deepEqual([lin.of(one), lin.of(two)].map(({ state, paid }) => [state, paid?.version]), [["landed", one.id], ["landed", one.id]]);
  assert.equal(lin.beforeAsking().paidBefore.length, 1);
});

test("a correction that starts from other money isn't offered either if nobody has signed that one, as far as anybody here knows", () => {
  // What somebody signs in Neuron as the last one, or the only one, is seen only once it's sent.
  const { cells, kai, lin, strays } = group();
  const two = strays(cells[1], [kai.asks()]);
  assert.deepEqual(offered(lin.of(two)), ["wait.elsewhere", null]);
});

test("a correction that starts from other money is offered 24 blocks after the path before has ended, by both nodes", () => {
  const { stage, cells, kai, lin, sam, strays, spendsFirst } = group();
  const one = kai.asks();
  spendsFirst();
  const two = strays(cells[1], [one]);
  stage.land(5);
  const { tip } = stage.chain;
  assert.deepEqual(offered(lin.of(two)), ["wait.elsewhere", tip + 19n]);
  stage.chain.mine(18);
  assert.deepEqual(offered(lin.of(two)), ["wait.elsewhere", tip + 19n]);
  stage.chain.mine(1);
  assert.deepEqual(offered(lin.of(two)), ["build"]);
  lin.nodes = () => [stage.says(), null];
  assert.deepEqual(offered(lin.of(two)), ["wait.one-node", null]);
  lin.nodes = () => [stage.says(), stage.says()];
  for (const ringi of [lin, sam]) ringi.signs(two);
  // It takes both nodes to sign, but only one to send what's signed.
  sam.nodes = () => [null, stage.says()];
  assert.equal(sam.sends().length, 1);
  stage.land();
  assert.equal(kai.of(two).state, "landed");
});

test("a correction that starts from other money is offered once the first cell of the one before was missing for 24 blocks, by this program's own count", () => {
  const { stage, cells, kai, lin, sam, strays } = group();
  const one = kai.asks();
  const without = () => hidingCells(stage.says(), (point) => nameOf(point) === nameOf(cells[0]));
  for (const ringi of stage.ringis) ringi.nodes = () => [without(), without()];
  const since = stage.chain.tip;
  assert.deepEqual(offered(lin.of(one)), ["wait.gone", since + 24n]);
  const two = strays(cells[1], [one]);
  stage.chain.mine(10);
  assert.deepEqual(offered(lin.of(two)), ["wait.elsewhere", since + 24n]);
  // Sam's computer was off. It counts from now on.
  assert.deepEqual(offered(sam.of(two)), ["wait.elsewhere", since + 34n]);
  stage.chain.mine(14);
  assert.deepEqual([offered(lin.of(two)), offered(sam.of(two))], [["build"], ["wait.elsewhere", since + 34n]]);
  // The cell comes back, and so does what stands in the way.
  lin.nodes = () => [without(), stage.says()];
  assert.deepEqual(offered(lin.of(two)), ["wait.nodes-apart", null]);
  lin.nodes = () => [stage.says(), stage.says()];
  assert.deepEqual(offered(lin.of(two)), ["wait.elsewhere", null]);
});

test("a correction that starts from other money waits for the last of all the paths before it", () => {
  const { stage, cells, kai, lin, strays } = group();
  const [third] = stage.fund(400) as [OutPoint];
  const one = kai.asks();
  const two = strays(cells[1], [one]);
  const three = strays(third, [one, two]);
  // The older path ends later than the other one.
  const ends = [cells[1], cells[0]].map((cell, i) => {
    const payment = stage.paysByHand([cell], { lock: singleKey(201), shannons: ckb(i === 0 ? 300 : 500) });
    for (const ringi of stage.ringis) ringi.byHand.push(payment);
    stage.land(4);
    return stage.chain.tip - 4n;
  }) as [bigint, bigint];
  assert.equal(ends[1] - ends[0], 5n);
  assert.deepEqual(offered(lin.of(three)), ["wait.elsewhere", ends[1] + 24n]);
  stage.chain.mine(Number(ends[1] + 23n - stage.chain.tip));
  assert.deepEqual(offered(lin.of(three)), ["wait.elsewhere", ends[1] + 24n]);
  stage.chain.mine(1);
  assert.deepEqual(offered(lin.of(three)), ["build"]);
});

test("a correction that starts from other money says first what's the matter with its own path", () => {
  const { stage, cells, kai, lin, strays } = group();
  const two = strays(cells[1], [kai.asks()]);
  const payment = stage.paysByHand([cells[1]], { lock: singleKey(201), shannons: ckb(300) });
  for (const ringi of stage.ringis) ringi.byHand.push(payment);
  stage.land(0);
  const { tip } = stage.chain;
  assert.deepEqual(offered(lin.of(two)), ["wait.ended", tip + 24n]);
  stage.chain.mine(24);
  assert.deepEqual([lin.of(two).state, ...offered(lin.of(two))], ["open", "wait.elsewhere", null]);
});

test("a correction goes where the others can still be paid, and not to a cell that isn't there any more", () => {
  const { stage, cells, kai, lin, strays } = group();
  const [dropped] = stage.chain.pay({ lock: stage.settings.lock, shannons: ckb(400) }) as [OutPoint];
  const one = kai.asks({ first: dropped });
  const two = strays(cells[1], [one]);
  const again = { payee: addressOf(PAYEE), amount: ckb(80), link: null, corrects: two.id };
  const both = beforeAsking(kai.known(), again);
  assert(both.outcome === "can't" && both.reason === "ask.elsewhere");
  stage.chain.undo(1);
  stage.chain.mine(2);
  kai.look();
  const { first, now } = kai.beforeAsking(again);
  assert.deepEqual([first, now?.reason, now?.block], [cells[1], "wait.elsewhere", stage.chain.tip + 24n]);
  const three = kai.asks({ corrects: two, amount: ckb(80) });
  assert.equal(offered(lin.of(three))[0], "wait.elsewhere");

  // The other way round: the later version is the one whose cell has gone.
  const other = group();
  const [gone] = other.stage.chain.pay({ lock: other.stage.settings.lock, shannons: ckb(400) }) as [OutPoint];
  const older = other.kai.asks();
  const later = other.strays(gone, [older]);
  other.stage.chain.undo(1);
  other.stage.chain.mine(2);
  other.kai.look();
  assert.deepEqual(other.kai.beforeAsking({ ...again, corrects: later.id }).first, other.cells[0]);
});

test("two corrections that don't name each other are one request, and neither is called another one", () => {
  const { cells, kai, lin, strays } = group();
  const one = kai.asks();
  const both = [strays(cells[0], [one]), strays(cells[0], [one])];
  assert.notEqual(both[0]?.id, both[1]?.id);
  for (const each of both) {
    const { state, sameAs, story, offer } = lin.of(each);
    assert.deepEqual([state, sameAs, story, offer?.do], ["open", [], one.id, "build"]);
  }
  assert.deepEqual(lin.of(one).correctedBy, both.map(({ id }) => id).sort());
});

test("a correction that starts from other money is like any other if it only starts further on, on the same path", () => {
  const { stage, kai, lin, sam, strays } = group();
  const [hall, lamps] = [kai.asks(), kai.asks({ payee: addressOf(singleKey(201)), amount: ckb(70) })];
  for (const ringi of [lin, sam]) ringi.signs(lamps);
  kai.sends();
  const [payment] = stage.land();
  const two = strays({ tx_hash: payment as Hex, index: "0x1" }, [hall]);
  assert.deepEqual(offered(lin.of(two)), ["build"]);
});

test("a correction that starts from other money isn't over before every version is", () => {
  const { stage, cells, kai, lin, strays } = group();
  // Kai's program starts from the wrong cell first, and that one goes.
  const one = strays(cells[1], []);
  const two = strays(cells[0], [one]);
  const payment = stage.paysByHand([cells[0]], { lock: singleKey(201), shannons: ckb(500) });
  lin.byHand.push(payment);
  stage.land();
  assert.deepEqual([lin.of(two).state, ...offered(lin.of(two))], ["open", "wait.elsewhere", null]);
  // Kai corrects it, and the new version starts where the one stands that can still be paid.
  kai.byHand.push(payment);
  const three = kai.asks({ corrects: two });
  assert.deepEqual(three.content.first, cells[1]);
  assert.deepEqual(offered(lin.of(three)), ["build"]);
  const other = stage.paysByHand([cells[1]], { lock: singleKey(201), shannons: ckb(300) });
  for (const ringi of [kai, lin]) ringi.byHand.push(other);
  stage.land();
  assert.deepEqual([one, two, three].map((each) => lin.of(each).state), ["corrected", "corrected", "over"]);
});

test("of two payments from different money, the first on the chain has paid the request, whichever version it was for", () => {
  const { stage, cells, kai, strays } = group();
  const one = kai.asks();
  const two = strays(cells[1], [one]);
  const first = stage.paysByHand([cells[1]], { lock: PAYEE, shannons: ckb(90) });
  stage.land();
  stage.paysByHand([cells[0]], { lock: PAYEE, shannons: ckb(100) });
  stage.land();
  for (const each of [one, two]) assert.deepEqual([kai.of(each).paid?.payment, kai.of(each).paid?.version], [first, two.id]);
});

test("a payment that both nodes have counts before an older one that only one of them shows, for a version on another path", () => {
  const { stage, cells, kai, lin, sam, strays } = group();
  const one = kai.asks();
  for (const ringi of [lin, sam]) ringi.signs(one);
  const [sent] = lin.sends();
  strays(cells[1], [one]);
  const invented = {
    version: "0x0",
    cell_deps: [],
    header_deps: [],
    inputs: [{ since: "0x0", previous_output: cells[1] }],
    ...outputs([{ lock: PAYEE, shannons: ckb(90) }]),
  } as const;
  const block = stage.chain.tip;
  stage.land();
  for (const nodes of eitherWay(stage.says(), withPayment(stage.says(), stage.settings.lock, hashOf(1), invented, block))) {
    kai.nodes = () => nodes;
    assert.deepEqual([kai.of(one).state, kai.of(one).paid?.payment], ["landed", sent]);
  }
});

test("two versions of which neither knows of the other are both held up until whoever asked takes them back and asks anew", () => {
  const { stage, cells, kai, lin, sam, strays } = group();
  const one = kai.asks({}, []);
  const [two, other] = [strays(cells[0], [one]), strays(cells[1], [one])];
  stage.tellAll();
  for (const each of [two, other]) assert.deepEqual([lin.of(each).state, ...offered(lin.of(each))], ["open", "wait.elsewhere", null]);
  // One more version would only make it worse, wherever it started.
  const wish = { payee: addressOf(PAYEE), amount: ckb(90), link: null };
  for (const corrects of [one.id, two.id, other.id]) {
    const answer = beforeAsking(kai.known(), { ...wish, corrects });
    assert.deepEqual([answer.outcome, answer.outcome === "can ask" ? null : answer.reason], ["can't", "ask.elsewhere"]);
  }
  for (const each of [two, other]) kai.refuses(each);
  const { same, oneMore } = kai.beforeAsking(wish);
  assert.deepEqual(same, [two, other].map(({ id }) => ({ request: id })).sort((a, b) => (a.request < b.request ? -1 : 1)));
  const anew = kai.asks({ amount: oneMore });
  for (const ringi of [lin, sam]) ringi.signs(anew);
  sam.sends();
  stage.land();
  assert.deepEqual([one, two, other, anew].map((each) => lin.of(each).state), ["corrected", "taken back", "taken back", "landed"]);
});

test("two versions of which neither knows of the other aren't sent if both have enough signatures, from people who didn't know of each other's", () => {
  const stage = new Stage({ settings: groupOf("multisig-v2", 0, 2, [11, 12, 13, 14]) });
  const cells = stage.fund(500, 300, 200) as [OutPoint, OutPoint, OutPoint];
  const [kai, lin, sam, rui] = people(stage) as [Ringi, Ringi, Ringi, Ringi];
  const one = kai.asks();
  const spends = (cell: OutPoint, amount: number): void => {
    const payment = stage.paysByHand([cell], { lock: singleKey(201), shannons: ckb(amount) });
    for (const ringi of stage.ringis) ringi.byHand.push(payment);
  };
  spends(cells[0], 500);
  stage.land();
  // The request is over, and Kai asks anew: once from each of two copies of the same folder.
  const [two, other] = [cells[1], cells[2]].map((first, i) =>
    kai.writes("request", requestContent({ amount: ckb(90), first, earlier: [one.id] }), i === 0 ? [lin] : [sam, rui]),
  ) as [Item<"request">, Item<"request">];
  kai.items.delete(other.id);
  for (const ringi of [kai, lin]) ringi.signs(two, [kai, lin]);
  for (const ringi of [sam, rui]) ringi.signs(other, [sam, rui]);
  const { signing } = rui.of(other);
  assert.deepEqual([signing?.isComplete, signing?.heldBy, rui.look().send.length, rui.of(other).offer], [true, null, 1, null]);
  stage.tellAll();
  for (const [each, rival] of [[two, other], [other, two]] as const) {
    const { state, signing: now } = rui.of(each);
    assert.deepEqual([state, now?.isComplete, now?.heldBy], ["open", true, rui.of(rival).signing?.payment]);
    assert.deepEqual(offered(rui.of(each)), ["wait.elsewhere", null]);
  }
  assert.deepEqual([lin.look().send, rui.look().send], [[], []]);
  // Somebody spends what the first one needs. Then only one of them can land, and it's sent.
  spends(cells[1], 300);
  stage.land(3);
  assert.deepEqual([rui.of(other).signing?.heldBy, rui.of(other).offer, rui.look().send.length], [null, null, 1]);
});

test("a correction whose earlier version isn't here waits for that one, and goes on at once when it comes", () => {
  // Relays give out the newest first, so that's how it is after every long time away.
  const { kai, lin, sam } = group();
  const one = kai.asks({}, []);
  const two = kai.asks({ corrects: one, amount: ckb(90) });
  const three = kai.asks({ corrects: two, amount: ckb(80) });
  for (const ringi of [lin, sam]) {
    assert.deepEqual([ringi.of(three).state, ...offered(ringi.of(three))], ["open", "wait.version", null]);
    ringi.hears(one);
    assert.deepEqual(offered(ringi.of(three)), [ringi === lin ? "build" : "sign"]);
    ringi.signs(three);
  }
  assert.equal(kai.sends().length, 1);
});

test("a correction whose earlier version isn't here isn't signed by somebody who can't see that the other one starts from other money", () => {
  const stage = new Stage({ settings: groupOf("multisig-v2", 0, 1, [11, 12, 13]) });
  const cells = stage.fund(500, 300) as [OutPoint, OutPoint];
  const [kai, lin, sam] = people(stage);
  const one = kai.asks({}, [lin]);
  lin.signs(one, []);
  lin.sends();
  const two = kai.writes("request", requestContent({ amount: ckb(90), first: cells[1], earlier: [one.id] }));
  assert.deepEqual(offered(sam.of(two)), ["wait.version", null]);
  sam.hears(one);
  assert.deepEqual(offered(sam.of(two)), ["wait.elsewhere", null]);
  stage.land();
  assert.deepEqual([sam.of(one).state, sam.of(two).state, sam.beforeAsking().paidBefore.length], ["landed", "landed", 1]);
});

test("a correction whose earlier version isn't here isn't over either, because nobody knows whether that one can still be paid", () => {
  const { stage, kai, lin, spendsFirst } = group();
  const one = kai.asks({}, []);
  const two = kai.asks({ corrects: one });
  spendsFirst();
  stage.land();
  assert.deepEqual([kai.of(two).state, lin.of(two).state, ...offered(lin.of(two))], ["over", "open", "wait.version", null]);
  lin.hears(one);
  assert.equal(lin.of(two).state, "over");
});

test("a correction whose earlier version isn't here asks nobody what a payment was that this version may explain", () => {
  const { stage, kai, lin, sam } = group();
  const one = kai.asks({}, [lin]);
  for (const ringi of [kai, lin]) ringi.signs(one);
  const two = kai.asks({ corrects: one, amount: ckb(90) }, [sam]);
  lin.sends();
  stage.land();
  assert.deepEqual(offered(sam.of(two)), ["wait.version", null]);
  assert.deepEqual(sam.look().unexplained.map(({ named }) => named.map(({ reason }) => reason)), [["named.absent"]]);
  sam.hears(one);
  assert.deepEqual([sam.of(two).state, sam.look().unexplained], ["landed", []]);
});

test("a correction whose earlier version can't be read, or doesn't count any more, says so and waits", () => {
  const { kai, lin, sam } = group();
  const one = kai.asks({}, []);
  const two = kai.asks({ corrects: one });
  lin.hears({ id: one.id, key: one.key, time: one.time, group: one.group, type: "newer" });
  assert.deepEqual(offered(lin.of(two)), ["wait.version-newer", null]);
  // Lin asks, and Lin's program is taken out when Kai has only the second version.
  const [first, second] = [lin.asks({ amount: ckb(70) }, [sam])].flatMap((each) => [each, lin.asks({ corrects: each, amount: ckb(75) })]);
  assert(first !== undefined && second !== undefined);
  assert.deepEqual(offered(sam.of(second)), ["build"]);
  kai.writes("removed", { key: lin.key, items: [second.id] });
  assert.deepEqual(offered(sam.of(second)), ["wait.version-removed", null]);
});

test("a correction goes on if its earlier version is here and nobody could ever make a payment for that one", () => {
  const { cells, kai, lin } = group();
  const one = kai.writes("request", requestContent({ amount: ckb(60), first: cells[1] }));
  const two = kai.writes("request", requestContent({ first: cells[0], earlier: [one.id] }));
  assert.deepEqual(lin.look().ignored.map(({ id, reason }) => [id, reason]), [[one.id, "amount.too-small"]]);
  assert.deepEqual(offered(lin.of(two)), ["build"]);
});

test("a correction whose earlier version isn't here can't be corrected before that one has come, because nobody would sign for one more", () => {
  const { kai } = group();
  const one = kai.asks({}, []);
  const two = kai.asks({ corrects: one }, []);
  kai.items.delete(one.id);
  const answer = beforeAsking(kai.known(), { payee: addressOf(PAYEE), amount: ckb(80), link: null, corrects: two.id });
  assert.deepEqual([answer.outcome, answer.outcome === "can ask" ? null : answer.reason], ["wait", "wait.version"]);
});
