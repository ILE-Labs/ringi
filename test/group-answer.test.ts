// The answer as a whole: what's in it, that everybody gets the same one, that nobody gets none, and what a payment with
// enough signatures becomes.

import assert from "node:assert/strict";
import { test } from "node:test";

import { read } from "../src/engine/index.ts";
import type { Hex, OutPoint } from "../src/engine/index.ts";
import type { Answer, Known, Request, State } from "../src/group/answer.ts";
import { beforeAsking, finished, paidBefore, workOut } from "../src/group/index.ts";
import { nameOf, type NodeSays } from "../src/group/path.ts";
import { ENGINE, type Engine } from "../src/group/signatures.ts";
import { keyHash, singleKey } from "./build.ts";
import { CKB, PAYEE, addressOf } from "./chain.ts";
import { MINUTE, idOf, itemAs, requestContent } from "./group/items.ts";
import { hidingCells } from "./group/nodes.ts";
import { REAL, Ringi, Stage, people } from "./group/stage.ts";
import { World } from "./group/world.ts";
import { Random } from "./random.ts";

const ckb = (amount: number): bigint => BigInt(amount) * CKB;
const NOA = addressOf(singleKey(201));

/** One text for each value, whatever is in it. */
const textOf = (value: unknown): string =>
  JSON.stringify(value, (_, each: unknown) => (typeof each === "bigint" ? `${each}n` : each));

function group(...money: number[]) {
  const stage = new Stage({ helpers: 1 });
  if (money.length > 0) stage.fund(...money);
  const [kai, lin, sam, helper] = people(stage) as [Ringi, Ringi, Ringi, Ringi];
  return { stage, kai, lin, sam, helper };
}

/** What a program knows in the middle of all sorts of trouble, in groups that were played for a while. */
function* storms(count: number, first = 1): Generator<{ readonly known: Known; readonly random: Random }> {
  for (let seed = first; seed < first + count; seed++) {
    const random = new Random(seed);
    const world = new World(random);
    world.storms(40);
    for (const { ringi } of world.players) {
      const { checked, ...known } = ringi.known();
      yield { known, random };
    }
  }
}

test("the answer says what the group is, who speaks for whom, and what this program can do", () => {
  const { stage, kai, lin, helper } = group(500);
  const second = new Ringi(stage, 9, lin.seat);
  kai.writes("joined", { seat: lin.seat, key: second.key });
  kai.writes("removed", { key: lin.key, items: [] });
  const { group: shown, me, nodes, balance } = kai.look();
  const { lock, config } = stage.settings;
  assert.deepEqual([shown.id, shown.name, shown.address, shown.lock, shown.config], [stage.id, "Orchard", addressOf(lock), lock, config]);
  assert.deepEqual([shown.creator, shown.relays, shown.chat, shown.removed, shown.full], [kai.key, ["wss://relay.example/"], null, [lin.key], []]);
  assert.deepEqual(
    shown.members.map(({ seat, name, signer, keys }) => [seat, name, signer, keys]),
    [
      [0, "Member 1", kai.signer, [kai.key]],
      [1, "Member 2", lin.signer, [second.key]],
      [2, "Member 3", stage.ringis[2]?.signer, [stage.ringis[2]?.key]],
      [3, "Helper 1", null, [helper.key]],
    ],
  );
  assert.deepEqual([me, nodes, balance], [{ seat: 0, isRemoved: false, canSign: true }, { answered: 2, tip: stage.chain.tip }, ckb(500)]);
  assert.deepEqual(lin.look().me, { seat: 1, isRemoved: true, canSign: true });
  assert.deepEqual(helper.look().me, { seat: 3, isRemoved: false, canSign: false });
  const stranger = new Ringi(stage, 77, 0);
  stranger.hears(...stage.items.values());
  assert.deepEqual(workOut({ ...stranger.known(), me: { key: stranger.key, signer: null, byHand: [] } }), {
    ...kai.look(),
    me: { seat: null, isRemoved: false, canSign: false },
  });
});

test("a program without a key of the group's is told everything, and offered nothing to sign", () => {
  const { kai, lin, helper } = group(500);
  const hall = kai.asks();
  const seen = () =>
    [null, keyHash(99)].map((signer) => {
      helper.look();
      const answer = workOut({ ...helper.known(), me: { key: helper.key, signer, byHand: [] } });
      assert(answer.outcome === "worked out" && !answer.me.canSign);
      const { signing, missing, turn, offer } = answer.requests[0] as Request;
      return [signing?.signed.length ?? 0, missing, turn?.me, offer];
    });
  assert.deepEqual(seen(), [[0, 2, null, null], [0, 2, null, null]]);
  lin.signs(hall);
  assert.deepEqual(seen(), [[1, 1, null, null], [1, 1, null, null]]);
  // What stands in everybody's way is said here too.
  const large = kai.asks({ amount: ckb(9_000) });
  const { offer } = helper.of(large);
  assert(offer?.do === "wait" && offer.reason === "money.not-enough");
});

test("whoever is about to ask can see who'll be asked, before anybody else hears of it", () => {
  const { stage, kai, lin } = group(500);
  const { first, earlier } = kai.beforeAsking();
  const item = stage.tools.write({ type: "request", group: stage.id, content: requestContent({ first, earlier }) }, kai.person, stage.now + MINUTE);
  const known = kai.known();
  const answer = workOut({ ...known, items: [...known.items, item] });
  assert(answer.outcome === "worked out");
  assert.equal(kai.look().requests.length, 0);
  lin.hears(item);
  const { turn } = lin.of(item);
  assert.deepEqual([answer.requests[0]?.turn?.asked, answer.requests[0]?.turn?.backup], [turn?.asked, turn?.backup]);
});

test("the group's money is what every node that answers lists, and nothing that a payment can't spend", () => {
  const { stage, kai } = group(500, 300);
  const { lock } = stage.settings;
  stage.chain.pay({ lock, shannons: ckb(200), type: singleKey(9) }, { lock, shannons: ckb(200), data: "0x01" });
  assert.equal(kai.look().balance, ckb(800));
  const [first] = stage.cells as [OutPoint];
  const less = (): NodeSays => hidingCells(stage.says(), (point) => nameOf(point) === nameOf(first));
  kai.nodes = () => [stage.says(), less()];
  assert.equal(kai.look().balance, ckb(300));
  // Each of them hides something else: there's nothing that both of them list.
  kai.nodes = () => [less(), hidingCells(stage.says(), (point) => nameOf(point) !== nameOf(first))];
  assert.equal(kai.look().balance, 0n);
  kai.nodes = () => [stage.says(), null];
  assert.deepEqual([kai.look().balance, kai.look().nodes], [ckb(800), { answered: 1, tip: stage.chain.tip }]);
  kai.nodes = () => [null, null];
  assert.deepEqual([kai.look().balance, kai.look().nodes], [null, { answered: 0, tip: null }]);
});

test("the answer asks for every transaction that it takes to make what's offered and what's complete", () => {
  const { stage, kai, lin, sam } = group(200);
  stage.fund(200);
  const [one, two] = stage.cells.map(({ tx_hash }) => tx_hash) as [Hex, Hex];
  assert.notEqual(one, two);
  const large = kai.asks({ amount: ckb(300) });
  // Money that came from somebody else isn't among the group's own payments. The large request takes both cells.
  const asked = (ringi: Ringi, changes: Partial<Known> = {}) => {
    const answer = workOut({ ...ringi.known(), transactions: new Map(), ...changes });
    assert(answer.outcome === "worked out");
    const { offer } = answer.requests.find(({ id }) => id === large.id) ?? {};
    return [offer?.do, answer.send.length, answer.wanted];
  };
  const both = [one, two].sort();
  assert.deepEqual(asked(lin), ["build", 0, both]);
  const half = new Map([...stage.chain.transactions].filter(([hash]) => hash !== two));
  assert.deepEqual(asked(lin, { transactions: half }), ["build", 0, [two]]);
  assert.deepEqual(asked(lin, { transactions: stage.chain.transactions }), ["build", 0, []]);
  // Whoever kept in mind that the signatures are right still needs them to sign, and to send.
  lin.signs(large);
  sam.look();
  assert.deepEqual(asked(sam), ["sign", 0, both]);
  sam.signs(large);
  kai.look();
  assert.deepEqual(asked(kai), [undefined, 1, both]);
});

test("without the group's first item there's no answer, and it says so", () => {
  const { stage, kai } = group(500);
  const known = kai.known();
  for (const items of [[], known.items.filter(({ id }) => id !== stage.id)]) {
    const answer = workOut({ ...known, items });
    assert.deepEqual([answer.outcome, answer.outcome === "can't" ? answer.reason : null], ["can't", "group.absent"]);
  }
});

test("a payment that came after a request's own isn't the one that came first", () => {
  const { stage, kai, lin, sam } = group(500);
  const [hall, lamps] = [kai.asks(), kai.asks({ payee: NOA, amount: ckb(70) })];
  const paid = [hall, lamps].map((request) => {
    for (const ringi of [lin, sam]) ringi.signs(request);
    const [payment] = sam.sends();
    stage.land();
    return payment;
  });
  const first = () => [hall, lamps].map((request) => [kai.of(request).paid?.payment, kai.of(request).cameFirst?.payment]);
  assert.deepEqual(first(), [[paid[0], undefined], [paid[1], paid[0]]]);
  stage.chain.mine(30);
  assert.deepEqual(first(), [[paid[0], undefined], [paid[1], paid[0]]]);
});

test("nobody can change an answer, not even the program that got it", () => {
  const { kai, lin } = group(500);
  const hall = kai.asks();
  lin.signs(hall);
  const isFrozen = (value: unknown): boolean =>
    typeof value !== "object" || value === null || (Object.isFrozen(value) && Object.values(value).every(isFrozen));
  for (const each of [kai.look(), kai.beforeAsking(), paidBefore(kai.known(), NOA)]) assert(isFrozen(each));
});

test("the same items and the same chain give the same answer to the byte, in any order and however often they came", () => {
  let orders = 0;
  for (const { known, random } of storms(25)) {
    const expected = textOf(workOut(known));
    const again = <T>(all: readonly T[]): T[] => random.shuffled([...all, ...all.filter(() => random.chance(0.3))]);
    const other = (says: NodeSays | null): NodeSays | null =>
      says === null
        ? null
        : { tip: says.tip, there: random.shuffled(says.there), cells: random.shuffled(says.cells), past: random.shuffled(says.past) };
    for (let i = 0; i < 12; i++, orders++) {
      const [one, two] = known.nodes.map(other) as [NodeSays | null, NodeSays | null];
      const answer = workOut({
        ...known,
        items: again(known.items),
        nodes: random.chance(0.5) ? [one, two] : [two, one],
        transactions: new Map(random.shuffled([...known.transactions])),
        missing: again(known.missing),
        me: { ...known.me, byHand: again(known.me.byHand) },
      });
      assert.equal(textOf(answer), expected);
    }
  }
  assert(orders >= 1_000, `${orders} orders`);
});

test("it's the same with real signatures, whether anything of it was found out before or not", () => {
  const { stage, kai, lin, sam } = group(500, 300);
  const hall = kai.asks();
  const again = kai.asks({ corrects: hall, amount: ckb(110) });
  const lamps = lin.asks({ payee: NOA, amount: ckb(70) });
  for (const ringi of [lin, sam]) ringi.signs(lamps);
  sam.sends();
  stage.land(3);
  sam.refuses(again, "Not before May");
  const { checked, ...known } = kai.known();
  const expected = textOf(workOut(known));
  const random = new Random(1);
  const memory = new Map(checked);
  for (let i = 0; i < 30; i++) {
    const items = random.shuffled([...known.items, ...known.items]);
    const answer = workOut({ ...known, items, ...(random.chance(0.5) ? { checked: memory } : {}) });
    assert.equal(textOf(answer), expected);
  }
});

test("what still needs somebody comes first, in every answer", () => {
  const order: readonly State[] = ["open", "refused", "over", "landed", "taken back", "corrected"];
  const seen = new Set<State>();
  for (const { known } of storms(80, 500)) {
    const { requests } = workOut(known) as Answer;
    for (const [i, b] of requests.entries()) {
      seen.add(b.state);
      const a = requests[i - 1];
      if (a === undefined) continue;
      const ranks = [order.indexOf(a.state), order.indexOf(b.state)] as const;
      assert(ranks[0] <= ranks[1]);
      if (ranks[0] < ranks[1]) continue;
      const signatures = (a.signing?.signed.length ?? 0) - (b.signing?.signed.length ?? 0);
      const blocks = Number((a.paid?.block.number ?? 0n) - (b.paid?.block.number ?? 0n));
      const first = a.state === "open" ? signatures : a.state === "landed" ? blocks : 0;
      assert(first > 0 || (first === 0 && a.id < b.id), `${a.state}: ${first}`);
    }
  }
  assert.deepEqual(seen, new Set(order));
});

test("of what has landed, the newest comes first", () => {
  const { stage, kai, lin, sam } = group(900);
  const landed = [70, 71, 72, 73, 74].map((amount) => {
    const request = kai.asks({ amount: ckb(amount) });
    for (const ringi of [lin, sam]) ringi.signs(request);
    sam.sends();
    stage.land();
    return request.id;
  });
  assert.notDeepEqual(landed, landed.toSorted().reverse(), "their ids are in no order");
  assert.deepEqual(kai.look().requests.map(({ id }) => id), landed.toReversed());
});

/** Things that no honest program hands in. */
const JUNK: readonly unknown[] = [
  null, undefined, "", "0x", "0x00", `0x${"5a".repeat(32)}`, "ckb1", 0, -1, 1.5, NaN, Infinity, 2 ** 53, 0n, -1n, 1n << 300n,
  true, [], {}, [[]], [null], { length: 1e9 }, "x".repeat(100_000), new Map(), new Map([["a", null]]), () => 1, Symbol("x"),
];

/** The same thing with one part of it changed, wherever that may be. The original stays as it was. */
function damaged(value: unknown, random: Random): unknown {
  const isInside = random.chance(0.85);
  if (value instanceof Map && value.size > 0) {
    const entries = [...value];
    const i = random.int(0, entries.length - 1);
    const [key, each] = entries[i] as [unknown, unknown];
    entries[i] = isInside ? [key, damaged(each, random)] : [random.pick(JUNK), each];
    return new Map(entries);
  }
  if (Array.isArray(value) && value.length > 0) {
    const i = random.int(0, value.length - 1);
    if (isInside) return value.with(i, damaged(value[i], random));
    return random.pick([() => value.toSpliced(i, 1), () => [...value, value[i]], () => value.toReversed(), () => value.with(i, random.pick(JUNK))])();
  }
  if (typeof value === "object" && value !== null && Object.keys(value).length > 0) {
    const key = random.pick(Object.keys(value));
    const { [key]: each, ...rest } = value as Record<string, unknown>;
    if (isInside) return { ...value, [key]: damaged(each, random) };
    return random.pick([() => rest, () => ({ ...value, [key]: random.pick(JUNK) }), () => ({ ...value, more: random.pick(JUNK) })])();
  }
  if (typeof value === "bigint" && random.chance(0.5)) return value + BigInt(random.pick([-1, 1, 24, -24]));
  if (typeof value === "string" && value.length > 2 && random.chance(0.5)) {
    const i = random.int(0, value.length - 1);
    return value.slice(0, i) + random.pick(["0", "f", " ", ""]) + value.slice(i + 1);
  }
  return random.pick(JUNK);
}

test("whatever is handed in, there's an answer or a reason, and never an error", () => {
  const outcomes = new Map<string, number>();
  for (const { known, random } of storms(20, 900)) {
    for (let i = 0; i < 40; i++) {
      let broken: unknown = known;
      for (let times = random.pick([1, 1, 2, 5]); times > 0; times--) broken = damaged(broken, random);
      const wish = { payee: NOA, amount: ckb(100), link: null, corrects: null };
      const answers = [
        workOut(broken as Known),
        beforeAsking(broken as Known, wish),
        beforeAsking(known, damaged(wish, random) as typeof wish),
      ];
      for (const { outcome, ...rest } of answers) {
        const { reason = null, sentence = null } = rest as { reason?: string; sentence?: string };
        outcomes.set(outcome, (outcomes.get(outcome) ?? 0) + 1);
        const isAnswer = outcome === "worked out" || outcome === "can ask";
        assert(isAnswer || (reason !== null && sentence !== null && sentence.length > 10), `${outcome} ${reason}`);
      }
      assert(Array.isArray(paidBefore(broken as Known, NOA)));
    }
  }
  for (const outcome of ["worked out", "can ask", "can't", "wait"]) assert((outcomes.get(outcome) ?? 0) > 50, outcome);
});

test("whoever makes up hundreds of signatures costs every other one work once, and no more", () => {
  const { stage, kai, lin, sam } = group(500);
  const hall = kai.asks();
  const real = lin.signs(hall);
  assert.equal(kai.of(hall).missing, 1);
  // The payment's own cells, and signatures that nobody gave.
  const made = Array.from({ length: 300 }, (_, i) =>
    itemAs(0x3000 + i, sam.person, "signature", { ...real.content, signer: kai.signer as Hex, payment: `0x${idOf(i)}` }, { group: stage.id }),
  );
  kai.hears(...made);
  let [recovered, rebuilt] = [0, 0];
  const engine: Engine = {
    ...REAL.engine,
    signerOf: (...all) => (recovered++, ENGINE.signerOf(...all)),
    rebuild: (...all) => (rebuilt++, ENGINE.rebuild(...all)),
  };
  const known = { ...kai.known(), engine, checked: new Map() };
  const answer = workOut(known) as Answer;
  assert.deepEqual([recovered, rebuilt], [made.length + 1, 1]);
  assert.deepEqual(answer.requests[0]?.signing?.signed.map(({ seat }) => seat), [lin.seat]);
  assert.equal(textOf(workOut(known)), textOf(answer));
  assert.deepEqual([recovered, rebuilt], [made.length + 1, 1], "nothing is checked twice");
});

test("a payment with enough signatures becomes a transaction, and a file that everybody can check", () => {
  const { stage, kai, lin, sam } = group(500);
  const hall = kai.asks();
  for (const ringi of [lin, sam]) ringi.signs(hall);
  const [toSend] = kai.look().send;
  assert(toSend !== undefined);
  assert.deepEqual([toSend.version, toSend.signatures.map(({ signer }) => signer)], [hall.id, [lin.signer, sam.signer]]);
  const done = finished(toSend, kai.known());
  assert(done.outcome === "finished");
  assert.equal(done.transactionHash, toSend.payment);
  const { inputs, outputs } = done.transaction;
  assert.deepEqual(inputs.map(({ previous_output }) => previous_output), toSend.cells);
  assert(outputs.some(({ lock, capacity }) => lock.args === PAYEE.args && BigInt(capacity) === ckb(100)));
  assert.equal(read(done.file).outcome, "accepted");
  stage.pool.push(done.transaction);
  stage.land();
  assert.equal(kai.of(hall).state, "landed");
});

test("what isn't the payment that was signed isn't finished, and neither is one that can't be made again", () => {
  const { stage, kai, lin, sam } = group(500);
  const hall = kai.asks();
  for (const ringi of [lin, sam]) ringi.signs(hall);
  const [toSend] = kai.look().send;
  assert(toSend !== undefined);
  const known = kai.known();
  const reasonOf = (changes: object, input: Pick<Known, "nodes" | "transactions"> = known): string => {
    const answer = finished({ ...toSend, ...changes }, input);
    assert(answer.outcome !== "finished");
    return answer.reason;
  };
  assert.equal(reasonOf({ payment: `0x${"11".repeat(32)}` }), "group.failed");
  assert.equal(reasonOf({ signatures: toSend.signatures.slice(1) }), "group.failed");
  assert.equal(reasonOf({ request: { ...toSend.request, amount: ckb(101) } }), "group.failed");
  assert.equal(reasonOf({}, { nodes: [stage.says(), null], transactions: new Map() }), "earlier.missing");
  assert.equal(finished(toSend, { nodes: [null, null], transactions: known.transactions }).outcome, "finished");
});
