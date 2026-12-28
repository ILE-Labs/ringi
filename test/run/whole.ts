// All of Ringi in a process of its own, as somebody starts it (`src/program/ringi.ts`), with everything around it on this
// computer. Whoever started it gets the link in place of a browser.

import { endWell } from "../../src/program/end.ts";
import { startRingi } from "../../src/program/ringi.ts";
import { worldOf, type Around } from "./around.ts";

/** The link for the browser, or a line of the log. */
export type Word = { readonly link: string } | { readonly logged: string };
const say = (word: Word): void => void (process.connected && process.send!(word));

async function run(around: Around): Promise<void> {
  const log = (logged: string): void => say({ logged });
  const ringi = await startRingi(worldOf(around, (link) => say({ link }), log));
  if (!ringi.isNew) throw new Error("it runs already");
  endWell({ close: ringi.close, log });
  say({ link: ringi.launchLink() });
}

// Windows has no signals. There this comes to the same place as Ctrl+C.
process.on("message", (word: Around | "end") => void (word === "end" ? process.emit("SIGINT", "SIGINT") : run(word)));
// Whoever started it has ended without a word.
process.on("disconnect", () => process.exit(1));
