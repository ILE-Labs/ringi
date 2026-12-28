// Ringi's own small web server. Only this computer reaches it, and only the browser that Ringi opened gets in: any
// other page, program or computer is refused. It serves its own pages, checks files, and passes on what the group's page
// asks (`calls.ts`); there's nothing else to ask.

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, request, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { userInfo } from "node:os";

import { BUSY, TOO_LARGE } from "../words/refusals.ts";
import { NOT_HERE } from "../words/setup/joining.ts";
import type { Check } from "./checker.ts";
import { VERSION } from "./code.ts";
import { faultOf } from "./fault.ts";
import { pageFiles, type PageFile } from "./page.ts";
import type { AllCalls, Desks } from "./setup-calls.ts";
import { QUESTIONS, WITH_FILE, isOfOne } from "./shapes.ts";

/** Nobody has registered it, and it lies below those that Linux, macOS and Windows hand out at random. */
export const DEFAULT_PORT = 24472;
/** The ports after the first that are tried before any free one. */
const MORE_PORTS = 9;
const ADDRESS = "127.0.0.1";
export const LAUNCH_SECONDS = 60;
const FILE_BYTES = 5 * 1024 * 1024;
/** Of a question from the group's page. All that a person can say in one of them is much smaller. */
const QUESTION_BYTES = 64 * 1024;
/** Files that are checked at the same time, at most. */
const CHECKS = 2;

export interface ServerOptions {
  readonly check: Check;
  /** Whom the pages for the groups on this computer ask. Without them there's only the page that checks files. */
  readonly desks?: Desks;
  /** Shows a page to whoever started Ringi. The link works once, for a minute. */
  readonly open: (link: string) => void;
  /** A browser has come in with such a link. */
  readonly entered?: () => void;
  readonly port?: number;
  /** Whose Ringi this is. Two people on one computer each get their own. */
  readonly owner?: string;
  /**
   * How long a Ringi that runs already has time to answer, in milliseconds. It does so at once, but not on a computer that
   * has just woken up or is busy: too short, and a second one would start beside it. Another program may never answer.
   */
  readonly patience?: number;
  /** What was refused, and why. Never a secret. */
  readonly log?: (line: string) => void;
}

/** A Ringi that this same person already runs. If it's the same version, it has opened its page again. */
export interface Running {
  readonly isNew: false;
  readonly port: number;
  readonly version: string;
}

export interface Started {
  readonly isNew: true;
  readonly port: number;
  readonly origin: string;
  readonly server: Server;
  /** A link that lets one browser in, once, within a minute. */
  readonly launchLink: () => string;
  readonly close: () => Promise<void>;
}

const secret = (bytes: number): string => randomBytes(bytes).toString("hex");

function isSame(a: string, b: string): boolean {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
}

function currentUser(): string {
  try {
    const { uid, username } = userInfo();
    return `${uid} ${username}`;
  } catch {
    return "";
  }
}

const ownerMark = (instance: string, owner: string): string =>
  createHash("sha256").update(`${instance} ${owner}`).digest("hex");

const RUNNING_PATH = "/.well-known/ringi";
const AGAIN_PATH = "/.well-known/ringi/again";
const LAUNCH_PATH = "/launch";
/** A web page can't send this to another origin: a browser asks first, and the answer is no. */
const AGAIN_HEADER = "x-ringi-again";

const POLICY = [
  "default-src 'none'",
  ...["script-src", "style-src", "img-src", "connect-src"].map((each) => `${each} 'self'`),
  ...["base-uri", "form-action", "frame-ancestors"].map((each) => `${each} 'none'`),
  // Text can't become part of the page's code, not even by mistake.
  "require-trusted-types-for 'script'",
  "trusted-types 'none'",
].join("; ");

/** On every answer. No header here lets another origin read anything. */
const HEADERS = {
  "Cache-Control": "no-store",
  "Content-Security-Policy": POLICY,
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Permissions-Policy": "camera=(), geolocation=(), microphone=()",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
} as const;

const JSON_TYPE = "application/json; charset=utf-8";

function listen(server: Server, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const failed = (error: Error) => {
      server.off("listening", done);
      reject(error);
    };
    const done = () => {
      server.off("error", failed);
      resolve((server.address() as AddressInfo).port);
    };
    server.once("error", failed);
    server.once("listening", done);
    server.listen({ port, host: ADDRESS, exclusive: true });
  });
}

/** Asks whatever has this port; null when it doesn't answer like a small web server. */
function ask(port: number, patience: number, path: string, method: string, headers = {}): Promise<{ status: number; text: string } | null> {
  return new Promise((resolve) => {
    const none = () => resolve(null);
    const asked = request({ host: ADDRESS, port, path, method, headers, agent: false, timeout: patience }, (answer) => {
      let text = "";
      answer.setEncoding("utf8");
      answer.on("data", (part: string) => {
        text += part;
        if (text.length > 2000) answer.destroy();
      });
      answer.on("end", () => resolve({ status: answer.statusCode ?? 0, text }));
      answer.on("error", none);
      answer.on("close", none);
    });
    asked.on("error", none);
    asked.on("timeout", () => asked.destroy());
    asked.end();
  });
}

/** Which version of this person's Ringi has the port, if one has it. The same version as this one opens its page again. */
async function runningAt(port: number, owner: string, patience: number): Promise<string | null> {
  const running = await ask(port, patience, RUNNING_PATH, "GET");
  let theirs: string;
  try {
    const { app, instance, owner: mark, version } = JSON.parse(running?.text ?? "");
    if (app !== "ringi" || mark !== ownerMark(String(instance), owner)) return null;
    // It gets onto the terminal, and any program can answer here.
    theirs = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.exec(version)?.[0] ?? "";
  } catch {
    return null;
  }
  if (theirs !== VERSION) return theirs === "" ? null : theirs;
  return (await ask(port, patience, AGAIN_PATH, "POST", { [AGAIN_HEADER]: "1" }))?.status === 204 ? theirs : null;
}

/** The whole body, or null when it's larger than it may be. The bytes stay as they came, however they were split. */
async function bodyOf(message: IncomingMessage, most: number): Promise<Uint8Array | null> {
  if (Number(message.headers["content-length"] ?? 0) > most) return null;
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of message as AsyncIterable<Buffer>) {
    size += part.length;
    if (size > most) return null;
    parts.push(part);
  }
  return Buffer.concat(parts);
}

export async function startServer(options: ServerOptions): Promise<Started | Running> {
  const { check, desks, open, entered = () => {}, port: wanted = DEFAULT_PORT, owner = currentUser(), patience = 3000, log = () => {} } = options;
  const files = pageFiles(desks !== undefined);
  const instance = secret(8);
  const token = secret(32);
  const launches = new Map<string, number>();
  const sessions = new Set<string>();
  let port = 0;
  let checks = 0;
  let openedAt = 0;

  const origin = () => `http://${ADDRESS}:${port}`;
  // A cookie goes to every port of this computer, so its name says whose it is.
  const cookieName = () => `ringi_${port}`;
  const launchLink = () => {
    const code = secret(24);
    launches.set(code, Date.now() + LAUNCH_SECONDS * 1000);
    return `${origin()}${LAUNCH_PATH}?code=${code}`;
  };

  const send = (response: ServerResponse, status: number, type: string, body: string | Uint8Array, more = {}) => {
    response.writeHead(status, { ...HEADERS, "Content-Type": type, ...more });
    response.end(body);
  };
  const deny = (response: ServerResponse, status: number, why: string) => {
    log(`refused: ${status} ${why}`);
    send(response, status, JSON_TYPE, JSON.stringify({ error: why }));
  };
  const show = (response: ServerResponse, status: number, { type, body }: PageFile) => send(response, status, type, body);
  const denyWithPage = (response: ServerResponse, why: string) => {
    log(`refused: 401 ${why}`);
    show(response, 401, files.closed);
  };

  const hasSession = ({ headers }: IncomingMessage): boolean =>
    (headers.cookie ?? "").split(/; */).some((each) => {
      const [name, value = ""] = each.split("=");
      return name === cookieName() && sessions.has(value);
    });

  async function answer(message: IncomingMessage, response: ServerResponse) {
    const { method = "", headers, rawHeaders } = message;
    // Node keeps one of two Host headers, so they're counted in the raw list.
    const hosts = rawHeaders.filter((each, i) => i % 2 === 0 && each.toLowerCase() === "host").length;
    if (hosts !== 1 || headers.host !== `${ADDRESS}:${port}`) return deny(response, 421, "wrong host");
    // The link that lets a browser in may be opened from anywhere, and it holds a secret. It comes from a small file
    // (`browser.ts`), and for a browser a file is another site.
    const isLaunch = method === "GET" && message.url?.startsWith(`${LAUNCH_PATH}?`) === true;
    const site = headers["sec-fetch-site"];
    if (!isLaunch && site !== undefined && site !== "same-origin" && site !== "none") return deny(response, 403, "another site");
    if (method === "OPTIONS") return deny(response, 403, "no other origin may ask");

    const { pathname, searchParams } = new URL(message.url ?? "/", origin());
    const isRead = method === "GET" || method === "HEAD";

    // Whoever starts Ringi a second time asks this. A browser always sends its Origin with a POST, so it can't be a
    // page. The answer holds nothing: the page opens where this Ringi runs, for the person who runs it.
    if (method === "POST" && pathname === AGAIN_PATH && headers.origin === undefined && headers[AGAIN_HEADER] === "1") {
      // Not twice in a second: a program that asks all the time gets no more than that.
      if (Date.now() - openedAt >= 1000) {
        openedAt = Date.now();
        open(launchLink());
      }
      return send(response, 204, JSON_TYPE, "");
    }
    if (!isRead && headers.origin !== origin()) return deny(response, 403, "wrong origin");

    if (method === "GET" && pathname === RUNNING_PATH) {
      return send(response, 200, JSON_TYPE, JSON.stringify({ app: "ringi", version: VERSION, instance, owner: ownerMark(instance, owner) }));
    }
    if (method === "GET" && pathname === LAUNCH_PATH) {
      const code = searchParams.get("code") ?? "";
      const until = launches.get(code) ?? 0;
      launches.delete(code);
      if (until < Date.now()) return denyWithPage(response, "the link is used or too old");
      const session = secret(24);
      sessions.add(session);
      const cookie = `${cookieName()}=${session}; HttpOnly; SameSite=Strict; Path=/`;
      entered();
      // A page of its own leads on to Ringi's. After a redirect the browser would still count the small file as the one
      // that asks, and hold the cookie back.
      return send(response, 200, files.launch.type, files.launch.body, { "Set-Cookie": cookie });
    }

    if (!hasSession(message)) {
      return method === "GET" && pathname === "/" ? denyWithPage(response, "no session") : deny(response, 401, "no session");
    }
    const file = files.open(pathname, token);
    if (method === "GET" && file !== undefined) return show(response, 200, file);

    if (pathname.startsWith("/api/")) {
      const given = headers["x-ringi-token"];
      if (typeof given !== "string" || !isSame(given, token)) return deny(response, 401, "wrong token");
      // No form on any page can send this type.
      if (!isRead && headers["content-type"] !== "application/octet-stream") return deny(response, 415, "wrong type");
      if (method === "POST" && pathname === "/api/check") return checkFile(message, response);
      if (method === "POST" && desks !== undefined) return answerCall(desks, pathname.slice("/api/".length), searchParams, message, response);
    }
    return deny(response, 404, "not here");
  }

  async function checkFile(message: IncomingMessage, response: ServerResponse) {
    if (checks >= CHECKS) return send(response, 503, JSON_TYPE, JSON.stringify(BUSY));
    checks += 1;
    // When the page is gone, nobody needs the answer.
    const gone = new AbortController();
    response.on("close", () => gone.abort());
    try {
      const file = await bodyOf(message, FILE_BYTES);
      if (file === null) return send(response, 413, JSON_TYPE, JSON.stringify(TOO_LARGE), { Connection: "close" });
      send(response, 200, JSON_TYPE, await check(file, gone.signal));
    } finally {
      checks -= 1;
    }
  }

  /** One of the page's calls. What has another form than its question is refused before anything is done with it. */
  async function answerCall({ setup, of }: Desks, name: string, search: URLSearchParams, message: IncomingMessage, response: ServerResponse) {
    const isCall = (name: string): name is keyof AllCalls => Object.hasOwn(QUESTIONS, name);
    if (!isCall(name)) return deny(response, 404, "not here");
    const isFile = WITH_FILE.has(name);
    const body = await bodyOf(message, isFile ? FILE_BYTES : QUESTION_BYTES);
    if (body === null) {
      response.setHeader("Connection", "close");
      return deny(response, 413, "too large");
    }
    // The page can't leave out by mistake which group it means: with none, or with two, it's no group on this computer.
    const [group, ...more] = isOfOne(name) ? search.getAll("group") : [];
    if (isOfOne(name)) search.delete("group");
    let question: unknown = Object.fromEntries(search);
    if (!isFile) {
      try {
        question = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
      } catch {
        question = null;
      }
    }
    if (!QUESTIONS[name](question)) return deny(response, 400, "no such question");
    const calls: Partial<AllCalls> | null = !isOfOne(name) ? setup : group === undefined || more.length > 0 ? null : of(group);
    const call = calls?.[name] as ((question: unknown, file: Uint8Array) => Promise<unknown>) | undefined;
    send(response, 200, JSON_TYPE, JSON.stringify(call === undefined ? NOT_HERE : await call(question, body)));
  }

  const server = createServer((message, response) => {
    answer(message, response).catch((error: unknown) => {
      log(`failed: ${faultOf(error)}`);
      if (response.headersSent) response.destroy();
      else deny(response, 500, "something went wrong");
    });
  });

  const ports = wanted === 0 ? [0] : [...Array.from({ length: MORE_PORTS + 1 }, (_, i) => wanted + i), 0];
  for (const each of ports) {
    try {
      port = await listen(server, each);
      break;
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      if (code !== "EADDRINUSE" && code !== "EACCES") throw error;
      const version = await runningAt(each, owner, patience);
      if (version !== null) return { isNew: false, port: each, version };
    }
  }
  return {
    isNew: true,
    port,
    origin: origin(),
    server,
    launchLink,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
