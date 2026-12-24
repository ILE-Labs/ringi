// The requests that count, and which of them are versions of one another. Whoever asked can correct a request: that's a
// new one, which names all the earlier ones, because one in between can get lost. One payment ends them all.

import { termsOf, type PaymentRequest } from "../engine/request.ts";
import type { OutPoint, Script } from "../engine/sheet.ts";
import type { Item } from "./items.ts";
import type { Membership } from "./members.ts";
import { because, whyOf, type Why } from "./reasons.ts";
import { remembered } from "./remember.ts";
import type { Contents } from "./types.ts";

/** One request that counts. Every correction is one of its own. */
export interface Version {
  readonly id: string;
  readonly item: Item<"request">;
  /** The seat that asked. */
  readonly seat: number;
  /** The lock that's to be paid. */
  readonly payee: Script;
  readonly amount: bigint;
  /** Whether a later version takes its place. */
  readonly isCorrected: boolean;
}

export interface Requests {
  /** All that count, each with its other versions, the lowest id first. */
  readonly families: readonly (readonly Version[])[];
  /** Why the others don't, by their ids. */
  readonly ignored: ReadonlyMap<string, Why>;
}

/** What the engine takes: the request, and the cell that its next payment has to spend. */
export const paymentRequestOf = (
  { content: { payee, amount } }: Item<"request">,
  { group: { lock, config } }: Pick<Membership, "group">,
  first: OutPoint,
): PaymentRequest => ({ group: { lock, config }, payee, amount, first });

/** The lock that a request wants paid, or why nobody could ever build a payment for it: a wrong address, too little. */
const payeeOf = remembered((item: Item<"request">) =>
  // What it says of this group never changes: an item names its group, and a group never changes its lock.
  remembered((group: Contents["group"]): { readonly payee: Script | null; readonly why: Why | null } => {
    try {
      return { payee: termsOf(paymentRequestOf(item, { group }, item.content.first)).payee, why: null };
    } catch (error) {
      return { payee: null, why: whyOf(error) };
    }
  }),
);

/** Which of them hang together through the ids that they name, held or not. Each has its own key's. */
function joined(items: readonly Item<"request">[]): Item<"request">[][] {
  const parents = new Map<string, string>();
  const rootOf = (id: string): string => {
    let root = id;
    for (let up = parents.get(root); up !== undefined; up = parents.get(root)) root = up;
    // The next look is short.
    for (let at = id; at !== root; ) {
      const up = parents.get(at) ?? root;
      parents.set(at, root);
      at = up;
    }
    return root;
  };
  for (const { id, key, content } of items) {
    for (const earlier of content.earlier) {
      const [a, b] = [rootOf(`${key} ${id}`), rootOf(`${key} ${earlier}`)];
      if (a !== b) parents.set(a, b);
    }
  }
  return [...Map.groupBy(items, ({ id, key }) => rootOf(`${key} ${id}`)).values()];
}

export function requestsOf(group: Membership): Requests {
  const ignored = new Map<string, Why>();
  const counted: Item<"request">[] = [];
  const payees = new Map<string, Script>();
  for (const item of group.items) {
    if (item.type !== "request") continue;
    // Only the same program's: with somebody else's request in it, this isn't a correction but an attack, or a mistake.
    const isOwn = item.content.earlier.every((id) => {
      const named = group.all.get(id);
      return named === undefined || (named.key === item.key && (named.type === "request" || named.type === "newer"));
    });
    if (!isOwn) {
      ignored.set(item.id, because("counts.not-own"));
      continue;
    }
    const { payee, why } = payeeOf(item)(group.group);
    if (why !== null) ignored.set(item.id, why);
    if (payee === null) continue;
    payees.set(item.id, payee);
    counted.push(item);
  }
  const families = joined(counted).map((items) => {
    const corrected = new Set(items.flatMap(({ content }) => content.earlier));
    return items.map((item): Version => ({
      id: item.id,
      item,
      seat: group.seats.get(item.key) as number,
      payee: payees.get(item.id) as Script,
      amount: item.content.amount,
      isCorrected: corrected.has(item.id),
    }));
  });
  return { families, ignored };
}
