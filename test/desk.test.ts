// Between the page and the program: what can be pressed, that one press does one thing, that Neuron gets what was on the
// screen, and that nothing is said to be done which the program hasn't said.

import assert from "node:assert/strict";
import { test } from "node:test";

import type { Request } from "../src/group/answer.ts";
import type { Calls, Form, Look, Opened, View, Words } from "../src/program/calls.ts";
import { deskOf, type DeskOptions } from "../src/program/desk.ts";
import type { Made } from "../src/program/group.ts";
import { plain } from "../src/words/group/text.ts";
import { CKB, PAYEE, addressOf, groupOf } from "./chain.ts";
import { singleKey } from "./build.ts";
import { cellAt, idOf } from "./group/items.ts";
import { KAI, LIN, RUI, at, hashOf } from "./screens/answers.ts";
import { ACTIONS, Stage, quickCheck, type Action, type Failure } from "./screens/stage.ts";

const deskFor = (stage: Stage, options: Partial<DeskOptions> = {}): Calls =>
  deskOf(stage, { check: quickCheck, now: () => stage.now, zone: "UTC", patience: 20_000, limit: 20_000, ...options });

/** What somebody reads after a press. When something has changed, that's what it is now. */
function textIn(answer: { readonly outcome: string }): string {
  if ("now" in answer && answer.now !== null) return textIn(answer.now as { readonly outcome: string });
  return "text" in answer ? plain(answer.text as Words) : answer.outcome;
}
function isView(answer: { readonly outcome: string }): asserts answer is View {
  assert.equal(answer.outcome, "view", textIn(answer));
}
function isLook(answer: { readonly outcome: string }): asserts answer is Look {
  assert.equal(answer.outcome, "look", textIn(answer));
}

async function open(desk: Calls, id: string): Promise<Opened> {
  const view = await desk.view({ open: id });
  isView(view);
  assert.ok(view.opened !== null);
  return view.opened;
}

const FORM: Form = { purpose: "Hall for the meeting", recipient: "", link: "", payee: addressOf(PAYEE), amount: "100", due: "", note: "" };
const wish = (form: Partial<Form> = {}, more: { readonly corrects?: string | null; readonly isOneMore?: boolean } = {}) =>
  ({ form: { ...FORM, ...form }, corrects: null, isOneMore: false, ...more });

const sayText = ({ says }: Opened) => says.map(({ tone, text }) => `${tone}: ${plain(text)}`);

// What's on the screen.

test("as long as the program can't say anything, the page says that and nothing else", async () => {
  const stage = new Stage(LIN);
  const desk = deskFor(stage);
  stage.answer = null;
  assert.match(textIn(await desk.view({ open: null })), /just started/);
  stage.answer = { outcome: "can't", reason: "group.failed", sentence: "This program failed to work this out." };
  assert.match(textIn(await desk.view({ open: null })), /can't say where everything stands/);
  assert.match(textIn(await desk.ask({ draft: "x" })), /too long ago/);
  assert.match(textIn(await desk.look(wish())), /can't say where everything stands/);
  assert.match(textIn(await desk.sign({ request: idOf(1), shown: "" })), /can't say where everything stands/);
  stage.answer = undefined;
  const view = await desk.view({ open: idOf(77) });
  isView(view);
  // It isn't there, so there's nothing to open.
  assert.equal(view.opened, null);
});

test("a payment is shown as its own file says it, whatever the request says", async () => {
  const stage = new Stage(LIN);
  const desk = deskFor(stage);
  const { id } = stage.ask(1, { content: { amount: 100n * CKB } });
  const right = await open(desk, id);
  assert.equal(right.payment?.words.title, "This pays 100 CKB to one address, from the group's money.");
  assert.equal(right.payment?.words.plain?.rest, "Nothing else leaves the group, except a fee of 0.00000593 CKB.");
  assert.deepEqual([right.can.sign, right.payment?.isNew, right.payment?.before], [true, true, "First payment to this address"]);
  assert.equal(right.asked.address, null);

  // Somebody else's address, another amount, another payment than the one that the rules name.
  const other = stage.paymentFor({ content: { ...stage.requests[0]?.content, amount: 9_000n * CKB } as Request["content"] });
  const elsewhere = stage.paymentFor({ content: { ...stage.requests[0]?.content, payee: addressOf(singleKey(77)) } as Request["content"] });
  const others = stage.paymentOf(groupOf("multisig-v2", 0, 2, [21, 22, 23]));
  const swaps: [string, (made: Made) => Made, RegExp][] = [
    ["whose money", (made) => ({ ...made, payment: others.transactionHash, file: stage.fileOf(others) }), /100 CKB to one address/],
    ["amount", (made) => ({ ...made, payment: other.transactionHash, file: stage.fileOf(other) }), /9,000 CKB to one address/],
    ["payee", (made) => ({ ...made, payment: elsewhere.transactionHash, file: stage.fileOf(elsewhere) }), /100 CKB to one address/],
    ["hash", (made) => ({ ...made, payment: hashOf(3) }), /100 CKB to one address/],
  ];
  for (const [name, change, title] of swaps) {
    stage.change = change;
    const desk = deskFor(stage);
    const wrong = await open(desk, id);
    assert.match(wrong.payment?.words.title ?? "", title, name);
    assert.equal(wrong.can.sign, false, name);
    assert.match(sayText(wrong)[0] ?? "", /^stop: Don't sign this\. It isn't the payment that Rui asked for/, name);
    // Not even when it's asked for by hand.
    const answer = await desk.sign({ request: id, shown: wrong.payment?.shown ?? "" });
    assert.equal(answer.outcome, "no", name);
  }
  assert.deepEqual(stage.placed, []);
});

test("what others have signed is another payment than the rules say: nothing to sign", async () => {
  const stage = new Stage(LIN);
  const { id, signing } = stage.ask(1, { by: [[KAI, at(10)]] });
  const good = await open(deskFor(stage), id);
  assert.deepEqual([good.can.sign, good.payment?.words.signers[0]?.state], [true, "1 has signed. 1 more signature is needed."]);
  assert.ok(signing !== null);
  // The program makes the right payment, but the rules' offer names another one.
  stage.ask(1, { by: [[KAI, at(10)]], offer: { do: "sign", payment: hashOf(5), request: { group: stage.worked().group, payee: addressOf(PAYEE), amount: 100n * CKB, first: stage.money.out_point }, cells: signing.cells } });
  const bad = await open(deskFor(stage), id);
  assert.equal(bad.can.sign, false);
});

test("a payment that doesn't pass the check isn't shown, and is tried again after a while", async () => {
  const stage = new Stage(LIN);
  const desk = deskFor(stage);
  const { id } = stage.ask(1);
  stage.change = (made) => ({ ...made, file: new TextEncoder().encode("{}") });
  const bad = await open(desk, id);
  assert.deepEqual([bad.payment, bad.isMaking, bad.can.sign, bad.can.refuse], [null, false, false, true]);
  assert.match(sayText(bad)[0] ?? "", /^careful: Ringi can't put this payment together now, and tries again in a moment/);
  const count = () => stage.done.filter((each) => each === "make").length;
  await open(desk, id);
  assert.equal(count(), 1);
  stage.change = (made) => made;
  stage.now += 11_000;
  // The old failure stands there until something better comes out.
  assert.equal((await open(desk, id)).payment, null);
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal((await open(desk, id)).can.sign, true);
  assert.equal(count(), 2);
});

test("while a payment is put together the page says so, and nothing can be signed", async () => {
  const stage = new Stage(LIN);
  const { id } = stage.ask(1);
  stage.fails.set("make", "never");
  const desk = deskFor(stage, { patience: 5, limit: 150 });
  const first = await open(desk, id);
  assert.deepEqual([first.isMaking, first.payment, first.can.sign], [true, null, false]);
  await new Promise((resolve) => setTimeout(resolve, 250));
  assert.match(sayText(await open(desk, id))[0] ?? "", /takes too long/);
});

test("a payment that takes longer to put together than Ringi waits is shown all the same, once it's there", async () => {
  const stage = new Stage(LIN);
  const { id } = stage.ask(1);
  let goOn = (): void => {};
  const slow = new Promise<void>((resolve) => (goOn = resolve));
  const desk = deskFor(stage, { patience: 5, limit: 150, check: async (...asked) => (await slow, quickCheck(...asked)) });
  await open(desk, id);
  await new Promise((resolve) => setTimeout(resolve, 250));
  assert.match(sayText(await open(desk, id))[0] ?? "", /takes too long/);
  goOn();
  // The clock of this desk stands still, so nothing begins anew: it's the first work that gets there.
  for (let i = 0; i < 500 && !(await open(desk, id)).can.sign; i += 1) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal((await open(desk, id)).can.sign, true);
  assert.equal(stage.done.filter((each) => each === "make").length, 1);
});

test("somebody else's signature makes other files, and the screen follows", async () => {
  const stage = new Stage(LIN);
  const desk = deskFor(stage);
  const { id } = stage.ask(1);
  const before = await open(desk, id);
  assert.equal(before.says.some(({ text }) => /last signature/.test(plain(text))), false);
  stage.ask(1, { by: [[KAI, at(12)]] });
  const after = await open(desk, id);
  assert.notEqual(after.payment?.shown, before.payment?.shown);
  assert.equal(after.says.some(({ text }) => /last signature/.test(plain(text))), true);
  // Whoever still has the old screen gets nothing written, and sees the new one.
  assert.equal((await desk.sign({ request: id, shown: before.payment?.shown ?? "" })).outcome, "changed");
  assert.deepEqual(stage.placed, []);
});

// Signing.

test("Neuron gets exactly what was on the screen, and as often as it's pressed, it's one file", async () => {
  const stage = new Stage(LIN);
  const desk = deskFor(stage);
  const { id } = stage.ask(1);
  const files: Made[] = [];
  stage.change = (made) => (files.push(made), made);
  const { payment } = await open(desk, id);
  const press = () => desk.sign({ request: id, shown: payment?.shown ?? "" });
  assert.deepEqual((await Promise.all([press(), press()])).map(({ outcome }) => outcome), ["done", "done"]);
  assert.deepEqual(new Set(stage.placed.map(({ request, made: { payment: hash, file, neuron } }) => JSON.stringify([request, hash, Buffer.from(file).toString(), neuron]))).size, 1);
  const [first] = files;
  assert.deepEqual(stage.placed[0]?.made, first);
  const after = await open(desk, id);
  assert.equal(plain(after.heading), "Now sign it in Neuron");
  assert.deepEqual(after.neuron?.steps.flatMap(({ shows }) => shows.map(({ amount }) => amount)), after.payment?.words.plain?.outputs.map(({ amount }) => amount));
  assert.equal(stage.facts().atNeuron.length, 1);
});

test("if the program makes anything else than what was on the screen, nothing is written", async () => {
  const others: [string, (made: Made, stage: Stage) => Made][] = [
    ["another hash", (made) => ({ ...made, payment: hashOf(3) })],
    ["another payment", (made, stage) => ({ ...made, file: stage.fileOf(stage.paymentFor({ content: { ...stage.requests[0]?.content, amount: CKB * 9_000n } as Request["content"] })) })],
    ["other bytes for Neuron", (made) => ({ ...made, neuron: { outcome: "written", file: new Uint8Array(3), last: false } })],
    ["the last signature", (made) => (made.neuron.outcome === "written" ? { ...made, neuron: { ...made.neuron, last: true } } : made)],
  ];
  for (const [name, change] of others) {
    const stage = new Stage(LIN);
    const desk = deskFor(stage);
    const { id } = stage.ask(1);
    const { payment } = await open(desk, id);
    stage.change = (made) => change(made, stage);
    assert.equal((await desk.sign({ request: id, shown: payment?.shown ?? "" })).outcome, "changed", name);
    assert.deepEqual(stage.placed, [], name);
  }
});

test("if anything has happened since, nothing is written", async () => {
  const changes: [string, (stage: Stage, id: string) => void, string][] = [
    ["somebody else's signature", (stage) => void stage.ask(1, { by: [[KAI, at(12)]] }), "changed"],
    ["taken back", (stage, id) => stage.replace(id, { state: "taken back", takenBack: { seat: RUI, time: at(12), why: null }, turn: null }), "no"],
    ["gone", (stage) => (stage.requests = []), "no"],
    ["in a block", (stage, id) => stage.replace(id, { paid: { payment: hashOf(1), block: { number: 1n, hash: hashOf(2), time: at(12) }, depth: 1n, byBoth: true, isSettled: false, version: id, together: [], signed: [] }, turn: null }), "no"],
    ["signed by this member already", (stage) => void stage.ask(1, { by: [[LIN, at(12)]] }), "no"],
    ["taken out of the group", (stage) => (stage.more = { me: { seat: LIN, isRemoved: true, canSign: true } }), "no"],
    ["a node is silent", (stage) => (stage.answer = null), "no"],
  ];
  for (const [name, change, outcome] of changes) {
    // Before the press, and while the program is still at it.
    for (const isMeanwhile of [false, true]) {
      const stage = new Stage(LIN);
      const desk = deskFor(stage);
      const { id } = stage.ask(1);
      const { payment } = await open(desk, id);
      if (isMeanwhile) stage.meanwhile = () => change(stage, id);
      else change(stage, id);
      const answer = await desk.sign({ request: id, shown: payment?.shown ?? "" });
      assert.equal(answer.outcome, outcome, `${name}, ${isMeanwhile}`);
      assert.deepEqual(stage.placed, [], name);
    }
  }
});

test("nothing can be signed that isn't offered, and nothing by whoever has no key", async () => {
  for (const [seat, changes] of [[RUI, {}], [KAI, { by: [[KAI, at(10)]] as const }], [LIN, { state: "over", turn: null }], [LIN, { offer: { do: "explain", payments: [hashOf(9)] } }]] as const) {
    const stage = new Stage(seat);
    const { id } = stage.ask(1, changes);
    const desk = deskFor(stage);
    const opened = await open(desk, id);
    assert.deepEqual([opened.can.sign, opened.payment], [false, null]);
    assert.match(textIn(await desk.sign({ request: id, shown: "" })), /isn't possible any more/);
    assert.equal((await desk.load({ request: id }, new Uint8Array(3))).outcome, seat === KAI ? "done" : "no");
    assert.deepEqual([stage.placed, stage.loaded], [[], []]);
    assert.ok(!stage.done.includes("make"));
  }
});

test("when Neuron can't sign for the group, there's no button for it", async () => {
  const stage = new Stage(LIN);
  stage.change = (made) => ({ ...made, neuron: { outcome: "can't", reason: "group.2024", sentence: "Neuron doesn't know that one." } });
  const { id } = stage.ask(1);
  const desk = deskFor(stage);
  const { can, heading, payment } = await open(desk, id);
  assert.deepEqual([can.sign, plain(heading)], [false, "Neuron can't sign this"]);
  assert.equal((await desk.sign({ request: id, shown: payment?.shown ?? "" })).outcome, "no");
  assert.deepEqual(stage.placed, []);
});

// Asking.

test("what was looked at is what's sent, and the second press sends nothing", async () => {
  const stage = new Stage(RUI);
  const desk = deskFor(stage);
  const look = await desk.look(wish({ link: "https://talk.example/t/1", note: "Thanks!", due: "2027-01-14", amount: "1,500.5" }));
  isLook(look);
  assert.deepEqual([look.title, plain(look.told)], ["Pay 1,500.5 CKB", "Kai and Lin are asked to check it and sign. Sam is the backup. Nothing moves until 2 of the 3 who can sign have done so."]);
  assert.deepEqual([stage.added, stage.requests], [[], []]);
  const answers = await Promise.all([desk.ask({ draft: look.draft }), desk.ask({ draft: look.draft })]);
  answers.push(await desk.ask({ draft: look.draft }));
  for (const answer of answers) assert.deepEqual(answer, { outcome: "asked", request: look.draft });
  assert.equal(stage.added.length, 1);
  assert.equal(stage.done.filter((each) => each === "add").length, 1);
  const [{ item } = { item: null }] = stage.added;
  assert.equal(item?.id, look.draft);
  assert.deepEqual(item?.content, {
    rules: 1,
    payee: addressOf(PAYEE),
    amount: 150_050_000_000n,
    purpose: "Hall for the meeting",
    link: "https://talk.example/t/1",
    note: "Thanks!",
    due: "2027-01-14",
    first: stage.money.out_point,
    earlier: [],
  });
});

test("if something came in between, it's looked at once more, and nothing is sent", async () => {
  const stage = new Stage(RUI);
  const desk = deskFor(stage);
  const look = await desk.look(wish());
  isLook(look);
  // Somebody has asked for the same in the meantime.
  stage.ask(4, {});
  const answer = await desk.ask({ draft: look.draft });
  assert.ok(answer.outcome === "changed" && answer.now.outcome === "same");
  assert.equal(answer.now.others[0]?.request, idOf(4));
  // "One more" has an amount that nobody else has.
  const more = await desk.look(wish({}, { isOneMore: true }));
  isLook(more);
  assert.equal(more.title, "Pay 100.00000001 CKB");

  // The address was paid in the meantime.
  stage.before_ = [{ payment: hashOf(4), block: { number: 1n, hash: hashOf(5), time: at(11) }, depth: 1n, byBoth: true, amount: 1n }];
  const paid = await desk.ask({ draft: more.draft });
  assert.ok(paid.outcome === "changed");
  isLook(paid.now);
  assert.match(plain(paid.now.says[0]?.text ?? []), /Paid once before/);
  // It's the same request, so the same draft: now it can be sent.
  assert.equal(paid.now.draft, more.draft);

  // Other money pays it, so it's another request.
  const { before } = stage;
  stage.before = (asked) => ({ ...before(asked), first: cellAt(5) }) as never;
  const moved = await desk.ask({ draft: more.draft });
  assert.ok(moved.outcome === "changed");
  isLook(moved.now);
  assert.notEqual(moved.now.draft, more.draft);
  stage.before = before;

  // Ten minutes later, somebody else's clock would say that it was asked long ago.
  stage.now += 11 * 60_000;
  const old = await desk.ask({ draft: more.draft });
  assert.ok(old.outcome === "changed");
  isLook(old.now);
  assert.notEqual(old.now.draft, more.draft);
  assert.deepEqual(stage.added, []);
  assert.equal((await desk.ask({ draft: old.now.draft })).outcome, "asked");
  assert.equal(stage.added.length, 1);
  assert.match(textIn(await desk.ask({ draft: idOf(9) })), /too long ago/);
});

test("the same form in two tabs: the second one is asked whether it's the same", async () => {
  const stage = new Stage(RUI);
  const desk = deskFor(stage);
  const [one, two] = [await desk.look(wish()), await desk.look(wish({ note: "Second tab" }))];
  isLook(one);
  isLook(two);
  const [first, second] = await Promise.all([desk.ask({ draft: one.draft }), desk.ask({ draft: two.draft })]);
  assert.equal(first.outcome, "asked");
  assert.ok(second.outcome === "changed" && second.now.outcome === "same");
  assert.equal(stage.added.length, 1);
});

test("a correction names all earlier versions, and mistakes go to their fields", async () => {
  const stage = new Stage(RUI);
  const desk = deskFor(stage);
  const before = stage.ask(1, { content: { earlier: [idOf(8)] }, story: idOf(8) });
  stage.so = { own: new Set([before.id]) };
  const { can } = await open(desk, before.id);
  assert.equal(can.change?.corrects, before.id);
  const look = await desk.look(wish({ ...can.change?.form, amount: "90" }, { corrects: before.id }));
  isLook(look);
  await desk.ask({ draft: look.draft });
  const [{ item } = { item: null }] = stage.added;
  assert.ok(item?.type === "request");
  assert.deepEqual(item.content.earlier, [idOf(1), idOf(8)].sort());

  const wrong = await desk.look(wish({ purpose: "", amount: "1,5" }));
  assert.ok(wrong.outcome === "mistakes");
  assert.deepEqual(Object.keys(wrong.fields).sort(), ["amount", "purpose"]);
  const at_ = (reason: string) => {
    stage.before = () => ({ outcome: "can't", reason, sentence: "…" }) as never;
    return desk.look(wish());
  };
  const payee = await at_("payee.old-address");
  assert.ok(payee.outcome === "mistakes" && payee.fields.payee?.includes("old form"));
  assert.match(textIn(await at_("ask.no-money")), /no money yet/);
});

test("so many looks are kept in mind, and no more", async () => {
  const stage = new Stage(RUI);
  const desk = deskFor(stage);
  const looks: string[] = [];
  for (let i = 0; i < 60; i++) {
    const look = await desk.look(wish({ note: `${i}` }));
    isLook(look);
    looks.push(look.draft);
  }
  assert.match(textIn(await desk.ask({ draft: looks[0] ?? "" })), /too long ago/);
  assert.equal((await desk.ask({ draft: looks.at(-1) ?? "" })).outcome, "asked");
});

test("a request that wouldn't count is never sent", async () => {
  const stage = new Stage(RUI);
  const desk = deskFor(stage);
  const tryOut = stage.tryOut;
  stage.tryOut = (item) => ({ ...stage.worked([]), ignored: [{ id: item.id, reason: "counts.stranger", sentence: "Whoever wrote this isn't in the group." }] });
  assert.match(textIn(await desk.look(wish())), /isn't in the group/);
  stage.tryOut = tryOut;
  assert.equal((await desk.look(wish())).outcome, "look");
});

// Saying no, and everything else.

test("a no is sent once, with its reason, and only by whoever can say it", async () => {
  const stage = new Stage(LIN);
  const desk = deskFor(stage);
  const { id } = stage.ask(1);
  assert.deepEqual(await desk.refuse({ request: id, why: "  " }), { outcome: "mistakes", fields: { why: "Say why, in a few words. Whoever asked needs it to go on." } });
  const press = () => desk.refuse({ request: id, why: "Their post names another address." });
  assert.deepEqual(await Promise.all([press(), press()]), [{ outcome: "done" }, { outcome: "done" }]);
  assert.equal(stage.added.length, 1);
  assert.deepEqual(stage.added[0]?.item.content, { request: id, why: "Their post names another address." });
  // Another reason from another tab: that one wasn't sent, so nobody says it was.
  assert.equal((await desk.refuse({ request: id, why: "Too much." })).outcome, "no");
  // Not one's own, not somebody else's, not twice, not after it's over.
  assert.equal((await desk.takeBack({ request: id, why: "" })).outcome, "no");
  stage.ask(2, { by: [[LIN, at(11)]] });
  assert.equal((await desk.refuse({ request: idOf(2), why: "No." })).outcome, "no");
  stage.ask(3, { state: "over", turn: null });
  assert.equal((await desk.refuse({ request: idOf(3), why: "No." })).outcome, "no");
  assert.match(textIn(await desk.refuse({ request: idOf(4), why: "No." })), /isn't here any more/);
  assert.equal(stage.added.length, 1);
});

test("whoever asked takes it back, once, and with or without a reason", async () => {
  const stage = new Stage(RUI);
  const desk = deskFor(stage);
  const { id } = stage.ask(1);
  assert.equal((await desk.refuse({ request: id, why: "No." })).outcome, "no");
  assert.deepEqual(await desk.takeBack({ request: id, why: "" }), { outcome: "done" });
  assert.deepEqual(await desk.takeBack({ request: id, why: "" }), { outcome: "done" });
  assert.deepEqual(stage.added.map(({ item }) => item.content), [{ request: id }]);
  assert.equal(plain((await open(desk, id)).heading), "Taken back");
});

test("“by hand” counts for a payment that nothing explains, and for no other", async () => {
  const stage = new Stage(LIN);
  const desk = deskFor(stage);
  const payment = hashOf(9);
  stage.more = { unexplained: [{ payment, block: { number: 1n, hash: hashOf(8), time: at(11) }, depth: 100n, byBoth: true, paid: [], named: [], stops: [] }] };
  assert.equal((await desk.byHand({ payment: hashOf(7) })).outcome, "no");
  // While the others can't be heard, or no node answers, somebody may have explained it already. If it could be said all
  // the same, the group might pay twice.
  for (const heard of [null, stage.now - 11 * 60_000]) {
    stage.so = { heard };
    assert.equal((await desk.byHand({ payment })).outcome, "no", `${heard}`);
  }
  stage.so = { isAllHere: false };
  assert.equal((await desk.byHand({ payment })).outcome, "no", "only one of the relays has answered");
  stage.so = { heard: stage.now - 9 * 60_000 };
  stage.nodes = 0;
  assert.equal((await desk.byHand({ payment })).outcome, "no", "no node");
  assert.ok(!stage.done.includes("byHand"));
  stage.nodes = 1;
  assert.deepEqual([await desk.byHand({ payment }), await desk.byHand({ payment })], [{ outcome: "done" }, { outcome: "done" }]);
  assert.equal(stage.done.filter((each) => each === "byHand").length, 1);
});

test("a file by hand goes to the program as it is", async () => {
  const stage = new Stage(LIN);
  const desk = deskFor(stage);
  const { id } = stage.ask(1);
  const file = new Uint8Array([1, 2, 3]);
  assert.deepEqual(await desk.load({ request: id }, file), { outcome: "done" });
  assert.deepEqual(stage.loaded, [{ request: id, file }]);
  stage.load = async () => ({ outcome: "can't", reason: "file.unsigned", sentence: "…" });
  assert.match(textIn(await desk.load({ request: id }, file)), /^That file has no signature in it.*Nothing was signed\.$/);
});

// The program's own failures.

/** Every press, and which of the program's actions it needs. */
const PRESSES: readonly (readonly [name: string, seat: number, needs: readonly Action[], press: (desk: Calls, stage: Stage) => Promise<{ readonly outcome: string }>, isDone: (stage: Stage) => boolean])[] = [
  ["look", RUI, ["before", "tryOut", "write"], (desk) => desk.look(wish({ purpose: "Second one", amount: "7" })), () => false],
  ["ask", RUI, ["before", "tryOut", "add"], (desk) => desk.ask({ draft: drafts.get(desk) ?? "" }), ({ added }) => added.length > 0],
  ["refuse", LIN, ["write", "add"], (desk) => desk.refuse({ request: idOf(1), why: "No." }), ({ added }) => added.length > 0],
  ["take back", RUI, ["write", "add"], (desk) => desk.takeBack({ request: idOf(1), why: "" }), ({ added }) => added.length > 0],
  ["by hand", LIN, ["byHand"], (desk) => desk.byHand({ payment: hashOf(9) }), ({ more }) => more.unexplained?.length === 0],
  ["sign", LIN, ["make", "place", "paidBefore"], (desk) => desk.sign({ request: idOf(1), shown: shown.get(desk) ?? "" }), ({ placed }) => placed.length > 0],
  ["load", LIN, ["load"], (desk) => desk.load({ request: idOf(1) }, new Uint8Array(3)), ({ loaded }) => loaded.length > 0],
];
const drafts = new WeakMap<Calls, string>();
const shown = new WeakMap<Calls, string>();
const GOOD = /^(done|asked|look)$/;

test("whichever of the nine actions fails, however it fails: nobody hears that it was done, and the next press works", async () => {
  const seen = new Set<Action>();
  for (const [name, seat, needs, press, isDone] of PRESSES) {
    for (const action of needs) {
      const isSlow = ["add", "byHand", "make", "place", "load"].includes(action);
      const failures: Failure[] = [...(action === "paidBefore" ? [] : ["can't", "nothing"] as const), "throws", ...(isSlow ? ["never"] as const : [])];
      for (const failure of failures) {
        const what = `${name}: ${action} ${failure}`;
        const stage = new Stage(seat);
        const lines: string[] = [];
        const desk = deskFor(stage, { limit: failure === "never" ? 300 : 20_000, log: (line) => lines.push(line) });
        stage.ask(1);
        stage.more = { unexplained: [{ payment: hashOf(9), block: { number: 1n, hash: hashOf(8), time: at(11) }, depth: 100n, byBoth: true, paid: [], named: [], stops: [] }] };
        if (seat === RUI) {
          const look = await desk.look(wish({ payee: addressOf(singleKey(9)) }));
          isLook(look);
          drafts.set(desk, look.draft);
        }
        if (name === "sign") shown.set(desk, (await open(desk, idOf(1))).payment?.shown ?? "");

        const before = JSON.stringify(await desk.view({ open: idOf(1) }));
        stage.fails.set(action, failure);
        const answer = await press(desk, stage);
        seen.add(action);
        assert.ok(stage.done.includes(action), what);
        assert.doesNotMatch(answer.outcome, GOOD, what);
        // It says what happened, and what to do or that nothing was done.
        assert.match(textIn(answer), /Nothing was (sent|signed|written)|nothing was sent|nothing has changed|no file for Neuron|couldn't put the file|Look at the page once more|mistakes|can't show this/, what);
        assert.doesNotMatch(textIn(answer), /undefined|null|\[object/, what);
        assert.equal(isDone(stage), false, what);
        if (failure === "throws" || failure === "nothing" || failure === "never") assert.ok(lines.some((line) => line.startsWith("failed: ")) || action === "before", what);

        // It heals, and the same press does it after all.
        stage.fails.clear();
        assert.equal(JSON.stringify(await desk.view({ open: idOf(1) })).replace(/"isMaking":true/, '"isMaking":false').length > 0, true);
        assert.match((await press(desk, stage)).outcome, GOOD, `${what}, after that`);
        assert.ok(isDone(stage) || name === "look", what);
        assert.ok(before.length > 0);
      }
    }
  }
  assert.deepEqual([...seen].sort(), [...ACTIONS].sort());
});

test("a press that's still going on doesn't let the next one overtake it", async () => {
  const stage = new Stage(LIN);
  const desk = deskFor(stage);
  const { id } = stage.ask(1);
  const { payment } = await open(desk, id);
  const answers = await Promise.all([
    desk.refuse({ request: id, why: "Too much." }),
    desk.sign({ request: id, shown: payment?.shown ?? "" }),
  ]);
  // The no was first. Whoever said it can think again, and sees that they've said it: but this press came before that.
  assert.deepEqual(answers.map(({ outcome }) => outcome), ["done", "done"]);
  assert.deepEqual(stage.done.filter((each) => ["add", "place"].includes(each)), ["add", "place"]);
});

test("what comes too late is written nowhere", async () => {
  const stage = new Stage(LIN);
  const { id } = stage.ask(1);
  const desk = deskFor(stage, { limit: 400 });
  const { payment } = await open(desk, id);
  const make = stage.make;
  stage.make = async (offer) => {
    await new Promise((resolve) => setTimeout(resolve, 700));
    return make(offer);
  };
  const answer = await desk.sign({ request: id, shown: payment?.shown ?? "" });
  assert.equal(answer.outcome, "no");
  await new Promise((resolve) => setTimeout(resolve, 900));
  assert.deepEqual(stage.placed, []);
});
