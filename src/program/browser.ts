// Opens a link in this computer's own browser. The link goes to the program as it is, never through a shell.

import { spawn } from "node:child_process";

const COMMANDS: Partial<Record<NodeJS.Platform, readonly [string, ...string[]]>> = {
  darwin: ["open"],
  win32: ["rundll32", "url.dll,FileProtocolHandler"],
};

export function openBrowser(link: string): void {
  const [command, ...args] = COMMANDS[process.platform] ?? ["xdg-open"];
  const child = spawn(command, [...args, link], { detached: true, stdio: "ignore" });
  // Without a browser the link in the terminal is still there.
  child.on("error", () => {});
  child.unref();
}
