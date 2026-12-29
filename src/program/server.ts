// Ringi's own small web server. Only this computer reaches it. Its pages are the same for everybody and hold no secret. It
// checks files, and passes on what the group's page asks (`calls.ts`), but only for a page that Ringi has opened itself: any
// other page, program or computer is refused. How such a page shows that it's one stands in `../page/door.ts`.

import { createHmac, randomBytes, randomInt } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import { BUSY, TOO_LARGE } from "../words/refusals.ts";
import { NOT_HERE } from "../words/setup/joining.ts";
import { AGAIN_PATH, answerTo, isSame } from "./alone.ts";
import type { Check } from "./checker.ts";
import { faultOf } from "./fault.ts";
import { pageFiles } from "./page.ts";
import type { AllCalls, Desks } from "./setup-calls.ts";
import { QUESTIONS, WITH_FILE, answering, entering, isOfOne } from "./shapes.ts";

/**
 * Ringi draws a port at each start, from those that nobody can register. A browser keeps things for an address, port and
 * all, and a program that had the port once could leave something there that answers in Ringi's place from then on. The
 * system isn't asked for a free one: whoever holds nearly all of them could choose which one that is.
 */
const PORTS = [49_152, 65_536] as const;
/** So many are tried. Some are always in use, and Windows keeps whole blocks for itself. */
const DRAWS = 20;
const ADDRESS = "127.0.0.1";
export const LAUNCH_SECONDS = 60;
/** What a code is once a browser has come in with it. */
const USED = 0;
const CODE_BYTES = 100;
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
  /** Only for tests: 0 for any that's free, or some to try, in place of those that are drawn. */
  readonly port?: 0 | readonly number[];
  /** What a second start knows of this run (`alone.ts`). Without it nobody can ask for the page again. */
  readonly runSecret?: string;
  /** What was refused, and why. Never a secret. */
  readonly log?: (line: string) => void;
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
const proofOf = (key: string, text: string, body: string | Uint8Array = ""): string => createHmac("sha256", key).update(text).update(body).digest("hex");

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

export async function startServer(options: ServerOptions): Promise<Started> {
  const { check, desks, open, entered = () => {}, port: wanted, runSecret = secret(32), log = () => {} } = options;
  const files = pageFiles(desks !== undefined);
  /** The code of each link, and until when it lets a browser in. */
  const launches = new Map<string, number>();
  /** The token of each browser that has come in, until this Ringi ends, and the seal that goes with it. */
  const seals = new Map<string, string>();
  let port = 0;
  let checks = 0;
  let openedAt = 0;

  const origin = () => `http://${ADDRESS}:${port}`;
  const launchLink = () => {
    const code = secret(24);
    launches.set(code, Date.now() + LAUNCH_SECONDS * 1000);
    // What's behind `#` reaches no server, and no log.
    return `${origin()}/#${code}`;
  };

  /** The token that a page has shown, if it's one of this Ringi's. */
  const tokenOf = ({ headers }: IncomingMessage): string | null => {
    const given = String(headers["x-ringi-token"]);
    return [...seals.keys()].some((each) => isSame(each, given)) ? given : null;
  };

  /** Whoever shows a token can tell by the proof that this is Ringi's answer, whatever it says. `key`: instead of the seal. */
  const send = (response: ServerResponse, status: number, type: string, body: string | Uint8Array, more = {}, key = seals.get(tokenOf(response.req) ?? "")) => {
    const { url = "", headers } = response.req;
    const proof = key === undefined ? {} : { "X-Ringi-Proof": proofOf(key, answering(String(headers["x-ringi-number"]), url, status), body) };
    response.writeHead(status, { ...HEADERS, "Content-Type": type, ...proof, ...more });
    response.end(body);
  };
  const deny = (response: ServerResponse, status: number, why: string, key?: string) => {
    log(`refused: ${status} ${why}`);
    send(response, status, JSON_TYPE, JSON.stringify({ error: why }), {}, key);
  };
  const denyLarge = (response: ServerResponse) => {
    response.setHeader("Connection", "close");
    deny(response, 413, "too large");
  };

  /** Lets a page in, with the code of a link, or with the token that its browser has from before. */
  async function enter(message: IncomingMessage, response: ServerResponse) {
    const body = await bodyOf(message, CODE_BYTES);
    if (body === null) return denyLarge(response);
    const { "x-ringi-number": number, "x-ringi-proof": proof } = message.headers;
    // A browser that can't work out a proof says the code itself.
    const said = Buffer.from(body).toString();
    const [code, until = USED] = [...launches].find(([each]) => each === said || isSame(proofOf(each, entering(String(number))), String(proof))) ?? [];
    if (code !== undefined && until >= Date.now()) {
      launches.set(code, USED);
      const [token, seal] = [secret(32), secret(32)];
      seals.set(token, seal);
      entered();
      return send(response, 200, JSON_TYPE, JSON.stringify({ token, seal }), {}, code);
    }
    const token = tokenOf(message);
    if (token === null) return deny(response, 401, code !== undefined && until === USED ? "used" : "closed", code);
    // Not the seal: whoever has the token may have heard it from a page that was still open.
    send(response, 200, JSON_TYPE, JSON.stringify({ token }));
  }

  async function answer(message: IncomingMessage, response: ServerResponse) {
    const { method = "", headers, rawHeaders } = message;
    // Node keeps one of two Host headers, so they're counted in the raw list.
    const hosts = rawHeaders.filter((each, i) => i % 2 === 0 && each.toLowerCase() === "host").length;
    if (hosts !== 1 || headers.host !== `${ADDRESS}:${port}`) return deny(response, 421, "wrong host");
    const { pathname, searchParams } = new URL(message.url ?? "/", origin());
    // A page may be opened from anywhere, in a tab of its own: the link that lets a browser in comes from a small file
    // (`browser.ts`), and for a browser a file is another site. Nothing else may, and no page in a frame.
    const isOpening = method === "GET" && files.isPage(pathname) && headers["sec-fetch-dest"] === "document";
    const site = headers["sec-fetch-site"];
    if (!isOpening && site !== undefined && site !== "same-origin" && site !== "none") return deny(response, 403, "another site");
    if (method === "OPTIONS") return deny(response, 403, "no other origin may ask");
    const isRead = method === "GET" || method === "HEAD";

    // Whoever starts Ringi a second time asks this. A browser always sends its Origin with a POST, so it can't be a
    // page. The answer holds no link: the page opens where this Ringi runs, for the person who runs it.
    if (method === "POST" && pathname === AGAIN_PATH && headers.origin === undefined) {
      const answer = answerTo(runSecret, headers);
      if (answer === null) return deny(response, 403, "no proof");
      // Another version is told to wait until this one is closed. And not twice in a second: a double click opens one page.
      if (answer.isSameVersion && Date.now() - openedAt >= 1000) {
        openedAt = Date.now();
        open(launchLink());
      }
      return send(response, 200, JSON_TYPE, answer.text);
    }
    if (!isRead && headers.origin !== origin()) return deny(response, 403, "wrong origin");

    const file = files.open(pathname);
    if (method === "GET" && file !== undefined) return send(response, 200, file.type, file.body);

    if (pathname.startsWith("/api/")) {
      const isEntering = method === "POST" && pathname === "/api/enter";
      if (!isEntering && tokenOf(message) === null) return deny(response, 401, "wrong token");
      // No form on any page can send this type.
      if (!isRead && headers["content-type"] !== "application/octet-stream") return deny(response, 415, "wrong type");
      if (isEntering) return enter(message, response);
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
    if (body === null) return denyLarge(response);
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

  const ports = wanted === 0 ? [0] : (wanted ?? Array.from({ length: DRAWS }, () => randomInt(...PORTS)));
  for (const each of ports) {
    try {
      port = await listen(server, each);
      break;
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      if (code !== "EADDRINUSE" && code !== "EACCES") throw error;
    }
  }
  if (!server.listening) throw new Error(`none of ${ports.length} ports is free`);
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
