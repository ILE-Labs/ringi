// Only one program at a time uses a group's folder. The system itself holds the lock for the program, and lets it go
// when the program has ended, however it ended: killed, crashed, or with the power. Nothing is left that somebody would
// have to delete, and nobody has to guess whether an old mark still counts.
//
// Linux and Windows have names that only one program can listen on, and that are gone with it (Node's documentation of
// `net`, "Identifying paths for IPC connections"). The name is made of the folder's own number on its disk, so it's the
// same whichever way leads to the folder. macOS has no such names, but opens a file for one program alone, for as long
// as it's open (its manual, open(2), O_EXLOCK).
//
// What this can't see: a program on another computer, when the folder lies on a network drive; a copy of the folder
// that some service keeps alike on several computers; on Linux, a program in a container with a network of its own; on
// macOS, that somebody has deleted the file `lock` while Ringi runs. That's why `lines.ts` also looks, before it
// writes, whether a file is as it left it.
//
// On Linux and Windows somebody else on the same computer could take the name first. Then Ringi says that the folder
// is in use, and nothing worse comes of it. The same when a folder is deleted while its Ringi still runs: on Linux the
// next new folder can get the number of the one that's gone.
//
// The names never change from one version to the next, or an old Ringi and a new one wouldn't see each other.

import { closeSync, constants, openSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";

import { Stop, codeOf } from "./reasons.ts";

/** Lets the next program in. A second time it does nothing. */
export type Unlock = () => Promise<void>;

/** Listens on a name, or gives null if another program does. */
function listen(name: string): Promise<Unlock | null> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    // There's nothing to ask here: whoever connects is let go at once.
    server.maxConnections = 0;
    // This stays, so that no trouble with a stranger's connection later on can stop the program.
    server.on("error", (error) => (codeOf(error) === "EADDRINUSE" ? resolve(null) : reject(error)));
    server.listen(name, () => {
      // The program may end whenever it likes.
      server.unref();
      resolve(() => new Promise((done) => server.close(() => done())));
    });
  });
}

/** From macOS's `sys/fcntl.h`. Node has no name for it, but hands on every number that open(2) knows. */
const O_EXLOCK = 0x20;

/** Opens a file for this program alone, or gives null if another one has it. */
function openAlone(path: string): Unlock | null {
  const { O_CREAT, O_NOFOLLOW, O_NONBLOCK, O_RDONLY } = constants;
  try {
    // A number and not one of Node's own file objects: those are closed when nobody holds them any more.
    const file = openSync(path, O_RDONLY | O_CREAT | O_NOFOLLOW | O_NONBLOCK | O_EXLOCK, 0o600);
    let isOpen = true;
    return async () => {
      // Once it's closed, the next thing that's opened gets its number. So it's never closed twice.
      if (!isOpen) return;
      isOpen = false;
      closeSync(file);
    };
  } catch (error) {
    if (codeOf(error) === "EAGAIN") return null;
    throw error;
  }
}

/** Takes a folder for this program, or gives null if another one has it. */
export async function lock(
  folder: string,
  { dev, ino }: { readonly dev: bigint; readonly ino: bigint },
): Promise<Unlock | null> {
  switch (process.platform) {
    case "linux":
      return listen(`\0ringi-${dev}-${ino}`);
    case "win32":
      return listen(`\\\\?\\pipe\\ringi-${dev}-${ino}`);
    case "darwin":
      return openAlone(join(folder, "lock"));
    default:
      throw new Stop("folder.unsure");
  }
}
