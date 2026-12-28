// How Ringi's own process ends, and what doesn't end it. Whoever runs it presses Ctrl+C, closes the window or shuts the
// computer down. Then what has begun is brought to its end first. Nothing depends on that: after a power cut or a
// `kill -9`, the next start goes on from the disk as well.

import { setTimeout as sleep } from "node:timers/promises";

import { faultOf } from "./fault.ts";

/** Ctrl+C, a shutdown, a closed window, and on Windows Ctrl+Break. https://nodejs.org/api/process.html#signal-events */
const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"] as const;
/**
 * So long the end may take, in milliseconds. Windows ends a program five seconds after its window was closed. Elsewhere
 * there's time for a chat that hangs: after 15 seconds nobody waits for it any more.
 */
const MOST = process.platform === "win32" ? 4_000 : 20_000;

export interface EndOptions {
  /** Brings to its end what has begun. */
  readonly close: () => Promise<unknown>;
  readonly log: (line: string) => void;
  /** It has been asked to end. */
  readonly ending?: () => void;
  readonly most?: number;
}

export function endWell({ close, log, ending = () => {}, most = MOST }: EndOptions): void {
  // A closed window takes the terminal along. What's written there after that goes nowhere, and mustn't be a fault.
  for (const stream of [process.stdout, process.stderr]) stream.on("error", () => {});
  // Nobody listens to this one by himself: then Node opens its debugger, and any program of this user gets into Ringi.
  process.on("SIGUSR1", () => {});
  // What nobody has caught, in the chat, with a relay or anywhere else, ends nothing: all the rest goes on.
  process.on("uncaughtException", (error) => log(`a fault that nobody caught: ${faultOf(error)}`));

  const end = async (signal: NodeJS.Signals): Promise<void> => {
    // Whoever asks a second time doesn't want to wait.
    for (const each of SIGNALS) process.off(each, begin);
    ending();
    await Promise.race([close().catch((error: unknown) => log(`a fault at the end: ${faultOf(error)}`)), sleep(most)]);
    // As it would have ended by itself, so that whoever started it sees why. Windows has no such thing.
    if (process.platform === "win32") process.exit(0);
    process.kill(process.pid, signal);
  };
  const begin = (signal: NodeJS.Signals): void => void end(signal);
  for (const each of SIGNALS) process.on(each, begin);
}
