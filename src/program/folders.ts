// Where Ringi keeps things on this computer. What it knows of the groups lies where each system keeps the data of its
// programs. What a person needs, the folder "Sign here", lies in their home, where they find it.

import { homedir } from "node:os";
import { posix, win32 } from "node:path";

export interface System {
  readonly platform: NodeJS.Platform;
  readonly home: string;
  readonly env: Readonly<Record<string, string | undefined>>;
}

const thisSystem = (): System => ({ platform: process.platform, home: homedir(), env: process.env });

/**
 * The folder with all groups. Windows: the folder for data that stays on this computer, unlike %APPDATA%, which can
 * follow a user to another one (Microsoft, KNOWNFOLDERID, FOLDERID_LocalAppData). macOS: Apple, "File System Programming
 * Guide", the Library directory. Linux: XDG Base Directory Specification, which counts no path that isn't absolute.
 */
export function dataFolder({ platform, home, env }: System = thisSystem()): string {
  if (platform === "win32") {
    const { LOCALAPPDATA: local = "" } = env;
    return win32.join(win32.isAbsolute(local) ? local : win32.join(home, "AppData", "Local"), "Ringi");
  }
  if (platform === "darwin") return posix.join(home, "Library", "Application Support", "Ringi");
  const { XDG_DATA_HOME: data = "" } = env;
  return posix.join(posix.isAbsolute(data) ? data : posix.join(home, ".local", "share"), "ringi");
}

/** Beside the small file that leads the browser to Ringi (`browser.ts`). */
export const signHereFolder = ({ platform, home }: Pick<System, "platform" | "home"> = thisSystem()): string =>
  (platform === "win32" ? win32 : posix).join(home, "Ringi", "Sign here");
