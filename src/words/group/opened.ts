// One payment, opened: where it stands, what whoever reads this can do about it, and its whole story.

import type { Request } from "../../group/answer.ts";
import { LIMITS } from "../../group/limits.ts";
import type { Asked, Can, Form, Opened, Payment, Say, Seal, Step, Words } from "../../program/calls.ts";
import type { Cannot } from "../../program/group.ts";
import { ckb, grouped } from "../numbers.ts";
import type { PlainWords } from "../plain.ts";
import { addressOf } from "./address.ts";
import { otherWords } from "./asking.ts";
import { neuronWords } from "./neuron.ts";
import { backupText, backupsOf, blockText, fairly, isCurrent, isOffered, isStopped, neuronFor, paidWith, purposeOf, sameText, sealsOf, type Scene } from "./scene.ts";
import { listed, plain, say, theirs } from "./text.ts";
import { waitOf, waitWords } from "./waits.ts";

/** What the desk has found out about the payment that's offered for signing. */
export interface Offered {
  /** Null while it's being put together, or if that failed. */
  readonly payment: Payment | null;
  readonly isMaking: boolean;
  /** Whether it pays exactly the payee and the amount of the request. */
  readonly isAsked: boolean;
  /** This member's signature is the last one that it needs. */
  readonly isLast: boolean;
  /** Why it can't be put together, or why Neuron can't sign it. */
  readonly cannot: Cannot | null;
  readonly neuronCannot: Cannot | null;
}

export const NOT_OFFERED: Offered = {
  payment: null,
  isMaking: false,
  isAsked: true,
  isLast: false,
  cannot: null,
  neuronCannot: null,
};

const note = (text: Words): Say => ({ tone: "note", text });
const careful = (text: Words): Say => ({ tone: "careful", text });
const stop = (text: Words): Say => ({ tone: "stop", text });

interface Standing {
  readonly heading: Words;
  readonly says: readonly Say[];
}

/**
 * "Lin said no: “…”". Whoever signs reads each of them first, also of somebody who has signed as well. They may have
 * thought again, or regret it, and the times don't tell which: anybody can pass a signature on, and then its time is
 * that of whoever did, by their clock. So it says both, in no order, and stays a warning.
 */
const noesOf = ({ refusals, signing }: Request, { people }: Scene): Say[] =>
  refusals.map(({ seat, why, counts }) => {
    const who = people.Who(seat);
    const its = why === null ? null : say`: “${theirs(why, LIMITS.why)}”`;
    if (counts) return careful(say`${who} said no${its ?? ", and gave no reason."}`);
    const isHere = signing?.signed.some((each) => each.seat === seat) === true;
    const both = say`${who} signed ${isHere ? "it" : "another payment for this request"}, and also said no${its ?? " without a reason."}`;
    return careful(isHere ? say`${both} The signature counts.` : both);
  });

/** It's on the chain, in a block at least. */
function onChain(request: Request, paid: NonNullable<Request["paid"]>, scene: Scene): Standing {
  const { answer, people } = scene;
  // Whatever this version says was not paid, so nothing here may look as if it was.
  if (paid.version !== request.id) {
    const heading = paid.isSettled ? "Another version was paid" : "Another version is in a block";
    return { heading: [heading], says: [note(["One payment is for all versions of a request, so this one isn't paid as well."])] };
  }
  const says: Say[] = [];
  const others = paidWith(request, scene);
  if (others.length > 0) {
    const all = others.map((other) => say`${people.isMe(other.seat) ? ["your"] : say`${people.name(other.seat)}'s`} “${purposeOf(other)}”`);
    const [both, second] = others.length === 1 ? ["both", "the second one"] : ["all of them", "another one"];
    says.push(careful(say`One payment was for ${both}: ${listed([["this request"], ...all])}. If ${second} is still needed, ask for it again.`));
  }
  if (request.state === "taken back" || request.takenBack !== null) {
    says.push(careful(say`${people.Who(request.seat)} took it back, but enough had signed it already.`));
  }
  if (paid.signed.length === 0) says.push(note(["No signature for it is here: it was signed outside Ringi, or the news of it hasn't come yet."]));
  if (paid.isSettled) return { heading: ["Landed"], says: [note(["The money has arrived. Nothing is left to do."]), ...says] };
  // One that's silent for a moment is nothing to be careful about. One that says something else is.
  const isSilent = answer.nodes.answered < 2;
  const nodes = paid.byBoth
    ? []
    : [isSilent ? note(["Only one of the two public nodes answers right now, and it takes both."]) : careful(["So far only one of the two public nodes says so."])];
  if (request.signing?.heldBy != null) says.push(note(["There are signatures on another payment for the same request. Ringi doesn't send that one."]));
  return {
    heading: [blockText(paid.depth)],
    says: [
      ...(paid.depth < 24n
        ? [note(["It counts as landed when 24 more blocks lie on top of its own. That takes a few minutes, and nobody has to do anything."]), ...nodes]
        : [...nodes, note(["Once both of them say so, it counts as landed. Nobody has to do anything."])]),
      ...says,
    ],
  };
}

/** What the asker can do about it, or who that is. */
const askerCan = ({ seat }: Request, { people }: Scene, what: string): Words => say`${people.Who(seat)} can ${what}.`;

/** Whether it was this very program that asked: only that one can correct it. */
const isOwn = ({ id }: Request, { facts }: Scene): boolean => facts.own.has(id);

/** The payment that this member can sign in Neuron now, if it passed every check and is the one that was asked for. */
export const signable = (request: Request, { payment, isAsked, neuronCannot }: Offered): PlainWords | null =>
  isOffered(request) && request.paid === null && payment !== null && isAsked && neuronCannot === null ? (payment.words.plain ?? null) : null;

/** What Neuron's file is worth when this request isn't to be signed any more, or not right now. */
function fileSays(request: Request, offered: Offered, scene: Scene): Say[] {
  const { file, isRight } = neuronFor(request, scene);
  // Once there are enough signatures, or it's on the chain, no file does any harm.
  if (file === null || request.paid !== null || request.signing?.isComplete === true) return [];
  const isWaiting = isStopped(request) || (isRight && signable(request, offered) === null);
  if (isRight && (!isWaiting || offered.isMaking)) return [];
  const name = theirs(file.file, 100);
  if (isOffered(request) && !isRight) {
    return [stop(say`This has changed since the file was put into “Sign here”. Don't sign ${name} in Neuron any more: look at the payment here once more.`)];
  }
  return isWaiting
    ? [stop(say`Don't sign ${name} in Neuron for now. This page says when you can.`)]
    : [stop(say`Don't sign ${name} in Neuron any more.`)];
}

/** What a request says, in the order in which a person checks it, and how a sentence names each part. */
const PARTS = { amount: "the amount", payee: "the address", recipient: "who gets it", purpose: "what it's for", link: "the link", due: "the day", note: "the note" } as const;

/** What a version says differently from the one before it. Null for the first one, or if that one isn't here. */
function changesOf(request: Request, { answer }: Scene): Words | null {
  const before = answer.requests
    .filter(({ id }) => request.content.earlier.includes(id))
    .sort((a, b) => b.content.earlier.length - a.content.earlier.length)[0];
  if (before === undefined) return null;
  const names = (Object.keys(PARTS) as (keyof typeof PARTS)[]).filter((part) => request.content[part] !== before.content[part]).map((part) => PARTS[part]);
  return listed(names.map((name) => [name]));
}

/** "Corrected by Rui: the amount and the address" */
function askedText(request: Request, scene: Scene): Words {
  const who = scene.people.who(request.seat);
  const changes = changesOf(request, scene) ?? [];
  if (request.content.earlier.length === 0) return say`Asked by ${who}`;
  return changes.length === 0 ? say`Corrected by ${who}` : say`Corrected by ${who}: ${changes}`;
}

function openStanding(request: Request, offered: Offered, scene: Scene): Standing {
  const { signing, turn, offer } = request;
  const { answer, people, facts, when } = scene;
  const asked = (turn?.asked ?? []).map(({ seat }) => seat);
  const waiting: Words = asked.length === 0 ? ["Waiting for signatures"] : say`Waiting for ${people.all(asked)}`;

  if (signing?.isComplete === true) {
    if (!facts.sent.has(signing.payment)) {
      const text = answer.nodes.answered === 0 ? "Neither of the two public nodes answers. Ringi sends the payment as soon as one does." : "Ringi is sending the payment.";
      return { heading: ["Enough have signed"], says: [note([`${text} Nobody has to do anything.`])] };
    }
    return { heading: ["Sent"], says: [note(["Enough have signed, and the payment is on its way. This page says when it has landed."])] };
  }
  if (offer?.do === "explain") {
    return {
      heading: ["Another payment comes first"],
      says: [careful(["Money left the group, and nothing here explains it. On the first page it says what was paid. Until it's cleared up, nothing can be signed for this request."])],
    };
  }
  const wait = waitOf(request, scene);
  if (wait !== null) return { heading: ["Nothing can be signed right now"], says: [note(waitWords(wait, request, scene))] };
  if (offer === null) {
    const hasSigned = answer.me.seat !== null && (signing?.signed ?? []).some(({ seat }) => people.isMe(seat));
    const backup = backupText(request, scene);
    const start = hasSigned ? "You've signed. " : "";
    const says = [note(backup === null ? [`${start}Nothing is left for you to do.`] : say`${start}Nothing is left for you to do. ${backup}.`)];
    if (people.isMe(request.seat) && !isOwn(request, scene)) says.push(note(["You asked for this in another Ringi of yours. To correct it, open that one."]));
    return { heading: waiting, says };
  }

  const ownNo = request.refusals.findLast(({ seat, counts }) => people.isMe(seat) && counts);
  const says: Say[] = [];
  if (offered.cannot !== null) says.push(careful([`Ringi can't put this payment together now, and tries again in a moment. ${offered.cannot.sentence}`]));
  if (!offered.isAsked) says.push(stop(say`Don't sign this. It isn't the payment that ${people.who(request.seat)} asked for. Tell the others.`));
  if (offered.neuronCannot !== null) says.push(careful([offered.neuronCannot.sentence]));
  const changes = changesOf(request, scene);
  if (changes !== null) {
    const different = changes.length === 0 ? (["Nothing that it says is different."] as const) : say`What's different from the version before: ${changes}.`;
    says.push(careful(say`${people.Who(request.seat)} corrected this request. ${different}`));
  }
  // Their turn comes back then, and nothing here says who of them had signed.
  if (request.cameFirst !== null) {
    says.push(note(["Signed this already? Then sign it once more: another payment came first, so what was signed before can't be paid any more."]));
  }
  if (ownNo !== undefined) says.push(note([`You said no on ${when.day(ownNo.time)}. You can think again and sign it.`]));
  else if (turn?.me === "backup") {
    const theirTurn = asked.length === 1 ? say`${people.Whose(asked[0] ?? -1)} turn` : say`the turn of ${people.all(asked)}`;
    says.push(note(say`It's ${theirTurn}. You're the backup, and can sign as well.`));
  }
  if (offered.payment !== null && offered.isLast) says.push(note(["Yours is the last signature that it needs: when you confirm in Neuron, Neuron sends the payment."]));
  says.push(...noesOf({ ...request, refusals: request.refusals.filter(({ seat }) => !people.isMe(seat)) }, scene));
  const cannot = offered.cannot !== null ? "Nothing can be signed right now" : offered.neuronCannot !== null ? "Neuron can't sign this" : null;
  const isAtNeuron = neuronFor(request, scene).isRight && (offered.isMaking || signable(request, offered) !== null);
  return { heading: [cannot ?? (isAtNeuron ? "Now sign it in Neuron" : "Check before you sign")], says };
}

function standingOf(request: Request, offered: Offered, scene: Scene): Standing {
  const { state, paid, takenBack, seat, refusals, canStillLand, offer } = request;
  const { people, when } = scene;
  if (paid !== null) return onChain(request, paid, scene);
  const canLand = canStillLand ? [careful(["Enough had signed it before, so it can still land."])] : [];
  switch (state) {
    case "taken back": {
      const day = takenBack === null ? "" : ` on ${when.day(takenBack.time)}`;
      const why = takenBack?.why ?? null;
      return {
        heading: ["Taken back"],
        says: [note(say`${people.Who(takenBack?.seat ?? seat)} took it back${day}${why === null ? "." : say`: “${theirs(why, LIMITS.why)}”`}`), ...canLand],
      };
    }
    case "corrected":
      return { heading: ["Corrected"], says: [note(say`${people.Who(seat)} corrected this request. Only the new version counts.`), ...canLand] };
    case "refused": {
      // Those who said no can think again: for them it's still offered.
      if (offer?.do === "sign" || offer?.do === "build") return openStanding(request, offered, scene);
      const counted = [...new Set(refusals.filter(({ counts }) => counts).map((no) => no.seat))];
      const [first = -1, ...others] = counted;
      const who = listed([people.Who(first), ...others.map(people.who)]);
      const isElsewhere = people.isMe(seat) && !isOwn(request, scene);
      const next = isElsewhere ? "take it back and ask anew, or correct it in the Ringi that asked for it" : "correct it or take it back";
      return {
        heading: ["Refused"],
        says: [note(say`${who} said no, so there can't be enough signatures any more. ${askerCan(request, scene, next)}`), ...canLand],
      };
    }
    case "over":
      return {
        heading: ["Over"],
        says: [
          note(say`The money that this request started from is spent, and nothing of it came back to the group. So it can't be paid any more. ${askerCan(request, scene, "ask for it anew, or take it back")}`),
          ...canLand,
        ],
      };
    default:
      return openStanding(request, offered, scene);
  }
}

/** Somebody can still get money for it, or has got some a moment ago. */
const isLive = ({ state, paid, canStillLand }: Request): boolean => state === "open" || state === "refused" || canStillLand || paid?.isSettled === false;

/** So many requests that are like this one are named. */
const ALIKE = 5;

/**
 * Other requests for the same address, or with the same link. The rules see two of them as the same only while one payment
 * would end both (`sameText`). Any others each get a payment of their own, however much alike they are: whether both are
 * meant, only people know. What was paid to this address before stands beside the payment.
 */
function alikeSays(request: Request, scene: Scene): Say[] {
  const { answer, people } = scene;
  const { sameAs, story, content } = request;
  const payee = addressOf(content.payee).text;
  const isSamePayee = (other: Request): boolean => addressOf(other.content.payee).text === payee;
  const isSameLink = (other: Request): boolean => content.link !== undefined && other.content.link === content.link;
  const isSigned = ({ signing }: Request): boolean => signing?.signed.some(({ seat }) => people.isMe(seat)) === true;
  const all = answer.requests
    .filter((other) => other.story !== story && !sameAs.includes(other.id) && isCurrent(other))
    .filter((other) => isSameLink(other) ? isLive(other) || other.state === "landed" : isLive(other) && isSamePayee(other))
    // What this member has signed already comes first.
    .sort((a, b) => Number(isSigned(b)) - Number(isSigned(a)));
  const named = fairly(all, ALIKE);
  const more = all.length - named.length;
  return [
    ...named.map((other) =>
      isLive(other)
        ? say`${isSamePayee(other) ? "This address" : "This link"} is in another request too: ${otherWords(other, scene)}. Each of them gets a payment of its own, so don't sign both if they're for the same thing.`
        : say`This link was in another request: ${otherWords(other, scene)}. Has this been paid already?`,
    ),
    ...(more === 0 ? [] : [[`And ${grouped(more)} more with the same address or link.`]]),
  ].map(careful);
}

/** What was asked, in the asker's own words. With an address and an amount only where no payment says them itself. */
function askedOf({ content, seat, time, paid, story }: Request, isKnown: boolean, { people, when, codes }: Scene): Asked {
  const { purpose, recipient, note: their, due, link, payee, amount, earlier } = content;
  const row = (name: string, text: Words) => ({ name, text });
  const verb = earlier.length === 0 ? "Asked" : "Corrected";
  const day = due === undefined ? null : when.date(due);
  // Whatever has been paid isn't late any more.
  const isLate = day?.isOver === true && paid === null;
  return {
    title: people.isMe(seat) ? ["What you wrote"] : say`Written by ${people.name(seat)}, not checked`,
    by: say`${verb} by ${people.who(seat)}, ${when.moment(time)}${codes.has(story) ? `. In the chat: ${codes.get(story)}` : ""}`,
    rows: [
      ...(isKnown ? [] : [row("Amount", [ckb(amount)])]),
      row("What for", [theirs(purpose, LIMITS.purpose)]),
      ...(recipient === undefined ? [] : [row("Who gets it", [theirs(recipient, LIMITS.recipient)])]),
      ...(day === null ? [] : [row("Needed by", [`${day.text}${isLate ? ": that day is over" : ""}`])]),
      ...(their === undefined ? [] : [row("Note", say`“${theirs(their, LIMITS.note)}”`)]),
    ],
    address: isKnown ? null : addressOf(payee),
    link: link ?? null,
  };
}

/** The story of all its versions, in the order in which one thing led to the other: people's clocks can be wrong. */
function storyOf(request: Request, scene: Scene): Step[] {
  const { answer, people, when, facts } = scene;
  const step = (kind: Step["kind"], seat: number | null, text: Words, time: number | null, why: string | null = null): Step => ({
    kind,
    letter: seat === null ? "" : people.letter(seat),
    text,
    when: time === null ? "" : when.moment(time),
    why: why === null ? [] : [theirs(why, LIMITS.why)],
  });
  const steps: Step[] = [];
  const versions = answer.requests
    .filter(({ story, id }) => story === request.story && (id === request.id || request.content.earlier.includes(id)))
    .sort((a, b) => a.content.earlier.length - b.content.earlier.length);
  for (const version of versions) {
    const { id, seat, time, content, refusals, signing, paid, takenBack } = version;
    steps.push(step(content.earlier.length === 0 ? "asked" : "corrected", seat, askedText(version, scene), time));
    // What was signed for an earlier version doesn't count for this one.
    const signed = id === request.id ? (paid?.signed ?? signing?.signed ?? []) : [];
    // Beside a no, a signature's time says only when it came in: they may have signed long before (`noesOf`).
    const signedText = (its: number) => (refusals.some((no) => no.seat === its) ? say`${people.Whose(its)} signature came in` : say`${people.Who(its)} signed`);
    const answers = [
      ...refusals.map((no) => ({ time: no.time, step: step("refused", no.seat, say`${people.Who(no.seat)} said no`, no.time, no.why) })),
      ...signed.map((one) => ({ time: one.time, step: step("signed", one.seat, signedText(one.seat), one.time) })),
    ];
    steps.push(...answers.sort((a, b) => a.time - b.time).map((each) => each.step));
    if (takenBack !== null) steps.push(step("ended", takenBack.seat, say`Taken back by ${people.who(takenBack.seat)}`, takenBack.time, takenBack.why));
  }
  const { cameFirst, paid, signing, state } = request;
  if (cameFirst !== null && paid === null) {
    steps.push(step("block", null, ["Another payment came first: signatures from before it don't count any more"], cameFirst.block.time));
  }
  const sent = signing === null ? undefined : facts.sent.get(signing.payment);
  if (sent !== undefined && paid === null) steps.push(step("sent", null, ["Sent"], sent));
  if (paid !== null) steps.push(step(paid.isSettled ? "landed" : "block", null, [paid.isSettled ? "Landed" : blockText(paid.depth)], paid.block.time));
  if (state === "over" && paid === null) steps.push(step("ended", null, ["Over"], null));
  const next = answer.requests.find((version) => version.id === request.correctedBy[0]);
  if (next !== undefined) steps.push(step("corrected", next.seat, askedText(next, scene), next.time));
  return steps;
}

/** The form as it was filled in, to correct it. */
const formOf = ({ content }: Request): Form => ({
  purpose: content.purpose,
  recipient: content.recipient ?? "",
  link: content.link ?? "",
  payee: content.payee,
  amount: ckb(content.amount).replace(/ CKB$/, ""),
  due: content.due ?? "",
  note: content.note ?? "",
});

/** What this member can do with a request now. The desk asks the same before it does anything. */
export function canOf(request: Request, offered: Offered, scene: Scene): Can {
  const { me } = scene.answer;
  const { id, state, seat, paid, signing, refusals } = request;
  const isMine = seat === me.seat && !me.isRemoved;
  const isOpen = paid === null && (state === "open" || state === "refused");
  const hasSigned = (signing?.signed ?? []).some((signed) => signed.seat === me.seat);
  const hasRefused = refusals.some((no) => no.seat === me.seat && no.counts);
  const isHere = isOwn(request, scene);
  const change =
    !isMine || paid !== null || signing?.isComplete === true
      ? null
      : state === "over"
        ? { button: "Ask anew", form: formOf(request), corrects: isHere ? id : null }
        : isOpen && isHere
          ? { button: "Correct it", form: formOf(request), corrects: id }
          : null;
  return {
    sign:
      isOpen && signable(request, offered) !== null,
    refuse: state === "open" && paid === null && !isMine && me.canSign && !me.isRemoved && !hasSigned && !hasRefused && signing?.isComplete !== true,
    takeBack: isMine && paid === null && (isOpen || state === "over"),
    change,
  };
}

/** Everybody who can sign as well, with a seal of their own: there's room for it on this page. */
const freeSeals = (request: Request, { people }: Scene): Seal[] =>
  backupsOf(request).map((seat) => ({
    kind: "free",
    letter: people.letter(seat),
    text: people.isMe(seat) ? ["You're the backup"] : say`${people.name(seat)} is the backup`,
  }));

/** The version that counts instead of this one. */
function insteadOf({ id, paid, correctedBy }: Request): Opened["instead"] {
  if (paid !== null) return paid.version === id ? null : { request: paid.version, button: "Open the version that was paid" };
  const latest = correctedBy.at(-1);
  return latest === undefined ? null : { request: latest, button: "Open the new version" };
}

/** Nobody can be called by it, and no link comes out of it, wherever it's pasted. */
const tame = (words: Words): string =>
  plain(words).replaceAll("@", "(at)").replaceAll("://", ": //").replace(/\.(?=\p{L})/gu, ". ");

/** "Sam, it's your turn in Treasury: …": for whoever waits for others, as long as those can do something. */
function reminderOf(request: Request, { answer, people }: Scene): string | null {
  const others = (request.turn?.asked ?? []).map(({ seat }) => people.name(seat));
  if (others.length === 0 || request.turn?.me === "asked" || request.signing?.isComplete === true || isStopped(request)) return null;
  const group: Words = [theirs(answer.group.name, LIMITS.name)];
  return `${tame(listed(others))}, it's your turn in ${tame(group)}: “${tame(purposeOf(request))}”, ${ckb(request.content.amount)}. Open Ringi on your computer to check it and sign.`;
}

/**
 * A no from a computer that was taken out of the group. Whoever set the group up takes computers out, and names what of
 * them still counts: so they could leave somebody's no out. Whoever could sign hears whose it was, unless that person has
 * said something else that counts.
 */
function leftOut({ id, seat: asker, refusals, signing }: Request, { answer, people }: Scene): Say[] {
  const hasSaid = (seat: number): boolean => refusals.some((no) => no.seat === seat) || signing?.signed.some((each) => each.seat === seat) === true;
  const seats = new Set(answer.ignored.flatMap(({ no }) => (no?.request === id && !hasSaid(no.seat) ? [no.seat] : [])));
  return [...seats].map((seat) => {
    const did = say`${people.Who(seat)} ${seat !== asker ? "said no to this" : people.isMe(seat) ? "have taken this back" : "has taken this back"}, from a computer that was taken out of the group, so that doesn't count.`;
    const now = people.isMe(seat) ? `If you still mean it, ${seat === asker ? "take it back" : "say no"} here once more.` : say`Ask ${people.name(seat)} before you sign.`;
    return careful(say`${did} ${now}`);
  });
}

const UNPROVEN = { own: "your own address", group: "the group's address", code: "the group's code" } as const;
/** What whoever can sign hasn't compared yet. */
function unprovenOf({ sign }: Can, { facts }: Scene): Words | null {
  const missing = (["own", "group", "code"] as const).filter((what) => !facts.compared.has(what));
  if (!sign || missing.length === 0) return null;
  return say`You haven't compared ${listed(missing.map((what) => [UNPROVEN[what]]))} yet. Do that once, before you sign: only then do you know that this is your group.`;
}

export function openedOf(request: Request, offered: Offered, scene: Scene): Opened {
  const { heading, says } = standingOf(request, offered, scene);
  const { file, isRight } = neuronFor(request, scene);
  const toSign = signable(request, offered);
  const isHere = scene.facts.onlyHere.has(request.id);
  const same = request.state === "open" && request.paid === null ? sameText(request, scene) : null;
  // The rules call only a payment of exactly this amount to exactly this address the request's own.
  const isPaid = request.paid?.version === request.id;
  const can = canOf(request, offered, scene);
  return {
    request: request.id,
    title: purposeOf(request),
    heading,
    says: [
      ...fileSays(request, offered, scene),
      ...(isHere ? [careful(["The others don't have your part of this yet: no relay has given it back. Leave Ringi open, and it goes on trying."])] : []),
      ...says,
      ...(same === null ? [] : [careful(same)]),
      ...(request.state === "open" && request.paid === null ? [...leftOut(request, scene), ...alikeSays(request, scene)] : []),
    ],
    instead: insteadOf(request),
    paid: isPaid ? { title: `${ckb(request.content.amount)} to this address`, address: addressOf(request.content.payee) } : null,
    asked: askedOf(request, isPaid || offered.payment !== null, scene),
    payment: offered.payment,
    isMaking: offered.isMaking,
    neuron: file !== null && isRight && toSign !== null ? neuronWords(file, toSign, scene) : null,
    // Once it's on the chain, the story says it all.
    seals: request.paid === null ? [...sealsOf(request, scene), ...freeSeals(request, scene)] : [],
    story: storyOf(request, scene),
    reminder: reminderOf(request, scene),
    unproven: unprovenOf(can, scene),
    can,
  };
}
