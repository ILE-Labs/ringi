// Whose turn it is, and since when. The words of the rule are in here a second time, played through one step after the
// other, for every group of up to five and everything that its members can do, in any order.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";

import type { Hex } from "../src/engine/index.ts";
import type { Request, Since } from "../src/group/answer.ts";
import { signersOf, type Signers } from "../src/group/signers.ts";
import { turnOf } from "../src/group/turns.ts";
import { singleKey } from "./build.ts";
import { CKB, addressOf, groupOf } from "./chain.ts";
import { idOf } from "./group/items.ts";
import { Stage, people, type Ringi } from "./group/stage.ts";

const START: Since = { time: 1_000, from: "request", seat: 0 };

interface Did {
  readonly signer: Hex;
  readonly what: "signs" | "refuses";
  readonly time: number;
}

/** Everything that these people can do, each of them once or not at all, in any order. */
function* stories(people: readonly Hex[], time = 2_000): Generator<readonly Did[]> {
  yield [];
  for (const signer of people) {
    const others = people.filter((each) => each !== signer);
    for (const what of ["signs", "refuses"] as const) {
      for (const rest of stories(others, time + 1)) yield [{ signer, what, time }, ...rest];
    }
  }
}

/** The rule in words, step by step: who's asked after each thing that happens, and since which of them without a break. */
function played(order: readonly Hex[], { threshold, required }: Signers, story: readonly Did[]) {
  const signed = new Set<Hex>();
  const refused = new Set<Hex>();
  let since = new Map<Hex, number>();
  for (const { time, signer, what } of [{ time: START.time, signer: null, what: null }, ...story] as const) {
    if (what === "signs") signed.add(signer);
    if (what === "refuses") refused.add(signer);
    const mustStill = [...required].filter((key) => !signed.has(key)).length;
    const needed = Math.max(threshold - signed.size, mustStill, 0);
    const asked = order.filter((key) => !signed.has(key) && !refused.has(key)).slice(0, needed);
    since = new Map(asked.map((key) => [key, since.get(key) ?? time]));
  }
  return since;
}

describe("whose turn it is", () => {
  it("is what the rule's words say, for every group of up to five and all that its members can do", () => {
    let [count, turns] = [0, 0];
    for (let people = 1; people <= 5; people++) {
      for (let threshold = 1; threshold <= people; threshold++) {
        for (let first = 0; first <= threshold; first++) {
          const signers = signersOf(groupOf("multisig-v2", first, threshold, [11, 12, 13, 14, 15].slice(0, people)));
          const order = signers.orderFor("some request");
          for (const story of stories(order)) {
            const noes = new Set(story.filter(({ what }) => what === "refuses").map(({ signer }) => signer));
            // Then the request is refused, and nobody is asked.
            if (!signers.isEnough(new Set(order.filter((key) => !noes.has(key))))) continue;
            count++;
            // The items come in any order: only their times say what was first.
            const acts = story.map(({ signer, what, time }) => ({ signer, time, seat: 0, isNo: what === "refuses" })).reverse();
            const { asked, backup } = turnOf(order, signers, acts, START);
            // Comparing forty thousand of them as text is quicker.
            const said = JSON.stringify(asked.map(({ signer, since }) => [signer, since.time]));
            const should = JSON.stringify([...played(order, signers, story)]);
            if (said !== should) assert.equal(said, should, JSON.stringify({ order, threshold, first, story }));
            const everybody = [...asked, ...story].map(({ signer }) => signer).concat(backup);
            assert(everybody.length === people && new Set(everybody).size === people);
            for (const { since } of asked) {
              turns++;
              const act = story.find(({ time }) => time === since.time);
              assert(since.from === (act === undefined ? "request" : "refusal") && act?.what !== "signs");
            }
          }
        }
      }
    }
    assert.deepEqual([count, turns], [40_531, 14_353]);
  });

  it("begins with the request, whatever time somebody's program claims", () => {
    const signers = signersOf(groupOf());
    const [a, b, c] = signers.orderFor("some request") as [Hex, Hex, Hex];
    const { asked } = turnOf([a, b, c], signers, [{ signer: a, seat: 0, time: START.time - 500, isNo: true }], START);
    assert.deepEqual(asked, [{ signer: b, since: START }, { signer: c, since: START }]);
  });

  it("puts those first who have to sign, and the others in an order of each request's own", () => {
    const keys = [11, 12, 13, 14, 15, 16];
    const signers = signersOf(groupOf("multisig-v2", 2, 3, keys));
    const orders = Array.from({ length: 200 }, (_, i) => signers.orderFor(idOf(i)));
    const first = new Map<Hex, number>();
    for (const order of orders) {
      assert.deepEqual(order.slice(0, 2), signers.usable.slice(0, 2));
      assert.deepEqual(order.toSorted(), signers.usable.toSorted());
      first.set(order[2] as Hex, (first.get(order[2] as Hex) ?? 0) + 1);
    }
    assert.equal(first.size, 4);
    for (const times of first.values()) assert(times > 25, `${times} of 200 for one of four`);
    // Worked out by hand, so that no later version of this program comes to another order.
    const three = signersOf(groupOf());
    const ranks = three.usable.map((key) => [createHash("sha256").update(idOf(7) + key).digest("hex"), key] as const);
    assert.deepEqual(three.orderFor(idOf(7)), ranks.toSorted().map(([, key]) => key));
  });

  it("leaves out whoever can't sign at all", () => {
    // The first lock of all can't tell the second and the third member's places from a waiting time.
    const signers = signersOf(groupOf("multisig-genesis", 0, 1, [11, 12, 13]));
    assert.deepEqual(new Set(signers.orderFor(idOf(1))), new Set(signers.usable));
  });
});

describe("whose turn it is, on the screen", () => {
  /** Three people, in the order in which this request asks them. A helper asks: their own no would take it back. */
  const inOrder = (needs: number) => {
    const stage = new Stage({ settings: groupOf("multisig-v2", 0, needs, [11, 12, 13]), helpers: 1 });
    stage.fund(500);
    const helper = stage.ringis[3] as Ringi;
    const hall = helper.asks();
    const order = signersOf(stage.settings).orderFor(hall.id);
    return { stage, helper, hall, order: order.map((key) => stage.ringis.find(({ signer }) => signer === key) as Ringi) };
  };
  const seen = ({ turn }: Request) => [
    (turn?.asked ?? []).map(({ seat, since }) => [seat, since.from, since.time, since.seat]),
    (turn?.backup ?? []).map(({ seat }) => seat),
  ];

  it("says who's asked, since when, and by whose word", () => {
    const { stage, hall, order } = inOrder(2);
    const [a, b, c] = order as [Ringi, Ringi, Ringi];
    const start = ["request", hall.time, 3];
    assert.deepEqual(seen(a.of(hall)), [[[a.seat, ...start], [b.seat, ...start]], [c.seat]]);
    assert.deepEqual([a, b, c].map((ringi) => ringi.of(hall).turn?.me), ["asked", "asked", "backup"]);
    a.signs(hall);
    assert.deepEqual(seen(a.of(hall)), [[[b.seat, ...start]], [c.seat]]);
    assert.deepEqual([a, b, c].map((ringi) => ringi.of(hall).turn?.me), [null, "asked", "backup"]);
    const no = b.refuses(hall);
    assert.deepEqual(seen(a.of(hall)), [[[c.seat, "refusal", no.time, b.seat]], []]);
    assert.deepEqual([a, b, c].map((ringi) => ringi.of(hall).turn?.me), [null, null, "asked"]);
    c.signs(hall);
    assert.deepEqual(seen(a.of(hall)), [[], []], "it only has to be sent");
    c.sends();
    stage.land(0);
    assert.equal(a.of(hall).turn, null, "and now it's in a block");
  });

  it("begins again when somebody signs who wasn't asked, and then somebody refuses", () => {
    const { hall, order } = inOrder(2);
    const [a, b, c] = order as [Ringi, Ringi, Ringi];
    c.signs(hall);
    assert.deepEqual(seen(c.of(hall)), [[[a.seat, "request", hall.time, 3]], [b.seat]]);
    const no = a.refuses(hall);
    assert.deepEqual(seen(c.of(hall)), [[[b.seat, "refusal", no.time, a.seat]], []]);
  });

  it("begins anew with the block that has moved the money", () => {
    const { stage, helper, hall, order } = inOrder(2);
    const [a, b, c] = order as [Ringi, Ringi, Ringi];
    const lamps = helper.asks({ payee: addressOf(singleKey(201)), amount: 70n * CKB });
    for (const ringi of [a, b]) ringi.signs(lamps);
    const no = a.refuses(hall);
    assert.deepEqual(seen(c.of(hall)), [[[b.seat, "request", hall.time, 3], [c.seat, "refusal", no.time, a.seat]], []]);
    c.sends();
    // In these tests a block comes every ten seconds, and an item every minute.
    stage.chain.mine(60);
    stage.land();
    const { cameFirst, turn } = c.of(hall);
    assert(cameFirst !== null && cameFirst.block.time > no.time);
    const start = { time: cameFirst.block.time, from: "block", seat: null };
    assert.deepEqual(turn?.asked.map(({ since }) => since), [start, start]);
  });

  it("isn't for a program that was taken out", () => {
    const { stage, hall, order } = inOrder(1);
    const [kai] = people(stage);
    const other = order.find(({ seat }) => seat !== 0) as Ringi;
    assert.notEqual(other.of(hall).turn?.me, null);
    kai.writes("removed", { key: other.key, items: [] });
    assert.deepEqual([other.of(hall).turn?.me, other.of(hall).offer], [null, null]);
    // The member is still one, and the next program that they join with can sign.
    assert.deepEqual(kai.of(hall).turn?.asked.map(({ seat }) => seat), [order[0]?.seat]);
  });
});
