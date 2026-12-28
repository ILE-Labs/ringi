// Takes a message key out of the group. What it has written until now still counts, and nothing that it writes later.

import { writeItem, type Written } from "../group/index.ts";
import type { Cannot, Kept } from "../program/group.ts";
import type { Running } from "../program/run.ts";
import type { Note } from "../store/index.ts";
import { outNote } from "./notes.ts";

/** So many ids fit into one item. Whoever has written more is taken out by several items: together they name them all. */
const IDS = 500;

/**
 * Comes back once it's on the disk, with a note for whoever keeps the door: should the disk ever lose one of these items,
 * the key doesn't come back in.
 */
export async function takeOut({ addAll, items, store }: Pick<Running, "addAll" | "items" | "store">, group: string, key: string, now: number, notes: readonly Note[] = []): Promise<Kept | Cannot> {
  const ids = [...items.values()].filter((item) => item.key === key).map(({ id }) => id).sort();
  const all = Array.from({ length: Math.max(1, Math.ceil(ids.length / IDS)) }, (_, i): Written => {
    const written = writeItem({ type: "removed", group, content: { key, items: ids.slice(i * IDS, (i + 1) * IDS) } }, store.key(), now);
    if (written.outcome === "refused") throw new Error(`nobody can be taken out: ${written.reason}`);
    return written;
  });
  return addAll(all, [outNote(key, false), ...notes]);
}
