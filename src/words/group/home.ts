// The first page: what's expected of whoever reads it, then what others have to do, what has landed, and what won't be
// paid. On top of it all stands whatever nothing here explains.

import type { Answer, Request } from "../../group/answer.ts";
import { LIMITS } from "../../group/limits.ts";
import type { Alarm, Block, Card, Fresh, Say, Words } from "../../program/calls.ts";
import { ckb, grouped } from "../numbers.ts";
import { addressOf } from "./address.ts";
import type { People } from "./people.ts";
import { backupText, blockText, fairly, isCurrent, isOffered, neuronFor, paidText, paidWith, purposeOf, sameText, sealsOf, type Scene } from "./scene.ts";
import { listed, say, theirs } from "./text.ts";
import { hindranceText, isUnsure, onlyAsker, waitOf, waitText } from "./waits.ts";

/** Longer lists than that are cut. The rules put what still needs somebody first. */
const MOST = 50;
/** After so many milliseconds without a look, nothing here is called up to date. */
const FRESH = 10 * 60_000;

type Kind = Block["kind"];
const TITLES: Record<Kind, string> = {
  yours: "Your turn",
  unknown: "Ringi can't say yet where these stand",
  others: "Waiting for others",
  landed: "Landed",
  ended: "Not paid",
};

function kindOf(request: Request, scene: Scene): Kind {
  const { state, seat, turn, canStillLand, paid, signing } = request;
  const { me } = scene.answer;
  const isMine = seat === me.seat && !me.isRemoved;
  // Whatever is on the chain stays in one place, also while a node is silent and nobody can say that it has landed.
  if (paid !== null) return "landed";
  // It came while no node answers, or Ringi has just started: it may have landed long ago.
  if (state === "open" && turn === null && signing?.isComplete !== true && scene.answer.nodes.answered === 0) return "unknown";
  switch (state) {
    case "open":
      return (turn?.me === "asked" && (isOffered(request) || isUnsure(request, scene))) || (isMine && onlyAsker(request) !== null) ? "yours" : "others";
    case "refused":
    case "over":
      // Whoever asked can correct it, ask anew or take it back.
      return isMine ? "yours" : "ended";
    default:
      return canStillLand ? "others" : "ended";
  }
}

/** Where a request stands, in a few words. The seals say the rest. */
function standOf(request: Request, scene: Scene): Words | null {
  const { state, paid, signing, offer, takenBack } = request;
  const { answer, people, when, facts } = scene;
  if (paid !== null) return [paidText(paid, scene)];
  if (state === "taken back") {
    const who = say`Taken back by ${people.who(takenBack?.seat ?? request.seat)}, ${when.day(takenBack?.time ?? request.time)}`;
    return request.canStillLand ? say`${who}, but it can still land` : who;
  }
  if (state === "refused") return ["Refused: there can't be enough signatures any more"];
  if (state === "over") return ["Over: the money that it started from is spent"];
  if (state === "corrected") return ["Corrected, but it can still land"];
  if (signing?.isComplete === true) {
    const sent = facts.sent.get(signing.payment);
    if (sent !== undefined) return [`Sent ${when.moment(sent)}`];
    return [answer.nodes.answered === 0 ? "Enough have signed: Ringi sends it once a node answers" : "Enough have signed: Ringi is sending it"];
  }
  if (offer?.do === "explain") return ["Waits until somebody has looked at the payment above"];
  const wait = waitOf(request, scene);
  if (wait !== null) {
    const what = people.isMe(request.seat) ? onlyAsker(request) : null;
    return [`${waitText(wait)}${what === null ? "" : `: ${what}`}`];
  }
  if (neuronFor(request, scene).isRight) return ["The file lies in “Sign here”: sign it in Neuron"];
  return null;
}

/** Whether the group has never paid it, as far as that's known: one node alone could have made a payment up. */
function isNewAddress(address: string, { answer: { nodes }, paidBefore }: Scene): boolean {
  const before = paidBefore(address);
  return nodes.answered === 2 ? !before.some(({ byBoth }) => byBoth) : nodes.answered === 1 && before.length === 0;
}

function cardOf(request: Request, kind: Kind, scene: Scene): Card {
  const { id, content, state, paid, story } = request;
  const { facts, when, codes } = scene;
  const isLive = state === "open" && paid === null;
  // For those of which nothing can be said yet, the same reason stands below them all.
  const [stand, backup, same] = [kind === "unknown" ? null : standOf(request, scene), backupText(request, scene), isLive ? sameText(request, scene, true) : null];
  const others = paidWith(request, scene);
  const day = content.due === undefined ? null : when.date(content.due);
  const due = day === null ? null : `${day.isOver ? "Late: needed" : "Needed"} by ${day.text}`;
  const notes: Words[] = [
    ...(stand === null ? [] : [stand]),
    ...(isLive && due !== null ? [[due]] : []),
    ...(same === null ? [] : [same]),
    // Two rows that say "Landed", and the money has gone only once.
    ...(others.length === 0 ? [] : [say`One payment was for ${others.length === 1 ? "both" : "all of them"}: ${listed([["this"], ...others.map((other) => say`“${purposeOf(other)}”`)])}`]),
    ...(facts.onlyHere.has(id) ? [["Not with the others yet: leave Ringi open"]] : []),
    ...(codes.has(story) ? [[`In the chat: ${codes.get(story)}`]] : []),
  ];
  return {
    request: id,
    title: purposeOf(request),
    amount: ckb(content.amount),
    to: content.recipient === undefined ? [] : say`to ${theirs(content.recipient, LIMITS.recipient)}`,
    tags: isLive && request.signing?.isComplete !== true && isNewAddress(content.payee, scene) ? ["New address"] : [],
    seals: kind === "landed" ? [] : [...sealsOf(request, scene), ...(isLive && backup !== null ? [{ kind: "free", letter: "", text: backup } as const] : [])],
    notes,
    isLanded: paid?.isSettled === true,
    button: kind === "yours" && state === "open" && isOffered(request) ? "Check and sign" : "Open",
  };
}

/** The newest first. The rules' own order changes with the state, and so with a node that's silent for a moment. */
const byBlock = (a: Request, b: Request): number =>
  Number((b.paid?.block.number ?? 0n) - (a.paid?.block.number ?? 0n)) || (a.id < b.id ? -1 : 1);

/** Among these there can be what somebody in the group has asked for: from a newer Ringi, or before the news that they're in. */
const UNKNOWN: readonly string[] = ["counts.newer", "counts.stranger"];

export function blocksOf(scene: Scene): Block[] {
  const { answer } = scene;
  const { isNow } = freshOf(scene);
  const shown = answer.requests.filter((request) => isCurrent(request) || (request.state === "corrected" && request.paid === null && request.canStillLand));
  const by = Map.groupBy(shown, (request) => kindOf(request, scene));
  // What hasn't come here yet, or was set aside, isn't nothing.
  const isAll = isNow && answer.me.seat !== null && !answer.me.isRemoved && !answer.ignored.some(({ reason }) => UNKNOWN.includes(reason));
  // Somebody whose program was taken out of the group has asked all the same. Another group's requests aren't about this one.
  const none = isAll && answer.ignored.every(({ reason }) => reason === "counts.other-group") ? "Nobody has asked for a payment yet. Everybody in the group can." : "There's no request here yet.";
  const nothing = isAll ? "Nothing waits for you." : "Nothing that Ringi knows of waits for you.";
  const empty = answer.unexplained.length > 0 ? "Only what's above waits for you." : shown.length === 0 ? none : nothing;
  return (["yours", "unknown", "others", "landed", "ended"] as const).flatMap((kind): Block[] => {
    const all = kind === "landed" ? (by.get(kind) ?? []).toSorted(byBlock) : (by.get(kind) ?? []);
    if (all.length === 0 && kind !== "yours") return [];
    const cards = fairly(all, MOST).map((request) => cardOf(request, kind, scene));
    const [first] = all;
    const wait = kind === "unknown" && first !== undefined ? waitOf(first, scene) : null;
    const note = first === undefined ? empty : [...(wait === null ? [] : [hindranceText(wait)]), ...(all.length > MOST ? [`These are ${MOST} of ${grouped(all.length)}.`] : [])].join(" ");
    return [{ kind, title: TITLES[kind], cards, note }];
  });
}

/** Whether the others were heard just now. If not, they may know something that isn't here. */
const isHeard = ({ facts: { heard }, when }: Pick<Scene, "facts" | "when">): boolean => heard !== null && when.now - heard <= FRESH;

export function freshOf({ answer: { nodes }, facts, when }: Pick<Scene, "answer" | "facts" | "when">): Fresh {
  const { looked, heard } = facts;
  const never = { at: "", isNow: false };
  if (looked === null) return { ...never, text: "Not up to date: Ringi hasn't reached both public nodes since it was started." };
  if (heard === null) return { ...never, text: "Not up to date: Ringi hasn't reached any of the group's relays since it was started." };
  const time = Math.min(looked, heard);
  const at = when.days(time) === 0 ? when.clock(time) : when.moment(time);
  const why = [
    ...(nodes.answered === 0 ? ["Neither of the two public nodes answers."] : []),
    ...(nodes.answered === 1 ? ["Only one of the two public nodes answers."] : []),
    ...(isHeard({ facts, when }) ? [] : ["None of the group's relays answers, so news from the others can be missing."]),
  ];
  const isNow = why.length === 0 && when.now - time <= FRESH;
  return { at, isNow, text: isNow ? `Up to date, ${at}` : [`Not up to date since ${at}${why.length === 0 ? "" : "."}`, ...why].join(" ") };
}

/** "2 of 3 sign", and who has to in any case. */
export function ruleOf({ answer: { group }, people }: { readonly answer: { readonly group: Pick<Answer["group"], "config" | "members"> }; readonly people: Pick<People, "all"> }): Words {
  const { public_key_hashes: all, require_first_n: first, threshold } = group.config;
  const rule = threshold === all.length ? (threshold === 1 ? "1 signs" : `All ${threshold} sign`) : `${threshold} of ${all.length} sign`;
  if (first === 0 || threshold === all.length) return [rule];
  const required = all.slice(0, first).flatMap((signer) => group.members.find((member) => member.signer === signer)?.seat ?? []);
  return say`${rule}, ${people.all(required)} in any case`;
}

export function meText({ answer: { me, group }, people }: Scene): Words {
  if (me.seat === null) return [me.isRemoved ? "This Ringi was taken out of the group" : "This Ringi isn't in the group yet"];
  const name = people.name(me.seat);
  return (group.members[me.seat]?.signer ?? null) === null ? say`You are ${name}, no key needed` : say`You are ${name}`;
}

/** What everybody here has to know before anything else. */
export function noticesOf({ answer: { me, group, ignored, requests }, people, when }: Scene): Say[] {
  const all: Say[] = [];
  const careful = (text: Words) => void all.push({ tone: "careful", text });
  if (me.isRemoved) careful(["This Ringi was taken out of the group. Nothing can be asked for or signed here any more."]);
  else if (me.seat === null) careful(["Whoever set up the group hasn't let this Ringi in yet. Until then it only shows what's there."]);
  else if (!me.canSign && (group.members[me.seat]?.signer ?? null) !== null) {
    careful(["The group's old kind of address doesn't take your signature, so somebody else has to sign."]);
  }
  if (!me.isRemoved && me.seat !== null && (group.members[me.seat]?.keys.length ?? 0) > 1) {
    all.push({ tone: "note", text: ["This isn't the only computer that speaks for you in this group. If you have no other one, tell the others: somebody could ask for payments and say no in your name."] });
  }
  // Whoever writes into the chat's old link isn't heard any more. So it's news for everybody else, until a payment has landed since.
  const { chatSince, creator } = group;
  const by = group.members.find(({ keys }) => keys.includes(creator))?.seat ?? -1;
  if (chatSince !== null && me.seat !== null && !me.isRemoved && by !== me.seat && !requests.some(({ paid }) => paid?.isSettled === true && paid.block.time > chatSince)) {
    all.push({ tone: "note", text: say`${by === -1 ? "Whoever set up the group" : people.Who(by)} has given the group's chat a new link, on ${when.day(chatSince)}.` });
  }
  const full = group.members.filter(({ keys }) => keys.some((key) => group.full.includes(key))).map(({ seat }) => seat);
  if (full.length > 0) {
    const [first = -1] = full;
    const whose = full.length === 1 ? say`${people.Whose(first)} Ringi has written` : say`The Ringis of ${people.all(full)} have written`;
    const from = people.all(full);
    careful(say`${whose} ${grouped(LIMITS.itemsOfKey)} messages, and nobody's Ringi takes more from one. So others may see things from ${from} that aren't shown here. Whoever set up the group can let ${full.length === 1 ? "that Ringi" : "them"} in once more.`);
  }
  if (ignored.some(({ reason }) => reason === "counts.newer")) {
    careful(["Somebody in the group has a newer Ringi, and this one doesn't understand all that it says. Get the newest one too."]);
  }
  return all;
}

const NAMED: Readonly<Record<string, string>> = {
  "named.absent": "for a request that hasn't come here yet",
  "named.other-payment": "for a request that asks for something else",
};

/**
 * Whether it can be said now that a payment was made by hand. That lets the group sign for the same money again. So first
 * Ringi has to know all that the others and the nodes do, and not on the word of a single relay.
 */
export const canBeByHand = (scene: Scene): boolean => scene.answer.nodes.answered > 0 && isHeard(scene) && scene.facts.isAllHere;

export function alarmsOf(scene: Scene): Alarm[] {
  const { answer, people, when } = scene;
  const needed = answer.group.config.threshold;
  // Without a node this is from the last look, and what has come since may explain it.
  const isOld = answer.nodes.answered === 0;
  const canSay = canBeByHand(scene);
  return answer.unexplained.map(({ payment, block, paid, named, stops, depth }): Alarm => {
    const signed = named.map(({ reason, signed: by }) =>
      say`${people.Who(by[0]?.seat ?? -1)}${by.length < 2 ? "" : say` and ${people.all(by.slice(1).map(({ seat }) => seat))}`} signed it in Ringi, ${NAMED[reason] ?? "for a request that doesn't count here"}.`,
    );
    const waiting = answer.requests.filter(({ id }) => stops.includes(id)).slice(0, 5).map((request) => say`“${purposeOf(request)}”`);
    const what = paid.length === 0 ? "the group's money was moved within the group" : "money left the group";
    const on = `On ${when.moment(block.time)} ${what}`;
    const now = [
      [`${on}, and no request here explains it.${depth < 24n ? ` It's still new: ${blockText(depth).toLowerCase()}.` : ""}`],
      ...(signed.length === 0 ? [["No signature for it is here."]] : signed),
    ];
    const text: Words[] = [
      ...(isOld ? [[`${on}. When a node last answered, no request here explained it.`]] : now),
      ...(waiting.length === 0 ? [] : [say`Until it's cleared up, nothing can be signed for ${listed(waiting)}.`]),
    ];
    return {
      payment,
      title: "Somebody has to look at this payment",
      text,
      paid: paid.map(({ address, amount }) => ({ amount: ckb(amount), address: addressOf(address) })),
      ways: [
        {
          title: "Its request may not be here yet",
          text: ["Somebody may have asked for it and signed it in a Ringi that's closed now. Ask the others to open theirs. Then this goes away by itself."],
          isByHand: false,
        },
        {
          title: "Somebody may have paid it outside Ringi",
          text: [
            canSay
              ? "Ask the others who it was. If it was for one of the requests here, whoever asked for that one takes it back first, or it gets paid twice. Then press “That was by hand”. Everybody does so in their own Ringi."
              : "Ringi isn't up to date right now, so somebody may have explained it already. Once it is, you can say here that it was by hand.",
          ],
          isByHand: canSay,
        },
        {
          title: "None of you made it?",
          text: [`Then somebody else may have ${needed === 1 ? "one" : needed} of your keys. Make a new group with new keys, and move the rest of the money there now.`],
          isByHand: false,
        },
      ],
    };
  });
}
