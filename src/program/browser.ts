// Opens Ringi's page in this computer's own browser. The link that lets a browser in isn't given to it on its command
// line: in the list of programs, everybody who uses this computer could read it there for a moment. The browser gets a
// small file instead, which only this user can read, and which leads on to the link.
//
// Not every browser sees the file: Windows' own, started from Linux inside of Windows, doesn't, and one from a snap, as
// on Ubuntu, sees neither /tmp nor what's hidden in the home folder. So the file lies in a plain folder there, and the
// link is always in the terminal as well.

import { spawn } from "node:child_process";
import { mkdir, rm, rmdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

export interface Launcher {
  /** Has the browser open the link. False when there's no file for it: then only the terminal shows the link. */
  readonly open: (link: string) => Promise<boolean>;
  /** Removes the file: a browser has come in, or the link is too old. */
  readonly done: () => Promise<void>;
}

export interface LauncherOptions {
  /** Ringi's own folder. */
  readonly folder?: string;
  readonly start?: (file: string) => void;
}

/** The browser goes on by itself. The link is for one that doesn't. */
const leadsTo = (link: string): string => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="referrer" content="no-referrer" />
    <meta http-equiv="refresh" content="0; url=${link}" />
    <title>Ringi</title>
  </head>
  <body>
    <p><a href="${link}">Open Ringi</a></p>
  </body>
</html>
`;

export function createLauncher({ folder = join(homedir(), "Ringi"), start = startBrowser }: LauncherOptions = {}): Launcher {
  const file = join(folder, "open-ringi.html");
  let isFolderNew = false;
  const done = async () => {
    await rm(file, { force: true }).catch(() => {});
    // Only an empty folder goes this way.
    if (isFolderNew) await rmdir(folder).catch(() => {});
  };
  return {
    async open(link) {
      try {
        isFolderNew = (await mkdir(folder, { recursive: true, mode: 0o700 })) !== undefined || isFolderNew;
        // One that's still there from before may belong to somebody else, or be open to all. This one is new.
        await rm(file, { force: true });
        await writeFile(file, leadsTo(link), { flag: "wx", mode: 0o600 });
      } catch {
        return false;
      }
      start(file);
      return true;
    },
    done,
  };
}

/** The file goes to the program as it is, never through a shell. */
function startBrowser(file: string): void {
  const { SystemRoot = "C:\\Windows" } = process.env;
  const commands: Partial<Record<NodeJS.Platform, string>> = { darwin: "/usr/bin/open", win32: join(SystemRoot, "explorer.exe") };
  const child = spawn(commands[process.platform] ?? "xdg-open", [file], { detached: true, stdio: "ignore" });
  // Without a browser the link in the terminal is still there.
  child.on("error", () => {});
  child.unref();
}
