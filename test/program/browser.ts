// A stand-in for the browser that Ringi opens, and for anything else that sends requests to it. Requests are plain HTTP,
// so that a test can set every header; a browser would set some itself.

import assert from "node:assert/strict";
import { request, type IncomingHttpHeaders } from "node:http";
import { createServer as createTcpServer, type AddressInfo, type Socket } from "node:net";
import { createServer as createHttpServer, type RequestListener } from "node:http";

import type { Calls } from "../../src/program/calls.ts";
import type { Check } from "../../src/program/checker.ts";
import { startServer, type ServerOptions, type Started } from "../../src/program/server.ts";
import type { SetupCalls } from "../../src/program/setup-calls.ts";

export interface Answer {
  readonly status: number;
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
}

export interface Asked {
  readonly method?: string;
  readonly path?: string;
  readonly headers?: Record<string, string>;
  /** Several parts go out as several packets. */
  readonly body?: string | Uint8Array | readonly Uint8Array[];
}

export function ask(port: number, { method = "GET", path = "/", headers = {}, body = [] }: Asked = {}): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const asked = request({ host: "127.0.0.1", port, method, path, headers, setHost: false, agent: false }, (answer) => {
      const parts: Buffer[] = [];
      answer.on("data", (part: Buffer) => parts.push(part));
      answer.on("error", reject);
      answer.on("end", () =>
        resolve({ status: answer.statusCode ?? 0, headers: answer.headers, body: Buffer.concat(parts).toString() }),
      );
    });
    asked.on("error", reject);
    asked.setNoDelay(true);
    // As a browser does it: all in one piece. An answer may come before the end of a question that's still being sent.
    if (typeof body === "string" || body instanceof Uint8Array) return void asked.end(body);
    const parts = [...body];
    const next = () => {
      const part = parts.shift();
      if (part === undefined) asked.end();
      else asked.write(part, () => setTimeout(next, 5));
    };
    next();
  });
}

/** What the page's requests carry, besides what a test changes. */
export type Headers = (more?: Record<string, string>) => Record<string, string>;

export interface Launched {
  readonly ringi: Started;
  readonly token: string;
  readonly seal: string;
  readonly headers: Headers;
  /** The files that reached the check. */
  readonly checked: Uint8Array[];
  /** The links that Ringi opened, or would have. */
  readonly opened: string[];
  readonly logged: string[];
}

export const FILE = { "Content-Type": "application/octet-stream" };

/** Hands in the code behind a link, or whatever a test puts there. */
export function handIn(link: string, more: Record<string, string> = {}): Promise<Answer> {
  const { origin, host, port, hash } = new URL(link);
  return ask(Number(port), { method: "POST", path: "/api/enter", headers: { Host: host, Origin: origin, ...FILE, ...more }, body: hash.slice(1) });
}

/** Goes in with a link, as Ringi's page does. */
export async function enter(link: string): Promise<{ token: string; seal: string; headers: Headers }> {
  const { status, body } = await handIn(link);
  assert.equal(status, 200, "the link lets a browser in");
  const { token, seal } = JSON.parse(body);
  for (const each of [token, seal]) assert.match(each, /^[0-9a-f]{64}$/);
  return { token, seal, headers: (more = {}) => ({ Host: new URL(link).host, "X-Ringi-Token": token, ...more }) };
}

const running = new Set<{ close: () => Promise<void> }>();

/** Stops everything that a test started, also after it failed. */
export async function closeAll() {
  await Promise.all([...running].map((each) => each.close()));
  running.clear();
}

/** Starts Ringi's server. */
export async function start(options: ServerOptions): Promise<Started> {
  const ringi = await startServer(options);
  running.add(ringi);
  return ringi;
}

const nothing = async () => ({ outcome: "no", text: ["This test answers nothing here."] }) as const;
/** For tests in which nobody asks about the other groups. */
export const NO_SETUP = new Proxy({}, { get: () => nothing }) as SetupCalls;
/** The only group on the computer of such a test. */
export const GROUP = "a0".repeat(32);
export const desksWith = (calls: Calls): Required<Pick<ServerOptions, "desks">> => ({ desks: { setup: NO_SETUP, of: (group) => (group === GROUP ? calls : null) } });

/** Starts Ringi and goes in as its owner's browser does. The check only remembers the file, unless a test brings one. */
export async function launch(more: Partial<ServerOptions> = {}): Promise<Launched> {
  const [checked, opened, logged]: [Uint8Array[], string[], string[]] = [[], [], []];
  const check: Check = async (file) => {
    checked.push(file);
    return new TextEncoder().encode('{"ok":true}');
  };
  const ringi = await start({
    check,
    open: (link) => void opened.push(link),
    log: (line) => void logged.push(line),
    port: 0,
    ...more,
  });
  return { ringi, checked, opened, logged, ...(await enter(ringi.launchLink())) };
}

/** Another program that already has a port, or takes any free one with 0. */
export async function squatOn(port: number, answer?: RequestListener): Promise<{ readonly port: number; readonly close: () => Promise<void> }> {
  const sockets = new Set<Socket>();
  const server = answer === undefined ? createTcpServer() : createHttpServer(answer);
  server.on("connection", (socket: Socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => {});
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen({ port, host: "127.0.0.1" }, resolve);
  });
  const squatter = {
    port: (server.address() as AddressInfo).port,
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => resolve());
      }),
  };
  running.add(squatter);
  return squatter;
}
