// Where a group's program and its chat meet. After each look the chat hears what's new, and nobody waits for that:
// whether Discord answers or not, the payments go on. What the chat was told is an item like any other, so the others'
// programs know of it too.

import { Chat, type Outside as Around } from "../chat/chat.ts";
import { publicKeyOf } from "../nostr/event.ts";
import type { Cannot, Facts, Trouble } from "./group.ts";
import { faultOf } from "./fault.ts";
import { runWithOthers, type Connected, type Own } from "./others.ts";
import type { Clocks, Others, Outside } from "./outside.ts";
import type { Where } from "./run.ts";

/** The note about the last webhook that turned out to be gone: without it, each start would ask Discord once more. */
const GONE = "chat gone";

export interface Telling extends Pick<Around, "send"> {
  /** The clocks that the chat's pauses go by. */
  readonly clocks: Clocks;
  readonly log: (line: string) => void;
}

/** Runs a group with its delivery, and tells its chat what it should hear. */
export async function runWithChat(where: Where, outsideWith: (others: Others) => Outside, { send, clocks, log }: Telling, own: Own = {}): Promise<Connected | Cannot> {
  const running = await runWithOthers(where, outsideWith, own);
  if (running.outcome === "can't") return running;
  const { program, items, store, facts } = running;
  const failed = (error: unknown): void => log(`a fault with the chat: ${faultOf(error)}`);
  /** Whatever goes wrong with the chat, the group's page and its payments go on. */
  function safely<T>(ask: () => T, otherwise: T): T {
    try {
      return ask();
    } catch (error) {
      failed(error);
      return otherwise;
    }
  }
  const chat = new Chat({
    facts,
    items: () => items.values(),
    key: publicKeyOf(store.key()),
    write: (told) => program.write("told", told),
    add: program.add,
    clocks,
    send,
    gone: store.notes.get(GONE),
    note: (gone) => store.note([{ name: GONE, value: gone }]),
  });
  const withTrouble = (known: Facts): Facts => {
    const trouble = safely(() => chat.trouble(), null);
    return trouble === null ? known : { ...known, troubles: [...known.troubles, { about: "chat", ...trouble } satisfies Trouble] };
  };
  return Object.freeze({
    ...running,
    program: { ...program, facts: () => withTrouble(program.facts()) },
    look: async () => {
      await running.look();
      chat.look().catch(failed);
    },
    // Before each message the relays are asked whether somebody else has told the chat already.
    pace: () => (safely(() => chat.isDue(), false) ? "soon" : running.pace()),
    close: async () => {
      // A message that's on its way is written down first, or the chat hears it once more.
      await chat.close().catch(failed);
      await running.close();
    },
  });
}
