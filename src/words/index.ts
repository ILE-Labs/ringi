// Everything that Ringi says about a payment, in words and as plain data: the page only puts it on the screen. All of
// it is worked out from what the engine shows of a file that passed every check, and nothing else.

import {
  read,
  show,
  type CheckId,
  type Hex,
  type KnownGroup,
  type Payment,
  type Refusal,
  type Script,
  type Shown,
  type ShownCell,
  type ShownGroup,
} from "../engine/index.ts";
import type { Line } from "./line.ts";
import { linesOf, paysOf } from "./lines.ts";
import { ckb, count, grouped, listed } from "./numbers.ts";
import {
  addressesOf,
  amountOf,
  ckbOf,
  holding,
  memberAddresses,
  nameOf,
  partsOf,
  tokenName,
  tokenSums,
  tokensOf,
  units,
  type Address,
  type Parts,
  type Source,
} from "./parts.ts";
import { beforeWhat } from "./waits.ts";

export type { Address, Line };

export type Row = readonly [label: string, value: string];

export interface Table {
  readonly title: string;
  readonly rows: readonly Row[];
  readonly remark?: string;
}

export interface PayeeWords {
  /** "The payee" or "Payee 2", for what's said about an address that was compared. */
  readonly name: string;
  readonly title: string;
  readonly addresses: readonly Address[];
  readonly hint: string;
}

export interface MemberWords {
  readonly name: string;
  readonly signed: boolean;
  readonly state: string;
  readonly addresses: readonly Address[];
}

export interface SignersWords {
  readonly title: string;
  readonly state: string;
  readonly members: readonly MemberWords[];
}

export interface PaymentWords {
  readonly outcome: "shown";
  readonly title: string;
  /** Empty when the title is the whole truth. */
  readonly lines: readonly Line[];
  readonly network: string;
  readonly payees: readonly PayeeWords[];
  /** The addresses that the money comes from: a signer who pastes one of these hasn't compared the payee's. */
  readonly own: readonly { readonly name: string; readonly addresses: readonly Address[] }[];
  readonly money: Table;
  readonly signers: readonly SignersWords[];
  readonly details: readonly Table[];
}

export interface RefusalWords {
  readonly outcome: "refused";
  readonly title: string;
  readonly text: string;
  readonly advice: string;
  /** The check that the file failed, for whoever reports a problem. */
  readonly id: string;
}

function titleOf(lines: readonly Line[], parts: Parts): string {
  if (lines.length === 1) return `This ${paysOf(parts)}`;
  if (lines.some(({ tone }) => tone === "stop")) return "Don't sign this payment.";
  if (lines.some(({ tone }) => tone === "careful")) return "Read this before you sign.";
  return "What this payment does";
}

const NETWORK: Record<Shown["network"], string> = {
  testnet: "This payment is on testnet, where CKB is only for trying things out.",
  mainnet: "This payment is on mainnet.",
  unknown: "Ringi can't tell which network this payment is on, so it shows each address in both forms.",
};

const payeesOf = (parts: Parts): PayeeWords[] =>
  parts.payees.map((payee) => {
    const { Name } = payee;
    const amount = amountOf(payee, parts);
    const addresses = addressesOf(payee.lock, parts.shown.network);
    const whose = payee.source !== null && payee.source === parts.theGroup ? "the group's own address" : "this address";
    const isOrdinary = addresses.some(({ common }) => common > 0);
    return {
      name: Name,
      title: parts.payees.length === 1 ? `${amount} to ${whose}` : `${Name}: ${amount} to ${whose}`,
      addresses,
      hint: isOrdinary
        ? "Only the bold part differs between two addresses of this kind."
        : "Ringi doesn't know this kind of address, so every character of it counts.",
    };
  });

/** What went in and where it goes. The rows add up: what the sources had is what the last rows hold together. */
function moneyOf(parts: Parts): Table {
  const { shown, sources, payees } = parts;
  const rows: Row[] = sources.map((source) => {
    const tokens = new Map(tokensOf(source).map((row) => [row.type_hash, BigInt(row.in)]));
    return [`${source.Name} had`, holding(ckbOf(source, "in"), tokens, parts)];
  });
  const [first] = payees;
  if (first !== undefined) {
    const outputs = payees.flatMap((payee) => payee.outputs);
    const paid = payees.reduce((all, { shannons }) => all + shannons, 0n);
    const one = first.source !== null && first.source === parts.theGroup ? "The group's own address gets" : "The payee gets";
    rows.push([payees.length === 1 ? one : `The ${grouped(payees.length)} payees get`, holding(paid, tokenSums(outputs), parts)]);
  }
  const { kind, shannons } = shown.fee;
  rows.push([
    "The fee, for a miner",
    shannons === null
      ? "Ringi can't tell"
      : BigInt(shannons) < 0n
        ? "none: more goes out than comes in"
        : `${kind === "exact" ? "" : "at most "}${ckb(shannons)}`,
  ]);
  for (const source of sources) {
    // What it gets as a payee is in a row above.
    const payee = parts.payeeOf.get(nameOf(source.lock));
    const paid = tokenSums(payee?.outputs ?? []);
    const left = ckbOf(source, "out") - (payee?.shannons ?? 0n);
    const tokens = new Map(
      tokensOf(source).map(({ type_hash, out }) => [type_hash, BigInt(out) - (paid.get(type_hash) ?? 0n)]),
    );
    if (payee !== undefined && left === 0n) continue;
    rows.push([`${source.Name} has left`, holding(left, tokens, parts)]);
  }
  const whose = sources.length === 1 && sources[0]?.isGroup === true ? "The group" : "Each address";
  return {
    title: "The money in the cells that this payment spends",
    rows,
    remark: `${whose} may have more money in other cells: this payment doesn't touch it.`,
  };
}

/** "1 more signature is needed: member 1's." The first members of a group can be ones who always have to sign. */
function missingWords({ required, threshold, signed, rejected }: KnownGroup): string {
  const usable = signed.filter((position) => !rejected.includes(position));
  const first = Array.from({ length: required }, (_, position) => position).filter((position) => !usable.includes(position));
  const others = Math.min(usable.length - (required - first.length), threshold - required);
  const all = first.length + threshold - required - others;
  const more = signed.length === 0 ? "" : "more ";
  const needed = `${grouped(all)} ${more}${all === 1 ? "signature is" : "signatures are"} needed`;
  if (first.length === 0) return `${needed}.`;
  const whose = first.length > 3 ? `those of ${first.length} members who always have to sign` : listed(first.map((position) => `member ${position + 1}'s`));
  return `${needed}${all === first.length ? ":" : ", among them"} ${whose}.`;
}

/** "member 1", "members 1 and 2", "members 1 to 5". */
const firstMembers = (number: number): string =>
  number === 1 ? "member 1" : `members 1 ${number === 2 ? "and" : "to"} ${number}`;

/** "The group: 2 of 3 members have to sign". */
function rulesOf({ Name }: Source, { kind, members, required, threshold }: KnownGroup): string {
  if (kind === "single-key") return `${Name} has to sign`;
  const all = grouped(members.length);
  if (threshold === members.length) return `${Name}: ${threshold === 1 ? "its only member has" : `all ${all} members have`} to sign`;
  if (required === threshold) return `${Name}: ${firstMembers(required)} ${required === 1 ? "has" : "have"} to sign`;
  const some = `${grouped(threshold)} of ${all} members ${threshold === 1 ? "has" : "have"} to sign`;
  return `${Name}: ${some}${required === 0 ? "" : `, among them ${firstMembers(required)}`}`;
}

function stateOf(group: KnownGroup): string {
  const { kind, signed, ready } = group;
  if (kind === "single-key") return ready ? "They have signed. That's enough." : "They haven't signed yet.";
  const signatures = signed.length === 0 ? "Nobody has signed yet." : `${grouped(signed.length)} ${signed.length === 1 ? "has" : "have"} signed.`;
  return `${signatures} ${ready ? "That's enough." : missingWords(group)}`;
}

function signersOf(source: Source, group: KnownGroup, payment: Payment, network: Shown["network"]): SignersWords {
  const wrong = new Set(
    payment.dropped.flatMap((drop) => (drop.reason === "drop.mismatch" && drop.group === group.lockHash ? drop.signer : [])),
  );
  return {
    title: rulesOf(source, group),
    state: stateOf(group),
    members: group.members.map((member, position) => {
      const isSigned = group.signed.includes(position);
      const state = !isSigned
        ? wrong.has(member)
          ? "Not signed: the signature here isn't for this payment"
          : "Not signed yet"
        : group.rejected.includes(position)
          ? "Signed, but the group's old kind of address doesn't take this member's signature here"
          : "Signed";
      return {
        name: group.kind === "single-key" ? "The signer" : `Member ${position + 1}`,
        signed: isSigned,
        state,
        addresses: memberAddresses(member, network),
      };
    }),
  };
}

const scriptOf = ({ code_hash, hash_type, args }: Script): string =>
  `code hash ${code_hash}, hash type ${hash_type}, args ${args}`;

function cellRows(cell: ShownCell, { network }: Shown): Row[] {
  const { capacity, lock, type, data_bytes, data_hash, token } = cell;
  return [
    ["Holds", ckb(capacity)],
    ...addressesOf(lock.script, network).map(({ label, text }): Row => [label === "" ? "Address" : `Address ${label.toLowerCase()}`, text]),
    ["Lock", scriptOf(lock.script)],
    ...(type === null ? [] : [["Type", scriptOf(type)] as const]),
    ...(token === null
      ? []
      : [["Token", `${token.kind}, ${token.amount === null ? "an amount that can't be read" : units(token.amount)}, id ${token.type_hash}`] as const]),
    ...(data_bytes === 0 ? [] : [["Data", `${count(data_bytes, "byte", "bytes")}, hash ${data_hash}`] as const]),
  ];
}

const KINDS: Record<ShownGroup["kind"], string> = {
  "single-key": "one key",
  "multisig-genesis": "the first multisig of CKB",
  "multisig-2024": "the multisig of 2024",
  "multisig-v2": "the multisig of 2025",
  carried: "unknown to Ringi",
};

function detailsOf(payment: Payment, parts: Parts): Table[] {
  const { shown, sources } = parts;
  const inputs = shown.inputs.map((input): Table => {
    const before = input.since === null ? null : beforeWhat(input.since);
    const since = input.since === null ? [] : [["Waits", before === null ? "in a form that no node accepts" : `can't be spent ${before} (${input.since.value ?? ""})`] as const];
    return { title: `Input ${input.index + 1}`, rows: [...cellRows(input, shown), ...since] };
  });
  const outputs = shown.outputs.map((output): Table => {
    const { label, capacity_gain: gain } = output;
    const back = /\d+$/.exec(label);
    const goes = label === "payment" || back === null ? "a payment" : `back to the lock of input ${Number(back[0]) + 1}`;
    return {
      title: `Output ${output.index + 1}`,
      rows: [
        ["This is", goes],
        ...cellRows(output, shown),
        ...(gain === null ? [] : [["Its lock gets", `${ckb(gain)} more than it puts in`] as const]),
      ],
    };
  });
  const groups = sources.map(({ Name, group }): Table => ({
    title: Name,
    rows: [
      ["Kind", KINDS[group.kind]],
      ["Lock hash", group.lock_hash],
      ["Inputs", group.inputs.map((input) => input + 1).join(", ")],
      ...group.balance.map(({ asset, type_hash, in: put, out, difference }): Row => {
        const value = asset === "CKB" ? ckb : units;
        const what = asset === "CKB" ? (type_hash === null ? "CKB" : "CKB held with a type") : tokenName(parts, type_hash);
        return [`Balance: ${what}`, `${value(put)} in, ${value(out)} out, difference ${value(difference)}${type_hash === null ? "" : `, id ${type_hash}`}`];
      }),
    ],
  }));
  return [
    {
      title: "The payment",
      rows: [
        ["Transaction hash", payment.transactionHash],
        ["Payment id", payment.unsignedId],
        ["Network", shown.network],
        ...shown.tokens.map(({ kind, type_hash, in: put, out }): Row => [
          `All of ${tokenName(parts, type_hash)}`,
          `${kind}, ${units(put)} in, ${units(out)} out, id ${type_hash}`,
        ]),
      ],
    },
    ...groups,
    ...inputs,
    ...outputs,
  ];
}

function wordsOf(payment: Payment, shown: Shown, now: bigint): PaymentWords {
  const parts = partsOf(shown);
  const lines = linesOf(parts, payment, now);
  const known = new Map<Hex, KnownGroup>();
  for (const group of payment.groups) if (group.kind !== null) known.set(group.lockHash, group);
  return {
    outcome: "shown",
    title: titleOf(lines, parts),
    lines: lines.length === 1 ? [] : lines,
    network: NETWORK[shown.network],
    payees: payeesOf(parts),
    own: parts.sources.map(({ Name, lock }) => ({ name: Name, addresses: addressesOf(lock, shown.network) })),
    money: moneyOf(parts),
    signers: parts.sources.map((source) => {
      const group = known.get(source.group.lock_hash);
      return group === undefined
        ? { title: source.Name, state: "Ringi doesn't know this lock, so it can't tell who has to sign, or who has.", members: [] }
        : signersOf(source, group, payment, shown.network);
    }),
    details: detailsOf(payment, parts),
  };
}

/** Files that may well be right, and that this version can't read. */
const UNREAD: ReadonlySet<CheckId> = new Set([
  "schema.version",
  "schema.multisig-configs",
  "schema.signatures",
  "multisig-configs.missing",
  "signatures.carried-limit",
  "limit.file-size",
  "limit.messages",
  "limit.signatures",
  "reader.failed",
]);

export function refusalWords({ check, sentence }: Refusal): RefusalWords {
  const isUnread = UNREAD.has(check);
  return {
    outcome: "refused",
    title: isUnread ? "Ringi can't check this file." : "Ringi refuses this file.",
    text: sentence,
    advice: isUnread
      ? "So it shows nothing of it. Don't sign a payment that you can't check: ask whoever sent it for another file."
      : "So it shows nothing of it. Don't sign this file in another program either: ask whoever sent it for a new one.",
    id: check,
  };
}

/** Not a setting: this version has no way to show a mainnet payment, or anything of it. */
const MAINNET: RefusalWords = Object.freeze({
  outcome: "refused",
  title: "Ringi refuses this file.",
  text: "This payment is for mainnet. This version of Ringi works on testnet only.",
  advice: "",
  id: "network.mainnet",
});

/** All that Ringi says about a file. `now` is in seconds since 1970. */
export function wordsFor(file: Uint8Array, now: number): PaymentWords | RefusalWords {
  const result = read(file);
  if (result.outcome === "refused") return refusalWords(result);
  const shown = show(result.payment);
  if (shown.network === "mainnet") return MAINNET;
  return wordsOf(result.payment, shown, BigInt(Math.floor(now)));
}
