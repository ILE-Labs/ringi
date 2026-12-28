// All of Ringi on this computer: every group with its payments, its delivery and its chat, and the pages for them.
//
// Whatever it needs from outside is handed to it. So the tests run this very code against nodes, relays, a chat and a
// browser of their own, and `main.ts` hands it the real ones. No setting and no argument changes those: whoever could,
// would send somebody's Ringi to nodes that lie.

import { setTimeout as sleep } from "node:timers/promises";

import { OPENING } from "../words/setup/groups.ts";
import { takeAlone, type AloneOptions, type Running as Already } from "./alone.ts";
import { deskOf } from "./desk.ts";
import { faultOf } from "./fault.ts";
import { openGroups } from "./groups.ts";
import { PAUSES, keepLooking, type Pauses } from "./loop.ts";
import type { Own } from "./others.ts";
import type { Clocks, Outside } from "./outside.ts";
import type { Running } from "./run.ts";
import { startServer, type ServerOptions, type Started } from "./server.ts";
import type { Desks } from "./setup-calls.ts";
import { setupOf } from "./setup.ts";
import { runWithChat, type Telling } from "./telling.ts";

/** What the pages hear until it's known which groups there are. */
const soon = async () => OPENING;
const BEFORE: Desks = {
  setup: { groups: soon, settings: soon, plan: soon, setUp: soon, forNeuron: soon, people: soon, compare: soon, invite: soon, takeOut: soon, change: soon, join: soon },
  of: () => null,
};

/** Everything around Ringi. */
export interface World extends Pick<Outside, "nodes" | "clocks" | "signHere" | "usual">, Pick<ServerOptions, "check" | "open" | "entered">, Pick<Telling, "send"> {
  /** The folder with all groups. */
  readonly data: string;
  /** What was refused, and what went wrong inside. Never a secret, and never what somebody has written. */
  readonly log: (line: string) => void;
  /** Only for tests: relays, a port and pauses of their own. */
  readonly own?: Own & Pick<Outside, "filePause"> & Pick<ServerOptions, "port"> & Pick<AloneOptions, "patience"> & { readonly pauses?: Pauses; readonly chatClocks?: Clocks };
}

/**
 * Starts all of it, unless a Ringi has these groups already. What's on this computer's disk can be seen at once. Closing
 * it lets the pages go first, and comes back when all that has begun is on the disk.
 */
export async function startRingi({ data, nodes, clocks, signHere, usual, send, check, open, entered, log, own = {} }: World): Promise<Started | Already> {
  const { pauses = PAUSES, chatClocks = clocks, filePause, port, patience, ...delivery } = own;
  // Before it's known that no other Ringi has these groups, nothing else is opened.
  const alone = await takeAlone(data, patience === undefined ? {} : { patience });
  if (!alone.isNew) return alone;

  // Nobody can ask before the groups are there: there's no link yet.
  const desks: { -readonly [name in keyof Desks]: Desks[name] } = { ...BEFORE };
  const server = await startServer({
    ...{ check, desks, open, log, runSecret: alone.secret },
    ...(entered === undefined ? {} : { entered }),
    ...(port === undefined ? {} : { port }),
  }).catch(async (error: unknown) => {
    await alone.release();
    throw error;
  });
  // Without this a second start can't have the page opened again, and says so. All the rest goes on.
  await alone.tell(server.port).catch((error: unknown) => log(`a fault with the file about this run: ${faultOf(error)}`));

  const outside: Omit<Outside, "others"> = { nodes, clocks, signHere, usual, log, ...(filePause === undefined ? {} : { filePause }) };
  /** After a fault it goes on: this ends only when Ringi does. */
  const keep = async (running: Running, signal: AbortSignal): Promise<void> => {
    while (!signal.aborted) {
      await keepLooking(running, clocks, signal, pauses).catch((error: unknown) => log(`a fault while looking: ${faultOf(error)}`));
      await sleep(pauses.soon, undefined, { signal }).catch(() => {});
    }
  };
  const groups = await openGroups({
    ...{ data, keep, log },
    run: (where) => runWithChat(where, (others) => ({ ...outside, others }), { send, clocks: chatClocks, log }, delivery),
    desk: ({ program }) => deskOf(program, { check, log, now: clocks.now }),
  });
  [desks.setup, desks.of] = [setupOf(groups), groups.of];
  return {
    ...server,
    close: async () => {
      await server.close();
      await groups.close();
      await alone.release();
    },
  };
}
