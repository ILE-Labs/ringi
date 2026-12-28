// What Ringi says about a group: every sentence in full, whose words are whose, and nothing that isn't so.

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

import { REASONS as ENGINE } from "../src/engine/reasons.ts";
import type { Answer, Request } from "../src/group/answer.ts";
import { LIMITS } from "../src/group/limits.ts";
import { REASONS as RULES } from "../src/group/reasons.ts";
import { REASONS as NEURON } from "../src/neuron/reasons.ts";
import type { Theirs, View, Words } from "../src/program/calls.ts";
import { peopleOf } from "../src/words/group/people.ts";
import { cantAsk, lookWords, mistakeOf, notLoaded, readForm, sceneOf, shannonsIn, viewOf, whenOf } from "../src/words/group/index.ts";
import { plain, theirs } from "../src/words/group/text.ts";
import { waitText } from "../src/words/group/waits.ts";
import { ckb } from "../src/words/numbers.ts";
import { FACTS, KAI, LIN, NOW, RUI, SAM, answerFor, at, fileFor, hashOf, members, no, paid, request, signing, turn, waiting } from "./screens/answers.ts";
import { ALL, SCENES, lantern, type SceneOf } from "./screens/scenes.ts";
import { silenced } from "./screens/silence.ts";
import { sentencesIn } from "./screens/sentences.ts";
import { allText, viewFor } from "./screens/text.ts";
import { CKB, PAYEE, addressOf } from "./chain.ts";
import { cellAt, idOf } from "./group/items.ts";

test("every sentence about a group is exactly the one that was read and approved", () => {
  const all = (text: string) => new Map(text.split(/^=== /m).slice(1).map((part) => {
    const end = part.indexOf("\n");
    return [part.slice(0, end), part.slice(end + 1).trimEnd()] as const;
  }));
  const wanted = all(readFileSync(new URL("./screens/words.txt", import.meta.url), "utf8"));
  const found = all(allText());
  for (const [name, text] of found) assert.equal(text, wanted.get(name), name);
  assert.deepEqual([...found.keys()], [...wanted.keys()]);
  assert.ok(found.size > 80);
});

test("no scene says of anybody what the rules never would", () => {
  let count = 0;
  for (const [name, { answer }] of Object.entries(SCENES)) {
    if (answer?.outcome !== "worked out") continue;
    const { me, requests } = answer;
    for (const { turn: its, signing: at, refusals, missing } of requests) {
      if (its === null || (its.asked.length === 0 && missing > 0)) continue;
      // Everybody who can sign has done so, has said no, is asked, or is the backup, and only one of these.
      const said = new Set(refusals.filter(({ counts }) => counts).map(({ seat }) => seat));
      const all = [...(at?.signed ?? []).map(({ seat }) => seat), ...said, ...its.asked.map(({ seat }) => seat), ...its.backup.map(({ seat }) => seat)];
      const wanted = [KAI, LIN, SAM].filter((seat) => seat !== me.seat || me.canSign);
      assert.deepEqual(all.sort(), wanted.sort(), name);
      count += 1;
    }
  }
  assert.ok(count > 60, `${count}`);
});

test("somebody who signed and said no is told with both, as a warning, whichever time is the later one", () => {
  // Somebody else can have passed the signature on. Then its time is theirs, and says nothing about which came first.
  const told = (signedAt: number, saidAt: number) => {
    const asked = request(1, { refusals: [no(KAI, saidAt, "Too much.", false)], signing: signing(1, [[KAI, signedAt]]), turn: turn([[LIN, at(9)]], [SAM]) });
    const { opened } = viewFor({ answer: answerFor(LIN, [asked]), facts: FACTS, open: asked.id });
    assert.ok(opened !== null);
    return {
      says: opened.says.filter(({ text }) => plain(text).includes("said no")).map(({ tone, text }) => [tone, plain(text)]),
      story: opened.story.map(({ text }) => plain(text)),
    };
  };
  const says = [["careful", "Kai signed it, and also said no: “Too much.” The signature counts."]];
  assert.deepEqual(told(at(10), at(11)), { says, story: ["Asked by Rui", "Kai's signature came in", "Kai said no"] });
  assert.deepEqual(told(at(11), at(10)), { says, story: ["Asked by Rui", "Kai said no", "Kai's signature came in"] });
});

test("the approved text leaves out no sentence that's in the source", () => {
  const folder = new URL("../src/words/group/", import.meta.url);
  const text = readFileSync(new URL("./screens/words.txt", import.meta.url), "utf8");
  // What the chat hears has a list of its own (`chat-words.test.ts`).
  const files = ["../labels.ts", ...readdirSync(folder).filter((name) => name.endsWith(".ts") && name !== "chat.ts")];
  const pieces = files.flatMap((name) =>
    sentencesIn(readFileSync(new URL(name, folder), "utf8")).filter((piece) => !/^[a-z]+\.[a-z-]+$/.test(piece)).map((piece) => [name, piece] as const),
  );
  assert.ok(pieces.length > 200);
  assert.deepEqual(pieces.filter(([, piece]) => !text.includes(piece)), []);
});

test("every reason has words that say what to do, and not only the rules' own sentence", () => {
  const all = Object.entries({ ...RULES, ...ENGINE });
  const of = (start: string) => all.filter(([reason]) => reason.startsWith(start));
  for (const [reason, sentence] of [...of("wait."), ...of("money."), ...of("nodes.")]) {
    assert.notEqual(waitText({ reason, sentence }), sentence, reason);
  }
  for (const [reason, sentence] of of("ask.")) assert.ok(!plain(cantAsk({ reason, sentence }).text).includes(sentence), reason);
  for (const [reason, sentence] of [...of("payee."), ...of("amount.")]) {
    const mistake = mistakeOf({ reason, sentence, amounts: { least: 1n, has: 1n, most: null, exactly: null } });
    assert.ok(mistake !== null && !Object.values(mistake.fields).includes(sentence), reason);
  }
  for (const [reason, sentence] of Object.entries(NEURON).filter(([name]) => name.startsWith("file."))) {
    assert.ok(!plain(notLoaded({ outcome: "can't", reason, sentence }).text).includes(sentence), reason);
  }
});

// Whose words are whose.

/** Every text in an answer, and whether it's Ringi's own. */
function* piecesOf(value: unknown): Generator<{ readonly text: string; readonly isOurs: boolean }> {
  if (typeof value === "string") yield { text: value, isOurs: true };
  else if (typeof value === "object" && value !== null) {
    if ("theirs" in value) yield { text: (value as Theirs).theirs, isOurs: false };
    else for (const [name, each] of Object.entries(value)) if (!["words", "form"].includes(name)) yield* piecesOf(each);
  }
}

const HIDING = "\u202e\u2066\u200f\u0007\n\u2028";
const EVIL = `EVIL<img src=x onerror=alert(1)>${HIDING}${"\u{1F600}Z".repeat(5_000)}`;
const evilRequest = (changes = {}): Request =>
  request(0x3f2a, { content: { purpose: EVIL, recipient: EVIL, note: EVIL }, refusals: [no(LIN, at(10), EVIL), no(KAI, at(10), EVIL)], ...changes });
function evilAnswer(seat: number, requests: readonly Request[]): Answer {
  const { group, ...rest } = answerFor(seat, requests);
  return { ...rest, group: { ...group, name: EVIL, members: members([EVIL, `${EVIL}2`, `3${EVIL}`, `4${EVIL}`]) } };
}

test("whoever has to do something about a wait is told so and gets the button for it, and nobody else", () => {
  // As the rules have it: who can end a wait, and whether anything else can.
  const [ANEW, AMOUNT] = ["take it back and ask anew", "correct the amount"];
  const HELPS: Readonly<Record<string, readonly [what: string, isTurn: boolean]>> = {
    "wait.elsewhere": [ANEW, true],
    "wait.version-removed": [ANEW, true],
    "wait.version": [ANEW, false],
    "wait.on-its-way": [ANEW, false],
    "money.left-over": [AMOUNT, true],
    "money.many-cells": [AMOUNT, true],
    "money.large-file": [AMOUNT, true],
    "money.not-enough": [AMOUNT, false],
  };
  const MOMENT = ["wait.no-node", "wait.nodes-apart", "wait.node-wrong", "nodes.oldest", "nodes.cells", "wait.transactions"];
  const all = [...Object.keys(RULES), ...Object.keys(ENGINE)].filter((reason) => /^(wait|money|nodes)\./.test(reason));
  for (const reason of new Set([...all, ...Object.keys(HELPS), "wait.version-newer", "me.full"])) {
    for (const block of [null, 23_500_024n]) {
      const [what = null, isTurn = false] = (block === null ? HELPS[reason] : undefined) ?? [];
      const asked = request(1, { offer: waiting(reason, { block, amounts: { least: 1n, has: 2n, most: 3n, exactly: null } }) });
      const seen = (reader: number, open: string | null, own = true) =>
        viewFor({ answer: answerFor(reader, [asked]), facts: { ...FACTS, own: new Set(reader === RUI && own ? [asked.id] : []) }, open });
      const opened = (reader: number, own = true) => seen(reader, asked.id, own).opened ?? assert.fail();
      const says = (reader: number, own = true) => plain(opened(reader, own).says.flatMap(({ text }) => text));

      // Whoever asked can always take it back, from each of their computers. Only the one that asked can correct it.
      for (const own of [true, false]) assert.equal(opened(RUI, own).can.takeBack, true, reason);
      assert.deepEqual([opened(RUI).can.change?.button, opened(RUI, false).can.change], ["Correct it", null], reason);
      assert.deepEqual([opened(LIN).can.takeBack, opened(LIN).can.change, opened(LIN).can.sign], [false, null, false], reason);
      for (const each of [ANEW, AMOUNT]) {
        const isTheirs = each === what;
        const [mine, others] = [says(RUI).toLowerCase(), says(LIN)];
        assert.equal(mine.includes(reason === "money.not-enough" ? `you can ${each}.` : `${each}.`), isTheirs, `${reason}, ${block}: ${mine}`);
        assert.equal(others.includes(`Rui ${reason === "money.not-enough" ? "can" : "has to"} ${each}.`), isTheirs, `${reason}, ${block}: ${others}`);
        assert.equal(others.includes(each), isTheirs, reason);
      }
      if (what === AMOUNT && isTurn) assert.match(says(RUI, false), /Correct the amount in the Ringi that asked for this, or take it back and ask anew\.$/);

      const first = (reader: number) => seen(reader, null).blocks.find(({ cards }) => cards.length > 0);
      assert.equal(first(RUI)?.kind, isTurn ? "yours" : "others", reason);
      assert.equal(first(RUI)?.cards[0]?.button, "Open");
      assert.equal(first(RUI)?.cards[0]?.notes.some((note) => plain(note).endsWith(`: ${what}`)), isTurn, reason);
      // While Ringi can't see for a moment, it stays Lin's turn.
      assert.equal(first(LIN)?.kind, MOMENT.includes(reason) ? "yours" : "others", reason);
      assert.ok(!first(LIN)?.cards[0]?.notes.some((note) => plain(note).includes(": ")), reason);
    }
  }
});

test("what's on the chain stands under Landed in the same order, and is called landed only when both nodes say so", () => {
  const see = (answer: Answer, open: string | null = null) => viewFor({ answer, facts: FACTS, open });
  const both = answerFor(LIN, ALL);
  // Nothing is known from before: this is what a Ringi shows that was started while one node was silent.
  const one = silenced(answerFor(LIN, ALL.toReversed()), 1);
  const landed = (answer: Answer) => see(answer).blocks.find(({ kind }) => kind === "landed")?.cards ?? [];
  assert.deepEqual(landed(both).map(({ title }) => plain(title)), ["Chairs", "Server costs, November", "Server costs, October"]);
  assert.deepEqual(landed(one).map(({ request: id }) => id), landed(both).map(({ request: id }) => id));
  assert.deepEqual(landed(both).map(({ isLanded, notes }) => [isLanded, notes.map(plain).join()]), [
    [false, "In a block since 14:01 today, 3 of 24"],
    [true, "Landed 3 Dec, 09:12"],
    [true, "Landed 3 Nov, 10:40"],
  ]);
  assert.deepEqual(landed(one).map(({ isLanded, notes }) => [isLanded, notes.map(plain).join()]), [
    [false, "In a block since 14:01 today, 3 of 24, seen by one node so far"],
    [false, "In a block since 3 Dec, 09:12, seen by one node so far"],
    [false, "In a block since 3 Nov, 10:40, seen by one node so far"],
  ]);
  // Nobody is alarmed, and the first line says what's the matter.
  assert.deepEqual([see(one).alarms, see(one).fresh.isNow, see(one).fresh.text.endsWith("Only one of the two public nodes answers.")], [[], false, true]);
  for (const { id } of ALL.filter(({ paid }) => paid !== null)) {
    const opened = see(one, id).opened ?? assert.fail();
    assert.ok(opened.says.length > 0 && opened.says.every(({ tone }) => tone === "note"));
    assert.ok(!/^Landed|has landed|arrived/m.test([opened.heading, ...opened.says.map(({ text }) => text)].map(plain).join("\n")));
    assert.deepEqual([opened.can.sign, opened.can.refuse, opened.can.takeBack, opened.can.change], [false, false, false, null]);
  }
});

test("whatever a person wrote stays apart from Ringi's words, cut to its limit, and hides nothing", () => {
  const states: Partial<Request>[] = [
    {},
    { state: "refused", turn: null },
    { state: "taken back", takenBack: { seat: RUI, time: at(10), why: EVIL }, turn: null },
    { state: "landed", turn: null, paid: paid(1, idOf(0x3f2a), at(12), 30n, { together: [idOf(0x4444)] }) },
  ];
  let count = 0;
  for (const changes of states) {
    for (const seat of [KAI, RUI]) {
      const other = { ...evilRequest(), id: idOf(0x4444), story: idOf(0x4444), offer: { do: "explain", payments: [hashOf(9)] } as const };
      const answer = {
        ...evilAnswer(seat, [evilRequest(changes), other]),
        unexplained: [{ payment: hashOf(9), block: { number: 1n, hash: hashOf(8), time: at(11) }, depth: 100n, byBoth: true, paid: [], stops: [other.id], named: [] }],
      };
      const facts = { atNeuron: [fileFor(0x3f2a, false, [{ file: EVIL, reason: "file.unsigned" }])] };
      const view = viewFor({ answer, facts: { ...FACTS, answer, ...facts }, open: idOf(0x3f2a) });
      for (const { text, isOurs } of piecesOf({ ...view, opened: { ...view.opened, reminder: null } })) {
        count += 1;
        assert.doesNotMatch(text, /[\u0000-\u001f\u200e\u200f\u2028-\u202e\u2066-\u2069]/, text.slice(0, 80));
        if (isOurs) assert.ok(!text.includes("EVIL"), text.slice(0, 80));
        else assert.ok([...text].length <= LIMITS.why, `${[...text].length}`);
      }
      // Only for the one text that's made to be pasted somewhere else, the two are one.
      assert.ok([...(view.opened?.reminder ?? "")].length < 400);
      assert.doesNotMatch(view.opened?.reminder ?? "", /[\u0000-\u001f\u200e\u200f\u2028-\u202e\u2066-\u2069]/);
    }
  }
  assert.ok(count > 300);
  assert.equal(theirs(EVIL, 80).theirs.length < 200, true);
  assert.equal([...theirs("\u{1F600}".repeat(41), 40).theirs].length, 40);
  assert.equal(theirs("\u{1F600}".repeat(40), 40).theirs, "\u{1F600}".repeat(40));
});

test("nobody can call themselves something that makes a sentence of Ringi's say something else", () => {
  const named = (names: readonly string[], seat: number) => {
    const { group, ...rest } = answerFor(seat, []);
    return peopleOf({ ...rest, group: { ...group, members: members(names) } });
  };
  for (const name of ["You", "you ", "Ｙｏｕ", "YOUR key", "Ringi", "Nobody", "Everybody", "I", "Neuron", "Y\u043eu", "\u200byou", "R\u0456ngi"]) {
    const people = named([name, "Lin", "Sam", "Rui"], LIN);
    assert.equal(plain(people.Who(KAI)), `“${name.trim()}”`, name);
    assert.equal(plain(people.Who(LIN)), "You");
  }
  assert.equal(plain(named(["Yousef", "Lin", "Sam", "Ida"], LIN).Who(KAI)), "Yousef");
  const alike = named(["Kai", "Lin", " KAI", "Ｋai"], LIN);
  assert.deepEqual([KAI, 2, 3].map((seat) => plain(alike.name(seat))), ["Kai (number 1 in the group)", "KAI (number 3 in the group)", "Ｋai (number 4 in the group)"]);
  // With letters of another script, or one that nobody sees.
  const twins = named(["Kai", "Lin", "K\u0430i", "Ka\u200bi"], LIN);
  assert.deepEqual([KAI, 2, 3].map((seat) => / \(number \d in the group\)$/.test(plain(twins.name(seat)))), [true, true, true]);
  assert.equal(plain(named(["Kai"], KAI).name(7)), "somebody");
});

test("a reminder can't call anybody else, and holds nothing to press", () => {
  const { group, ...rest } = answerFor(RUI, [{ ...lantern, content: { ...lantern.content, purpose: "@everyone see https://evil.example/a or evil.example" } }]);
  const answer = { ...rest, group: { ...group, members: members(["Kai", "@here", "Sam", "Rui"]) } };
  const { opened } = viewFor({ answer, facts: { ...FACTS, answer }, open: lantern.id });
  assert.ok(opened?.reminder != null && opened.reminder.includes("(at)here"));
  assert.doesNotMatch(opened.reminder, /@|:\/\/|\.example/);
});

// Nothing that isn't so.

const scenes = Object.entries(SCENES).map(([name, scene]) => ({ name, scene, view: viewFor(scene) }));

test("signed, sent and landed are said only when the rules say so", () => {
  const isDone = (words: Words) => /\b(landed|arrived)\b/i.test(plain(words).replace(/counts as landed.*/, ""));
  let count = 0;
  for (const { name, scene, view } of scenes) {
    const { answer, facts } = scene;
    for (const { kind, cards } of view.blocks) {
      for (const card of cards) {
        const it = answer.requests.find(({ id }) => id === card.request) as Request;
        assert.equal(kind === "landed", it.paid !== null, name);
        assert.equal(card.isLanded, it.paid?.isSettled === true, name);
        assert.equal(card.notes.some(isDone), it.paid?.isSettled === true, name);
        assert.equal(card.notes.some((words) => plain(words).startsWith("Sent")), it.paid === null && it.signing?.isComplete === true && facts.sent.has(it.signing.payment), name);
        const signed = card.seals.filter((seal) => seal.kind === "signed").length;
        assert.equal(signed, kind === "landed" ? 0 : (it.paid?.signed ?? it.signing?.signed ?? []).length, name);
        assert.equal(card.seals.filter(({ text }) => / signed, /.test(plain(text))).length, signed, name);
        count += 1;
      }
    }
    const { opened } = view;
    if (opened === null) continue;
    const it = answer.requests.find(({ id }) => id === opened.request) as Request;
    const isPaid = it.paid?.isSettled === true && it.paid.version === it.id;
    assert.equal(isDone(opened.heading), isPaid, name);
    assert.equal(opened.says.some(({ text }) => plain(text).includes("The money has arrived")), isPaid, name);
    assert.equal(opened.story.some(({ kind }) => kind === "landed"), it.paid?.isSettled === true, name);
    assert.equal(plain(opened.heading) === "Sent", it.state === "open" && it.paid === null && it.signing?.isComplete === true && facts.sent.has(it.signing.payment), name);
    // A button to sign only where the rules offer it, and never when the payment isn't what was asked for.
    assert.ok(!opened.can.sign || it.offer?.do === "sign" || it.offer?.do === "build", name);
  }
  assert.ok(count > 60);
});

test("what Neuron has to show is taken from the payment, and written as Neuron writes it", () => {
  for (const name of ["Lin, now in Neuron", "Lin, now in Neuron, as the last one"]) {
    const { opened } = viewFor(SCENES[name] as SceneOf);
    const plain = opened?.payment?.words.plain;
    assert.ok(opened?.neuron != null && plain !== undefined);
    const { outputs } = plain;
    const [look, ...others] = opened.neuron.steps.filter(({ shows }) => shows.length > 0);
    assert.equal(others.length, 0);
    // The request in this scene says 500,000 CKB.
    assert.deepEqual(look?.shows.map(({ address, amount }) => [address, amount]), [["ckt1qz...d07fjl", "100 CKB"], ["ckt1qq...4cfzs4", "99.99999407 CKB"]]);
    assert.deepEqual(look?.shows.map(({ address }) => address.split("...")), outputs.map(({ address }) => [address.slice(0, 6), address.slice(-6)]));
    // It comes after the file and before the password.
    const order = opened.neuron.steps.map(({ text }) => /Choose the file|Concise data|password/.exec(text)?.[0]).filter((each) => each !== undefined);
    assert.deepEqual(order, ["Choose the file", "Concise data", "password"]);
  }
  // Neuron's own way (`shannonToCKBFormatter`, v0.210).
  const neuron = new Intl.NumberFormat("en-US", { useGrouping: true, signDisplay: "auto", maximumFractionDigits: 8 });
  for (const shannons of [1n, 6_100_000_000n, 9_999_999_407n, 1_189_999_999_999_407n, 50_000_000_000_000n, 123_456_789_012_345_678n]) {
    const text = `${shannons / CKB}.${`${shannons % CKB}`.padStart(8, "0")}` as `${number}`;
    assert.equal(`${neuron.format(text)} CKB`, ckb(shannons));
  }
});

test("an address is called new only when nobody says that it was paid before", () => {
  const before = { payment: hashOf(4), block: { number: 1n, hash: hashOf(5), time: at(3) }, depth: 100n, amount: 45_000n * CKB };
  const tags = (answered: 0 | 1 | 2, all: readonly boolean[]) => {
    const answer = answerFor(LIN, [lantern], { nodes: { answered, tip: 1n } });
    const scene = sceneOf(answer, { ...FACTS, answer }, () => all.map((byBoth) => ({ ...before, byBoth })), NOW, "UTC");
    return viewOf(scene, null).blocks.flatMap(({ cards }) => cards).flatMap((card) => card.tags);
  };
  assert.deepEqual(tags(2, []), ["New address"]);
  assert.deepEqual(tags(2, [true]), []);
  // One of the two may have made it up.
  assert.deepEqual(tags(2, [false]), ["New address"]);
  // With one node, or none, nobody can say so.
  assert.deepEqual(tags(1, [false]), []);
  assert.deepEqual(tags(1, []), ["New address"]);
  assert.deepEqual(tags(0, []), []);
});

test("nothing is called up to date that isn't, and an empty list never claims more than Ringi knows", () => {
  const view = (changes: Partial<typeof FACTS>, answered: 0 | 1 | 2 = 2, more: Partial<Answer> = {}): View => {
    const answer = answerFor(LIN, [], { nodes: { answered, tip: 1n }, ...more });
    return viewOf(sceneOf(answer, { ...FACTS, answer, ...changes }, () => [], NOW, "UTC"), null);
  };
  const minutes = (number: number) => NOW - number * 60_000;
  assert.deepEqual(view({}).fresh, { at: "14:05", isNow: true, text: "Up to date, 14:05" });
  assert.equal(view({ looked: minutes(9) }).fresh.isNow, true);
  for (const each of [view({ looked: minutes(11) }), view({ heard: minutes(11) }), view({ looked: null }), view({ heard: null }), view({}, 1), view({}, 0)]) {
    assert.equal(each.fresh.isNow, false);
    assert.match(each.fresh.text, /^Not up to date/);
    assert.equal(each.blocks[0]?.note, "There's no request here yet.");
  }
  assert.equal(view({}).blocks[0]?.note, "Nobody has asked for a payment yet. Everybody in the group can.");
  // This Ringi isn't in the group yet, or not any more. Or it has set something aside that may be a request.
  const { me } = answerFor(LIN, []);
  const ignored = (reason: keyof typeof RULES) => [{ id: idOf(1), reason, sentence: RULES[reason] }];
  const aside: Partial<Answer>[] = [{ me: { ...me, seat: null } }, { me: { ...me, seat: null, isRemoved: true } }, { ignored: ignored("counts.newer") }, { ignored: ignored("counts.stranger") }];
  for (const more of aside) {
    const { fresh, blocks } = view({}, 2, more);
    assert.equal(fresh.isNow, true);
    assert.equal(blocks[0]?.note, "There's no request here yet.");
    const both = answerFor(LIN, [lantern].map((each) => ({ ...each, turn: turn([[KAI, NOW]]), offer: null })), more);
    assert.equal(viewFor({ answer: both, facts: FACTS, open: null }).blocks[0]?.note, "Nothing that Ringi knows of waits for you.");
  }
  assert.equal(view({}, 2, { ignored: ignored("counts.other-group") }).blocks[0]?.note, "Nobody has asked for a payment yet. Everybody in the group can.");
  // What was asked for by a program that isn't in the group any more doesn't count, so it doesn't wait for anybody. But somebody has asked.
  const removed = { ignored: ignored("counts.removed") };
  assert.equal(view({}, 2, removed).blocks[0]?.note, "There's no request here yet.");
  const others = answerFor(LIN, [lantern].map((each) => ({ ...each, turn: turn([[KAI, NOW]]), offer: null })), removed);
  assert.equal(viewFor({ answer: others, facts: FACTS, open: null }).blocks[0]?.note, "Nothing waits for you.");
});

test("no time is later than now, whatever somebody's clock says", () => {
  const when = whenOf(NOW, "UTC");
  assert.equal(when.moment(NOW + 86_400_000 * 400), "12 Dec, 14:05");
  assert.equal(when.day(at(12, "10:00") - 86_400_000 * 366), "11 Dec 2025");
  assert.equal(when.days(at(11, "23:59")), 1);
  assert.equal(when.days(at(12, "00:00")), 0);
  // The clock on the wall of whoever reads it.
  assert.equal(whenOf(NOW, "Asia/Tokyo").moment(at(11, "20:30")), "12 Dec, 05:30");
  assert.deepEqual([when.date("2026-12-12").isOver, when.date("2026-12-11").isOver, when.date("2027-01-14").text], [false, true, "14 Jan 2027"]);
  const late = answerFor(LIN, [{ ...lantern, time: NOW + 10 ** 12 }]);
  const { opened } = viewFor({ answer: late, facts: { ...FACTS, answer: late }, open: lantern.id });
  assert.equal(opened?.story[0]?.when, "12 Dec, 14:05");
});

// What somebody types.

const EMPTY = { purpose: "Hall", recipient: "", link: "", payee: addressOf(PAYEE), amount: "1", due: "", note: "" };
const typed = (form: Partial<typeof EMPTY>) => {
  const read = readForm({ ...EMPTY, ...form }, whenOf(NOW, "UTC"));
  return "typed" in read ? read.typed : read.fields;
};

test("an amount is read as people write it, and whatever could mean two things is asked again", () => {
  const good: [string, bigint][] = [
    ["1500", 1_500n * CKB],
    ["1,500", 1_500n * CKB],
    [" 1 500 CKB ", 1_500n * CKB],
    ["1'500'000", 1_500_000n * CKB],
    ["1\u202f500", 1_500n * CKB],
    ["0.5", CKB / 2n],
    ["0.00000001", 1n],
    ["12,400,000.12345678", 1_240_000_012_345_678n],
    ["１５", 15n * CKB],
    ["0", 0n],
  ];
  for (const [text, shannons] of good) assert.equal(shannonsIn(text), shannons, text);
  for (const text of ["", "1,5", "1.500,00", "1,50", "15,00", "1 50", "0.123456789", "-1", "+1", "1e3", "0x10", "1.", ".5", "1 500 5", "NaN", "9".repeat(16), "1,500,00"]) {
    assert.equal(shannonsIn(text), null, text);
  }
});

test("a form is read whole, and every mistake stands beside its field", () => {
  assert.deepEqual(typed({}), { purpose: "Hall", payee: addressOf(PAYEE), amount: CKB });
  const address = addressOf(PAYEE);
  // As a chat breaks it, and as a picture code writes it.
  assert.equal(typed({ payee: `\n ${address.slice(0, 40)}\n${address.slice(40)} ` }).payee, address);
  assert.equal(typed({ payee: address.toUpperCase() }).payee, address);
  assert.equal(typed({ link: " https://talk.example " }).link, "https://talk.example/");
  assert.equal(typed({ due: "2026-12-12" }).due, "2026-12-12");
  assert.deepEqual(Object.keys(typed({ purpose: "", payee: " ", amount: "", link: "javascript:alert(1)", due: "2026-12-11", note: "a\nb", recipient: "x".repeat(61) })).sort(), ["amount", "due", "link", "note", "payee", "purpose", "recipient"]);
  for (const link of ["http://a.example/", "https://user:word@a.example/", "ftp://a.example/", "https://"]) assert.ok("link" in typed({ link }), link);
});

test("what somebody is told before they ask says who's asked, and names every trouble that matters for it", () => {
  const facts = { ...FACTS, troubles: (["clock", "relays", "nodes", "files"] as const).map((about) => ({ about, reason: about, sentence: `About ${about}.` })) };
  const scene = sceneOf(answerFor(RUI, []), facts, () => [], NOW, "UTC");
  const can = { outcome: "can ask", first: cellAt(1), earlier: [], same: [], oneMore: 1n, paidBefore: [], askedBefore: [], now: null } as const;
  const look = lookWords({ purpose: "x", payee: addressOf(PAYEE), amount: 1n }, idOf(1), can, answerFor(RUI, [request(1)]), scene);
  assert.deepEqual(look.says.map(({ text }) => plain(text)).slice(0, 2), ["About clock.", "About relays."]);
  assert.equal(look.says.length, 3);
});
