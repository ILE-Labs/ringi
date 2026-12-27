// A store for tests, in one file that's there already: a line for each item and each note. It says "saved" once the disk
// has it. A line that a kill has cut off is taken away at the next start. An item is written once.

import assert from "node:assert/strict";
import { open, readFile, truncate } from "node:fs/promises";

import type { Json, Outcome, Store } from "../../src/post/outside.ts";

type Line = { readonly item: string; readonly text: string } | { readonly note: string; readonly value: Json };

export interface FileStore extends Store {
  readonly items: ReadonlyMap<string, string>;
  readonly notes: ReadonlyMap<string, Json>;
  readonly close: () => Promise<void>;
}

export async function openFile(path: string): Promise<FileStore> {
  const text = await readFile(path, "utf8");
  const whole = text.slice(0, text.lastIndexOf("\n") + 1);
  if (whole.length < text.length) await truncate(path, Buffer.byteLength(whole));
  const file = await open(path, "a");
  const items = new Map<string, string>();
  const notes = new Map<string, Json>();
  const keep = (line: Line): void => {
    if ("item" in line) items.set(line.item, line.text);
    else if (line.value === null) notes.delete(line.note);
    else notes.set(line.note, line.value);
  };
  for (const line of whole.split("\n")) if (line !== "") keep(JSON.parse(line) as Line);

  const begun = new Set(items.keys());
  let waiting: { readonly lines: readonly Line[]; readonly saved: (outcome: Outcome) => void }[] = [];
  let writing: Promise<void> | undefined;
  // What comes while it's writing goes to the disk together.
  const work = async (): Promise<void> => {
    while (waiting.length > 0) {
      const now = waiting;
      waiting = [];
      await file.appendFile(now.flatMap(({ lines }) => lines.map((line) => `${JSON.stringify(line)}\n`)).join(""));
      await file.datasync();
      for (const { lines, saved } of now) {
        lines.forEach(keep);
        saved({ outcome: "saved" });
      }
    }
    writing = undefined;
  };
  const write = (lines: readonly Line[]): Promise<Outcome> =>
    new Promise((saved) => {
      waiting.push({ lines, saved });
      writing ??= work();
    });
  return {
    items,
    notes,
    add: (all) => {
      for (const { id } of all) assert.ok(!begun.has(id) && begun.add(id), "an item was written once more");
      return write(all.map(({ id, text }) => ({ item: id, text })));
    },
    note: (all) => write(all.map(({ name, value }) => ({ note: name, value }))),
    close: async () => {
      await writing;
      await file.close();
    },
  };
}
