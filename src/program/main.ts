// Starts Ringi on this computer and opens its page: `npm start`. With `--link` it only writes the link, and with
// `--version` only which Ringi this is.

import { createLauncher } from "./browser.ts";
import { createChecker } from "./checker.ts";
import { VERSION } from "./code.ts";
import { LAUNCH_SECONDS, startServer } from "./server.ts";

const isLinkOnly = process.argv.includes("--link");
const launcher = createLauncher();

async function open(link: string) {
  const isOpening = !isLinkOnly && (await launcher.open(link));
  const what = isOpening ? "Ringi opens in your browser. If it doesn't, open this link" : "Open this link";
  console.log(`${what} within a minute. It works once:\n\n  ${link}\n`);
  if (isOpening) setTimeout(launcher.done, LAUNCH_SECONDS * 1000).unref();
}

async function start() {
  const ringi = await startServer({ check: createChecker(), open, entered: launcher.done });
  if (ringi.isNew) {
    await open(ringi.launchLink());
    console.log("Ringi runs until you close this window or press Ctrl+C.");
  } else if (ringi.version === VERSION) {
    console.log("Ringi is already running, and has opened its page again. If you don't see it, look in the window where it runs.");
  } else {
    console.log(`Ringi ${ringi.version} is still running in another window, and this is Ringi ${VERSION}. Close that window first, then start this one again.`);
  }
}

if (process.argv.includes("--version")) console.log(VERSION);
else await start();
