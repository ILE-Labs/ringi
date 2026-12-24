// A group's folder and the files in it, as the system describes them: whether they're there, whether they're what they
// should be and this user's alone, and whether their names are on the disk.

import { constants, type BigIntStats } from "node:fs";
import { dirname, join, resolve } from "node:path";

import type { Disk } from "./disk.ts";
import { Stop, codeOf } from "./reasons.ts";

/** A group is named by the id of its first item. */
const isGroup = (name: string): boolean => /^[0-9a-f]{64}$/.test(name);

/** A group's own folder. Its id may come from a stranger, so nothing that isn't one ever becomes part of a path. */
export function folderOf(data: string, group: string): string {
  if (!isGroup(group)) throw new Stop("group.unfit");
  return join(resolve(data), group);
}

/** The groups that have something here. It may be a folder, or whatever is in its place: `openStore` tells. */
export async function groupsAt(disk: Disk, data: string): Promise<string[]> {
  const names = await disk.readdir(resolve(data)).catch((error: unknown) => {
    // Before the first group there's no folder at all.
    if (codeOf(error) === "ENOENT") return [];
    throw error;
  });
  return names.filter(isGroup).sort();
}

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

/** Comes back when the names in this folder are on the disk itself: a new file can lose its name with the power. */
export async function flushFolder(disk: Disk, path: string): Promise<void> {
  const folder = await disk.open(path, constants.O_RDONLY);
  try {
    await folder.sync();
  } catch (error) {
    // Windows never lets a program do this: there the file system's own log brings the names back. Neither do some
    // network drives.
    const code = codeOf(error);
    if (code !== "EINVAL" && !(code === "EPERM" && process.platform === "win32")) throw error;
  } finally {
    await folder.close();
  }
}

/** The same for this folder's own name in the one above it, and so on: any of them may be new. */
export async function flushAllNames(disk: Disk, folder: string): Promise<void> {
  const above: string[] = [];
  for (let each = folder; dirname(each) !== each; each = dirname(each)) above.push(dirname(each));
  const flushAbove = (path: string) =>
    flushFolder(disk, path).catch((error: unknown) => {
      // One that this user may not even look into isn't one that Ringi has made.
      if (codeOf(error) !== "EACCES") throw error;
    });
  await Promise.all([flushFolder(disk, folder), ...above.map(flushAbove)]);
}
