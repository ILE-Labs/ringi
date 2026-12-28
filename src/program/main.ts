// Starts Ringi on this computer and opens its page: `npm start`. With `--link` it only writes the link, and with
// `--version` only which Ringi this is. Here it gets the real world: the two public nodes, the groups' own relays,
// Discord, and this computer's folders and browser. Nothing that somebody sets or types changes any of them.

import { senderTo } from "../chat/send.ts";
import { usualFolders } from "../neuron/index.ts";
import { createLauncher } from "./browser.ts";
import { createChecker } from "./checker.ts";
import { VERSION } from "./code.ts";
import { endWell } from "./end.ts";
import { faultOf } from "./fault.ts";
import { dataFolder, signHereFolder } from "./folders.ts";
import { CLOCKS, nodesWith } from "./outside.ts";
import { startRingi } from "./ringi.ts";
import { LAUNCH_SECONDS } from "./server.ts";

const isLinkOnly = process.argv.includes("--link");
const launcher = createLauncher();

async function open(link: string) {
  const isOpening = !isLinkOnly && (await launcher.open(link));
  const what = isOpening ? "Ringi opens in your browser. If it doesn't, open this link" : "Open this link";
  console.log(`${what} within a minute. It works once:\n\n  ${link}\n`);
  if (isOpening) setTimeout(launcher.done, LAUNCH_SECONDS * 1000).unref();
}

/** Each fault is told once, and not without an end. What was refused is nobody's trouble. */
const told = new Set<string>();
function log(line: string) {
  if (line.startsWith("refused") || told.has(line) || told.size >= 50) return;
  told.add(line);
  console.error(`Something went wrong inside Ringi, and it goes on. For whoever repairs it: ${line}`);
}

async function start() {
  const ringi = await startRingi({
    data: dataFolder(),
    signHere: signHereFolder(),
    usual: () => usualFolders(),
    nodes: nodesWith(),
    send: senderTo(),
    clocks: CLOCKS,
    check: createChecker(),
    open,
    entered: launcher.done,
    log,
  });
  if (ringi.isNew) {
    endWell({ close: () => Promise.all([launcher.done(), ringi.close()]), log, ending: () => console.log("Ringi is closing.") });
    await open(ringi.launchLink());
    console.log("Ringi runs until you close this window or press Ctrl+C.");
  } else if (ringi.version === VERSION) {
    console.log("Ringi is already running, and has opened its page again. If you don't see it, look in the window where it runs.");
  } else if (ringi.version === null) {
    // It has been tried for some seconds. To start beside it would do harm to the groups.
    console.error("Another Ringi on this computer has your groups open, but it doesn't answer. Close the window where it runs, or restart the computer if you can't find it. Then start Ringi again.");
    process.exitCode = 1;
  } else {
    console.log(`Ringi ${ringi.version} is still running in another window, and this is Ringi ${VERSION}. Close that window first, then start this one again.`);
  }
}

if (process.argv.includes("--version")) console.log(VERSION);
else {
  await start().catch((error: unknown) => {
    console.error(`Ringi can't start on this computer. For whoever repairs it: ${faultOf(error)}`);
    process.exit(1);
  });
}
