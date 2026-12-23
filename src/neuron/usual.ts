// The folders in which Neuron's window is likely to open, besides "Sign here": the user's home, and those for the
// desktop, documents and downloads. On macOS and Windows these are called so in every language, and only shown under
// other names (Apple, "File System Programming Guide", display names; Microsoft, KNOWNFOLDERID, default paths).
// Whether a folder is there is found out when it's looked into.

import { readFile, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";

export interface System {
  readonly platform: NodeJS.Platform;
  readonly home: string;
  readonly env: Readonly<Record<string, string | undefined>>;
}

const thisSystem = (): System => ({ platform: process.platform, home: homedir(), env: process.env });

/** On Linux they're called differently in every language, and a file tells how: user-dirs.dirs(5). */
async function namedOnLinux({ home, env }: System): Promise<readonly string[]> {
  const { XDG_CONFIG_HOME: config } = env;
  const file = join(config !== undefined && isAbsolute(config) ? config : join(home, ".config"), "user-dirs.dirs");
  const text = await readFile(file, "utf8").catch(() => "");
  const lines = text.matchAll(/^\s*XDG_(?:DESKTOP|DOCUMENTS|DOWNLOAD)_DIR="(\$HOME)?(\/[^"\n]*)"/gm);
  return Array.from(lines, ([, isInHome, path = ""]) => (isInHome === undefined ? path : join(home, path)));
}

/**
 * On Windows, OneDrive can move the desktop and the documents into a folder of its own, which lies in the user's home
 * by default and may end in the organization's name. In there they're named in the user's language, of which only the
 * English names are known here (Microsoft, "Redirect and move Windows known folders to OneDrive", "Use OneDrive
 * policies").
 */
async function movedOnWindows({ home }: System): Promise<readonly string[]> {
  const names = await readdir(home).catch(() => []);
  const drives = names.filter((name) => /^OneDrive(?: - .+)?$/.test(name)).map((name) => join(home, name));
  return drives.flatMap((drive) => [join(drive, "Desktop"), join(drive, "Documents")]);
}

export async function usualFolders(system: System = thisSystem()): Promise<readonly string[]> {
  const { platform, home } = system;
  const folders = [home, ...["Desktop", "Documents", "Downloads"].map((name) => join(home, name))];
  if (platform === "linux") folders.push(...(await namedOnLinux(system)));
  if (platform === "win32") folders.push(...(await movedOnWindows(system)));
  return [...new Set(folders.map((folder) => resolve(folder)))];
}
