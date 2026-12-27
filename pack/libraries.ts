// Whether a library in `node_modules` is exactly what the lock file names. npm checks the archives that it unpacks, and
// nobody looks at the folder after that. Here each of its files is compared with the archive that has the lock file's
// checksum. npm keeps the archives in its cache; one that isn't there is fetched again.

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

interface Locked {
  readonly version: string;
  readonly resolved: string;
  readonly integrity: string;
}

export class Libraries {
  readonly #root: string;
  readonly #locked: Readonly<Record<string, Locked>>;

  constructor(root: string) {
    this.#root = root;
    this.#locked = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8")).packages;
  }

  /** What the lock file says of a folder: "node_modules/@noble/hashes". */
  #lockedAt(folder: string): Locked {
    const locked = this.#locked[folder];
    if (locked === undefined || !locked.integrity?.startsWith("sha512-")) throw new Error(`${folder} isn't in the lock file with its checksum`);
    return locked;
  }

  versionOf(folder: string): string {
    return this.#lockedAt(folder).version;
  }

  /** Throws unless the folder holds every file of the library as it was published. It gives their names. */
  async check(folder: string): Promise<ReadonlySet<string>> {
    const files = filesIn(await archiveOf(this.#lockedAt(folder)));
    for (const [name, file] of files) {
      const path = join(this.#root, folder, name);
      if (existsSync(path) && readFileSync(path).equals(file)) continue;
      throw new Error(`${folder}/${name} isn't the file that the lock file stands for. Install the libraries again: npm ci --ignore-scripts`);
    }
    return new Set(Array.from(files.keys(), (name) => `${folder}/${name}`));
  }
}

const cacheFolder = (): string => {
  const { npm_config_cache: own, LOCALAPPDATA: local } = process.env;
  return own ?? (process.platform === "win32" && local !== undefined ? join(local, "npm-cache") : join(homedir(), ".npm"));
};

async function archiveOf({ resolved, integrity }: Locked): Promise<Buffer> {
  const hash = Buffer.from(integrity.slice("sha512-".length), "base64").toString("hex");
  // Where npm keeps it is npm's own affair and may change. What's found is only taken if its checksum is right.
  const cached = join(cacheFolder(), "_cacache", "content-v2", "sha512", hash.slice(0, 2), hash.slice(2, 4), hash.slice(4));
  const archive = existsSync(cached) ? readFileSync(cached) : await fetched(resolved);
  if (createHash("sha512").update(archive).digest("hex") !== hash) throw new Error(`${resolved} doesn't have the checksum in the lock file`);
  return archive;
}

async function fetched(address: string): Promise<Buffer> {
  const answer = await fetch(address);
  if (!answer.ok) throw new Error(`${address} answers ${answer.status}`);
  return Buffer.from(await answer.arrayBuffer());
}

/** The files in an archive from npm, without the folder that all of them are in there. */
function filesIn(archive: Buffer): Map<string, Buffer> {
  const all = gunzipSync(archive);
  const files = new Map<string, Buffer>();
  for (let at = 0; at < all.length; ) {
    // POSIX.1-1988, "ustar": a head of 512 bytes, then the file, filled up to a multiple of 512.
    const text = (from: number, length: number) => all.toString("utf8", at + from, at + from + length).split("\0")[0] ?? "";
    const name = [text(345, 155), text(0, 100)].filter((part) => part !== "").join("/");
    if (name === "") break;
    const [size, kind] = [Number.parseInt(text(124, 12), 8), text(156, 1)];
    if (kind === "0" || kind === "") files.set(name.slice(name.indexOf("/") + 1), all.subarray(at + 512, at + 512 + size));
    else if (kind !== "5") throw new Error(`an archive holds something that isn't a file or a folder: ${name}`);
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}
