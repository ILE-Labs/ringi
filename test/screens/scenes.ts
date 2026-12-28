// Every state that the group's page can show, by name: for the words, for the screens and for the pictures.

import type { Answer, Member, Request, Unexplained } from "../../src/group/answer.ts";
import type { Facts } from "../../src/program/group.ts";
import { stillKnown } from "../../src/program/known.ts";
import { singleKey } from "../build.ts";
import { CKB, PAYEE, addressOf } from "../chain.ts";
import { cellAt, idOf, messageKey } from "../group/items.ts";
import { FACTS, KAI, LIN, NOW, RUI, SAM, SETTINGS, TEAM, answerFor, at, fileFor, hashOf, members, no, paid, request, signed, signing, turn, waiting } from "./answers.ts";
import { silenced } from "./silence.ts";

export interface SceneOf {
  readonly answer: Answer;
  readonly facts: Facts;
  /** The payment that's open. */
  readonly open: string | null;
  /** `NOW`, unless it says otherwise. */
  readonly now?: number;
}

const scene = (answer: Answer, open: number | null = null, facts: Partial<Facts> = {}): SceneOf => ({
  answer,
  facts: { ...FACTS, answer, ...facts },
  open: open === null ? null : idOf(open),
});

// The payments that most scenes have.

export const lantern = request(0x3f2a, {
  content: TEAM,
  signing: signing(1, [[KAI, at(10, "14:05")]]),
  missing: 1,
  turn: turn([[LIN, at(10)]], [SAM]),
});
const docs = request(0x77c1, {
  content: { purpose: "Docs translation, last part", recipient: "Mira", payee: addressOf(singleKey(201)), amount: 120_000n * CKB, due: "2026-12-15" },
  time: at(7),
  signing: signing(2, [[LIN, at(8)]]),
  missing: 1,
  turn: turn([[SAM, at(8)]], [KAI]),
});
const SERVER = 0x5a5a;
const server = request(SERVER, {
  content: { purpose: "Server costs, November", recipient: "Hostline", payee: addressOf(singleKey(202)), amount: 45_000n * CKB },
  state: "landed",
  turn: null,
  missing: 0,
  time: at(1),
  paid: paid(3, idOf(SERVER), at(3, "09:12"), 20_000n, { signed: signed([KAI, at(2)], [SAM, at(3)]) }),
});
const three = [lantern, docs, server];
/** In a group with a chat, by the names that the chat has for them. The ids of all these differ only at their ends. */
const chatting = (seat: number): Answer => {
  const { group, ...rest } = answerFor(seat, [lantern, docs, server].map((each, i) => ({ ...each, story: ["3f2a", "77c1", "5a5a"][i]?.padEnd(64, "0") as string })));
  return { ...rest, group: { ...group, chat: "https://chat.example/orchard" } };
};

/** With other people in the group than usual. */
const grouped = (seat: number, change: (member: Member) => Member): Answer => {
  const { group, ...rest } = answerFor(seat, [lantern]);
  return { ...rest, group: { ...group, members: group.members.map(change) } };
};

const ended = { turn: null, missing: 0 } as const;
export const strange = (changes: Partial<Unexplained> = {}): Unexplained => ({
  payment: hashOf(9),
  block: { number: 23_490_000n, hash: hashOf(0xb1), time: at(11, "16:40") },
  depth: 10_000n,
  byBoth: true,
  paid: [{ address: addressOf(PAYEE), amount: 500n * CKB }],
  named: [],
  stops: [idOf(0x3f2a)],
  ...changes,
});
const explain = { do: "explain", payments: [hashOf(9)] } as const;
const why = (reason: string, changes = {}) => ({ reason, sentence: `The rules' own sentence for ${reason}.`, ...changes }) as unknown as Unexplained["named"][number];

const once = (changes: Parameters<typeof request>[1]) => request(0x3f2a, { content: TEAM, ...changes });
const inBlock = once({ ...ended, paid: paid(1, idOf(0x3f2a), at(12, "14:01"), 3n) });
const landed = once({ ...ended, state: "landed", paid: paid(1, idOf(0x3f2a), at(12, "13:41"), 160n) });
const both = signing(1, [[KAI, at(10, "14:05")], [LIN, at(12, "09:31")]]);
/** Kai signed, and said no when it was too late: a signature can't be taken back. By the times it's the other way round, if somebody else has passed it on. */
const regretted = once({ refusals: [no(KAI, at(11), "Their post names another address now.", false)], signing: signing(1, [[KAI, at(10)]]), turn: turn([[LIN, at(9)]], [SAM]) });
const refusals = [no(LIN, at(10, "18:20"), "The review isn't published yet."), no(SAM, at(11), null)];
const [first, second] = [
  once({ correctedBy: [idOf(0x4b4b)], state: "corrected", turn: null, refusals: [no(LIN, at(10, "18:20"), "Their post names another address.")] }),
  request(0x4b4b, { content: { ...TEAM, amount: 450_000n * CKB, earlier: [idOf(0x3f2a)] }, time: at(11, "08:15"), turn: turn([[KAI, at(11, "08:15")], [LIN, at(11, "08:15")]], [SAM]) }),
];
const older = request(0x5b5b, { ...ended, content: { purpose: "Server costs, October", recipient: "Hostline", payee: addressOf(singleKey(202)), amount: 45_000n * CKB }, state: "landed", time: at(1, "09:00", 11), paid: paid(4, idOf(0x5b5b), at(3, "10:40", 11), 280_000n) });
const fresh = request(0x5d5d, { ...ended, content: { payee: addressOf(singleKey(203)), purpose: "Chairs" }, paid: paid(5, idOf(0x5d5d), at(12, "14:01"), 3n) });
/** One in each place of the first page, and three on the chain. */
export const ALL = [lantern, docs, fresh, server, older, request(0x2345, { ...ended, state: "taken back", takenBack: { seat: RUI, time: at(11), why: null } })];
const known = (seat: number, requests: readonly Request[], answered: 0 | 1): Answer => {
  const before = answerFor(seat, requests);
  return stillKnown(before, silenced(before, answered), []) ?? before;
};
const sinceThen = { looked: at(12, "13:50") };
const silent = (sentence: string) => ({ about: "nodes", reason: "node.silent", sentence }) as const;

/** One payment ends all of these. */
const together = (...all: readonly Request[]): Request[] => all.map((each) => Object.assign({}, each, { sameAs: all.filter((other) => other !== each).map(({ id }) => id) }));
const twice = together(once({}), request(0x5c5c, { content: { ...TEAM, purpose: "Lantern, second half of November" }, seat: KAI, time: at(11), turn: turn([[KAI, at(11)], [LIN, at(11)]], [SAM]) }));

/** By who reads it: "Lin: their turn". */
/** The same asked for twice, and paid once. */
const oneForTwo = answerFor(LIN, [
  { ...landed, id: idOf(0x6d6d), story: idOf(0x6d6d), seat: LIN, content: { ...landed.content, purpose: "Lantern, for the review", note: "Same address." }, paid: paid(1, idOf(0x6d6d), at(12, "13:41"), 160n, { together: [idOf(0x3f2a)] }) },
  { ...landed, paid: paid(1, idOf(0x3f2a), at(12, "13:41"), 160n, { together: [idOf(0x6d6d)] }) },
]);

/** A no to the lantern from this seat, whose computer was taken out. */
const leftOut = (seat: number): Answer["ignored"][number] => ({ id: idOf(0x99), reason: "counts.removed", sentence: "", no: { seat, request: idOf(0x3f2a) } });
/** The chat got another link this morning. */
const newChat = (answer: Answer): Answer => ({ ...answer, group: { ...answer.group, chat: "https://chat.example/new", chatSince: at(12, "09:00") } });

export const SCENES: Readonly<Record<string, SceneOf>> = {
  // The first page.
  "Lin, a day after it was needed, and on the day": scene(
    answerFor(LIN, [once({ content: { ...TEAM, due: "2026-12-11" } }), request(0x5f5f, { content: { payee: addressOf(singleKey(203)), purpose: "Chairs", due: "2026-12-12" } })]),
  ),
  "Lin, nothing asked yet": scene(answerFor(LIN, [], { balance: 0n })),
  "Lin, one for them, one for others, one landed": scene(answerFor(LIN, three)),
  "Lin, the same in a group with a chat": scene(chatting(LIN)),
  "Lin, one of them, in a group with a chat": scene(chatting(LIN), 0x3f2a),
  "Rui, the same without a key": scene(answerFor(RUI, three)),
  "Sam, the same as the backup": scene(answerFor(SAM, three)),
  "Kai, who has signed": scene(answerFor(KAI, three)),
  "Rui, refused and over": scene(answerFor(RUI, [once({ state: "refused", turn: null, refusals }), request(0x1234, { ...ended, state: "over" })])),
  "Kai, all that's on its way": scene(
    answerFor(KAI, [
      request(0x11, { content: { payee: addressOf(singleKey(203)), purpose: "Chairs" }, signing: both, missing: 0, turn: turn([], [SAM]) }),
      request(0x12, { content: { purpose: "Paint" }, signing: { ...both, payment: hashOf(2) }, missing: 0, turn: turn([], [SAM]) }),
      request(0x13, { content: { purpose: "Lamps" }, ...ended, paid: paid(3, idOf(0x13), at(12, "14:01"), 3n) }),
      request(0x14, { turn: turn([[KAI, at(12, "11:30")], [LIN, at(12, "11:30")]], [SAM]) }),
      { ...first, refusals: [], canStillLand: true, signing: both },
    ]),
    null,
    { sent: new Map([[hashOf(2), at(12, "14:03")]]), atNeuron: [fileFor(0x14)] },
  ),
  "Sam, more than one page can show": scene(answerFor(SAM, Array.from({ length: 1_234 }, (_, i) => request(0x1000 + i, { ...ended, state: "landed", paid: paid(3, idOf(0x1000 + i), at(3, "09:12") - i * 60_000, 20_000n) })))),
  "Kai, one of two with that name": scene(
    ((answer) => ({ ...answer, group: { ...answer.group, members: members(["Kai", "kai ", "You", "Rui"]) } }))(answerFor(KAI, [once({})])),
  ),
  "Lin, what won't be paid": scene(
    answerFor(LIN, [
      once({ state: "refused", turn: null, refusals: [no(KAI, at(10), "Too much."), no(SAM, at(11), null)] }),
      request(0x1234, { ...ended, state: "over" }),
      request(0x2345, { ...ended, state: "taken back", takenBack: { seat: RUI, time: at(11), why: null } }),
      request(0x3456, { ...ended, state: "taken back", takenBack: { seat: RUI, time: at(12, "08:00"), why: "Asked twice." }, canStillLand: true, signing: both }),
    ]),
  ),
  "Lin, a payment that nothing explains": scene(answerFor(LIN, [{ ...lantern, offer: explain }, server], { unexplained: [strange()] })),
  "Lin, one that Kai signed for a request that isn't here": scene(
    answerFor(LIN, [{ ...lantern, offer: explain }], {
      unexplained: [strange({ depth: 5n, named: [{ ...why("named.absent"), request: idOf(5), signed: signed([KAI, at(11)], [SAM, at(11)]) }] })],
    }),
  ),
  "Lin, two that others signed for other requests": scene(
    answerFor(LIN, [{ ...lantern, offer: explain }], {
      unexplained: [
        strange({ paid: [], stops: [], named: [{ ...why("named.other-payment"), request: idOf(5), signed: signed([KAI, at(11)]) }] }),
        strange({ payment: hashOf(8), named: [{ ...why("counts.removed"), request: idOf(6), signed: signed([SAM, at(11)]) }] }),
      ],
    }),
  ),
  "Lin, taken out of the group": scene(answerFor(null, three, { me: { seat: null, isRemoved: true, canSign: true } })),
  "Rui, not let in yet": scene(answerFor(null, three)),
  "Lin, whose key the old lock doesn't take": scene(
    answerFor(LIN, [{ ...lantern, turn: turn([[SAM, at(10)]]) }, { ...docs, signing: signing(2, [[SAM, at(8)]]), turn: turn([[KAI, at(8)]]) }], { me: { seat: LIN, isRemoved: false, canSign: false } }),
  ),
  "Lin, Kai's items are full, and somebody has a newer Ringi": scene(
    ((answer) => ({ ...answer, group: { ...answer.group, full: [messageKey(KAI + 1)] } }))(
      answerFor(LIN, three, { ignored: [{ id: idOf(6), ...why("counts.newer") }] }),
    ),
  ),
  "Lin, the items of two are full": scene(
    ((answer) => ({ ...answer, group: { ...answer.group, full: [messageKey(KAI + 1), messageKey(LIN + 1)] } }))(answerFor(LIN, [lantern])),
  ),
  "Lin, one node is silent": scene(known(LIN, ALL, 1), null, { ...sinceThen, troubles: [silent("The public node testnet.example doesn't answer.")] }),
  "Lin, one node has been silent since the start": scene(silenced(answerFor(LIN, ALL), 1), null, { looked: null }),
  "Lin, landed long ago, and one node has been silent since the start": scene(silenced(answerFor(LIN, ALL), 1), SERVER, { looked: null }),
  "Lin, in a block, and one node has been silent since the start": scene(silenced(answerFor(LIN, ALL), 1), 0x5d5d, { looked: null }),
  "Lin, Ringi has just started": scene(stillKnown(null, silenced(answerFor(LIN, ALL), 0), []), null, { looked: null, heard: null }),
  "Lin, a request, and Ringi has just started": scene(stillKnown(null, silenced(answerFor(LIN, ALL), 0), []), 0x3f2a, { looked: null, heard: null }),
  "Lin, no node has answered since the start": scene(stillKnown(null, silenced(answerFor(LIN, ALL), 0), []), null, { looked: null, troubles: [silent("Neither of the two public nodes answers.")] }),
  "Lin, both nodes are silent": scene(known(LIN, ALL, 0), null, { looked: at(11, "13:50"), troubles: [silent("Neither of the two public nodes answers.")] }),
  "Rui, both nodes are silent": scene(known(RUI, ALL, 0), null, sinceThen),
  "Lin, both nodes are silent while it's their turn": scene(known(LIN, ALL, 0), 0x3f2a, sinceThen),
  "Lin, both nodes are silent, and enough have signed": scene(
    known(LIN, [request(0x11, { content: { payee: addressOf(singleKey(203)), purpose: "Chairs" }, signing: both, missing: 0, turn: turn([], [SAM]) })], 0),
    0x11,
    sinceThen,
  ),
  "Kai, the same on the first page": scene(known(KAI, [request(0x11, { content: { payee: addressOf(singleKey(203)), purpose: "Chairs" }, signing: both, missing: 0, turn: turn([], [SAM]) })], 0), null, sinceThen),
  "Sam, and Lin's no came from a computer that was taken out": scene(answerFor(SAM, [lantern], { ignored: [leftOut(LIN)] }), 0x3f2a),
  "Lin, and their own no came from a computer that was taken out": scene(answerFor(LIN, [lantern], { ignored: [leftOut(LIN)] }), 0x3f2a),
  "Sam, and Kai signed after all: their no came from a computer that was taken out": scene(answerFor(SAM, [lantern], { ignored: [leftOut(KAI)] }), 0x3f2a),
  "Lin, and Rui took it back on a computer that was taken out": scene(answerFor(LIN, [lantern], { ignored: [leftOut(RUI)] }), 0x3f2a),
  "Rui, who took it back on a computer that was taken out": scene(answerFor(RUI, [lantern], { ignored: [leftOut(RUI)] }), 0x3f2a),
  "Lin, and nothing is compared yet": scene(answerFor(LIN, [lantern]), 0x3f2a, { compared: new Set() }),
  "Sam, and the group's code isn't compared yet": scene(answerFor(SAM, [lantern]), 0x3f2a, { compared: new Set(["own", "group"]) }),
  "Sam, and the chat has a new link": scene(newChat(answerFor(SAM, [lantern])), null),
  "Lin, no relay answers": scene(answerFor(LIN, [lantern]), null, {
    heard: at(12, "13:20"),
    onlyHere: new Set([idOf(0x3f2a)]),
    troubles: [{ about: "relays", reason: "relays.silent", sentence: "No relay can be reached, so nothing goes to the others. Look whether this computer is online." }],
  }),
  "Lin, a payment that nothing explains, and no relay answers": scene(answerFor(LIN, [{ ...lantern, offer: explain }], { unexplained: [strange()] }), null, { heard: at(12, "13:20") }),
  "Lin, a payment that nothing explained, and no node answers": scene({ ...known(LIN, [{ ...lantern, offer: explain }], 0), unexplained: [strange()] }, null, sinceThen),
  "Lin, nothing was ever looked at": scene(answerFor(LIN, [], { balance: null }), null, { looked: null }),
  "Lin, no relay ever answered": scene(answerFor(LIN, []), null, { heard: null }),
  "Lin, the program sleeps": scene(answerFor(LIN, []), null, { looked: at(12, "13:20") }),

  // One payment, opened.
  "Lin, Kai has signed": scene(answerFor(LIN, three), 0x3f2a),
  "Lin, nobody has signed": scene(answerFor(LIN, [once({})]), 0x3f2a),
  "Sam, as the backup": scene(answerFor(SAM, [once({})]), 0x3f2a),
  "Sam, the backup of one": scene(answerFor(SAM, [lantern]), 0x3f2a),
  "Lin, after Kai's no": scene(answerFor(LIN, [once({ refusals: [no(KAI, at(10), "The review isn't published yet.")], turn: turn([[LIN, at(9)], [SAM, at(10)]]) })]), 0x3f2a),
  "Lin, after Kai's no and Kai's signature": scene(
    answerFor(LIN, [
      once({ refusals: [no(KAI, at(10), "The review isn't published yet.", false)], signing: signing(1, [[KAI, at(11)]]), turn: turn([[LIN, at(9)]], [SAM]) }),
    ]),
    0x3f2a,
  ),
  "Lin, after Kai's signature and Kai's no": scene(answerFor(LIN, [regretted]), 0x3f2a),
  "Lin, Kai said no and signed another payment": scene(
    answerFor(LIN, [once({ refusals: [no(KAI, at(10), null, false)], signing: signing(1, [[SAM, at(11)]]), turn: turn([[LIN, at(9)]], [KAI]) })]),
    0x3f2a,
  ),
  "Kai, who said no and signed another payment": scene(
    answerFor(KAI, [once({ refusals: [no(KAI, at(10), "Too much.", false)], signing: signing(1, [[SAM, at(11)]]), turn: turn([[KAI, at(9)]], [LIN]) })]),
    0x3f2a,
  ),
  "Lin, Kai signed after a no, and said no after another signature": scene(
    answerFor(LIN, [regretted, request(0x5e5e, { content: { payee: addressOf(singleKey(203)), purpose: "Chairs" }, refusals: [no(KAI, at(10), null, false)], signing: signing(6, [[KAI, at(11)]]), turn: turn([[LIN, at(9)]], [SAM]) })]),
  ),
  "Lin, who said no": scene(answerFor(LIN, [once({ refusals: [no(LIN, at(10), "The review isn't published yet.")], turn: turn([[KAI, at(9)], [SAM, at(10)]]) })]), 0x3f2a),
  "Lin, now in Neuron": scene(answerFor(LIN, [once({})]), 0x3f2a, { atNeuron: [{ ...fileFor(0x3f2a), payment: hashOf(1) }] }),
  "Lin, now in Neuron, as the last one": scene(answerFor(LIN, [lantern]), 0x3f2a, { atNeuron: [{ ...fileFor(0x3f2a, true), payment: hashOf(1) }] }),
  "Lin, Neuron saved the wrong things": scene(answerFor(LIN, [once({})]), 0x3f2a, {
    atNeuron: [
      {
        ...fileFor(0x3f2a, false, [
          { file: "transaction_1733900000001.json", reason: "file.unsigned" },
          { file: "transaction_1733900000002.json", reason: "file.other-payment" },
          { file: "notes.json", reason: "file.foreign" },
        ]),
        payment: hashOf(1),
      },
    ],
  }),
  "Lin, another payment got a signature meanwhile": scene(answerFor(LIN, [lantern]), 0x3f2a, { atNeuron: [{ ...fileFor(0x3f2a), payment: hashOf(0x99) }] }),
  "Kai, waiting for Lin": scene(answerFor(KAI, [lantern]), 0x3f2a),
  "Rui, waiting for Lin": scene(answerFor(RUI, [lantern]), 0x3f2a, { own: new Set([idOf(0x3f2a)]) }),
  "Rui, on another computer": scene(answerFor(RUI, [lantern]), 0x3f2a),
  "Rui, nobody has it yet": scene(answerFor(RUI, [once({})]), 0x3f2a, { own: new Set([idOf(0x3f2a)]), onlyHere: new Set([idOf(0x3f2a)]) }),
  "Lin, enough have signed": scene(answerFor(LIN, [once({ signing: both, missing: 0, turn: turn([], [SAM]) })]), 0x3f2a),
  "Lin, sent": scene(answerFor(LIN, [once({ signing: both, missing: 0, turn: turn([], [SAM]) })]), 0x3f2a, { sent: new Map([[hashOf(1), at(12, "09:32")]]) }),
  "Lin, in a block": scene(answerFor(LIN, [inBlock]), 0x3f2a),
  "Lin, in a block at one node, and another payment is signed": scene(
    answerFor(LIN, [{ ...inBlock, paid: paid(4, idOf(0x3f2a), at(12, "14:01"), 3n, { byBoth: false, signed: [] }), signing: { ...both, heldBy: hashOf(4) } }]),
    0x3f2a,
  ),
  "Lin, landed": scene(answerFor(LIN, [landed]), 0x3f2a),
  "Lin, landed, and the day is over": scene(answerFor(LIN, [{ ...landed, content: { ...landed.content, due: "2026-12-11" } }]), 0x3f2a),
  "Lin, landed together with Rui's": scene(oneForTwo, 0x6d6d),
  "Lin, two that landed with one payment": scene(oneForTwo),
  "Rui, taken back and landed": scene(answerFor(RUI, [{ ...landed, takenBack: { seat: RUI, time: at(12, "09:00"), why: "They found other money." } }]), 0x3f2a),
  "Lin, an earlier version was paid": scene(
    answerFor(LIN, [
      { ...first, state: "landed", paid: paid(1, idOf(0x3f2a), at(12, "13:41"), 160n) },
      { ...second, ...ended, state: "landed", paid: paid(1, idOf(0x3f2a), at(12, "13:41"), 160n) },
    ]),
    0x4b4b,
  ),
  "Lin, an earlier version is in a block": scene(
    answerFor(LIN, [
      { ...first, state: "corrected", paid: paid(1, idOf(0x3f2a), at(12, "14:01"), 3n) },
      { ...second, ...ended, paid: paid(1, idOf(0x3f2a), at(12, "14:01"), 3n) },
    ]),
    0x4b4b,
  ),
  "Lin, corrected in everything": scene(
    answerFor(LIN, [
      { ...second, content: { ...second.content, purpose: "Lantern, milestone 3", recipient: "Mira", payee: addressOf(SETTINGS.lock), link: "https://talk.example/t/other", due: "2026-12-11", note: "Another one." } },
      first,
    ]),
    0x4b4b,
  ),
  "Lin, corrected in nothing": scene(answerFor(LIN, [{ ...second, content: { ...first.content, earlier: [first.id] } }, first]), 0x4b4b),
  "Rui, nobody is asked": scene(answerFor(RUI, [once({ turn: turn([]) })]), 0x3f2a),
  "Lin, corrected since": scene(answerFor(LIN, [second, first]), 0x3f2a),
  "Lin, the corrected one": scene(answerFor(LIN, [second, first]), 0x4b4b),
  "Lin, corrected, but it can still land": scene(answerFor(LIN, [second, { ...first, refusals: [], canStillLand: true, signing: signing(1, [[KAI, at(10, "14:05")], [LIN, at(10, "18:20")]]) }]), 0x3f2a),
  "Rui, refused": scene(answerFor(RUI, [once({ state: "refused", turn: null, refusals })]), 0x3f2a, { own: new Set([idOf(0x3f2a)]) }),
  "Rui, refused, on another computer": scene(answerFor(RUI, [once({ state: "refused", turn: null, refusals })]), 0x3f2a),
  "Kai, refused by others": scene(answerFor(KAI, [once({ state: "refused", turn: null, refusals })]), 0x3f2a),
  "Lin, who refused it and can think again": scene(answerFor(LIN, [once({ state: "refused", turn: null, refusals })]), 0x3f2a),
  "Rui, over": scene(answerFor(RUI, [once({ ...ended, state: "over" })]), 0x3f2a, { own: new Set([idOf(0x3f2a)]) }),
  "Lin, over": scene(answerFor(LIN, [once({ ...ended, state: "over" })]), 0x3f2a),
  "Lin, taken back": scene(answerFor(LIN, [once({ ...ended, state: "taken back", takenBack: { seat: RUI, time: at(11), why: "They found other money." } })]), 0x3f2a),
  "Lin, taken back, but it can still land": scene(
    answerFor(LIN, [once({ ...ended, state: "taken back", takenBack: { seat: RUI, time: at(12, "09:40"), why: null }, canStillLand: true, signing: both })]),
    0x3f2a,
  ),
  "Lin, another payment came first": scene(answerFor(LIN, [once({ cameFirst: { payment: hashOf(7), block: { number: 23_499_000n, hash: hashOf(0xb2), time: at(11, "20:00") } }, turn: turn([[LIN, at(11, "20:00")], [SAM, at(11, "20:00")]], [KAI]) })]), 0x3f2a),
  "Lin, taken back while it's in Neuron": scene(answerFor(LIN, [once({ ...ended, state: "taken back", takenBack: { seat: RUI, time: at(11), why: null } })]), 0x3f2a, { atNeuron: [fileFor(0x3f2a)] }),
  "Lin, somebody has to look first while it's in Neuron": scene(answerFor(LIN, [{ ...lantern, offer: explain }], { unexplained: [strange()] }), 0x3f2a, { atNeuron: [fileFor(0x3f2a, true)] }),
  "Lin, somebody has to look first": scene(answerFor(LIN, [{ ...lantern, offer: explain }], { unexplained: [strange()] }), 0x3f2a),
  "Rui, the amount can't be paid like this": scene(answerFor(RUI, [once({ offer: waiting("money.left-over", { amounts: { least: 61n * CKB, has: 500_030n * CKB, most: 499_968n * CKB, exactly: 500_029_99999400n } }) })]), 0x3f2a, { own: new Set([idOf(0x3f2a)]) }),
  "Rui, the same on another computer": scene(answerFor(RUI, [once({ offer: waiting("money.left-over", { amounts: { least: 61n * CKB, has: 500_030n * CKB, most: 499_968n * CKB, exactly: 500_029_99999400n } }) })]), 0x3f2a),
  "Lin, one payment ends two requests": scene(answerFor(LIN, twice)),
  "Lin, one of two requests that one payment ends": scene(answerFor(LIN, twice), 0x3f2a),
  "Kai, one of three requests that one payment ends": scene(answerFor(KAI, together(...twice, request(0x6d6d, { content: { ...TEAM, purpose: "Lantern" } }))), 0x3f2a),
  // Whoever set the group up has changed something.
  "Sam, Lin and Kai have changed names": scene(grouped(SAM, (member) => ({ ...member, ...(member.seat === KAI ? { name: "Lin", before: ["Kai"] } : member.seat === LIN ? { name: "Kai", before: ["Lin"] } : {}) })), 0x3f2a),
  "Kai, two computers": scene(grouped(KAI, (member) => (member.seat === KAI ? { ...member, keys: [...member.keys, messageKey(9)] } : member))),
  "Sam, something from a computer that was taken out doesn't count": scene(answerFor(SAM, [lantern], { ignored: [{ id: idOf(6), ...why("counts.removed") }] })),
  // Others want money for the same thing, and each gets a payment of its own.
  "Sam, the same address in another request": scene(answerFor(SAM, [lantern, request(0x5c5c, { content: { ...TEAM, purpose: "Lantern, second half of November", first: cellAt(2) }, seat: KAI, time: at(11) })]), 0x3f2a),
  "Sam, the same link in eight other requests, one of them landed": scene(answerFor(SAM, [
    lantern,
    ...Array.from({ length: 7 }, (_, i) => request(0x61 + i, { content: { ...TEAM, payee: addressOf(singleKey(210 + i)), purpose: `Lantern, part ${i + 1}`, first: cellAt(3 + i) }, seat: i === 6 ? LIN : KAI, time: at(11) })),
    { ...landed, id: idOf(0x6d6d), story: idOf(0x6d6d), seat: LIN, content: { ...landed.content, payee: addressOf(singleKey(209)), purpose: "Lantern, milestone 2" }, paid: paid(4, idOf(0x6d6d), at(5), 20_000n) },
  ]), 0x3f2a),
  "Rui, another version can still be paid": scene(answerFor(RUI, [{ ...second, offer: waiting("wait.elsewhere") }, first]), 0x4b4b, { own: new Set([idOf(0x4b4b)]) }),
  "Rui, nothing goes on before they take it back": scene(answerFor(RUI, [{ ...second, offer: waiting("wait.version-removed") }])),
  "Rui, what they have to take back": scene(answerFor(RUI, [{ ...second, offer: waiting("wait.version-removed") }]), 0x4b4b),
  "Lin, an earlier version hasn't come yet": scene(answerFor(LIN, [{ ...second, offer: waiting("wait.version") }]), 0x4b4b),
  "Lin, only Rui can end it": scene(answerFor(LIN, [{ ...second, offer: waiting("wait.version-removed") }]), 0x4b4b),
  "Lin, not enough money": scene(
    answerFor(LIN, [once({ offer: waiting("money.not-enough", { amounts: { least: 61n * CKB, has: 45_000n * CKB, most: 44_938n * CKB, exactly: 44_999_99999400n } }) })]),
    0x3f2a,
  ),
};

/** Why nothing can be signed right now: the reasons of the rules and of the engine, and one that nobody knows here. */
export const WAITS: readonly (readonly [reason: string, amounts?: object, block?: bigint])[] = [
  ["wait.no-node"],
  ["wait.one-node"],
  ["wait.node-wrong"],
  ["wait.nodes-apart"],
  ["nodes.oldest"],
  ["nodes.cells"],
  ["wait.on-its-way"],
  ["wait.ended"],
  ["wait.gone"],
  ["wait.elsewhere"],
  ["wait.elsewhere", {}, 23_500_010n],
  ["wait.in-block", {}, 23_500_010n],
  ["wait.version"],
  ["wait.version-newer"],
  ["wait.version-removed"],
  ["wait.transactions"],
  ["me.full"],
  ["money.too-new"],
  ["money.not-enough", { least: 61n * CKB, has: 200n * CKB, most: null, exactly: 199_99999400n }],
  ["money.left-over", { least: 61n * CKB, has: 200n * CKB, most: 138n * CKB, exactly: null }],
  ["money.many-cells", { least: 61n * CKB, has: 45_000n * CKB, most: 9_000n * CKB, exactly: null }],
  ["money.large-file", { least: 61n * CKB, has: 45_000n * CKB, most: null, exactly: null }],
  ["money.unheard-of"],
];
export { NOW };
