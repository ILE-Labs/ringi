// People with message keys, and the items that their Ringis write, for the tests of the group's rules.

import { strict as assert } from "node:assert";

import type { GroupSettings, OutPoint } from "../../src/engine/index.ts";
import { readItem, writeItem, type Draft, type Item, type Written } from "../../src/group/items.ts";
import type { Contents, ItemType, Seat } from "../../src/group/types.ts";
import { publicKeyOf } from "../../src/nostr/event.ts";
import { PAYEE, addressOf, groupOf } from "../chain.ts";
import { keyHash, repeat } from "../build.ts";

/** The message key that a number stands for in the tests, 1 to 254. */
export const secretOf = (person: number): Uint8Array => new Uint8Array(32).fill(person);
const publicKeys = new Map<number, string>();
export function messageKey(person: number): string {
  const known = publicKeys.get(person);
  if (known !== undefined) return known;
  const key = publicKeyOf(secretOf(person));
  publicKeys.set(person, key);
  return key;
}

/** Thursday morning, 24 December 2026. */
export const AT = Date.UTC(2026, 11, 24, 9);
export const MINUTE = 60_000;

/** An id that no item has. */
export const idOf = (number: number): string => number.toString(16).padStart(64, "0");

export const cellAt = (number: number): OutPoint => ({
  tx_hash: `0x${number.toString(16).padStart(64, "0")}`,
  index: "0x0",
});

/** Three people of whom two have to sign, unless it says otherwise. The keys are those of `groupOf`. */
export function groupContent(
  settings: GroupSettings = groupOf(),
  changes: Partial<Contents["group"]> = {},
): Contents["group"] {
  const seats = settings.config.public_key_hashes.map((signer, i): Seat => ({ name: `Member ${i + 1}`, signer }));
  return { version: 1, name: "Orchard", ...settings, seats, relays: ["wss://relay.example/"], ...changes };
}

export const requestContent = (changes: Partial<Contents["request"]> = {}): Contents["request"] => ({
  rules: 1,
  payee: addressOf(PAYEE),
  amount: 100_00000000n,
  purpose: "Hall for the meeting",
  first: cellAt(1),
  earlier: [],
  ...changes,
});

/** One draft of each type, with every field that there is. */
export const DRAFTS: { readonly [T in ItemType]: Extract<Draft, { type: T }> } = {
  group: {
    type: "group",
    group: null,
    content: groupContent(groupOf(), {
      seats: [
        { name: "Ada", signer: keyHash(11), chat: "ada.l_1815@example-chat" },
        { name: "Ben", signer: keyHash(12) },
        { name: "Zoë 🌍", signer: keyHash(13) },
        { name: "Treasurer’s helper" },
      ],
      chat: "https://chat.example/orchard",
    }),
  },
  joined: { type: "joined", group: idOf(7), content: { seat: 1, key: messageKey(2) } },
  removed: { type: "removed", group: idOf(7), content: { key: messageKey(2), items: [idOf(3), idOf(9)] } },
  request: {
    type: "request",
    group: idOf(7),
    content: requestContent({
      recipient: "Café Übersee",
      note: 'Second half. "Thanks"',
      link: "https://shop.example/bill?no=3",
      due: "2027-01-14",
      earlier: [idOf(4)],
    }),
  },
  signature: {
    type: "signature",
    group: idOf(7),
    content: {
      request: idOf(5),
      cells: [cellAt(1), { ...cellAt(2), index: "0x1f" }],
      payment: repeat("cd", 32),
      signer: keyHash(11),
      signature: repeat("5a", 65),
    },
  },
  refused: { type: "refused", group: idOf(7), content: { request: idOf(5), why: "We paid this in May." } },
  told: { type: "told", group: idOf(7), content: { request: idOf(5), state: repeat("7e", 8), reminder: 2 } },
};
export const ITEM_TYPES = Object.keys(DRAFTS) as ItemType[];

/** Writes an item that has nothing wrong with it. */
export function written(draft: Draft, by: number, time = AT): Written {
  const made = writeItem(draft, secretOf(by), time);
  assert(made.outcome === "written", made.outcome === "refused" ? `${made.field} ${made.reason}` : "");
  return made;
}

/** Reads one that has to be taken. */
export function itemIn(text: string): Item {
  const read = readItem(text);
  assert(read.outcome === "item", read.outcome === "refused" ? `${read.field} ${read.reason}` : read.outcome);
  return read.item;
}

/** The id of the group in the tests that make their items by hand. */
export const GROUP = idOf(0xa0);

/** An item as `readItem` gives it, without the work of signing one: the test says what its id is. */
export const itemAs = <T extends ItemType>(
  id: number | string,
  by: number,
  type: T,
  content: Contents[T],
  { group = GROUP, time = AT } = {},
): Item<T> =>
  ({ id: typeof id === "number" ? idOf(id) : id, key: messageKey(by), time, group, type, content }) as Item<T>;
