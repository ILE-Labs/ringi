// What a running Ringi leaves in the folder with all groups for whoever starts it a second time: the port where it
// answers, and a secret. Both are new at each start (`../program/alone.ts`). The file counts only while its Ringi runs.
// Whatever lies there from before is taken away by the next one, and is never a reason not to start.

import { constants } from "node:fs";
import { join } from "node:path";

import { close, type Disk } from "./disk.ts";
import { sizeOf } from "./folder.ts";
import { MAKE, writeAll } from "./lines.ts";
import { lineOf, readNote } from "./notes.ts";

export interface Run {
  readonly port: number;
  /** 32 bytes in hex. */
  readonly secret: string;
}

/** Its line has a note's form, and so a sum that gives away every change. */
const NAME = "running";
/** No such line is longer. */
const MOST_BYTES = 1000;

/**
 * Puts the file in its place, whole or not at all, and for this user alone. It isn't flushed: after a power cut this run
 * is over as well.
 */
export async function writeRun(disk: Disk, data: string, { port, secret }: Run): Promise<void> {
  const [path, fresh] = [join(data, NAME), join(data, `${NAME}.new`)];
  // One that's there already can be anything, also a link to somewhere else. This one is new.
  await disk.unlink(fresh).catch(() => {});
  const file = await disk.open(fresh, MAKE | constants.O_EXCL);
  try {
    await writeAll(file, Buffer.from(lineOf({ name: NAME, value: { port, secret } })), 0);
  } finally {
    await close(file);
  }
  await disk.rename(fresh, path);
}

/** What the file says. Null if it isn't there, or isn't one that a Ringi of this user has written. */
export async function readRun(disk: Disk, data: string): Promise<Run | null> {
  const path = join(data, NAME);
  try {
    const size = await sizeOf(disk, path);
    if (size > MOST_BYTES) return null;
    const file = await disk.open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    const room = Buffer.alloc(size);
    const { bytesRead } = await file.read(room, 0, size, 0).finally(() => close(file));
    const note = readNote(room.toString("utf8", 0, bytesRead));
    const { port, secret } = (note?.value ?? {}) as Partial<Run>;
    const isRun = note?.name === NAME && Number.isInteger(port) && Number(port) > 0 && Number(port) < 65_536 && /^[0-9a-f]{64}$/.test(String(secret));
    return isRun ? { port: Number(port), secret: String(secret) } : null;
  } catch {
    return null;
  }
}

/** When Ringi ends. */
export const forgetRun = (disk: Disk, data: string): Promise<void> => disk.unlink(join(data, NAME)).catch(() => {});
