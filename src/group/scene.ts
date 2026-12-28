// Everything that the rules look at for one answer, made ready once, so that each request finds its part quickly.

import type { Hex, RawTransaction } from "../engine/sheet.ts";
import type { Known, Signed } from "./answer.ts";
import type { Item } from "./items.ts";
import { membersOf, type Membership } from "./members.ts";
import { chainOf, nameOf, type Chain, type Past } from "./path.ts";
import { requestsOf, type Requests, type Version } from "./requests.ts";
import { ENGINE, signaturesOf, type Engine, type Signatures } from "./signatures.ts";
import { signersOf, type Signers } from "./signers.ts";

export interface Scene {
  readonly group: Membership;
  readonly signers: Signers;
  readonly chain: Chain;
  readonly requests: Requests;
  /** Those that count, by their ids. */
  readonly versions: ReadonlyMap<string, Version>;
  readonly signatures: Signatures;
  /** The signature items by the request that they name, and by the payment. */
  readonly signaturesFor: ReadonlyMap<string, readonly Item<"signature">[]>;
  readonly signaturesOn: ReadonlyMap<Hex, readonly Item<"signature">[]>;
  readonly noesTo: ReadonlyMap<string, readonly Item<"refused">[]>;
  readonly seatOf: ReadonlyMap<Hex, number>;
  readonly byHand: ReadonlySet<Hex>;
  /** Since which block a cell has been missing, by its name. */
  readonly missing: ReadonlyMap<string, bigint>;
  readonly me: {
    readonly signer: Hex | null;
    readonly canSign: boolean;
    readonly isRemoved: boolean;
    /** The others take no more items from this program, so nobody would hear of what it signs. */
    readonly isFull: boolean;
  };
  readonly engine: Engine;
}

/** Null as long as nobody can say what the group is. */
export function sceneOf(known: Known): Scene | null {
  const group = membersOf(known.items, known.group);
  if (group === null) return null;
  const chain = chainOf(known.nodes);
  const signers = signersOf(group.group);
  const requests = requestsOf(group);
  const signatures = group.items.filter((item) => item.type === "signature");
  const noes = group.items.filter((item) => item.type === "refused");
  const { key, signer, byHand } = known.me;
  return {
    group,
    signers,
    chain,
    requests,
    versions: new Map(requests.families.flat().map((version) => [version.id, version])),
    signatures: signaturesOf(group, known, chain),
    signaturesFor: Map.groupBy(signatures, ({ content }) => content.request),
    signaturesOn: Map.groupBy(signatures, ({ content }) => content.payment),
    noesTo: Map.groupBy(noes, ({ content }) => content.request),
    seatOf: new Map(group.members.flatMap(({ seat, signer }) => (signer === null ? [] : [[signer, seat] as const]))),
    byHand: new Set(byHand),
    missing: new Map(known.missing.map(({ cell, since }) => [nameOf(cell), since])),
    me: {
      signer,
      canSign: signer !== null && signers.usable.includes(signer),
      isRemoved: group.removed.includes(key),
      isFull: group.full.includes(key),
    },
    engine: known.engine ?? ENGINE,
  };
}

/** The signatures of members on a payment that's on the chain, whatever request they name. */
export const genuineOn = ({ hash, transaction }: Past, { signaturesOn, signatures }: Scene): Item<"signature">[] =>
  (signaturesOn.get(hash) ?? []).filter((item) => spends(transaction, item) && signatures.isMembers(item));

/** Whether a signature names exactly the cells that a payment spends: it's worth nothing for that payment otherwise. */
export const spends = ({ inputs }: RawTransaction, { content: { cells } }: Item<"signature">): boolean =>
  cells.map(nameOf).join() === inputs.map(({ previous_output }) => nameOf(previous_output)).join();

/**
 * Who signed, each member once and with their first signature, in the order of the seats. Anybody can pass a signature on,
 * with any time. So what a member's own program says of it goes before what others do.
 */
export function signedBy(items: readonly Item<"signature">[], { seatOf, group: { seats } }: Scene): readonly Signed[] {
  const first = new Map<Hex, Signed & { readonly isOwn: boolean }>();
  for (const { key, time, content: { signer } } of items) {
    const seat = seatOf.get(signer);
    if (seat === undefined) continue;
    const [known, isOwn] = [first.get(signer), seats.get(key) === seat];
    if (known === undefined || (known.isOwn === isOwn ? time < known.time : isOwn)) first.set(signer, { seat, signer, time, isOwn });
  }
  return [...first.values()].map(({ isOwn: _, ...signed }) => signed).sort((a, b) => a.seat - b.seat);
}
