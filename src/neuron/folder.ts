// The file for Neuron in the folder "Sign here". It's written only when somebody asks for it. It's removed as soon as
// the signature is in, or the payment is over, and only while it still is what this program wrote: whatever else lies
// in the folder, or takes our file's name, belongs to somebody else and is never touched.

import { createHash } from "node:crypto";
import { lstat, mkdir, open, readFile, unlink } from "node:fs/promises";
import { resolve } from "node:path";

import type { Payment } from "../engine/index.ts";
import { Stop, cannot, type Cannot } from "./reasons.ts";

/** Our file. This can be kept as JSON, so that the file is known again after the program was closed. */
export interface Placed {
  readonly outcome: "placed";
  /** The whole path. */
  readonly path: string;
  readonly size: number;
  /** The file's SHA-256. */
  readonly digest: string;
  /** When it was written, in milliseconds: the time that the system has given the file. */
  readonly time: number;
}

/** So many files for one payment can lie in the folder. */
const MOST_NAMES = 99;

export const digestOf = (file: Uint8Array): string => createHash("sha256").update(file).digest("hex");
const codeOf = (error: unknown): unknown => (error as { readonly code?: unknown } | null)?.code;

/** When our file was written, if that's what lies here. A link isn't followed, and no larger file is read. */
async function timeOf(path: string, { size, digest }: Pick<Placed, "size" | "digest">): Promise<number | null> {
  const stats = await lstat(path);
  return stats.isFile() && stats.size === size && digestOf(await readFile(path)) === digest ? stats.mtimeMs : null;
}

/** Writes a new file, and says when. Null if there's something with this name already. */
async function writeNew(path: string, file: Uint8Array): Promise<number | null> {
  const handle = await open(path, "wx", 0o600).catch((error: unknown) => {
    if (codeOf(error) === "EEXIST") return null;
    throw error;
  });
  if (handle === null) return null;
  try {
    await handle.writeFile(file).finally(() => handle.close());
    return (await lstat(path)).mtimeMs;
  } catch (error) {
    // The disk may be full. Nobody should open half a payment.
    await unlink(path);
    throw error;
  }
}

/**
 * Writes the file into this folder, which is made if there's none. Neuron's window lists only names that end in
 * ".json" (services/offline-sign.ts).
 */
export async function placeFile(folder: string, payment: Payment, file: Uint8Array): Promise<Placed | Cannot> {
  try {
    const ours = { size: file.length, digest: digestOf(file) };
    await mkdir(folder, { recursive: true, mode: 0o700 });
    // A folder that's a link could lead anywhere.
    const isFolder = (await lstat(folder)).isDirectory();
    const name = `payment-${payment.transactionHash.slice(2, 10)}`;
    for (let count = 1; isFolder && count <= MOST_NAMES; count++) {
      const path = resolve(folder, count === 1 ? `${name}.json` : `${name}-${count}.json`);
      // The same file may be left from before the program was closed.
      const time = (await writeNew(path, file)) ?? (await timeOf(path, ours));
      if (time !== null) return Object.freeze({ outcome: "placed", path, ...ours, time });
    }
  } catch {
    // The system's own words wouldn't help a member. The answer is the same.
  }
  return cannot(new Stop("folder.unusable"));
}

/** "gone": there's no such file any more. "kept": it isn't what this program wrote, or the system doesn't let it go. */
export type Removed = "removed" | "gone" | "kept";

export async function removeFile(placed: Placed): Promise<Removed> {
  try {
    if ((await timeOf(placed.path, placed)) === null) return "kept";
    await unlink(placed.path);
    return "removed";
  } catch (error) {
    return codeOf(error) === "ENOENT" ? "gone" : "kept";
  }
}
