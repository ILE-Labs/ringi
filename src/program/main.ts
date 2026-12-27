// Starts Ringi on this computer and opens its page: `npm start`. With `--link` it only writes the link.

import { createLauncher } from "./browser.ts";
import { createChecker } from "./checker.ts";
import { LAUNCH_SECONDS, startServer } from "./server.ts";

const isLinkOnly = process.argv.includes("--link");
const launcher = createLauncher();

async function open(link: string) {
  const isOpening = !isLinkOnly && (await launcher.open(link));
  const what = isOpening ? "Ringi opens in your browser. If it doesn't, open this link" : "Open this link";
  console.log(`${what} within a minute. It works once:\n\n  ${link}\n`);
  if (isOpening) setTimeout(launcher.done, LAUNCH_SECONDS * 1000).unref();
}

const ringi = await startServer({ check: createChecker(), open, entered: launcher.done });
if (ringi.isNew) {
  await open(ringi.launchLink());
  console.log("Ringi runs until you close this window or press Ctrl+C.");
} else {
  console.log("Ringi is already running, and has opened its page again. If you don't see it, look in the window where it runs.");
}
