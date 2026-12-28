// What a signer has to know about a payment before signing: one plain sentence for each thing, the most important
// first. Each says what could happen to the money, and what to do.

import { isDao } from "../engine/dao.ts";
import type { Hex, Payment, Shown, Warning } from "../engine/index.ts";
import { kindOf } from "../engine/locks.ts";
import { TRANSACTION_BYTES } from "../engine/rules.ts";
import { NEVER, NEW, careful, note, stop, type Line } from "./line.ts";
import { ckb, count, grouped, listed } from "./numbers.ts";
import {
  amountOf,
  ckbOf,
  contentOf,
  isUnchanged,
  nameOf,
  tokenName,
  tokensOf,
  units,
  type Content,
  type Parts,
  type Payee,
  type Source,
} from "./parts.ts";
import { waitOfAddress, waitsOf } from "./waits.ts";

type Of<Id extends Warning["id"]> = Extract<Warning, { id: Id }>;
const only = <Id extends Warning["id"]>({ warnings }: Shown, id: Id): Of<Id>[] =>
  warnings.filter((each): each is Of<Id> => each.id === id);

const WANTED = "sign only if the group wants that";
const ASK = "ask what it is before you sign";
const UNREADABLE = "something that Ringi can't read, maybe a token or an NFT";

const sumOf = (cells: readonly { capacity: string }[]): bigint =>
  cells.reduce((all, { capacity }) => all + BigInt(capacity), 0n);
const bytesOf = (cells: readonly { data_bytes: number }[]): string =>
  count(cells.reduce((all, { data_bytes }) => all + data_bytes, 0), "byte", "bytes");

const lost = (id: string, amount: bigint, name: string): Line =>
  careful(id, `${units(amount)} of ${name} will be destroyed, because this payment gives ${amount === 1n ? "it" : "them"} to nobody: ${WANTED}.`);

/** What's gone after the payment, because no output has it. */
function destroyed(parts: Parts): Line[] {
  const { shown } = parts;
  const put = new Map(shown.tokens.map((each) => [each.type_hash, BigInt(each.in)]));
  const paidOut = new Set(shown.fee.dao_inputs.map(({ input }) => input));
  const gone = new Set<Hex>();
  const lines: Line[] = [];
  for (const { input, type_hash, token } of only(shown, "type-leaves")) {
    // A deposit ends when the Nervos DAO pays it out: that's no loss.
    if (paidOut.has(input) || gone.has(type_hash)) continue;
    gone.add(type_hash);
    const total = put.get(type_hash) ?? 0n;
    if (isDao(shown.inputs[input]?.type ?? null)) {
      lines.push(stop("type-leaves", `${NEVER} it takes a deposit out of the Nervos DAO without asking for it back first: ${NEW}.`));
    } else if (token !== null && total > 0n) {
      lines.push(lost("type-leaves", total, tokenName(parts, type_hash)));
    } else {
      lines.push(careful("type-leaves", `S${UNREADABLE.slice(1)}, will be destroyed, because this payment gives it to nobody: sign only if the group knows what it is and wants that.`));
    }
  }
  // Some output still has the token, but less of it comes out than goes in; or more.
  for (const { type_hash, out } of shown.tokens) {
    const change = BigInt(out) - (put.get(type_hash) ?? 0n);
    if (change === 0n || gone.has(type_hash)) continue;
    const name = tokenName(parts, type_hash);
    if (change < 0n) lines.push(lost("token-destroyed", -change, name));
    else lines.push(careful("token-made", `This payment makes ${units(change)} of ${name} that didn't exist before: ${WANTED}.`));
  }
  const kept = new Set(shown.outputs.map(({ data_hash }) => data_hash));
  const data = shown.inputs.filter((cell) => contentOf(cell) === "data" && !kept.has(cell.data_hash));
  if (data.length > 0) {
    lines.push(careful("data-leaves", `${bytesOf(data)} of data that somebody keeps on the network will be gone after this payment: sign only if nobody needs them.`));
  }
  return lines;
}

/** What a source gets more of than it puts in: CKB, and each token whose amounts can be read. */
function gainsOf(source: Source, parts: Parts): string[] {
  const more = ckbOf(source, "out") - ckbOf(source, "in");
  const tokens = tokensOf(source).filter(({ difference }) => BigInt(difference) > 0n);
  return [
    ...(more > 0n ? [ckb(more)] : []),
    ...tokens.map((row) => `${units(row.difference)} of ${tokenName(parts, row.type_hash)}`),
  ];
}

/** Payees who put money in as well: what they get can look like their change. */
function gainLines(parts: Parts): Line[] {
  return parts.payees.flatMap(({ source, Name, name }) => {
    if (source === null) return [];
    const gains = gainsOf(source, parts);
    if (source === parts.theGroup) {
      return gains.length === 0 ? [] : note("group-gains", `The group itself gets ${listed(gains)} more than it puts in.`);
    }
    if (gains.length === 0) return [];
    return careful("looks-like-change", `${Name} also puts money into this payment, so this may look like change, but it isn't: ${name} gets ${listed(gains)} more than they put in, so check that the group wants to pay that.`);
  });
}

/** Money that goes to an address nobody can open, as far as anyone knows. */
function brokenLocks(parts: Parts): Line[] {
  const { shown, payees, payeeOf } = parts;
  const found = new Map<string, { shannons: bigint; reason: string }>();
  for (const { output, reason } of only(shown, "lock-form")) {
    const cell = shown.outputs[output];
    if (cell === undefined) continue;
    const name = nameOf(cell.lock.script);
    const before = found.get(name)?.shannons ?? 0n;
    found.set(name, { shannons: before + BigInt(cell.capacity), reason });
  }
  return [...found].map(([lock, { shannons, reason }]) => {
    const payee = payeeOf.get(lock);
    const what = payee === undefined || payees.length === 1 ? ckb(shannons) : `The ${ckb(shannons)} for ${payee.name}`;
    const why =
      reason === "network"
        ? `works only on ${shown.network === "mainnet" ? "testnet" : "mainnet"}`
        : "is broken, and nobody is known who could open it";
    return stop("lock-form", `${what} would be lost for good, because the address for it ${why}: don't sign, ask for the right address.`);
  });
}

function feeLines({ shown }: Parts): Line[] {
  const { kind, shannons } = shown.fee;
  if (only(shown, "dao-rejected").length > 0) {
    return [stop("dao-rejected", `${NEVER} the Nervos DAO would refuse to pay out: ${NEW}.`)];
  }
  if (shannons === null) return [];
  if (BigInt(shannons) < 0n) {
    return [stop("low-fee", `${NEVER} it pays out ${ckb(-BigInt(shannons))} more than it takes in: ${NEW}.`)];
  }
  const fee = `${kind === "exact" ? "" : "at most "}${ckb(shannons)}`;
  const [low] = only(shown, "low-fee");
  if (low !== undefined) {
    return [careful("low-fee", `This payment would probably never arrive, because its fee of ${fee} is less than the ${ckb(low.needed)} that the network asks for: ask for a new one before anyone signs.`)];
  }
  if (only(shown, "high-fee").length === 0) return [];
  return [careful("high-fee", `The fee is ${fee}, far more than a payment needs, and all of it would go to a miner: don't sign before you know why.`)];
}

/** Only the long signatures of the quantum-resistant lock make a payment so large, or a cell with very much in it. */
function sizeLines({ size }: Payment): Line[] {
  if (size === null || size.most <= TRANSACTION_BYTES) return [];
  const most = `the ${count(TRANSACTION_BYTES, "byte", "bytes")} that the network takes`;
  return size.least > TRANSACTION_BYTES
    ? [stop("too-large", `${NEVER} with its signatures it's larger than ${most}: ${NEW}.`)]
    : [careful("too-large", `With some members' signatures this payment is larger than ${most}, and then it can't be sent: agree on who signs before you do.`)];
}

function networkLines({ shown }: Parts): Line[] {
  if (only(shown, "network-conflict").length > 0) {
    return [stop("network-conflict", `${NEVER} one part of it belongs to testnet and another to mainnet: ${NEW}.`)];
  }
  if (shown.network !== "unknown") return [];
  return [careful("network-unknown", "Ringi can't tell whether this payment is on testnet or on mainnet, where the money is real: don't sign it before you know.")];
}

/** Whether a signature in the file is from someone who doesn't have to sign at all. */
const isStranger = ({ reason }: Payment["dropped"][number]): boolean =>
  reason === "drop.no-group" || reason === "drop.not-member";

function signatureLines({ dropped }: Payment): Line[] {
  const strangers = dropped.filter(isStranger).length;
  const wrong = dropped.length - strangers;
  const lines: Line[] = [];
  if (wrong > 0) {
    const [what, whose] =
      wrong === 1
        ? ["1 signature in this file isn't for this payment, so it doesn't count", "that member what they"]
        : [`${grouped(wrong)} signatures in this file aren't for this payment, so they don't count`, "those members what they"];
    lines.push(careful("drop.mismatch", `${what}: the payment may have been changed after it was signed, so ask ${whose} signed.`));
  }
  if (strangers > 0) {
    const what =
      strangers === 1
        ? "1 signature in this file is from somebody who doesn't have to sign, so it doesn't count"
        : `${grouped(strangers)} signatures in this file are from people who don't have to sign, so they don't count`;
    lines.push(note("drop.not-member", `${what}.`));
  }
  return lines;
}

const having = (payee: Payee, content: Content) =>
  payee.outputs.filter((output) => contentOf(output) === content);
const comingBack = ({ kept }: Parts, source: Source, content: Content) =>
  (kept.get(source) ?? []).filter((output) => contentOf(output) === content);

/** What nobody here can read, wherever it goes. */
function unreadable(parts: Parts): Line[] {
  const toPayees = parts.payees.flatMap((payee) =>
    having(payee, "unknown").length === 0
      ? []
      : careful("type-unknown", `${payee.Name} also gets ${UNREADABLE}: ${ASK}.`),
  );
  const back = parts.sources.flatMap((source) => {
    const cells = comingBack(parts, source, "unknown");
    if (cells.length === 0) return [];
    if (isUnchanged(parts.shown, source, cells)) {
      return note("type-unknown", `${source.Name} gets ${UNREADABLE}, back as it was.`);
    }
    return careful("type-unknown", `${source.Name} gets ${ckb(sumOf(cells))} back together with ${UNREADABLE}, and that may keep the money from ever being spent: ${ASK}.`);
  });
  return [...toPayees, ...back];
}

/** Whose money it is. */
function moneyOf({ sources }: Parts): string {
  const [first] = sources;
  if (first === undefined || sources.length > 1) return `the money of ${grouped(sources.length)} addresses`;
  if (first.isGroup) return "the group's money";
  return first.group.kind === "carried" ? "the money of an address whose lock Ringi doesn't know" : "the money of one signer";
}

/** What the payment does, in one sentence without its first word. */
export function paysOf(parts: Parts): string {
  const { sources, payees, theGroup } = parts;
  const [payee] = payees;
  if (payee === undefined) {
    const isGroups = sources.length === 1 && sources[0]?.isGroup === true;
    return `pays nobody: all the CKB ${isGroups ? "stays the group's" : "goes back to where it came from"}, except the fee.`;
  }
  if (payees.length === 1) {
    const whom = payee.source !== null && payee.source === theGroup ? "the group's own address" : "one address";
    return `pays ${amountOf(payee, parts)} to ${whom}, from ${moneyOf(parts)}.`;
  }
  const all = payees.reduce((sum, { shannons }) => sum + shannons, 0n);
  return `pays ${grouped(payees.length)} addresses, ${ckb(all)} in all, from ${moneyOf(parts)}.`;
}

const payeeLines = (parts: Parts): Line[] =>
  parts.payees.length < 2
    ? []
    : parts.payees.map((payee) => note("payee", `${payee.Name} gets ${amountOf(payee, parts)}.`));

/** The Nervos DAO: what goes in, what's asked back, and what comes out. */
function daoLines(parts: Parts): Line[] {
  const { sources, payees, shown } = parts;
  const lines = sources.flatMap((source) => {
    const deposits = comingBack(parts, source, "deposit");
    const asked = comingBack(parts, source, "withdrawal");
    return [
      ...(deposits.length === 0 ? [] : [note("dao-deposit", `${source.Name} puts ${ckb(sumOf(deposits))} into the Nervos DAO.`)]),
      ...(asked.length === 0 ? [] : [note("dao-ask", `${source.Name} asks the Nervos DAO for ${ckb(sumOf(asked))} back: a second payment, up to 30 days later, takes it out with its interest.`)]),
    ];
  });
  for (const payee of payees) {
    const { Name } = payee;
    const deposits = having(payee, "deposit");
    if (deposits.length > 0) lines.push(note("dao-deposit", `${Name} gets ${ckb(sumOf(deposits))} of this as a deposit in the Nervos DAO.`));
    const asked = having(payee, "withdrawal");
    if (asked.length > 0) lines.push(careful("dao-ask", `${Name} gets a deposit of ${ckb(sumOf(asked))} that's on its way out of the Nervos DAO, with all its interest: check that the group wants to give that away.`));
  }
  const { dao_inputs: out, kind } = shown.fee;
  if (out.length > 0 && kind !== "none") {
    const amount = out.reduce((all, each) => all + BigInt(each.amount ?? 0), 0n);
    lines.push(note("dao-withdraw", `The Nervos DAO pays out ${count(out.length, "deposit", "deposits")}: ${kind === "exact" ? "" : "at most "}${ckb(amount)} with the interest.`));
  }
  return lines;
}

function otherNotes(parts: Parts): Line[] {
  const { shown, sources, payees } = parts;
  const lines: Line[] = [];
  if (sources.length > 1) {
    const all = sources.map((source) => `${source.name} (${ckb(ckbOf(source, "in"))})`);
    const each = sources.length > 5 ? "" : `: ${listed(all)}`;
    lines.push(note("several-sources", `The money comes from ${grouped(sources.length)} addresses${each}.`));
  }
  for (const source of sources) {
    if (source.group.kind === "carried") {
      lines.push(note("lock-unknown", `Ringi can't tell who has to sign for the ${ckb(ckbOf(source, "in"))} of ${source.name}, or whether they have.`));
    }
    const tokens = new Set(comingBack(parts, source, "token").map(({ token }) => token?.type_hash));
    for (const { type_hash, out } of tokensOf(source)) {
      if (type_hash === null || !tokens.has(type_hash)) continue;
      lines.push(note("token-back", `${source.Name} gets ${units(out)} of ${tokenName(parts, type_hash)} back.`));
    }
    const data = comingBack(parts, source, "data");
    if (data.length > 0) {
      lines.push(note("data", `${source.Name} gets ${ckb(sumOf(data))} back together with ${bytesOf(data)} of data.`));
    }
  }
  for (const payee of payees) {
    const { Name, name } = payee;
    const data = having(payee, "data");
    if (data.length > 0) lines.push(note("data", `${Name} also gets ${bytesOf(data)} of data.`));
    const before = waitOfAddress(kindOf(payee.lock, {}), payee.lock);
    if (before !== null) lines.push(note("payee-waits", `Nobody can spend what ${name} gets ${before}: their address asks for that.`));
  }
  for (const { type_hash } of shown.tokens) {
    const name = tokenName(parts, type_hash).replace(/^a /, "the ");
    lines.push(note("token", `Ringi doesn't know the name or the decimals of ${name}, so it counts in the smallest unit. Its id is ${type_hash}.`));
  }
  if (only(shown, "genesis-node-check").length > 0) {
    lines.push(note("genesis-node-check", "The group has more than 10 members, and its old kind of address doesn't take every mix of their signatures: no money is at risk, and whoever sends the payment lets a CKB node check it first."));
  }
  return lines;
}

const MOST = 5;

/** At most five lines of a kind, and the others inside the fifth: nobody can push one kind out of sight with another. */
function folded(lines: readonly Line[]): Line[] {
  const kinds = new Map<string, Line[]>();
  for (const line of lines) {
    const kind = `${line.tone} ${line.id}`;
    const before = kinds.get(kind);
    if (before === undefined) kinds.set(kind, [line]);
    else before.push(line);
  }
  return [...kinds.values()].flatMap((all) => {
    const [first] = all;
    if (first === undefined || all.length <= MOST) return all;
    const more = all.slice(MOST - 1).map(({ text }) => text);
    const { tone, id } = first;
    return [...all.slice(0, MOST - 1), { tone, id, text: `There are ${grouped(more.length)} more like these.`, more }];
  });
}

export function linesOf(parts: Parts, payment: Payment, now: bigint): Line[] {
  const all = [
    ...destroyed(parts),
    ...brokenLocks(parts),
    ...gainLines(parts),
    ...unreadable(parts),
    ...feeLines(parts),
    ...networkLines(parts),
    ...sizeLines(payment),
    ...signatureLines(payment),
    ...waitsOf(parts, now),
    ...payeeLines(parts),
    ...daoLines(parts),
    ...otherNotes(parts),
  ];
  // A payment that can never be sent has no earliest moment.
  const isDead = all.some(({ tone, text }) => tone === "stop" && text.startsWith(NEVER));
  const having = (tone: Line["tone"]) =>
    all.filter(({ tone: its, id }) => its === tone && !(isDead && id === "time-lock" && its !== "stop"));
  const pays = note("pays", `It ${paysOf(parts)}`);
  return folded([...having("stop"), ...having("careful"), pays, ...having("note")]);
}
