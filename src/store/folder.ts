// A group's folder and the files in it, as the system describes them: whether they're there, whether they're what they
// should be and this user's alone, and whether their names are on the disk.

import { constants, type BigIntStats } from "node:fs";
import { dirname } from "node:path";

import type { Disk } from "./disk.ts";
import { Stop, codeOf } from "./reasons.ts";

/**
 * Whether it belongs to this user, and nobody else gets in. Windows has no such numbers: there the rights of the home
 * folder hold for all that's in it, and those let in the user, the system and the computer's administrators.
 */
const isPrivate = ({ uid, mode }: BigIntStats): boolean =>
  process.getuid === undefined || (uid === BigInt(process.getuid()) && (mode & 0o077n) === 0n);

export async function lookAtFolder(disk: Disk, path: string): Promise<BigIntStats> {
  const stats = await disk.lstat(path).catch((error: unknown) => {
    throw codeOf(error) === "ENOENT" ? new Stop("folder.missing") : error;
  });
  if (!stats.isDirectory()) throw new Stop("folder.foreign");
  if (!isPrivate(stats)) throw new Stop("folder.open");
  return stats;
}

/** Makes sure that a file can be used, and gives its size. */
export async function sizeOf(disk: Disk, path: string): Promise<number> {
  const stats = await disk.lstat(path);
  if (!stats.isFile()) throw new Stop("file.foreign");
  if (!isPrivate(stats)) throw new Stop("file.open");
  return Number(stats.size);
}

/**
 * What a folder's flush says where it can't be done: always on Windows, whose NTFS keeps a log that brings the names
 * back; on some network drives; for a folder further up that this user may not read.
 */
const CANNOT_FLUSH: ReadonlySet<string | null> = new Set(["EPERM", "EACCES", "EINVAL"]);

/** Comes back when the names in this folder are on the disk itself: a new file can lose its name with the power. */
export async function flushFolder(disk: Disk, path: string): Promise<void> {
  try {
    const folder = await disk.open(path, constants.O_RDONLY);
    await folder.sync().finally(() => folder.close());
  } catch (error) {
    if (!CANNOT_FLUSH.has(codeOf(error))) throw error;
  }
}

/** The same for this folder's own name in the one above it, and so on: any of them may be new. */
export async function flushAllNames(disk: Disk, folder: string): Promise<void> {
  const folders = [folder];
  for (let each = folder; dirname(each) !== each; each = dirname(each)) folders.push(dirname(each));
  await Promise.all(folders.map((each) => flushFolder(disk, each)));
}
