// A group's folder and the files in it, as the system describes them: whether they're there, whether they're what they
// should be and this user's alone, and whether their names are on the disk.

import { constants, type BigIntStats } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { close, type Disk } from "./disk.ts";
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
 * Makes sure that something belongs to this user, and that nobody else gets in. Otherwise it says how to put that right
 * for the whole folder: a copy that comes from a stick is often open to all. Windows has no such numbers: there the
 * rights of the home folder hold for all that's in it, and those let in the user, the system and the administrators.
 */
function checkPrivate({ uid, mode }: BigIntStats, reason: "folder.open" | "file.open", folder: string): void {
  if (process.getuid === undefined) return;
  const isOurs = uid === BigInt(process.getuid());
  if (isOurs && (mode & 0o077n) === 0n) return;
  const path = `'${folder.replaceAll("'", `'\\''`)}'`;
  const own = isOurs ? "" : `sudo chown -R "$(id -u)" ${path} && `;
  throw new Stop(reason, { repair: `${own}chmod -R u+rwX,go-rwx ${path}` });
}

export async function lookAtFolder(disk: Disk, path: string): Promise<BigIntStats> {
  const stats = await disk.lstat(path).catch((error: unknown) => {
    throw codeOf(error) === "ENOENT" ? new Stop("folder.missing") : error;
  });
  if (!stats.isDirectory()) throw new Stop("folder.foreign");
  checkPrivate(stats, "folder.open", path);
  return stats;
}

/** Makes sure that a file can be used, and gives its size. */
export async function sizeOf(disk: Disk, path: string): Promise<number> {
  const stats = await disk.lstat(path);
  if (!stats.isFile()) throw new Stop("file.foreign");
  checkPrivate(stats, "file.open", dirname(path));
  return Number(stats.size);
}

/**
 * Gives a group's folder another name: `<id>.old-1`, then `-2`, and so on. That's no group's name, so nobody opens it, and
 * a new folder can take its place. Nothing in it is changed or deleted.
 */
export async function putAside(disk: Disk, data: string, group: string): Promise<void> {
  const folder = folderOf(data, group);
  const unlock = await disk.lock(folder, await lookAtFolder(disk, folder));
  if (unlock === null) throw new Stop("folder.in-use");
  await unlock();
  const names = new Set(await disk.readdir(resolve(data)));
  let count = 1;
  while (names.has(`${group}.old-${count}`)) count += 1;
  await disk.rename(folder, `${folder}.old-${count}`);
  await flushFolder(disk, resolve(data));
}

/** Some drives can't flush a folder at all, above all those on a network. */
const CANT_FLUSH: ReadonlySet<string | null> = new Set(["EINVAL", "ENOTSUP"]);
/** This user may not look into a folder, or nobody can write there. So it isn't one in which Ringi has made something. */
const NOT_OURS: ReadonlySet<string | null> = new Set(["EACCES", "EPERM", "EROFS"]);

/** Comes back when the names in this folder are on the disk itself: a new file can lose its name with the power. */
export async function flushFolder(disk: Disk, path: string): Promise<void> {
  // Windows lets no program do this. There the file system's own log brings the names back.
  if (process.platform === "win32") return;
  const folder = await disk.open(path, constants.O_RDONLY);
  try {
    await folder.sync();
  } catch (error) {
    if (!CANT_FLUSH.has(codeOf(error))) throw error;
  } finally {
    await close(folder);
  }
}

/** The same for this folder's own name in the one above it, and so on: any of them may be new. */
export async function flushAllNames(disk: Disk, folder: string): Promise<void> {
  const above: string[] = [];
  for (let each = folder; dirname(each) !== each; each = dirname(each)) above.push(dirname(each));
  const flushAbove = (path: string) =>
    flushFolder(disk, path).catch((error: unknown) => {
      if (!NOT_OURS.has(codeOf(error))) throw error;
    });
  await Promise.all([flushFolder(disk, folder), ...above.map(flushAbove)]);
}
