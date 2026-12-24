// This computer's message key for the group: 32 random bytes from the system. It moves no money, but whoever has it can
// speak as this member. So it stays in its file and in this program's memory: nothing here ever puts it, or anything
// else of that file, into an error, a list or a log.
//
// The key also tells whether the folder is complete, because it's written last.

import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { join } from "node:path";

import { close, type Disk } from "./disk.ts";
import { flushFolder, sizeOf } from "./folder.ts";
import { CHANGE, MAKE, eachLine, writeAll } from "./lines.ts";
import { lineOf, readNote } from "./notes.ts";
import { Stop, about, codeOf, type FileName } from "./reasons.ts";

/** Its line has a note's form, and so a sum that gives away every change. */
const NAME = "message key";

function keyIn(line: string): Buffer | null {
  const note = readNote(line);
  if (note?.name !== NAME || typeof note.value !== "string" || !/^[0-9a-f]{64}$/.test(note.value)) return null;
  return Buffer.from(note.value, "hex");
}

/** The key, or null if its writing never finished. */
async function readKey(disk: Disk, path: string): Promise<Buffer | null> {
  const file = await disk.open(path, CHANGE);
  try {
    const keys: (Buffer | null)[] = [];
    const take = (line: Buffer | null) => {
      if (keys.length < 2) keys.push(line === null ? null : keyIn(line.toString()));
    };
    const { whole, rest } = await eachLine(file, take);
    if (rest === null || rest.length > 0) take(rest);
    const [key = null] = keys;
    if (keys.length === 1 && key !== null) {
      // A program that was killed may have written it, and it isn't on the disk yet.
      await file.sync();
      return key;
    }
    if (whole > 0) throw new Stop("key.damaged");
    return null;
  } finally {
    await close(file);
  }
}

export const newKey = (): Buffer => randomBytes(32);

/** Makes a new group's files. The key comes last, so where it's whole, the others have been there. */
async function makeFiles(disk: Disk, folder: string, key: Buffer): Promise<Buffer> {
  for (const name of ["items", "notes"] as const) {
    await about(name, async () => close(await disk.open(join(folder, name), MAKE)));
  }
  await flushFolder(disk, folder);
  return about("key", async () => {
    const file = await disk.open(join(folder, "key"), MAKE | constants.O_TRUNC);
    try {
      await writeAll(file, Buffer.from(`${lineOf({ name: NAME, value: key.toString("hex") })}\n`), 0);
      await file.sync();
      return key;
    } catch (error) {
      // The system doesn't try a failed flush again, but its memory still shows the file as whole. So the next start
      // would take a key that isn't on the disk.
      await file.truncate(0).catch(() => {});
      throw error;
    } finally {
      await close(file);
    }
  });
}

/** Looks at a group's files and gives its key. If there's nothing yet, it makes them with this new key, if there's one. */
export async function keyOf(disk: Disk, folder: string, fresh: Buffer | null): Promise<Buffer> {
  const sizes = new Map<FileName, number>();
  for (const name of ["items", "notes", "key"] as const) {
    await about(name, async () => {
      const size = await sizeOf(disk, join(folder, name)).catch((error: unknown) => {
        if (codeOf(error) === "ENOENT") return null;
        throw error;
      });
      if (size !== null) sizes.set(name, size);
    });
  }
  const key = sizes.has("key") ? await about("key", () => readKey(disk, join(folder, "key"))) : null;
  if (key !== null) {
    for (const name of ["items", "notes"] as const) if (!sizes.has(name)) throw new Stop("file.missing", name);
    return key;
  }
  // If anything was ever saved, there was a key. A new one would hide that it's lost.
  if (sizes.get("items") || sizes.get("notes")) throw new Stop(sizes.has("key") ? "key.damaged" : "file.missing", "key");
  if (fresh === null) throw new Stop("folder.missing");
  return makeFiles(disk, folder, fresh);
}
