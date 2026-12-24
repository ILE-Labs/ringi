// Where every request stands, and what's to be done: with real payments, real signatures, and a chain that can drop
// blocks. Kai, Lin and Sam are the first three members, and two of them have to sign, unless a test says otherwise.

import assert from "node:assert/strict";
import { test } from "node:test";

import type { Hex, OutPoint } from "../src/engine/index.ts";
import type { Offer, Request, ToSend } from "../src/group/answer.ts";
import { workOut } from "../src/group/index.ts";
import type { Item } from "../src/group/items.ts";
import { nameOf } from "../src/group/path.ts";
import { singleKey } from "./build.ts";
import { CKB, PAYEE, addressOf, groupOf } from "./chain.ts";
import { eitherWay, hidingCells, inOtherBlock, notListing, withPayment } from "./group/nodes.ts";
import { hashOf, outputs } from "./group/past.ts";
import { Ringi, Stage, people } from "./group/stage.ts";

const KIM = PAYEE;
const NOA = singleKey(201);
const ckb = (amount: number): bigint => BigInt(amount) * CKB;

/** An offer in a word: what to do, or why to wait, and until which block. */
const told = (offer: Offer | null): string | null =>
  offer === null ? null : offer.do !== "wait" ? offer.do : `${offer.reason}${offer.block === null ? "" : ` ${offer.block}`}`;
const seatsOf = (all: readonly { readonly seat: number }[] | undefined): number[] => (all ?? []).map(({ seat }) => seat);
/** What a screen says first of a request. */
const seen = ({ state, offer, missing }: Request): readonly [string, string | null, number] => [state, told(offer), missing];

/** Two of three, with this much money, in one cell for each amount. */
function group(...money: number[]): { stage: Stage; kai: Ringi; lin: Ringi; sam: Ringi } {
  const stage = new Stage();
  stage.fund(...money);
  const [kai, lin, sam] = people(stage);
  return { stage, kai, lin, sam };
}

test("a request is asked for, signed by two of three, sent, and lands", () => {
  const { stage, kai, lin, sam } = group(500, 500);
  const hall = kai.asks();
  assert.deepEqual(seen(lin.of(hall)), ["open", "build", 2]);
  assert.equal(lin.of(hall).signing, null);

  lin.signs(hall);
  const between = sam.of(hall);
  assert.deepEqual(seen(between), ["open", "sign", 1]);
  assert.deepEqual([seatsOf(between.signing?.signed), between.signing?.isComplete], [[1], false]);
  assert.deepEqual(seen(lin.of(hall)), ["open", null, 1], "Lin has signed");
  assert.deepEqual(lin.look().send, []);

  sam.signs(hall);
  const done = kai.of(hall);
  assert.deepEqual(seen(done), ["open", null, 0], "it only has to be sent");
  assert.deepEqual([seatsOf(done.signing?.signed), done.signing?.isComplete, done.signing?.heldBy], [[1, 2], true, null]);
  const [payment] = kai.sends();
  assert.equal(payment, done.signing?.payment);
  assert.deepEqual(stage.land(0), [payment]);

  const block = stage.chain.tip;
  for (const depth of [0n, 23n]) {
    if (depth > 0n) stage.chain.mine(23);
    const early = kai.of(hall);
    assert.deepEqual(seen(early), ["open", `wait.in-block ${block + 24n}`, 0]);
    assert.deepEqual([early.paid?.depth, early.paid?.byBoth, early.paid?.isSettled, early.turn], [depth, true, false, null]);
    assert.deepEqual(kai.look().send, []);
  }
  stage.chain.mine(1);
  const landed = kai.of(hall);
  assert.deepEqual(seen(landed), ["landed", null, 0]);
  assert.deepEqual([landed.paid?.payment, landed.paid?.block.number, landed.paid?.isSettled], [payment, block, true]);
  assert.deepEqual([seatsOf(landed.paid?.signed), landed.paid?.version, landed.paid?.together], [[1, 2], hall.id, []]);
});

test("a request goes on after another one has landed, with new signatures", () => {
  const { stage, kai, lin, sam } = group(500);
  const [hall, lamps] = [kai.asks(), kai.asks({ payee: addressOf(NOA), amount: ckb(70) })];
  lin.signs(lamps);
  for (const ringi of [lin, sam]) ringi.signs(hall);
  kai.sends();
  const [paid] = stage.land(3);
  const { tip } = stage.chain;
  const early = sam.of(lamps);
  // The money that came back is three blocks deep.
  assert.deepEqual(seen(early), ["open", `money.too-new ${tip + 21n}`, 2]);
  assert.deepEqual([early.signing, early.cameFirst?.payment], [null, paid], "what Lin signed can't land any more");
  stage.chain.mine(21);
  assert.deepEqual(seen(sam.of(lamps)), ["open", "build", 2]);
  for (const ringi of [sam, lin]) ringi.signs(lamps);
  lin.sends();
  stage.land();
  assert.equal(kai.of(lamps).state, "landed");
});

test("a request waits when there isn't enough money, and says so", () => {
  const { kai } = group(100, 100);
  const { offer } = kai.of(kai.asks({ amount: ckb(300) }));
  assert(offer?.do === "wait" && offer.reason === "money.not-enough");
  assert.equal(offer.amounts?.has, ckb(200));
});

const signed = () => {
  const all = group(500, 500);
  const hall = all.kai.asks();
  for (const ringi of [all.lin, all.sam]) ringi.signs(hall);
  return { ...all, hall };
};

test(`"landed" takes both nodes, with the payment in the same block`, () => {
  const { stage, kai, sam, hall } = signed();
  kai.sends();
  const [payment] = stage.land(30) as [Hex];
  const says = stage.says();
  kai.nodes = () => [null, says];
  assert.deepEqual(seen(kai.of(hall)), ["open", "wait.one-node", 0]);
  kai.nodes = () => [stage.says(stage.chain.tip - 31n), says];
  assert.deepEqual(seen(kai.of(hall)), ["open", `wait.in-block ${stage.chain.tip - 6n}`, 0], "the other one is behind");
  // The same payment in another block: one of the two is on a branch that will go.
  const past = says.past.map((each) => ({ ...each, block: { ...each.block, hash: payment } }));
  kai.nodes = () => [{ ...says, past }, says];
  assert.deepEqual(seen(kai.of(hall)), ["open", "wait.nodes-apart", 0]);
  assert.equal(kai.of(hall).paid?.byBoth, false);
  assert.equal(sam.of(hall).state, "landed");
});

test(`"landed" takes both nodes' word for the way there`, () => {
  const { stage, kai, lin, sam, hall } = signed();
  const lamps = kai.asks({ payee: addressOf(NOA), amount: ckb(70) });
  kai.sends();
  stage.land();
  for (const ringi of [lin, sam]) ringi.signs(lamps);
  kai.sends();
  stage.land();
  assert.equal(kai.of(lamps).state, "landed");
  // One of them leaves out the payment that came first. So nobody knows whether this one is on the request's path.
  const says = stage.says();
  kai.nodes = () => [says, { ...says, past: says.past.slice(1) }];
  assert.equal(kai.of(lamps).state, "open");
  assert.equal(kai.of(hall).state, "open");
});

test("a paid request is open again when the chain drops the block", () => {
  const { stage, kai, lin, hall } = signed();
  const [payment] = kai.sends();
  stage.land(3);
  assert.equal(kai.of(hall).paid?.payment, payment);
  stage.chain.undo(4);
  assert.deepEqual(seen(kai.of(hall)), ["open", null, 0]);
  assert.deepEqual(lin.look().send.map((each) => each.payment), [payment], "and anybody can send it once more");
});

test("one node can't make up that something has landed, only make everybody wait", () => {
  const { stage, kai, lin, sam } = group(500);
  const hall = kai.asks();
  for (const ringi of [lin, sam]) ringi.signs(hall);
  const { payment } = kai.of(hall).signing ?? {};
  const [first] = stage.cells;
  assert(first !== undefined);
  const invented = new Stage();
  const lie = invented.paysByHand([first], { lock: KIM, shannons: ckb(100) }, { lock: stage.settings.lock, shannons: ckb(399) });
  kai.nodes = () => {
    const honest = stage.says();
    return [withPayment(honest, stage.settings.lock, lie, invented.pool[0] as never, 1n), honest];
  };
  const before = kai.of(hall);
  assert.deepEqual(seen(before), ["open", "wait.nodes-apart", 0]);
  assert.deepEqual([before.paid?.payment, before.paid?.byBoth, before.paid?.isSettled], [lie, false, false]);
  // There's a payment with enough signatures, and it says why it isn't sent.
  assert.deepEqual([before.signing?.payment, before.signing?.heldBy], [payment, lie]);
  assert.deepEqual(kai.look().send, []);
});

test("whatever pays exactly what was asked for has paid it, whoever made it", () => {
  const { stage, kai } = group(500);
  const hall = kai.asks();
  const [first] = stage.cells;
  assert(first !== undefined);
  const change = { lock: stage.settings.lock, shannons: ckb(399) };
  const payment = stage.paysByHand([first], { lock: KIM, shannons: ckb(100) }, change);
  stage.land();
  const landed = kai.of(hall);
  assert.deepEqual(seen(landed), ["landed", null, 0]);
  assert.deepEqual([landed.paid?.payment, landed.paid?.signed], [payment, []]);
});

for (const [what, gives] of [
  ["a shannon more", { lock: KIM, shannons: ckb(100) + 1n }],
  ["a cell that holds something else too", { lock: KIM, shannons: ckb(100), type: singleKey(5) }],
  ["a cell with data", { lock: KIM, shannons: ckb(100), data: "0x00" }],
  ["somebody else", { lock: NOA, shannons: ckb(100) }],
] as const) {
  test(`"landed" isn't said of ${what}: a person has to look at that`, () => {
    const { stage, kai } = group(500);
    const hall = kai.asks();
    stage.paysByHand(stage.cells, gives, { lock: stage.settings.lock, shannons: ckb(300) });
    stage.land();
    assert.deepEqual(seen(kai.of(hall)), ["open", "explain", 2]);
  });
}

test("if several payments have paid a request, the first on the chain counts", () => {
  const { stage, kai } = group(500);
  const hall = kai.asks();
  const gives = [{ lock: stage.settings.lock, shannons: ckb(200) }, { lock: KIM, shannons: ckb(100) }];
  const first = stage.paysByHand(stage.cells, ...gives);
  stage.land();
  stage.paysByHand(stage.cells, ...gives.map((each) => ({ ...each, shannons: each.shannons - ckb(each.lock === KIM ? 0 : 100) })));
  stage.land();
  assert.equal(kai.of(hall).paid?.payment, first);
});

test("of versions that a payment pays alike, it has paid the one that was signed for, or else the latest", () => {
  const { stage, kai, lin, sam } = group(500);
  // Six times, because the ids are in no order: whichever is lower doesn't matter.
  const pairs = Array.from({ length: 6 }, (_, i) => {
    const one = kai.asks({ purpose: `Hall ${i}` });
    return [one, kai.asks({ corrects: one, purpose: `The large hall ${i}` })] as const;
  });
  stage.paysByHand(stage.cells, { lock: KIM, shannons: ckb(100) }, { lock: stage.settings.lock, shannons: ckb(400) });
  stage.land();
  for (const [one, two] of pairs) assert.deepEqual([one, two].map((each) => sam.of(each).paid?.version), [two.id, two.id]);

  const three = kai.asks({ payee: addressOf(NOA) });
  for (const ringi of [lin, sam]) ringi.signs(three);
  const four = kai.asks({ corrects: three, payee: addressOf(NOA), purpose: "Chairs" }, []);
  lin.sends();
  stage.land();
  assert.deepEqual([three, four].map((each) => kai.of(each).paid?.version), [three.id, three.id]);
});

test("one payment ends every request for the same payee and amount, and says which one was paid", () => {
  const { stage, kai, lin, sam } = group(500);
  // Two people ask at the same moment: neither can know.
  const [hall, chairs] = [kai.asks({}, []), lin.asks({ purpose: "Chairs" }, [])];
  const lamps = kai.asks({ payee: addressOf(NOA) }, []);
  stage.tellAll();
  assert.deepEqual([hall, chairs, lamps].map((each) => sam.of(each).sameAs), [[chairs.id], [hall.id], []]);
  for (const ringi of [kai, sam]) ringi.signs(chairs);
  assert.equal(sam.of(hall).offer?.do, "build", "the same payment, for the other request");
  sam.sends();
  stage.land();
  assert.deepEqual([hall, chairs, lamps].map((each) => sam.of(each).sameAs), [[], [], []]);
  for (const [request, together] of [[hall, []], [chairs, []]] as const) {
    const { state, paid } = sam.of(request);
    assert.equal(state, "landed");
    assert.equal(paid?.version, request.id);
    assert.deepEqual(paid?.together, [request === hall ? chairs.id : hall.id, ...together]);
  }
});

test("two requests for the same payee and amount aren't called the same if one payment may not end both", () => {
  const { stage, kai, lin, sam } = group(500, 300);
  const hall = kai.asks({}, []);
  // Sam asks later, when another payment has moved the money: from the oldest cell of that day.
  const lamps = kai.asks({ payee: addressOf(NOA), amount: ckb(70) });
  for (const ringi of [lin, sam]) ringi.signs(lamps);
  sam.sends();
  stage.land();
  const chairs = sam.asks({ purpose: "Chairs" }, []);
  assert.notDeepEqual(chairs.content.first, hall.content.first);
  stage.tellAll();
  assert.deepEqual([lin.of(hall).sameAs, lin.of(chairs).sameAs], [[], []]);
  // Neither is a version of one's own.
  const again = kai.asks({ corrects: hall, purpose: "Hall, with chairs" });
  assert.deepEqual(lin.of(again).sameAs, []);
});

test("a correction takes the place of the version before, and one payment ends them all", () => {
  const { stage, kai, lin, sam } = group(500);
  const first = kai.asks({ payee: addressOf(NOA) });
  lin.signs(first);
  const second = kai.asks({ corrects: first });
  assert.deepEqual(seen(sam.of(first)), ["corrected", null, 1]);
  assert.deepEqual([sam.of(first).correctedBy, sam.of(first).turn, sam.of(first).story], [[second.id], null, first.id]);
  assert.deepEqual([sam.of(second).story, sam.of(second).correctedBy], [first.id, []]);
  assert.deepEqual(seen(sam.of(second)), ["open", "build", 2]);
  for (const ringi of [lin, sam]) ringi.signs(second);
  kai.sends();
  stage.land();
  for (const version of [first, second]) {
    assert.deepEqual([kai.of(version).state, kai.of(version).paid?.version], ["landed", second.id]);
    assert.deepEqual(kai.of(version).paid?.together, []);
  }
});

test("a request names all its corrections, the latest last", () => {
  const { kai, lin } = group(500);
  const versions = [kai.asks()];
  for (let i = 1; i < 6; i++) versions.push(kai.asks({ corrects: versions[i - 1] as Item, amount: ckb(100 + i) }));
  const ids = versions.map(({ id }) => id);
  assert.notDeepEqual(ids, ids.toSorted(), "their ids are in no order");
  assert.deepEqual(versions.map((each) => lin.of(each).correctedBy), ids.map((_, i) => ids.slice(i + 1)));
});

test("a correction comes too late if the earlier version is paid already", () => {
  const { stage, kai, lin, sam } = group(500);
  const first = kai.asks({ payee: addressOf(NOA) });
  // Kai is offline: nobody hears of the correction.
  const second = kai.asks({ corrects: first }, []);
  for (const ringi of [lin, sam]) ringi.signs(first);
  sam.sends();
  stage.land();
  assert.deepEqual([kai.of(second).state, kai.of(second).paid?.version], ["landed", first.id]);
  stage.tellAll();
  assert.deepEqual([sam.of(second).state, sam.of(second).offer], ["landed", null]);
});

test("a correction isn't sent once it's known, and says that the earlier version can still land", () => {
  const { stage, kai, lin, sam } = group(500);
  const first = kai.asks({ payee: addressOf(NOA) });
  for (const ringi of [lin, sam]) ringi.signs(first, [lin, sam]);
  const second = kai.asks({ corrects: first }, []);
  assert.equal(sam.look().send.length, 1, "Sam doesn't know of it");
  stage.tellAll();
  for (const ringi of [kai, lin, sam]) {
    assert.deepEqual(ringi.look().send, []);
    assert.deepEqual([ringi.of(first).state, ringi.of(first).canStillLand], ["corrected", true]);
    assert.equal(ringi.of(second).canStillLand, false);
  }
});

test("a correction knows its first version, also when that one isn't here", () => {
  const { kai, lin } = group(500);
  const first = kai.asks({}, []);
  const second = kai.asks({ corrects: first, purpose: "Hall, two days" }, []);
  const third = kai.asks({ corrects: second, purpose: "Hall, three days" });
  assert.deepEqual(third.content.earlier, [first.id, second.id].sort());
  lin.hears(second);
  assert.equal(lin.of(third).story, first.id, "every version names it");
  assert.equal(lin.of(second).story, first.id);
  assert.deepEqual(seen(lin.of(third)), ["open", "wait.version", 2]);
});

/** Kai and Sam pay Noa by hand, while Kai's request for Kim is open. */
const byHand = (paid = ckb(70)) => {
  const all = group(500);
  const hall = all.kai.asks();
  const change = ckb(500) - paid - 1000n;
  const payment = all.stage.paysByHand(all.stage.cells, { lock: NOA, shannons: paid }, { lock: all.stage.settings.lock, shannons: change });
  return { ...all, hall, payment, paid };
};

test("a payment that nothing explains stops everything until somebody has said that it was by hand", () => {
  const { stage, kai, lin, sam, hall, payment, paid } = byHand();
  stage.land(24);
  const { unexplained, requests } = lin.look();
  assert.deepEqual(told(requests[0]?.offer ?? null), "explain");
  assert.deepEqual(requests[0]?.offer, { do: "explain", payments: [payment] });
  const { block, ...rest } = unexplained[0] ?? assert.fail();
  assert.deepEqual(rest, {
    payment,
    depth: 24n,
    byBoth: true,
    paid: [{ address: addressOf(NOA), amount: paid }],
    named: [],
    stops: [hall.id],
  });
  assert.equal(block.number, stage.chain.tip - 24n);
  // It's asked once, for all the requests that wait for it.
  const chairs = sam.asks({ first: hall.content.first, amount: ckb(90) }, []);
  assert.deepEqual(sam.look().unexplained.map(({ stops }) => stops), [[hall.id, chairs.id].sort()]);
  sam.items.delete(chairs.id);
  // Everybody decides that for themselves.
  lin.byHand.push(payment);
  assert.deepEqual(seen(lin.of(hall)), ["open", "build", 2]);
  assert.deepEqual(lin.look().unexplained, []);
  assert.deepEqual(seen(sam.of(hall)), ["open", "explain", 2]);
  lin.signs(hall);
  assert.deepEqual(seen(sam.of(hall)), ["open", "explain", 1], "also when somebody has signed");
  assert.deepEqual(seen(kai.of(hall)), ["open", "explain", 1]);
});

test("a payment that nothing explains isn't asked about when one node only says so, and the other one doesn't", () => {
  const { stage, lin, hall } = byHand();
  const honest = stage.says();
  stage.land(24);
  lin.nodes = () => [stage.says(), { ...honest, tip: stage.chain.tip }];
  assert.deepEqual(seen(lin.of(hall)), ["open", "wait.nodes-apart", 2]);
  assert.deepEqual(lin.look().unexplained, []);
});

test("a payment that nothing explains isn't asked about once nobody waits for it", () => {
  const { stage, kai, hall } = byHand();
  stage.land(24);
  assert.equal(kai.look().unexplained.length, 1);
  kai.refuses(hall);
  assert.deepEqual([kai.of(hall).state, kai.of(hall).refusals], ["taken back", []]);
  assert.deepEqual(kai.look().unexplained, []);
});

test("a payment that nothing explains isn't asked about either once another one has paid the request", () => {
  const { stage, kai, hall } = byHand();
  stage.land();
  assert.equal(kai.of(hall).offer?.do, "explain");
  stage.paysByHand(stage.cells, { lock: KIM, shannons: ckb(100) });
  stage.land(2);
  assert.deepEqual([kai.of(hall).state, kai.of(hall).paid?.isSettled, kai.look().unexplained], ["open", false, []]);
});

test("a payment that nothing explains may be for a correction that hasn't come yet: a signature alone explains nothing", () => {
  const { stage, kai, lin, sam } = group(500);
  const first = kai.asks();
  const second = kai.asks({ corrects: first, payee: addressOf(NOA) }, [lin]);
  const signature = lin.signs(second, [sam, kai]);
  kai.signs(second, [lin]);
  lin.sends();
  const [payment] = stage.land();
  // Sam has the first version, and Lin's signature for the second one. If that explained it, Sam would pay again.
  const { requests, unexplained } = sam.look();
  assert.deepEqual(told(requests[0]?.offer ?? null), "explain");
  assert.deepEqual(unexplained[0]?.payment, payment);
  assert.deepEqual(unexplained[0]?.named, [
    {
      reason: "named.absent",
      sentence: "The request that this was signed for isn't here yet.",
      request: second.id,
      signed: [{ seat: 1, signer: lin.signer, time: signature.time }],
    },
  ]);
  sam.hears(second);
  assert.deepEqual([sam.of(first).state, sam.of(second).state], ["landed", "landed"]);
  assert.deepEqual(sam.look().unexplained, []);
});

test("a payment that nothing explains isn't explained by another request for the same payee and amount", () => {
  const { stage, kai, lin, sam } = group(500);
  const first = kai.asks({ amount: ckb(200) });
  // Kai corrects it, and Sam asks for the same at the same moment. Nobody can know.
  const second = kai.asks({ corrects: first }, [lin]);
  const same = sam.asks({}, []);
  for (const ringi of [lin, kai]) ringi.signs(second, [lin, kai]);
  lin.sends();
  stage.land();
  // Sam's own request is paid by it. But was that all? The first version still looks open here.
  assert.equal(sam.of(same).state, "landed");
  assert.deepEqual(seen(sam.of(first)), ["open", "explain", 2]);
  assert.equal(sam.look().unexplained.length, 1);
});

test("a payment that nothing explains is explained by one signature with its request, though it took more: the last one comes later", () => {
  const { stage, kai, lin, sam } = group(500);
  const [hall, lamps] = [kai.asks(), kai.asks({ payee: addressOf(NOA), amount: ckb(70) })];
  lin.signs(hall);
  // The last signer's wallet sends the payment itself.
  sam.signs(hall, []);
  sam.sends();
  stage.land();
  assert.deepEqual(seatsOf(kai.of(hall).paid?.signed), [1]);
  assert.equal(kai.of(hall).state, "landed");
  assert.deepEqual(seen(kai.of(lamps)), ["open", "build", 2]);
});

test("a payment that nothing explains isn't explained by a signature that somebody made up, nor by a real one for something else", () => {
  const { stage, kai, lin, sam, hall, payment } = byHand();
  const { cells } = stage;
  const lamps = kai.asks({ payee: addressOf(NOA), amount: ckb(90) });
  const { signature } = lin.signs(lamps).content;
  stage.land();
  const signer = lin.signer as Hex;
  sam.writes("signature", { request: lamps.id, cells, payment, signer, signature: `0x${"5a".repeat(65)}` });
  lin.writes("signature", { request: lamps.id, cells, payment, signer, signature });
  assert.deepEqual(seen(kai.of(hall)), ["open", "explain", 2]);
  assert.deepEqual(kai.look().unexplained[0]?.named, [], "nor does it say that Lin has signed it");
});

test("a payment that nothing explains isn't put off by a signature with cells that nobody has ever seen", () => {
  const { stage, kai, lin, hall, payment } = byHand();
  stage.land();
  // Lin did sign it, and could make everybody wait for transactions that there aren't.
  const signature = stage.tools.sign(stage.tools.engine.messageOf(stage.settings, payment, 1), lin.signer as Hex);
  const cells = [{ tx_hash: hashOf(7), index: "0x0" as Hex }];
  lin.writes("signature", { request: hall.id, cells, payment, signer: lin.signer as Hex, signature });
  const { wanted, unexplained } = kai.look();
  assert.deepEqual([wanted, unexplained.map((each) => each.payment), seen(kai.of(hall))], [[], [payment], ["open", "explain", 2]]);
});

test("a payment that nothing explains says so when the request that was signed for doesn't count", () => {
  const { stage, kai, lin, sam } = group(500);
  const hall = kai.asks();
  const bad = sam.asks({ payee: addressOf(NOA), amount: ckb(70) });
  for (const ringi of [lin, sam]) ringi.signs(bad);
  lin.sends();
  stage.land();
  assert.equal(kai.of(bad).state, "landed");
  // Sam's computer was stolen, and Kai lets nothing of it count.
  kai.writes("removed", { key: sam.key, items: [] });
  const { unexplained } = kai.look();
  assert.deepEqual(seen(kai.of(hall)), ["open", "explain", 2]);
  assert.deepEqual(unexplained[0]?.named.map(({ reason, request }) => [reason, request]), [["counts.removed", bad.id]]);
  assert.deepEqual(seatsOf(unexplained[0]?.named[0]?.signed), [1, 2], "a signature proves itself, whoever sent it");
});

test("a payment that nothing explains isn't judged before the transactions are here that it takes", () => {
  const { stage, kai, lin, sam } = group(500);
  const [hall, lamps] = [kai.asks(), kai.asks({ payee: addressOf(NOA), amount: ckb(70) })];
  for (const ringi of [lin, sam]) ringi.signs(hall);
  sam.sends();
  stage.land();
  const without = () => {
    const answer = workOut({ ...kai.known(), transactions: new Map(), checked: new Map() });
    assert(answer.outcome === "worked out");
    assert.deepEqual(answer.wanted, [hall.content.first.tx_hash]);
    return seen(answer.requests.find(({ id }) => id === lamps.id) as Request);
  };
  assert.deepEqual(without(), ["open", "wait.transactions", 2]);
  assert.deepEqual(seen(kai.of(lamps)), ["open", "build", 2], "with them it goes on");
  // It isn't over either, though somebody has given away the rest.
  kai.byHand.push(stage.paysByHand(stage.cells, { lock: NOA, shannons: ckb(300) }));
  stage.land();
  assert.deepEqual(without(), ["open", "wait.transactions", 2]);
  assert.equal(kai.of(lamps).state, "over");
});

/** A payment by hand takes everything that the request could start from, and gives nothing back. */
const ended = (onTop: number) => {
  const all = group(500, 300);
  const hall = all.kai.asks();
  const [first] = all.stage.cells;
  assert(first !== undefined);
  const payment = all.stage.paysByHand([first], { lock: NOA, shannons: ckb(500) });
  all.stage.land(onTop);
  for (const ringi of [all.kai, all.lin]) ringi.byHand.push(payment);
  return { ...all, hall, payment };
};

test("a request is over 24 blocks after its path has ended, by both nodes, and not before somebody has looked at the payment", () => {
  const { stage, kai, lin, sam, hall } = ended(23);
  assert.deepEqual(seen(lin.of(hall)), ["open", `wait.ended ${stage.chain.tip + 1n}`, 2]);
  stage.chain.mine(1);
  assert.deepEqual(seen(lin.of(hall)), ["over", null, 2]);
  assert.equal(lin.of(hall).turn, null);
  assert.deepEqual(lin.missing, [], "its first cell was spent, and that isn't missing");
  lin.nodes = () => [stage.says(), null];
  assert.deepEqual(seen(lin.of(hall)), ["open", "wait.one-node", 2]);
  // It may have been for a correction of this very request. Asked anew, the request would have another path.
  assert.deepEqual(seen(sam.of(hall)), ["open", "explain", 2]);
  assert.equal(kai.of(hall).state, "over");
});

test("a request that was paid isn't over because one node has the payment for it in another block", () => {
  const { stage, kai, lin, sam } = group(500);
  const hall = kai.asks();
  for (const ringi of [lin, sam]) ringi.signs(hall);
  const [paid] = sam.sends() as [Hex];
  stage.land();
  // Then somebody gives the rest away, and the path is at its end.
  stage.paysByHand(stage.cells, { lock: NOA, shannons: ckb(300) });
  stage.land();
  assert.equal(lin.of(hall).state, "landed");
  for (const nodes of eitherWay(stage.says(), inOtherBlock(stage.says(), paid))) {
    lin.nodes = () => nodes;
    assert.deepEqual(seen(lin.of(hall)), ["open", "wait.nodes-apart", 0]);
  }
});

test("a request isn't over before both nodes have the payment that ended it, in the same block and as the only one", () => {
  const { stage, kai, hall, payment } = ended(24);
  const { lock } = stage.settings;
  const says = stage.says();
  const left = { version: "0x0", cell_deps: [], header_deps: [], inputs: [{ since: "0x0", previous_output: hall.content.first }], ...outputs([{ lock, shannons: ckb(200) }]) } as const;
  // One node shows it in another block, or beside an older one that has spent the same cell and left something.
  for (const lying of [inOtherBlock(says, payment), withPayment(says, lock, hashOf(1), left, stage.chain.tip - 26n)]) {
    for (const nodes of eitherWay(says, lying)) {
      kai.nodes = () => nodes;
      assert.deepEqual(seen(kai.of(hall)), ["open", "wait.nodes-apart", 2]);
    }
  }
  kai.nodes = () => [says, says];
  assert.equal(kai.of(hall).state, "over");
});

test("what's over can be asked for anew, from another cell", () => {
  const { stage, kai, lin, sam, hall } = ended(24);
  const again = kai.asks({ amount: ckb(100) + 1n });
  assert.deepEqual([again.content.first, again.content.earlier], [stage.cells[0], []]);
  assert.notDeepEqual(again.content.first, hall.content.first);
  for (const ringi of [lin, sam]) ringi.signs(again);
  kai.sends();
  stage.land();
  assert.deepEqual([kai.of(hall).state, kai.of(again).state], ["over", "landed"]);
});

/** The block with the money goes, and the request had started from it. */
const gone = () => {
  const stage = new Stage();
  stage.fund(300);
  const [dropped] = stage.chain.pay({ lock: stage.settings.lock, shannons: ckb(500) });
  const [kai, lin, sam] = people(stage);
  const hall = kai.asks({ first: dropped as never });
  const [money] = stage.chain.undo(1);
  stage.chain.mine(3);
  return { stage, kai, lin, sam, hall, money: money as never };
};

test("a request is over once its first cell was missing for 24 blocks, by both nodes", () => {
  const { stage, lin, hall } = gone();
  const { tip } = stage.chain;
  assert.deepEqual(seen(lin.of(hall)), ["open", `wait.gone ${tip + 24n}`, 2]);
  assert.deepEqual(lin.missing, [{ cell: hall.content.first, since: tip }]);
  stage.chain.mine(23);
  assert.deepEqual(seen(lin.of(hall)), ["open", `wait.gone ${tip + 24n}`, 2]);
  assert.deepEqual(lin.missing, [{ cell: hall.content.first, since: tip }], "it remembers since when");
  stage.chain.mine(1);
  assert.equal(lin.of(hall).state, "over");
  assert.equal(lin.missing.length, 1, "and still does");
});

test("how long a first cell is missing goes by the node that's further behind, and never by one of them alone", () => {
  const { stage, lin, hall } = gone();
  const { tip } = stage.chain;
  const [now, before] = [stage.says(), stage.says(tip - 2n)];
  lin.nodes = () => [null, now];
  assert.deepEqual(seen(lin.of(hall)), ["open", "wait.gone", 2]);
  assert.deepEqual(lin.missing, [], "one node's word isn't enough to begin with");
  lin.nodes = () => [now, before];
  lin.look();
  assert.deepEqual(lin.missing, [{ cell: hall.content.first, since: tip - 2n }]);
  lin.nodes = () => [null, stage.says()];
  stage.chain.mine(30);
  assert.deepEqual(seen(lin.of(hall)), ["open", "wait.one-node", 2]);
  assert.equal(lin.missing.length, 1, "a silent node changes nothing");
});

test("a request is open again as soon as one of the nodes has its first cell", () => {
  const { stage, lin, hall, money } = gone();
  lin.look();
  stage.chain.mine(20);
  const without = stage.says();
  stage.chain.block(money);
  lin.nodes = () => [without, stage.says()];
  assert.deepEqual(seen(lin.of(hall)), ["open", "wait.nodes-apart", 2]);
  assert.deepEqual(lin.missing, [], "the count begins anew");
  lin.nodes = () => [stage.says(), stage.says()];
  assert.deepEqual(seen(lin.of(hall)), ["open", `money.too-new ${stage.chain.tip + 24n}`, 2]);
});

/** Three of four have to sign. The request takes two of the three cells: the first one, and one of the others. */
const apart = () => {
  const stage = new Stage({ settings: groupOf("multisig-v2", 0, 3, [11, 12, 13, 14]) });
  stage.fund(150, 300, 300);
  const [kai, lin, sam, rui] = people(stage) as [Ringi, Ringi, Ringi, Ringi];
  const hall = kai.asks();
  /** They sign before they hear of anybody else, and their nodes don't list the second cell. */
  const signsWithoutSecond = (ringi: Ringi) => {
    const second = stage.cells[1] as OutPoint;
    ringi.nodes = () => {
      const says = hidingCells(stage.says(), (point) => nameOf(point) === nameOf(second));
      return [says, says];
    };
    const item = ringi.signs(hall, []);
    ringi.nodes = () => [stage.says(), stage.says()];
    return item.content.payment;
  };
  return { stage, kai, lin, sam, rui, hall, signsWithoutSecond };
};

test("of several payments for a request, the one with the most signatures counts", () => {
  const { stage, kai, lin, sam, rui, hall, signsWithoutSecond } = apart();
  const { payment: one } = kai.signs(hall, []).content;
  const other = signsWithoutSecond(lin);
  assert.equal(signsWithoutSecond(sam), other);
  assert.notEqual(one, other);
  stage.tellAll();
  for (const ringi of [kai, rui]) {
    const { signing, offer, missing } = ringi.of(hall);
    assert.deepEqual([signing?.payment, seatsOf(signing?.signed), missing], [other, [1, 2], 1]);
    assert(offer?.do === "sign", "Kai can sign this one too: only one of the two can land");
    assert.equal(offer.payment, other);
    assert.deepEqual(offer.cells, signing?.cells);
    assert.deepEqual(offer.request.first, hall.content.first);
  }
  assert.equal(lin.of(hall).offer, null);
});

test("of two payments with the same number of signatures, the one with the lower hash counts", () => {
  const { stage, kai, lin, sam, rui, hall, signsWithoutSecond } = apart();
  const payments = [kai.signs(hall, []).content.payment, signsWithoutSecond(lin)];
  stage.tellAll();
  for (const ringi of [kai, lin, sam, rui]) assert.equal(ringi.of(hall).signing?.payment, payments.toSorted()[0]);
});

test("a payment whose cells are gone doesn't count, and one that a node can't confirm is shown and not offered", () => {
  const { stage, kai, sam, hall } = apart();
  const { cells, payment } = kai.signs(hall).content;
  const second = cells[1] as OutPoint;
  const without = () => hidingCells(stage.says(), (point) => nameOf(point) === nameOf(second));
  sam.nodes = () => [without(), stage.says()];
  const between = sam.of(hall);
  assert.equal(between.signing?.payment, payment, "it can still land");
  assert.equal(between.offer?.do, "build", "but one of the nodes may have made that cell up");
  sam.nodes = () => [without(), without()];
  assert.deepEqual([sam.of(hall).signing, sam.of(hall).missing], [null, 3]);
  // Somebody spends the second cell by hand. The first one, where the path stands, is still there.
  stage.paysByHand([second], { lock: NOA, shannons: ckb(300) });
  stage.land();
  assert.deepEqual([kai.of(hall).signing, seen(kai.of(hall))], [null, ["open", "build", 3]]);
});

test("a payment that both nodes can confirm comes before one with more signatures that one of them can't", () => {
  const { stage, kai, lin, sam, rui, hall, signsWithoutSecond } = apart();
  const { payment, cells } = kai.signs(hall, []).content;
  assert.equal(lin.signs(hall, []).content.payment, payment);
  const other = signsWithoutSecond(sam);
  stage.tellAll();
  assert.equal(rui.of(hall).signing?.payment, payment);
  const second = cells[1] as OutPoint;
  const without = () => hidingCells(stage.says(), (point) => nameOf(point) === nameOf(second));
  for (const nodes of eitherWay(stage.says(), without())) {
    rui.nodes = () => nodes;
    const { signing, offer } = rui.of(hall);
    assert.deepEqual([signing?.payment, offer?.do, offer?.do === "sign" ? offer.payment : null], [other, "sign", other]);
  }
});

test("a signature counts only if it's the member's own, for this payment and for this request", () => {
  const { kai, lin, sam } = group(500);
  const [hall, lamps] = [kai.asks(), kai.asks({ payee: addressOf(NOA), amount: ckb(70) })];
  const right = lin.signs(hall, []).content;
  const other = lin.signs(lamps, []).content;
  const signer = lin.signer as Hex;
  sam.writes("signature", { ...right, signature: `0x${"5a".repeat(65)}` });
  sam.writes("signature", { ...right, signature: other.signature });
  sam.writes("signature", { ...right, signer: sam.signer as Hex });
  sam.writes("signature", { ...other, request: hall.id });
  sam.writes("signature", { ...right, request: lamps.id });
  for (const each of [hall, lamps]) {
    const { signing, missing, offer } = kai.of(each);
    assert.deepEqual([signing, missing, offer?.do], [null, 2, "build"]);
  }
  // Whoever passes it on, a signature proves itself.
  sam.writes("signature", right);
  assert.deepEqual([seatsOf(kai.of(hall).signing?.signed), kai.of(hall).missing], [[1], 1]);
  assert.deepEqual(kai.of(hall).signing?.signed.map((each) => each.signer), [signer]);
});

test("nobody can make the others wait for a transaction behind a cell that only one of the nodes shows", () => {
  const { stage, kai, lin, sam } = group(500);
  const hall = kai.asks();
  const made = { tx_hash: hashOf(9), index: "0x0" as Hex };
  const cells = [hall.content.first, made];
  const payment = hashOf(8);
  const signature = stage.tools.sign(stage.tools.engine.messageOf(stage.settings, payment, 2), sam.signer as Hex);
  sam.writes("signature", { request: hall.id, cells, payment, signer: sam.signer as Hex, signature });
  const says = stage.says();
  for (const nodes of eitherWay(says, { ...says, there: [...says.there, made] })) {
    lin.nodes = () => nodes;
    const answer = workOut(lin.known());
    assert(answer.outcome === "worked out");
    assert.deepEqual(seen(answer.requests[0] as Request), ["open", "build", 2]);
    assert(answer.wanted.includes(made.tx_hash), "it asks for it all the same: the other node may be behind");
  }
});

test("nobody is asked to sign first while there are signatures here that can't be checked yet", () => {
  const { kai, lin, sam } = group(500);
  const hall = kai.asks();
  lin.signs(hall);
  const answer = workOut({ ...sam.known(), transactions: new Map(), checked: new Map() });
  assert(answer.outcome === "worked out");
  assert.deepEqual(seen(answer.requests[0] as Request), ["open", "wait.transactions", 2]);
  assert.deepEqual(answer.wanted, [hall.content.first.tx_hash]);
  assert.deepEqual(seen(sam.of(hall)), ["open", "sign", 1]);
});

test("a payment that doesn't spend the cell where the path stands doesn't count", () => {
  const { stage, kai, sam, hall } = apart();
  const [, second, third] = stage.cells as [OutPoint, OutPoint, OutPoint];
  const request = { group: stage.settings, payee: hall.content.payee, amount: hall.content.amount, first: second };
  const cells = [second, third];
  const { payment, signature } = kai.signatureOn(request, cells);
  kai.writes("signature", { request: hall.id, cells, payment, signer: kai.signer as Hex, signature });
  assert.deepEqual([sam.of(hall).signing, seen(sam.of(hall))], [null, ["open", "build", 3]]);
});

test("a finished payment is sent also when only one of the nodes has all its cells", () => {
  const { stage, kai, lin, sam } = group(150, 300);
  const hall = kai.asks();
  for (const ringi of [lin, sam]) ringi.signs(hall);
  const second = stage.cells[1] as OutPoint;
  kai.nodes = () => [hidingCells(stage.says(), (point) => nameOf(point) === nameOf(second)), stage.says()];
  assert.equal(kai.sends().length, 1);
  assert.equal(stage.land().length, 1);
});

test("nothing new is offered while a payment for the same money is on its way", () => {
  const { stage, kai, lin, sam } = group(500);
  const [hall, lamps] = [kai.asks(), kai.asks({ payee: addressOf(NOA), amount: ckb(70) })];
  for (const ringi of [lin, sam]) ringi.signs(hall);
  // One of the nodes leaves out of its cells whatever a waiting payment spends.
  const [first] = stage.cells as [OutPoint];
  kai.nodes = () => [stage.says(), notListing(stage.says(), (point) => nameOf(point) === nameOf(first))];
  assert.deepEqual(seen(kai.of(lamps)), ["open", "wait.on-its-way", 2]);
  assert.deepEqual(seen(kai.of(hall)), ["open", null, 0], "its own payment is still there");
  assert.equal(kai.look().send.length, 1);
  // Hiding cells for ever makes nothing "over".
  stage.chain.mine(60);
  assert.deepEqual([kai.of(lamps).state, kai.of(hall).state, kai.missing], ["open", "open", []]);
});

test("a no refuses a request once those who are left aren't enough", () => {
  const { stage, kai, lin, sam } = group(500);
  const hall = kai.asks();
  const no = lin.refuses(hall, "Too expensive");
  const one = sam.of(hall);
  assert.equal(one.state, "open");
  assert.deepEqual(one.refusals, [{ seat: 1, signer: lin.signer, time: no.time, why: "Too expensive", counts: true }]);
  sam.refuses(hall);
  for (const ringi of [kai, lin, sam]) assert.deepEqual([ringi.of(hall).state, ringi.of(hall).turn], ["refused", null]);
  assert.equal(kai.of(hall).offer, null, "there's nothing left to do for Kai");
  // Both of the others can think again.
  assert.equal(lin.of(hall).offer?.do, "build");
  lin.signs(hall);
  const again = sam.of(hall);
  assert.deepEqual([again.state, again.missing, again.refusals.map(({ counts }) => counts)], ["open", 1, [false, true]]);
  sam.signs(hall);
  sam.sends();
  stage.land();
  assert.equal(kai.of(hall).state, "landed");
});

test("a no is enough from somebody who has to sign", () => {
  const stage = new Stage({ settings: groupOf("multisig-v2", 1, 2, [11, 12, 13, 14]) });
  stage.fund(500);
  const [kai, lin, sam] = people(stage);
  const hall = lin.asks();
  sam.refuses(hall);
  assert.equal(lin.of(hall).state, "open");
  kai.refuses(hall);
  assert.equal(lin.of(hall).state, "refused");
});

test("a no doesn't count while the same member's signature can still land, and counts again when it can't", () => {
  const { stage, kai, lin, sam } = group(500);
  const [hall, lamps] = [kai.asks(), kai.asks({ payee: addressOf(NOA), amount: ckb(70) })];
  lin.signs(hall);
  const no = lin.refuses(hall, "I was wrong");
  const { state, refusals, missing } = sam.of(hall);
  assert.deepEqual([state, missing, refusals], ["open", 1, [{ seat: 1, signer: lin.signer, time: no.time, why: "I was wrong", counts: false }]]);
  for (const ringi of [kai, sam]) ringi.signs(lamps);
  kai.sends();
  stage.land();
  assert.deepEqual([sam.of(hall).missing, sam.of(hall).refusals[0]?.counts], [2, true]);
});

test("a no counts for the version that it names, and only from somebody who can sign", () => {
  const stage = new Stage({ helpers: 1 });
  stage.fund(500);
  const [kai, lin, sam, helper] = people(stage) as [Ringi, Ringi, Ringi, Ringi];
  const first = kai.asks();
  lin.refuses(first);
  sam.refuses(first);
  const second = kai.asks({ corrects: first, amount: ckb(90) });
  assert.deepEqual([kai.of(first).state, kai.of(second).state], ["corrected", "open"]);
  const no = helper.refuses(second);
  assert.deepEqual([kai.of(second).refusals, kai.of(second).state], [[], "open"]);
  assert.deepEqual(kai.look().ignored.map(({ id, reason }) => [id, reason]), [[no.id, "counts.no-key"]]);
});

test("a no takes the request back if it's from whoever asked, on any of their computers", () => {
  const stage = new Stage({ helpers: 1 });
  stage.fund(500);
  const [kai, lin, sam, helper] = people(stage) as [Ringi, Ringi, Ringi, Ringi];
  const hall = helper.asks();
  for (const ringi of [lin, sam]) ringi.signs(hall, [lin, sam]);
  assert.equal(lin.look().send.length, 1);
  const other = new Ringi(stage, 9, helper.seat);
  stage.ringis.push(other);
  kai.writes("joined", { seat: helper.seat, key: other.key });
  stage.tellAll();
  const no = other.refuses(hall, "Kim was paid in May");
  const back = lin.of(hall);
  assert.deepEqual([back.state, back.offer, back.canStillLand, back.refusals], ["taken back", null, true, []]);
  const again = helper.asks({ corrects: hall, amount: ckb(90) }, []);
  lin.hears(again);
  assert.deepEqual([lin.of(hall).state, lin.of(again).state], ["taken back", "open"], "corrected or not");
  lin.items.delete(again.id);
  assert.deepEqual(back.takenBack, { seat: 3, time: no.time, why: "Kim was paid in May" });
  assert.deepEqual([lin.look().send, lin.look().ignored], [[], []], "nobody sends what they know was taken back");
  // Somebody who hadn't heard of it has sent it all the same: what's paid is paid.
  stage.pool.push(stage.tools.finish(sendOf(sam, hall.id), sam.known()));
  stage.land();
  assert.deepEqual([lin.of(hall).state, lin.of(hall).takenBack?.time, lin.of(hall).canStillLand], ["landed", no.time, false]);
});

/** What somebody would send for a request who hasn't heard that it was taken back. */
function sendOf(ringi: Ringi, request: string): ToSend {
  const known = ringi.known();
  const answer = workOut({ ...known, items: known.items.filter(({ type }) => type !== "refused") });
  assert(answer.outcome === "worked out");
  const found = answer.send.find(({ version }) => version === request);
  assert(found !== undefined);
  return found;
}
