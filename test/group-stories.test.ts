// Stories of whole groups, with real transactions, hashes and signatures. In most of them an earlier draft of these
// rules, or a model of them, paid twice, got stuck, or told people something that wasn't so. People here do what their
// Ringi says, and nothing else: so a wrong word on somebody's screen ends in a second payment.

import assert from "node:assert/strict";
import { test } from "node:test";

import type { OutPoint } from "../src/engine/index.ts";
import type { Answer } from "../src/group/answer.ts";
import type { Item } from "../src/group/items.ts";
import { LIMITS } from "../src/group/limits.ts";
import { singleKey } from "./build.ts";
import { CKB, PAYEE, addressOf, groupOf } from "./chain.ts";
import { idOf, itemAs, messageKey, requestContent, written } from "./group/items.ts";
import { withPayment } from "./group/nodes.ts";
import { Ringi, Stage, people, type Staging } from "./group/stage.ts";

const KIM = PAYEE;
const NOA = singleKey(201);
const ckb = (amount: number): bigint => BigInt(amount) * CKB;

function group(money: readonly number[], staging?: Staging) {
  const stage = new Stage(staging);
  if (money.length > 0) stage.fund(...money);
  const [kai, lin, sam, ...others] = people(stage);
  return { stage, kai, lin, sam, others };
}

/** What somebody got from the group, by one amount for each payment. */
const paidTo = (stage: Stage, lock = KIM): readonly bigint[] =>
  stage.says().past.flatMap(({ transaction: { outputs } }) => {
    const got = outputs.filter((output) => output.lock.args === lock.args);
    return got.length === 0 ? [] : [got.reduce((all, { capacity }) => all + BigInt(capacity), 0n)];
  });

/** Everybody signs what they're offered, whoever can send does, and what was sent lands. */
function goesOn(stage: Stage, hearers: readonly Ringi[] = stage.ringis): void {
  for (const ringi of hearers) {
    for (const { id, offer } of ringi.look().requests) {
      const now = ringi.look().requests.find((each) => each.id === id)?.offer ?? offer;
      if (now?.do === "sign" || now?.do === "build") ringi.signs({ id } as Item, hearers);
    }
  }
  hearers[0]?.sends();
  stage.land();
}

/** Whoever reads that their request is over asks anew, whatever else is the same: that one is over, isn't it? */
function asksAnew(ringi: Ringi, request: Item<"request">): Item<"request"> | null {
  if (ringi.of(request).state !== "over") return null;
  const { payee, amount } = request.content;
  return ringi.asks({ payee, amount: ringi.beforeAsking({ payee, amount }).oneMore });
}

const statesOf = (ringi: Ringi, ...requests: readonly Item[]): readonly string[] => requests.map((each) => ringi.of(each).state);

/** Everybody hears everything, and then everybody sees the same, apart from what's only about themselves. */
function agrees(stage: Stage): void {
  stage.tellAll();
  const alike = ({ me, requests, remember, ...answer }: Answer): unknown => ({
    ...answer,
    requests: requests.map(({ offer, turn, ...request }) => ({ ...request, turn: turn === null ? null : [turn.asked, turn.backup] })),
  });
  const [first, ...others] = stage.ringis.map((ringi) => alike(ringi.look()));
  for (const other of others) assert.deepEqual(other, first);
}

// The ten ways in which the first draft broke.

test("1. whoever hasn't heard of a signature doesn't ask again: the chain says that it was paid", () => {
  const { stage, kai, lin } = group([500], { settings: groupOf("multisig-v2", 0, 1, [11, 12, 13]) });
  const hall = kai.asks();
  // Lin signs and sends it, and the item with the signature is late.
  lin.signs(hall, []);
  lin.sends();
  stage.land(0);
  assert.deepEqual([kai.of(hall).state, kai.of(hall).paid?.depth, kai.of(hall).offer?.do], ["open", 0n, "wait"]);
  stage.chain.mine(24);
  assert.deepEqual([kai.of(hall).state, kai.of(hall).paid?.signed, kai.of(hall).offer], ["landed", [], null]);
  goesOn(stage);
  assert.deepEqual(paidTo(stage), [ckb(100)]);
  agrees(stage);
});

test("1b. a payment by hand neither ends a request that it isn't for, nor gets it paid twice", () => {
  const { stage, kai, lin, sam } = group([500, 500], { settings: groupOf("multisig-v2", 0, 3, [11, 12, 13, 14]) });
  const hall = kai.asks();
  for (const ringi of [lin, sam]) ringi.signs(hall);
  // Three of them pay somebody else in Neuron, with the cell that this request stands at.
  const payment = stage.paysByHand([hall.content.first], { lock: NOA, shannons: ckb(200) }, { lock: stage.settings.lock, shannons: ckb(299) });
  stage.land();
  assert.deepEqual([kai.of(hall).state, kai.of(hall).signing, kai.of(hall).offer?.do], ["open", null, "explain"]);
  for (const ringi of stage.ringis) ringi.byHand.push(payment);
  goesOn(stage);
  goesOn(stage);
  assert.deepEqual([statesOf(kai, hall), paidTo(stage)], [["landed"], [ckb(100)]]);
  agrees(stage);
});

test("2. one payment ends two requests for the same payee and amount, and everybody reads which one was paid", () => {
  const { stage, kai, lin, sam } = group([500]);
  const [hall, lamps] = [kai.asks({ purpose: "Hall" }, []), lin.asks({ purpose: "Lamps" }, [])];
  stage.tellAll();
  for (const ringi of [kai, sam]) ringi.signs(lamps);
  sam.sends();
  stage.land();
  assert.deepEqual(statesOf(sam, hall, lamps), ["landed", "landed"]);
  for (const each of [hall, lamps]) assert.equal(sam.of(each).paid?.payment, sam.of(lamps).paid?.payment);
  assert.deepEqual([sam.of(hall).paid?.together, sam.of(lamps).paid?.together], [[lamps.id], [hall.id]]);
  assert.deepEqual(paidTo(stage), [ckb(100)]);
  agrees(stage);
});

test("3. a request that can't go on holds up nobody else's", () => {
  const { stage, kai, lin, sam } = group([500]);
  const [hall, lamps] = [kai.asks(), kai.asks({ payee: addressOf(NOA), amount: ckb(70) })];
  // Kai signs, Lin refuses, Sam is away: not enough, and not refused.
  kai.signs(hall);
  lin.refuses(hall);
  assert.deepEqual([kai.of(hall).state, kai.of(hall).missing, kai.of(hall).turn?.asked.map(({ seat }) => seat)], ["open", 1, [2]]);
  for (const ringi of [kai, lin]) ringi.signs(lamps);
  lin.sends();
  stage.land();
  assert.deepEqual(statesOf(sam, hall, lamps), ["open", "landed"]);
  // The money has moved on, so Kai signs once more, and Sam is back.
  assert.deepEqual([kai.of(hall).missing, kai.of(hall).offer?.do], [2, "build"]);
  for (const ringi of [kai, sam]) ringi.signs(hall);
  sam.sends();
  stage.land();
  assert.deepEqual([statesOf(lin, hall), paidTo(stage), paidTo(stage, NOA)], [["landed"], [ckb(100)], [ckb(70)]]);
  agrees(stage);
});

test("4. everybody hears of every request at once: nothing waits as a draft for another one to land", () => {
  const { kai, lin } = group([500]);
  const all = [100, 90, 80, 70].map((amount) => kai.asks({ amount: ckb(amount) }));
  assert.deepEqual(statesOf(lin, ...all), all.map(() => "open"));
  // Not even the money has to be old, nor enough.
  const poor = new Stage();
  poor.chain.pay({ lock: poor.settings.lock, shannons: ckb(200) });
  const early = (poor.ringis[0] as Ringi).asks({ amount: ckb(900) });
  const { offer } = (poor.ringis[1] as Ringi).of(early);
  assert.deepEqual(offer?.do === "wait" ? offer.reason : offer, "money.not-enough");
});

test("5. nobody can take out the one who let them in", () => {
  const { stage, kai, lin } = group([500]);
  lin.writes("removed", { key: kai.key, items: [] });
  lin.writes("joined", { seat: 0, key: lin.key });
  assert.deepEqual(lin.look().group.members.map(({ keys }) => keys.length), [1, 1, 1]);
  assert.deepEqual(lin.look().group.removed, []);
  assert.deepEqual(lin.look().ignored.map(({ reason }) => reason), ["counts.creator", "counts.creator"]);
  agrees(stage);
});

test("6. what was taken back stays so when its money moves on, and nobody sends it", () => {
  const { stage, kai, lin, sam } = group([500]);
  const [hall, lamps] = [kai.asks(), lin.asks({ payee: addressOf(NOA), amount: ckb(70) })];
  for (const ringi of [lin, sam]) ringi.signs(hall);
  kai.refuses(hall, "They paid it themselves");
  assert.deepEqual([statesOf(sam, hall), sam.of(hall).canStillLand, sam.look().send], [["taken back"], true, []]);
  for (const ringi of [kai, sam]) ringi.signs(lamps);
  sam.sends();
  stage.land();
  assert.deepEqual([statesOf(sam, hall, lamps), sam.of(hall).canStillLand], [["taken back", "landed"], false]);
  assert.deepEqual([paidTo(stage), sam.look().send], [[], []]);
  agrees(stage);
});

test("7. at a limit nothing is dropped, so two members never keep different things", () => {
  const { stage, kai, lin, sam } = group([500]);
  const many = Array.from({ length: 12 }, (_, i) => kai.asks({ amount: ckb(100 + i) }, []));
  lin.hears(...many);
  sam.hears(...many.toReversed());
  assert.equal(lin.look().requests.filter(({ state }) => state === "open").length, 12);
  // Kai's program has written as many items as one can. Those that come on top count for nobody, whatever came first.
  const rest = Array.from({ length: LIMITS.itemsOfKey }, (_, i) => itemAs(0x2000 + i, kai.person, "refused", { request: idOf(i) }, { group: stage.id }));
  lin.hears(...rest);
  sam.hears(...rest.toReversed());
  for (const ringi of [lin, sam]) assert.deepEqual(ringi.look().group.full, [kai.key]);
  const shown = [lin, sam].map((ringi) => ringi.look().requests.map(({ id, state }) => [id, state]));
  assert.deepEqual(shown[0], shown[1]);
});

test("8. what comes before the news that its sender is in counts as soon as that comes", () => {
  const { stage, kai, lin, sam } = group([500]);
  const hall = lin.asks();
  lin.signs(hall);
  const late = new Ringi(stage, sam.person, sam.seat);
  const joined = [...stage.items.values()].filter(({ type }) => type === "joined");
  late.hears(...[...stage.items.values()].filter(({ type }) => type !== "joined"));
  assert.deepEqual(late.look().requests, []);
  assert.deepEqual(late.look().ignored.map(({ reason }) => reason), ["counts.stranger"], "a signature proves itself, whoever sent it");
  late.hears(...joined);
  assert.deepEqual([statesOf(late, hall), late.of(hall).missing, late.of(hall).offer?.do, late.look().ignored], [["open"], 1, "sign", []]);
  assert.deepEqual(late.look().requests, sam.look().requests);
  void kai;
});

test("9. a payment out of a hundred cells fits into every item that it takes", () => {
  const { stage, kai, lin, sam } = group([]);
  stage.fund(...Array.from({ length: 100 }, () => 62));
  const hall = kai.asks({ amount: ckb(6_100) });
  const signature = lin.signs(hall);
  assert.equal(signature.content.cells.length, 100);
  const { text } = written({ type: "signature", group: stage.id, content: signature.content }, lin.person, signature.time);
  assert(text.length < LIMITS.itemBytes, `${text.length} bytes`);
  sam.signs(hall);
  kai.sends();
  stage.land();
  assert.deepEqual([statesOf(lin, hall), paidTo(stage)], [["landed"], [ckb(6_100)]]);
  agrees(stage);
});

test("10. an item of one group counts for nothing in another one of the same people", () => {
  const { kai, lin } = group([500]);
  const other = new Stage({ settings: groupOf("multisig-v2", 0, 1, [11, 12]) });
  other.fund(500);
  const [here] = other.ringis as [Ringi];
  const foreign = here.asks({ amount: ckb(90) }, []);
  const next = here.writes("joined", { seat: 1, key: messageKey(7) }, []);
  for (const ringi of [kai, lin]) ringi.hears(foreign, next);
  assert.deepEqual(lin.look().requests, []);
  assert.deepEqual(lin.look().ignored.map(({ reason }) => reason), ["counts.other-group", "counts.other-group"]);
  assert(!lin.look().group.members.some(({ keys }) => keys.includes(messageKey(7))));
});

// The two ways in which a payment looked explained and wasn't.

test("11. another request for the same amount doesn't explain a payment that was signed for something else", () => {
  const { stage, kai, lin, sam, others } = group([500], { settings: groupOf("multisig-v2", 0, 2, [11, 12, 13, 14]) });
  const [rui] = others as [Ringi];
  const hall = kai.asks();
  // Kai makes it 90. In the same moment Lin asks for 90 for Kim too. Kai and Rui sign Kai's, and Lin and Sam have only Lin's.
  const again = kai.asks({ corrects: hall, amount: ckb(90) }, [rui]);
  const chairs = lin.asks({ amount: ckb(90), purpose: "Chairs" }, [sam]);
  for (const ringi of [kai, rui]) ringi.signs(again, [kai, rui]);
  rui.sends();
  stage.land();
  assert.deepEqual(statesOf(sam, hall, chairs), ["open", "landed"]);
  // Without a word about it, Lin and Sam would now pay 100 for what was paid with 90.
  goesOn(stage, [lin, sam]);
  assert.deepEqual([sam.of(hall).offer?.do, paidTo(stage)], ["explain", [ckb(90)]]);
  agrees(stage);
  assert.deepEqual(statesOf(sam, hall, again, chairs), ["landed", "landed", "landed"]);
  goesOn(stage);
  assert.deepEqual(paidTo(stage), [ckb(90)]);
});

test("12. a signature without its request doesn't explain a payment: it may be for a correction", () => {
  const { stage, kai, lin, sam, others } = group([500], { settings: groupOf("multisig-v2", 0, 2, [11, 12, 13, 14]) });
  const [rui] = others as [Ringi];
  const hall = kai.asks();
  const again = kai.asks({ corrects: hall, payee: addressOf(NOA) }, [rui]);
  for (const ringi of [kai, rui]) ringi.signs(again);
  rui.sends();
  stage.land();
  goesOn(stage, [lin, sam]);
  assert.deepEqual([paidTo(stage), paidTo(stage, NOA)], [[], [ckb(100)]]);
  const [strange] = sam.look().unexplained;
  assert.deepEqual(strange?.named.map(({ request, reason }) => [request, reason]), [[again.id, "named.absent"]]);
  agrees(stage);
  assert.deepEqual([statesOf(sam, hall, again), sam.look().unexplained], [["landed", "landed"], []]);
});

// Scenes in which a rule that's a little weaker pays twice. Chance finds them once in many thousands of groups.

test("13. a payment that waits for long isn't over, though both nodes leave its cells out of their lists", () => {
  const { stage, kai, lin, sam } = group([500, 300]);
  for (const ringi of stage.ringis) {
    ringi.nodes = () => {
      const says = stage.says(stage.chain.tip, stage.pool);
      return [says, says];
    };
  }
  const hall = kai.asks();
  for (const ringi of [lin, sam]) ringi.signs(hall);
  sam.sends();
  // The blocks are full, and it takes more than half an hour.
  let anew: Item<"request"> | null = null;
  for (let block = 0; block < 60; block += 5) {
    stage.chain.mine(5);
    anew ??= asksAnew(kai, hall);
    for (const ringi of [lin, sam]) if (anew !== null && ringi.of(anew).offer?.do === "build") ringi.signs(anew);
    if (anew !== null && stage.pool.length < 2) lin.sends();
  }
  assert.deepEqual([statesOf(kai, hall), kai.look().remember, kai.of(hall).signing?.isComplete], [["open"], [], true]);
  stage.land();
  assert.deepEqual([statesOf(kai, hall), paidTo(stage)], [["landed"], [ckb(100)]]);
});

test("14. a first cell whose block was dropped isn't over: ten blocks later it's back", () => {
  const { stage, kai, lin, sam } = group([]);
  const { chain, settings } = stage;
  chain.mine(30);
  const [first] = chain.pay({ lock: settings.lock, shannons: ckb(500) }) as [OutPoint];
  const hall = kai.asks();
  assert.deepEqual(hall.content.first, first);
  // Its block is dropped, and other money comes first.
  const [late] = chain.undo(1);
  chain.pay({ lock: settings.lock, shannons: ckb(300) });
  let anew: Item<"request"> | null = null;
  for (let block = 0; block < 10; block++) {
    anew ??= asksAnew(kai, hall);
    const { offer } = lin.of(hall);
    assert.deepEqual(offer?.do === "wait" ? offer.reason : offer, "wait.gone");
    chain.mine(1);
  }
  assert(late !== undefined && chain.block(late).length === 1);
  chain.mine(24);
  goesOn(stage);
  goesOn(stage);
  assert.deepEqual([statesOf(kai, hall), anew, paidTo(stage)], [["landed"], null, [ckb(100)]]);
  void sam;
});

test("15. three equal wishes get three payments, because each one more has an amount of its own", () => {
  const { stage, kai, lin, sam } = group([900]);
  const wishes = [kai, lin, sam].map((ringi) => {
    const { same, oneMore } = ringi.beforeAsking();
    return ringi.asks({ amount: same.length === 0 ? ckb(100) : oneMore });
  });
  assert.deepEqual(wishes.map(({ content }) => content.amount), [ckb(100), ckb(100) + 1n, ckb(100) + 2n]);
  for (let round = 0; round < 3; round++) goesOn(stage);
  assert.deepEqual(statesOf(kai, ...wishes), ["landed", "landed", "landed"]);
  assert.deepEqual([...paidTo(stage)].sort(), [ckb(100), ckb(100) + 1n, ckb(100) + 2n]);
  agrees(stage);
});

// And what else can go wrong between people, computers and nodes.

test("16. two halves of a group that sign two versions of a request spend the same cell, so only one lands", () => {
  const { stage, kai, lin, sam, others } = group([500, 300], { settings: groupOf("multisig-v2", 0, 2, [11, 12, 13, 14]) });
  const [rui] = others as [Ringi];
  const one = kai.asks();
  for (const ringi of [kai, lin]) ringi.signs(one, [kai, lin]);
  // Neither of these two hears of the other half's signatures.
  const two = kai.asks({ corrects: one, payee: addressOf(NOA) }, [sam, rui]);
  for (const ringi of [sam, rui]) ringi.signs(two, [sam, rui]);
  lin.sends();
  rui.sends();
  assert.equal(stage.pool.length, 2);
  assert.equal(stage.land().length, 1);
  assert.equal(paidTo(stage).length + paidTo(stage, NOA).length, 1);
  agrees(stage);
  goesOn(stage);
  assert.deepEqual([statesOf(sam, one, two), paidTo(stage).length + paidTo(stage, NOA).length], [["landed", "landed"], 1]);
});

test("17. the last signature may come after the payment: nobody is alarmed, and the list fills up", () => {
  const { stage, kai, lin, sam } = group([500]);
  const [hall, lamps] = [kai.asks(), kai.asks({ payee: addressOf(NOA), amount: ckb(70) })];
  lin.signs(hall);
  // Sam signs in Neuron, which sends the payment. Sam's Ringi finds it on the chain later.
  const last = sam.signs(hall, []);
  sam.sends();
  sam.items.delete(last.id);
  stage.land();
  for (const ringi of stage.ringis) {
    assert.deepEqual([statesOf(ringi, hall, lamps), ringi.look().unexplained], [["landed", "open"], []]);
    assert.deepEqual(ringi.of(hall).paid?.signed.map(({ seat }) => seat), [1]);
    assert.equal(ringi.of(lamps).offer?.do, "build");
  }
  stage.tellAll();
  assert.deepEqual(kai.of(hall).paid?.signed.map(({ seat }) => seat), [1, 2]);
  agrees(stage);
});

test("18. when the chain drops a payment's block, the request is open again, and the same payment lands once", () => {
  const { stage, kai, lin, sam } = group([500, 300]);
  const hall = kai.asks();
  for (const ringi of [lin, sam]) ringi.signs(hall);
  sam.sends();
  stage.land(10);
  assert.equal(kai.of(hall).paid?.depth, 10n);
  const dropped = stage.chain.undo(11);
  assert.deepEqual([statesOf(kai, hall), kai.of(hall).paid, kai.of(hall).signing?.isComplete], [["open"], null, true]);
  stage.pool.push(...dropped);
  goesOn(stage);
  goesOn(stage);
  assert.deepEqual([statesOf(kai, hall), paidTo(stage)], [["landed"], [ckb(100)]]);
  agrees(stage);
});

test("19. a node that makes up a payment can make people wait, and nothing more", () => {
  const { stage, kai, lin, sam } = group([500, 300]);
  const hall = kai.asks();
  for (const ringi of [lin, sam]) ringi.signs(hall);
  const [toSend] = sam.look().send;
  assert(toSend !== undefined);
  // The payment hasn't been sent, and one node says that it has been in a block for long. Kai would read "landed", and
  // Kim would get nothing.
  const { settings, tools } = stage;
  const transaction = tools.finish(toSend, sam.known());
  kai.nodes = () => [stage.says(), withPayment(stage.says(), settings.lock, toSend.payment, transaction, 2n)];
  const { state, paid, offer } = kai.of(hall);
  assert.deepEqual([state, paid?.byBoth, paid?.isSettled, offer?.do], ["open", false, false, "wait"]);
  sam.sends();
  stage.land();
  kai.nodes = () => [stage.says(), stage.says()];
  assert.deepEqual([statesOf(kai, hall), paidTo(stage)], [["landed"], [ckb(100)]]);
});

test("20. a member's second computer isn't asked again for what they've signed on the first", () => {
  const { stage, kai, lin, sam } = group([500]);
  const second = new Ringi(stage, 9, lin.seat);
  stage.ringis.push(second);
  kai.writes("joined", { seat: lin.seat, key: second.key });
  stage.tellAll();
  const hall = kai.asks();
  lin.signs(hall);
  assert.deepEqual([second.of(hall).offer, second.of(hall).turn?.me], [null, null]);
  // Before the news of it comes, both may sign: it's the same signature, and it counts once.
  const lamps = kai.asks({ payee: addressOf(NOA), amount: ckb(70) });
  for (const ringi of [lin, second]) ringi.signs(lamps, []);
  stage.tellAll();
  assert.deepEqual([kai.of(lamps).signing?.signed.length, kai.of(lamps).missing, kai.of(lamps).signing?.isComplete], [1, 1, false]);
  sam.signs(lamps);
  assert.equal(kai.of(lamps).signing?.isComplete, true);
  agrees(stage);
});

test("21. the signature of a program that was taken out still counts, and its later requests don't", () => {
  const { stage, kai, lin, sam } = group([500]);
  const hall = kai.asks();
  const signature = lin.signs(hall);
  kai.writes("removed", { key: lin.key, items: [] });
  const more = lin.asks.bind(lin, { amount: ckb(90) });
  assert.throws(more, /isn't in the group/);
  const forged = lin.writes("request", requestContent({ first: hall.content.first, amount: ckb(90) }));
  assert.deepEqual(sam.look().ignored.map(({ id, reason }) => [id, reason]), [[forged.id, "counts.removed"]]);
  assert.deepEqual(sam.of(hall).signing?.signed.map(({ seat, time }) => [seat, time]), [[lin.seat, signature.time]]);
  sam.signs(hall);
  sam.sends();
  stage.land();
  assert.deepEqual([statesOf(kai, hall), paidTo(stage)], [["landed"], [ckb(100)]]);
  agrees(stage);
});

test("22. a computer that was set up again from an old folder signs again, and nothing is paid twice", () => {
  const { stage, kai, lin, sam } = group([500, 300]);
  const hall = kai.asks();
  const before = [...lin.items.values()];
  for (const ringi of [lin, sam]) ringi.signs(hall);
  sam.sends();
  // Lin's computer breaks before the payment lands. The folder is from this morning, and nobody has sent the rest yet.
  lin.items.clear();
  lin.hears(...before);
  assert.equal(lin.of(hall).offer?.do, "build");
  lin.signs(hall, [sam]);
  sam.sends();
  stage.land();
  stage.land();
  assert.deepEqual([statesOf(lin, hall), paidTo(stage)], [["landed"], [ckb(100)]]);
  agrees(stage);
});

test("23. whoever has to sign in any case is waited for, and nobody else can take their place", () => {
  const { stage, kai, lin, sam, others } = group([500], { settings: groupOf("multisig-v2", 1, 2, [11, 12, 13, 14]) });
  const [rui] = others as [Ringi];
  const hall = lin.asks();
  for (const ringi of [sam, rui]) ringi.signs(hall);
  const { signing, missing, turn } = kai.of(hall);
  assert.deepEqual([signing?.isComplete, missing, turn?.asked.map(({ seat }) => seat), turn?.backup.map(({ seat }) => seat)], [false, 1, [0], [1]]);
  assert.deepEqual(kai.look().send, []);
  kai.signs(hall);
  rui.sends();
  stage.land();
  assert.deepEqual([statesOf(sam, hall), paidTo(stage)], [["landed"], [ckb(100)]]);
  agrees(stage);
});

// Two versions of a request that start from different money. Ringi never writes the second one like this, but whoever
// asks can. Both payments would land: they share no cell.

test("24. a correction from other money isn't signed while the version before can still be paid", () => {
  const { stage, kai, lin, sam, others } = group([500, 300], { settings: groupOf("multisig-v2", 0, 2, [11, 12, 13, 14]) });
  const [rui] = others as [Ringi];
  const [, second] = stage.cells as [OutPoint, OutPoint];
  const one = kai.asks();
  // Lin and Sam sign it and send it. The other two haven't heard of that when Kai corrects the amount.
  for (const ringi of [lin, sam]) ringi.signs(one, [lin, sam]);
  sam.sends();
  const two = kai.writes("request", requestContent({ amount: ckb(90), first: second, earlier: [one.id] }));
  goesOn(stage, [kai, rui]);
  goesOn(stage, [kai, rui]);
  assert.deepEqual(paidTo(stage), [ckb(100)]);
  agrees(stage);
  assert.deepEqual(statesOf(sam, one, two), ["landed", "landed"]);
});

test("25. a correction isn't signed by somebody who hasn't got the version before: another member may be paying that one", () => {
  const { stage, kai, lin, sam } = group([500, 300], { settings: groupOf("multisig-v2", 0, 1, [11, 12, 13]) });
  const [, second] = stage.cells as [OutPoint, OutPoint];
  // One signature is enough. Lin gives it, and Sam has heard of nothing yet.
  const one = kai.asks({}, [lin]);
  lin.signs(one, []);
  lin.sends();
  const two = kai.writes("request", requestContent({ amount: ckb(90), first: second, earlier: [one.id] }));
  goesOn(stage, [sam]);
  goesOn(stage, [sam]);
  assert.deepEqual(paidTo(stage), [ckb(100)]);
  agrees(stage);
  assert.deepEqual(statesOf(sam, one, two), ["landed", "landed"]);
});
