// Finds the file that Neuron saved. Neuron proposes a name for it, "transaction_" and the time in milliseconds, but no
// folder (controllers/offline-sign.ts), so where its window opens is up to the system. Therefore every file in "Sign
// here" is looked at, and in the usual folders those with such a name that are newer than our file. Nothing within
// other folders is looked at, no links are followed, and nothing is ever written or removed.

import { lstat, open, readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { setTimeout } from "node:timers/promises";

import type { Payment } from "../engine/index.ts";
import { digestOf, type Placed } from "./folder.ts";
import { MOST_BYTES } from "./limits.ts";
import { readFromNeuron } from "./read.ts";
import { Stop, nothing, type Nothing, type Reason } from "./reasons.ts";
import type { Signature, Signed } from "./signatures.ts";

const NEURONS_NAME = /^transaction_[0-9]{13}\.json$/;

/** So many files count in one look, the newest ones. */
export const MOST_FILES = 50;
/** The time between two looks, in milliseconds. */
export const PAUSE = 2000;

/** A file with signatures that the payment didn't have. */
export interface Found {
  readonly path: string;
  readonly signatures: readonly Signature[];
}

/** A file that's newer than ours and gives no signature, and why. */
export interface Note {
  readonly path: string;
  readonly reason: Reason;
  readonly sentence: string;
}

export interface Look {
  readonly found: readonly Found[];
  readonly notes: readonly Note[];
  /** Folders that are there, but that this program may not look into, or that are links. */
  readonly closed: readonly string[];
}

/** A file as the system describes it. */
interface Seen {
  readonly path: string;
  readonly size: number;
  readonly time: number;
}

/** What was read in a file. It holds until the file changes. Null: it's our own file. */
interface Judged extends Seen {
  readonly answer: Signed | Nothing | null;
}

/** The ordinary files in this folder whose names fit. Null if it can't be looked into. */
async function filesIn(folder: string, fits: (name: string) => boolean): Promise<readonly Seen[] | null> {
  let names: readonly string[];
  try {
    if (!(await lstat(folder)).isDirectory()) return null;
    names = await readdir(folder);
  } catch (error) {
    return (error as { readonly code?: unknown }).code === "ENOENT" ? [] : null;
  }
  const seen = names.filter(fits).map(async (name): Promise<Seen | null> => {
    const path = join(folder, name);
    // It may be gone again.
    const stats = await lstat(path).catch(() => null);
    return stats?.isFile() ? { path, size: stats.size, time: stats.mtimeMs } : null;
  });
  return (await Promise.all(seen)).filter((each) => each !== null);
}

/** The first `size` bytes, and no more: the file may have grown since the system told its size. Exported for its test. */
export async function bytesIn({ path, size }: Seen): Promise<Uint8Array> {
  const handle = await open(path, "r");
  try {
    const bytes = new Uint8Array(size);
    for (let at = 0; at < size; ) {
      const { bytesRead } = await handle.read(bytes, at, size - at, at);
      if (bytesRead === 0) return bytes.subarray(0, at);
      at += bytesRead;
    }
    return bytes;
  } finally {
    await handle.close();
  }
}

async function answerIn(file: Seen, payment: Payment, ours: string): Promise<Signed | Nothing | null> {
  if (file.size >= MOST_BYTES) return nothing(new Stop("file.large"));
  try {
    const bytes = await bytesIn(file);
    return digestOf(bytes) === ours ? null : readFromNeuron(bytes, payment);
  } catch {
    return nothing(new Stop("file.unreadable"));
  }
}

async function look(
  placed: Placed,
  payment: Payment,
  usual: readonly string[],
  judged: Map<string, Judged>,
): Promise<Look> {
  const signHere = dirname(placed.path);
  const files: Seen[] = [];
  const closed: string[] = [];
  for (const folder of new Set([signHere, ...usual])) {
    const isSignHere = folder === signHere;
    const all = await filesIn(folder, (name) => isSignHere || NEURONS_NAME.test(name));
    if (all === null) closed.push(folder);
    else files.push(...all.filter(({ time }) => isSignHere || time >= placed.time));
  }
  const newest = files.sort((a, b) => b.time - a.time).slice(0, MOST_FILES);

  const found: Found[] = [];
  const notes: Note[] = [];
  for (const file of newest) {
    const { path, size, time } = file;
    const before = judged.get(path);
    const isSame = before?.size === size && before.time === time;
    const answer = isSame ? before.answer : await answerIn(file, payment, placed.digest);
    if (answer?.outcome === "nothing" && answer.reason === "file.unreadable") judged.delete(path);
    else judged.set(path, { ...file, answer });
    if (answer === null) continue;
    if (answer.outcome === "signed") found.push({ path, signatures: answer.signatures });
    else if (time >= placed.time) notes.push({ path, reason: answer.reason, sentence: answer.sentence });
  }
  return Object.freeze({ found, notes, closed });
}

/**
 * Looks now, and every two seconds from then on, while a signature is awaited: until the signal says that the payment
 * is over, or until nobody asks for another look. `usual` are the folders besides "Sign here", in which our file lies.
 */
export async function* looksFor(
  placed: Placed,
  payment: Payment,
  usual: readonly string[],
  signal: AbortSignal,
  pause: number = PAUSE,
): AsyncGenerator<Look, void, undefined> {
  const judged = new Map<string, Judged>();
  while (!signal.aborted) {
    const now = await look(placed, payment, usual, judged);
    if (signal.aborted) return;
    yield now;
    // The signal ends this too.
    await setTimeout(pause, undefined, { signal }).catch(() => {});
  }
}
