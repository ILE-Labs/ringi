// Versions of one request that start from different money. An honest program starts a correction where the version
// before stands, or from other money once that path is over. But who asks can write what they like, and a program that
// was copied from an old folder has forgotten a version. Then there are two paths, and a payment on each could land.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Hex, OutPoint } from "../src/engine/index.ts";
import type { Request } from "../src/group/answer.ts";
import { beforeAsking } from "../src/group/index.ts";
import type { Item } from "../src/group/items.ts";
import { nameOf } from "../src/group/path.ts";
import { singleKey } from "./build.ts";
import { CKB, PAYEE, addressOf, groupOf } from "./chain.ts";
import { requestContent } from "./group/items.ts";
import { hidingCells } from "./group/nodes.ts";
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

describe("a correction that starts from other money", () => {
  it("isn't offered while the version before can still be paid", () => {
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

  it("isn't offered either if nobody has signed that one, as far as anybody here knows", () => {
    // What somebody signs in Neuron as the last one, or the only one, is seen only once it's sent.
    const { cells, kai, lin, strays } = group();
    const two = strays(cells[1], [kai.asks()]);
    assert.deepEqual(offered(lin.of(two)), ["wait.elsewhere", null]);
  });

  it("is offered 24 blocks after the path before has ended, by both nodes", () => {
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

  it("is offered once the first cell of the one before was missing for 24 blocks, by this program's own count", () => {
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

  it("is like any other if it only starts further on, on the same path", () => {
    const { stage, kai, lin, sam, strays } = group();
    const [hall, lamps] = [kai.asks(), kai.asks({ payee: addressOf(singleKey(201)), amount: ckb(70) })];
    for (const ringi of [lin, sam]) ringi.signs(lamps);
    kai.sends();
    const [payment] = stage.land();
    const two = strays({ tx_hash: payment as Hex, index: "0x1" }, [hall]);
    assert.deepEqual(offered(lin.of(two)), ["build"]);
  });

  it("isn't over before every version is", () => {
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
});

describe("two versions of which neither knows of the other", () => {
  it("are both held up until whoever asked takes them back and asks anew", () => {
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

  it("aren't sent if both have enough signatures, from people who didn't know of each other's", () => {
    const stage = new Stage({ settings: groupOf("multisig-v2", 0, 2, [11, 12, 13, 14]) });
    const [first, second] = stage.fund(500, 300) as [OutPoint, OutPoint];
    const [kai, lin, sam, rui] = people(stage) as [Ringi, Ringi, Ringi, Ringi];
    const one = kai.asks({}, [lin]);
    for (const ringi of [kai, lin]) ringi.signs(one, [kai, lin]);
    // The other two get only the correction, and it names what they don't have.
    const two = kai.writes("request", requestContent({ amount: ckb(90), first: second, earlier: [one.id] }), [sam, rui]);
    for (const ringi of [sam, rui]) ringi.signs(two, [sam, rui]);
    const { signing } = rui.of(two);
    assert.deepEqual([signing?.isComplete, signing?.heldBy, rui.look().send.length, rui.of(two).offer], [true, null, 1, null]);
    stage.tellAll();
    const other = lin.of(one).signing?.payment;
    for (const ringi of [lin, rui]) {
      const { state, signing: now } = ringi.of(two);
      assert.deepEqual([state, now?.isComplete, now?.heldBy, ringi.look().send], ["open", true, other, []]);
      assert.deepEqual(offered(ringi.of(two)), ["wait.elsewhere", null]);
    }
    // Somebody spends what the first one needs. Then only one of them can land, and it's sent.
    const payment = stage.paysByHand([first], { lock: singleKey(201), shannons: ckb(500) });
    for (const ringi of stage.ringis) ringi.byHand.push(payment);
    stage.land(3);
    assert.deepEqual([rui.of(two).signing?.heldBy, rui.of(two).offer, rui.look().send.length], [null, null, 1]);
  });
});
