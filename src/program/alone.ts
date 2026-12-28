// One Ringi for all groups of a person on this computer. Before it opens anything else, it takes the folder with the
// groups, and holds it to its end. A second start never runs beside the first one: it asks that one to open its page again.
//
// Where the first one answers stands in a file that only this user can read (`../store/run.ts`), with a secret of this one
// run. Each of the two proves to the other that it knows the secret, and never says it: once a Ringi has ended, any program
// can listen where it was, and any program can ask where one runs. So a stranger is never taken for Ringi, and can't make
// it open its page.
//
// The file, the question and the answer never change from one version to the next, or an old Ringi and a new one wouldn't
// understand each other.

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { stat } from "node:fs/promises";
import { request, type IncomingHttpHeaders } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";

import { DISK, forgetRun, readRun, writeRun, type Disk, type Run } from "../store/index.ts";
import { VERSION } from "./code.ts";

/**
 * So long a second start tries to reach the first one, in milliseconds. That one may just be starting, or ending, and a
 * computer that's busy or has just woken up needs its time for both.
 */
const PATIENCE = 10_000;
const PAUSE = 200;

/** This start has the folder, and it's the only one. */
export interface Alone {
  readonly isNew: true;
  /** What whoever asks for the page again has to know. */
  readonly secret: string;
  /** Says to a later start where this one answers. */
  readonly tell: (port: number) => Promise<void>;
  /** Lets the next one in. A second time it does nothing. */
  readonly release: () => Promise<void>;
}

/** Another Ringi has the folder. */
export interface Running {
  readonly isNew: false;
  /** Which one it is. The same version as this one has opened its page again. Null if it doesn't answer. */
  readonly version: string | null;
}

export interface AloneOptions {
  readonly patience?: number;
  /** For tests. */
  readonly disk?: Disk;
}

export function isSame(a: string, b: string): boolean {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
}

export const AGAIN_PATH = "/.well-known/ringi/again";
const [NUMBER, WHOSE, PROOF] = ["x-ringi-number", "x-ringi-version", "x-ringi-proof"] as const;
/** Different words go into the two proofs. So whoever hears the one can't send it back as the other. */
type Words = "open the page again" | "the page is open";
const proofOf = (secret: string, words: Words, number: string, version: string): string =>
  createHmac("sha256", secret).update(`Ringi: ${words}\n${number}\n${version}`).digest("hex");

/** What a second start asks. The number is new each time, so no answer from before fits. */
function questionWith(secret: string) {
  const number = randomBytes(16).toString("hex");
  return { number, headers: { [NUMBER]: number, [WHOSE]: VERSION, [PROOF]: proofOf(secret, "open the page again", number, VERSION) } };
}

/** What the Ringi that runs says to such a question. Null if whoever asks doesn't know its secret. */
export function answerTo(secret: string, headers: IncomingHttpHeaders): { readonly isSameVersion: boolean; readonly text: string } | null {
  const [number = "", version = "", proof = ""] = [NUMBER, WHOSE, PROOF].map((name) => String(headers[name]));
  if (!isSame(proof, proofOf(secret, "open the page again", number, version))) return null;
  return { isSameVersion: version === VERSION, text: JSON.stringify({ version: VERSION, proof: proofOf(secret, "the page is open", number, VERSION) }) };
}

/** Asks whatever has this port; null when nothing comes back that could be Ringi's answer. */
function post(port: number, headers: Record<string, string>, patience: number): Promise<string | null> {
  return new Promise((resolve) => {
    const none = () => resolve(null);
    const options = { host: "127.0.0.1", port, path: AGAIN_PATH, method: "POST", headers, agent: false, signal: AbortSignal.timeout(patience) };
    const asked = request(options, (answer) => {
      let text = "";
      answer.setEncoding("utf8");
      answer.on("data", (part: string) => {
        text += part;
        if (text.length > 1000) answer.destroy();
      });
      answer.on("end", () => resolve(text));
      answer.on("error", none);
      answer.on("close", none);
    });
    asked.on("error", none);
    asked.end();
  });
}

/** Has the Ringi that this file is from open its page again, and gives its version. Null if nobody answers who knows the secret. */
async function askAgain({ port, secret }: Run, patience: number): Promise<string | null> {
  const { number, headers } = questionWith(secret);
  try {
    const { version, proof } = JSON.parse((await post(port, headers, patience)) ?? "");
    return isSame(proof, proofOf(secret, "the page is open", number, version)) ? version : null;
  } catch {
    return null;
  }
}

/** Takes the folder with all groups for this start, or says which Ringi has it. */
export async function takeAlone(data: string, { patience = PATIENCE, disk = DISK }: AloneOptions = {}): Promise<Alone | Running> {
  await disk.mkdir(data);
  // The folder's own number, also when a link leads there: two ways to it are one folder.
  const stats = await stat(data, { bigint: true });
  const end = performance.now() + patience;
  while (true) {
    const unlock = await disk.lock(data, stats);
    if (unlock !== null) return holding(disk, data, unlock);
    // It's read anew each time: at first it can still be the file of the run before, and whatever has that port now may
    // never answer. So one question doesn't take all the time.
    const run = await readRun(disk, data);
    const version = run === null ? null : await askAgain(run, patience / 2);
    if (version !== null || performance.now() > end) return { isNew: false, version };
    await sleep(PAUSE);
  }
}

function holding(disk: Disk, data: string, unlock: () => Promise<void>): Alone {
  const secret = randomBytes(32).toString("hex");
  let released: Promise<void> | undefined;
  const letGo = async () => {
    // Before the next one can write its own.
    await forgetRun(disk, data);
    await unlock();
  };
  return {
    ...{ isNew: true, secret },
    async tell(port) {
      // Windows may let nobody replace a file that somebody is reading, and a second start can be doing that right now.
      for (let left = 5; ; left -= 1) {
        try {
          return await writeRun(disk, data, { port, secret });
        } catch (error) {
          if (left === 0) throw error;
        }
        await sleep(PAUSE);
      }
    },
    // Once and never again: by then the file can be the next one's.
    release: () => (released ??= letGo()),
  };
}
