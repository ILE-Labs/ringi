
// Drives a headless Chrome, Chromium or Edge over a pipe, in its own language (the DevTools protocol), without any
// library. `CHROME` names the program, or says with an empty value that there's none; otherwise it's looked for where
// it's usually installed.

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable, Writable } from "node:stream";

import type { Loose } from "../vectors.ts";

const { CHROME, PROGRAMFILES = "", "PROGRAMFILES(X86)": OLDER = "" } = process.env;
const PLACES = [
  ...["/opt/google/chrome/chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"],
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ...[PROGRAMFILES, OLDER].flatMap((folder) => [
    join(folder, "Google", "Chrome", "Application", "chrome.exe"),
    join(folder, "Microsoft", "Edge", "Application", "msedge.exe"),
  ]),
];
export const PROGRAM = (CHROME ?? PLACES.find((place) => existsSync(place))) || undefined;

export interface Tab {
  readonly send: (method: string, params?: Loose) => Promise<Loose>;
  /** What an expression in the page comes to. */
  readonly run: (expression: string) => Promise<Loose>;
  /** Waits until an expression in the page is true. */
  readonly until: (expression: string) => Promise<void>;
  /** The addresses that the page asked for, and its errors and refused loads. */
  readonly requests: string[];
  readonly problems: string[];
}

export interface Chrome {
  readonly open: (link: string) => Promise<Tab>;
  readonly close: () => Promise<void>;
}

/** While one page gives way to the next, as when the link that opens Ringi leads on to its page, neither can say anything. */
function notNow(error: Error): boolean {
  if (/navigated or closed/.test(error.message)) return false;
  throw error;
}

/** So long a browser may take until its first tab answers. GitHub's Mac has started one that never did. */
const AWAKE = 40_000;

/** Starts a browser. One that doesn't answer gives way to another. */
export async function startChrome(program: string, more: readonly string[] = []): Promise<Chrome> {
  const chrome = start(program, more);
  const isAwake = await Promise.race([
    chrome.tryTab().then(() => true, () => false),
    new Promise<false>((resolve) => void setTimeout(resolve, AWAKE, false).unref()),
  ]);
  if (isAwake) return chrome;
  await chrome.close();
  return start(program, more);
}

function start(program: string, more: readonly string[]): Chrome & { readonly tryTab: () => Promise<unknown> } {
  const profile = mkdtempSync(join(tmpdir(), "ringi-chrome-"));
  const flags = [
    ...["--headless", "--remote-debugging-pipe", "--no-first-run", "--disable-gpu", "--disable-background-networking"],
    // Containers and some servers don't let a program build a sandbox. The only page opened here is Ringi's own.
    ...["--no-sandbox", "--disable-dev-shm-usage", `--user-data-dir=${profile}`, ...more],
  ];
  const chrome = spawn(program, flags, { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
  const [, , , into, outOf] = chrome.stdio as unknown as [null, null, null, Writable, Readable];
  const waiting = new Map<number, { resolve: (value: Loose) => void; reject: (error: Error) => void }>();
  const listeners = new Set<(message: Loose) => void>();
  let last = 0;
  let rest = "";
  outOf.setEncoding("utf8").on("data", (part: string) => {
    const messages = (rest + part).split("\0");
    rest = messages.pop() ?? "";
    for (const text of messages) {
      const message = JSON.parse(text);
      const asked = waiting.get(message.id);
      waiting.delete(message.id);
      if (message.error !== undefined) asked?.reject(new Error(JSON.stringify(message.error)));
      else asked?.resolve(message.result);
      if (message.method !== undefined) for (const each of listeners) each(message);
    }
  });
  const failAll = (why: string) => {
    for (const { reject } of waiting.values()) reject(new Error(why));
  };
  chrome.on("error", (error) => failAll(`the browser didn't start: ${error.message}`));
  chrome.on("exit", () => failAll("the browser ended"));
  into.on("error", () => failAll("the browser doesn't listen"));
  const send = (method: string, params: Loose = {}, sessionId?: string): Promise<Loose> =>
    new Promise((resolve, reject) => {
      last += 1;
      setTimeout(reject, 120_000, new Error(`no answer to ${method}`)).unref();
      waiting.set(last, { resolve, reject });
      into.write(`${JSON.stringify({ id: last, method, params, sessionId })}\0`);
    });

  const newTab = async () => {
    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    return { targetId, sessionId };
  };

  return {
    tryTab: async () => send("Target.closeTarget", { targetId: (await newTab()).targetId }),
    open: async (link) => {
      const { sessionId } = await newTab();
      const [requests, problems]: [string[], string[]] = [[], []];
      listeners.add((message) => {
        if (message.sessionId !== sessionId) return;
        const { method, params } = message;
        if (method === "Network.requestWillBeSent") requests.push(params.request.url);
        if (method === "Runtime.exceptionThrown") problems.push(params.exceptionDetails.text);
        if (method === "Log.entryAdded" && params.entry.level === "error") problems.push(params.entry.text);
      });
      const tab = (method: string, params?: Loose) => send(method, params, sessionId);
      await Promise.all(["Page", "Runtime", "Network", "Log", "DOM"].map((name) => tab(`${name}.enable`)));
      // As if somebody looked at this tab, and at no other window.
      await tab("Emulation.setFocusEmulationEnabled", { enabled: true });
      const run = async (expression: string) => {
        const { result, exceptionDetails } = await tab("Runtime.evaluate", {
          expression,
          awaitPromise: true,
          returnByValue: true,
        });
        if (exceptionDetails !== undefined) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
        return result.value;
      };
      const until = async (expression: string) => {
        for (let i = 0; i < 1500; i++) {
          if (await run(expression).catch(notNow)) return;
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        throw new Error(`never true: ${expression}\n${await run("document.body.innerText")}`);
      };
      await tab("Page.navigate", { url: link });
      await until('document.readyState === "complete" && location.pathname === "/"');
      // Ringi's own link: once its page has the token, every other page of Ringi has it too.
      if (link.includes("/#")) await until('localStorage.getItem("token") !== null');
      return { send: tab, run, until, requests, problems };
    },
    close: async () => {
      const ended = new Promise((resolve) => chrome.on("exit", resolve));
      chrome.kill("SIGKILL");
      await ended;
      rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    },
  };
}
