// How a group gets its folder on this computer: whoever sets one up makes its first item, and whoever pastes a line keeps
// that. What's done here is on the disk when it comes back, and nobody else uses the folder meanwhile.

import { readItem, writeItem, type Contents, type Draft } from "../group/index.ts";
import { publicKeyOf } from "../nostr/event.ts";
import { createStore, openStore, putAside, type Cannot, type Disk } from "../store/index.ts";
import type { Line } from "./line.ts";
import { pastedNote, placeNote } from "./notes.ts";

/** The folder with all groups, and the disk that it's on. */
export interface Place {
  readonly data: string;
  readonly disk?: Disk;
}

const idOf = (text: string): string | null => {
  const read = readItem(text);
  return read.outcome === "refused" ? null : read.item.id;
};

function itemOf(draft: Draft, key: Uint8Array, now: number): { readonly id: string; readonly text: string } {
  const written = writeItem(draft, key, now);
  // Every form was checked before. So this is a fault in Ringi, and says only which rule it is.
  if (written.outcome === "refused") throw new Error(`a group that can't be written: ${written.reason}`);
  return { id: written.item.id, text: written.text };
}

/** Makes a group, with whoever sets it up in their place. */
export async function makeGroup({ data, ...options }: Place, content: Contents["group"], seat: number, now: number): Promise<{ readonly outcome: "made"; readonly group: string } | Cannot> {
  const store = await createStore(data, idOf, (key) => itemOf({ type: "group", group: null, content }, key, now), options);
  if (store.outcome === "can't") return store;
  try {
    const [group = ""] = store.items.keys();
    const key = store.key();
    const joined = itemOf({ type: "joined", group, content: { seat, key: publicKeyOf(key) } }, key, now);
    const kept = await store.add([joined], [placeNote(seat)]);
    return kept.outcome === "can't" ? kept : { outcome: "made", group };
  } finally {
    await store.close();
  }
}

/**
 * Keeps a line that was pasted here, in place of any other one. The folder is made if there's none, with a new message key.
 * `isOut`: the one that's there was taken out, and its key can't come back. So its folder is put aside.
 */
export async function keepLine({ data, ...options }: Place, { group, creator, relays, from, seat, secret }: Line, isOut: boolean): Promise<Cannot | null> {
  const cannot = isOut ? await putAside(data, group, options) : null;
  if (cannot !== null) return cannot;
  const store = await openStore(data, group, idOf, { create: true, ...options });
  if (store.outcome === "can't") return store;
  const kept = await store.note([pastedNote({ creator, relays, from, ticket: { seat, secret }, turned: null })]);
  await store.close();
  return kept.outcome === "can't" ? kept : null;
}
