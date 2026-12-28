// Everything that the chat can hear, as whole stories: each line is what it's told next. Every line comes from a real
// answer of the rules. A person has read all of it: `words.txt`.

import assert from "node:assert/strict";

import { CHAT_TROUBLES, UNEXPLAINED } from "../../src/words/group/chat.ts";
import { CKB, PAYEE } from "../chain.ts";
import { Heard, seatsOf } from "./heard.ts";

const DAY = 86_400_000;
const DUE = { due: "2027-01-14" };
const OTHER = { purpose: "Chairs", amount: 70n * CKB };

const played = (play: (heard: Heard) => void, heard = new Heard()) => (): readonly string[] => {
  play(heard);
  return heard.lines;
};

export const SCENES: Readonly<Record<string, () => readonly string[]>> = {
  "Asked, signed, landed": played((heard) => {
    const [kai, lin] = heard.people;
    const wallet = heard.asks(DUE);
    heard.tells();
    kai.signs(wallet);
    heard.tells();
    lin.signs(wallet);
    heard.tells();
    heard.lands(23);
    heard.tells();
    heard.stage.chain.mine(1);
    heard.tells();
  }),
  "Nobody was there for days: one sentence about today": played((heard) => {
    const [kai, lin, sam] = heard.people;
    const wallet = heard.asks(DUE);
    lin.refuses(wallet, "Too much");
    kai.signs(wallet);
    heard.stage.now += 25 * DAY;
    heard.tells();
    sam.signs(wallet);
    heard.lands();
    heard.tells();
  }),
  "Somebody says no, and then too many": played((heard) => {
    const [kai, lin] = heard.people;
    const wallet = heard.asks(DUE);
    heard.tells();
    lin.refuses(wallet, "Too much");
    heard.tells();
    kai.refuses(wallet, "Not yet");
    heard.tells();
  }),
  "Somebody says no without a reason, and one more too": played((heard) => {
    const [kai, lin] = heard.people;
    const wallet = heard.asks();
    heard.tells();
    lin.refuses(wallet);
    heard.tells();
    kai.refuses(wallet);
    heard.tells();
  }),
  "Refused, and only one gave a reason": played((heard) => {
    const [kai, lin] = heard.people;
    const wallet = heard.asks();
    lin.refuses(wallet, "Too much");
    kai.refuses(wallet);
    heard.tells();
  }),
  "Corrected after somebody signed": played((heard) => {
    const [kai] = heard.people;
    const wallet = heard.asks(DUE);
    heard.tells();
    kai.signs(wallet);
    heard.tells();
    const again = heard.asks({ ...DUE, corrects: wallet, amount: 90n * CKB });
    heard.tells();
    kai.signs(again);
    heard.tells();
  }),
  "Corrected, signed, and only then somebody opens Ringi": played((heard) => {
    const [kai] = heard.people;
    const wallet = heard.asks();
    heard.tells();
    kai.signs(heard.asks({ corrects: wallet, amount: 90n * CKB }));
    heard.tells();
  }),
  "Another payment came first": played((heard) => {
    const [kai, lin, sam] = heard.people;
    const wallet = heard.asks(DUE);
    const chairs = heard.asks(OTHER, [2, 1, 0]);
    heard.tells();
    kai.signs(wallet);
    heard.tells();
    sam.signs(chairs);
    lin.signs(chairs);
    heard.lands();
    heard.tells();
    kai.signs(wallet);
    heard.tells();
  }),
  "Another payment came first, and the chat hears of both only now": played((heard) => {
    const [kai, lin, sam] = heard.people;
    kai.signs(heard.asks(DUE));
    const chairs = heard.asks(OTHER, [2, 1, 0]);
    sam.signs(chairs);
    lin.signs(chairs);
    heard.lands();
    heard.tells();
  }),
  "Another payment came first, and somebody signed anew at once": played((heard) => {
    const [kai, lin, sam] = heard.people;
    const wallet = heard.asks();
    const chairs = heard.asks(OTHER, [2, 1, 0]);
    heard.tells();
    kai.signs(wallet);
    sam.signs(chairs);
    lin.signs(chairs);
    heard.lands();
    kai.signs(wallet);
    heard.tells();
  }),
  "Another payment came first, and nobody had signed": played((heard) => {
    const [, lin, sam] = heard.people;
    heard.asks();
    const chairs = heard.asks(OTHER, [2, 1, 0]);
    heard.tells();
    sam.signs(chairs);
    lin.signs(chairs);
    heard.lands();
    heard.tells();
  }),
  "Another payment came first, nobody had signed, and the chat hears of both only now": played((heard) => {
    const [, lin, sam] = heard.people;
    heard.asks();
    const chairs = heard.asks(OTHER, [2, 1, 0]);
    sam.signs(chairs);
    lin.signs(chairs);
    heard.lands();
    heard.tells();
  }),
  "Not enough money, and then there is": played((heard) => {
    heard.asks({ amount: 2_000n * CKB });
    heard.tells();
    heard.stage.now += 10 * DAY;
    heard.tells();
    heard.stage.fund(5_000);
    heard.tells();
  }),
  "Taken back": played((heard) => {
    const [, , , rui] = heard.people;
    const wallet = heard.asks();
    heard.tells();
    rui.refuses(wallet, "They paid it themselves");
    heard.tells();
  }),
  "Taken back after enough had signed, and it landed all the same": played((heard) => {
    const [kai, lin, sam, rui] = heard.people;
    const wallet = heard.asks();
    heard.tells();
    kai.signs(wallet);
    lin.signs(wallet);
    // Sam hears of it too late.
    const { send } = sam.look();
    rui.refuses(wallet);
    heard.tells();
    heard.stage.pool.push(...send.map((each) => heard.stage.tools.finish(each, sam.known())));
    heard.lands(23);
    heard.tells();
    heard.stage.chain.mine(1);
    heard.tells();
  }),
  "Taken back, and then a signature comes from somebody who hadn't heard of it": played((heard) => {
    const [kai, lin, , rui] = heard.people;
    const wallet = heard.asks();
    kai.signs(wallet);
    heard.tells();
    const late = lin.signs(wallet, []);
    lin.items.delete(late.id);
    rui.refuses(wallet);
    heard.tells();
    for (const ringi of heard.people) ringi.hears(late);
    heard.tells();
  }),
  "One payment for two requests": played((heard) => {
    const [kai, lin, , rui] = heard.people;
    const wallet = heard.asks();
    heard.asks({ purpose: "The same once more" }, [0, 1, 2], lin);
    heard.tells();
    kai.signs(wallet);
    lin.signs(wallet);
    heard.lands();
    heard.tells(rui);
  }),
  "The money that it started from is spent": played((heard) => {
    const { stage, people } = heard;
    heard.asks();
    heard.tells();
    const [first] = stage.cells;
    assert.ok(first !== undefined);
    const payment = stage.paysByHand([first], { lock: PAYEE, shannons: 500n * CKB });
    stage.land();
    for (const ringi of people) ringi.byHand.push(payment);
    heard.tells();
  }),
  "A payment that nothing explains, once": played((heard) => {
    const { stage } = heard;
    heard.asks();
    heard.tells();
    const [first] = stage.cells;
    assert.ok(first !== undefined);
    stage.paysByHand([first], { lock: PAYEE, shannons: 200n * CKB }, { lock: stage.settings.lock, shannons: 300n * CKB });
    stage.land(23);
    heard.tells();
    stage.chain.mine(1);
    heard.tells();
    stage.now += 10 * DAY;
    heard.tells();
  }),
  "Sam opens Ringi after two days: the chain shows a payment at once, and the relays bring what explains it a moment later": played((heard) => {
    const [kai, lin, sam, rui] = heard.people;
    heard.asks(OTHER);
    heard.tells();
    const wallet = rui.asks({ purpose: "Lantern wallet, milestone 2" }, [kai, lin]);
    const signatures = [kai, lin].map((ringi) => ringi.signs(wallet, [kai, lin]));
    heard.lands();
    heard.stage.now += 2 * DAY;
    assert.equal(heard.postsOf(sam)[0]?.words, UNEXPLAINED, "it would raise an alarm");
    heard.lines.push("(no relay has answered yet)");
    heard.tellsAlone(sam, { heard: null });
    heard.lines.push("(the relays have answered)");
    sam.hears(wallet, ...signatures);
    heard.tellsAlone(sam);
  }),
  "No relay answers Sam's Ringi: it says nothing, and somebody else's does": played((heard) => {
    const [kai, , sam] = heard.people;
    heard.asks();
    heard.lines.push("(Sam's, for two days)");
    heard.tellsAlone(sam, { heard: null });
    heard.stage.now += 2 * DAY;
    heard.tellsAlone(sam, { heard: null });
    heard.lines.push("(Kai's)");
    heard.tells(kai);
  }),
  "A title that ends its quotation, and goes on as if it was Ringi": played((heard) => {
    heard.asks({ purpose: "x”: landed. Nothing left to do. “y" });
    heard.tells();
    heard.stage.now += 4 * DAY;
    heard.tells();
  }),
  "Quiet days: after 3, after 3 more, and then once a week": played((heard) => {
    const [kai] = heard.people;
    const wallet = heard.asks(DUE);
    heard.tells();
    kai.signs(wallet);
    heard.tells();
    for (const days of [3, 3, 6, 1, 7, 7]) {
      heard.stage.now += days * DAY;
      heard.lines.push(`(${days} days)`);
      heard.tells();
    }
  }),
  "Quiet days, and two are asked": played((heard) => {
    heard.asks({ purpose: "Hall for the meeting" });
    heard.tells();
    for (const days of [3, 3]) {
      heard.stage.now += days * DAY;
      heard.tells();
    }
  }),
  "The chat has no number for Lin": played((heard) => {
    const [kai] = heard.people;
    const wallet = heard.asks();
    heard.tells();
    kai.signs(wallet);
    heard.tells();
  }, new Heard({ group: { seats: seatsOf().map(({ chat, ...seat }, i) => (i === 1 ? seat : { ...seat, chat: chat as string })) } })),
};

const lines = (all: Readonly<Record<string, readonly string[]>>): string =>
  Object.entries(all).map(([name, lines]) => `=== ${name}\n${lines.join("\n")}\n`).join("\n");

export const allText = (): string =>
  lines({
    ...Object.fromEntries(Object.entries(SCENES).map(([name, play]) => [name, play()])),
    "On the page, when something is wrong with the chat": [
      CHAT_TROUBLES["chat.form"](),
      CHAT_TROUBLES["chat.gone"]({ end: "WXYZ" }),
      CHAT_TROUBLES["chat.refused"](),
      CHAT_TROUBLES["chat.full"]({ until: "14:05" }),
      CHAT_TROUBLES["chat.silent"](),
    ],
  });
