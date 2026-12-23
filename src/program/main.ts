// Starts Ringi on this computer and opens its page: `npm start`. With `--link` it only writes the link.

import { openBrowser } from "./browser.ts";
import { createChecker } from "./checker.ts";
import { startServer } from "./server.ts";

const isLinkOnly = process.argv.includes("--link");

function open(link: string) {
  const what = isLinkOnly ? "Open this link" : "Ringi opens in your browser. If it doesn't, open this link";
  console.log(`${what} within a minute. It works once:\n\n  ${link}\n`);
  if (!isLinkOnly) openBrowser(link);
}

const ringi = await startServer({ check: createChecker(), open });
if (ringi.isNew) {
  open(ringi.launchLink());
  console.log("Ringi runs until you close this window or press Ctrl+C.");
} else {
  console.log("Ringi is already running, and has opened its page again. If you don't see it, look in the window where it runs.");
}
