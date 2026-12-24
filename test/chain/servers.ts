// Stand-ins for a node on this computer, down to the bytes on the wire: they answer, or hang, break off, send rubbish.

import { createPrivateKey } from "node:crypto";
import { createServer, type AddressInfo, type Socket } from "node:net";
import { createServer as createSecureServer } from "node:tls";

import type { Question } from "../../src/chain/ask.ts";
import { FIRST_BLOCK, type Limits, type Trouble } from "../../src/chain/nodes.ts";

/** The main network's first block, as `resource/specs/mainnet.toml` in CKB's source has it. */
export const MAINNET = "0x92b197aa1fba0f63633922c61c92375c9c074a93e85963554f5499fe1450d0e5";

/** Small limits, so that a test of a limit is short and sends little. Its seconds are only for `inTime`. */
export const LITTLE: Limits = {
  ...{ seconds: 0.4, secondsInAll: 1.5, bytes: 64 * 1024 },
  ...{ page: 4, entries: 40, kept: 64 * 1024, starts: 3, looks: 4 },
};
/** The same, with time enough for a busy computer: for whatever isn't about time. */
export const CALM: Limits = { ...LITTLE, seconds: 10, secondsInAll: 30 };
/** And with room for large answers. */
export const ROOMY: Limits = { ...CALM, bytes: 1024 * 1024 };

/**
 * For whatever has to come in time. What such a check says holds at any scale: on a busy computer it may fail with
 * little time, but it has to pass with more. What's wrong in the code fails at every scale. The check gets the limits,
 * and how many times the little ones they are: its own pauses and bounds have to grow with them.
 */
export async function inTime(check: (limits: Limits, times: number) => Promise<void>): Promise<void> {
  const scales = [1, 4, 16];
  for (const [i, times] of scales.entries()) {
    const { seconds, secondsInAll } = LITTLE;
    try {
      return await check({ ...LITTLE, seconds: times * seconds, secondsInAll: times * secondsInAll }, times);
    } catch (error) {
      if (i === scales.length - 1) throw error;
    }
  }
}

export type Call = Question & { readonly id: number };
/** What came in: the head as text, and the questions. */
export interface Came {
  readonly head: string;
  readonly calls: readonly Call[];
}
export type Behaviour = (socket: Socket, came: Came) => void;

export interface Stand {
  readonly url: string;
  readonly came: Came[];
  readonly close: () => Promise<void>;
}

/** A certificate for 127.0.0.1 that nobody vouches for, with its key. They're good for nothing but these tests. */
export const NOBODYS = {
  key: createPrivateKey({
    key: Buffer.from(
      "MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgyrP7AH7QdDWiGet5VI4gwwuY32Bjw0ey2X81IdDfP4KhRANCAATULqD51DpOcQ4N" +
        "eRMUgLXHmJjWKaIvvAfQ9IDTtz2nQ2DJhRt6K1VUizJTXX7eCxFx7mxk431dZH1tEsuEqYfk",
      "base64",
    ),
    format: "der",
    type: "pkcs8",
  }).export({ format: "pem", type: "pkcs8" }),
  cert: `-----BEGIN CERTIFICATE-----
MIIBkDCCATagAwIBAgIUWMQdgPDPd7zTzlkRRATcfyyxZhswCgYIKoZIzj0EAwIwFDESMBAGA1UEAwwJMTI3LjAuMC4xMCAXDTI2MTIyMzEzMzMwNloY
DzIxMjYxMTI5MTMzMzA2WjAUMRIwEAYDVQQDDAkxMjcuMC4wLjEwWTATBgcqhkjOPQIBBggqhkjOPQMBBwNCAATULqD51DpOcQ4NeRMUgLXHmJjWKaIv
vAfQ9IDTtz2nQ2DJhRt6K1VUizJTXX7eCxFx7mxk431dZH1tEsuEqYfko2QwYjAdBgNVHQ4EFgQU0wom39YY3EH8ShJLfBlDXj7wVC4wHwYDVR0jBBgw
FoAU0wom39YY3EH8ShJLfBlDXj7wVC4wDwYDVR0TAQH/BAUwAwEB/zAPBgNVHREECDAGhwR/AAABMAoGCCqGSM49BAMCA0gAMEUCIGHFoVdX+k7zOExQ
Im+X6xgx+Xz0KmGflTQMN0Y03qImAiEA4fl2MflpPOS1F5IinZO0c8mq4bl5Yn1lhkcIdbJxWOU=
-----END CERTIFICATE-----`,
};

const standing = new Set<Stand>();
export async function closeAll(): Promise<void> {
  await Promise.all([...standing].map((stand) => stand.close()));
  standing.clear();
}

export interface More {
  /** Has the socket as soon as somebody calls; then nothing is read. */
  readonly greet?: (socket: Socket) => void;
  /** Speaks HTTPS, with a certificate that nobody vouches for. */
  readonly secure?: boolean;
}

/** A server that does what `behave` says, once a request has come in. */
export async function stand(behave: Behaviour, { greet, secure = false }: More = {}): Promise<Stand> {
  const sockets = new Set<Socket>();
  const came: Came[] = [];
  const meet = (socket: Socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => {});
    if (greet !== undefined) return greet(socket);
    let text = "";
    socket.on("data", (part) => {
      text += part.toString("latin1");
      const at = text.indexOf("\r\n\r\n");
      const size = Number(/^content-length: (\d+)$/im.exec(text.slice(0, Math.max(at, 0)))?.[1]);
      if (at < 0 || text.length < at + 4 + size) return;
      const request: Came = { head: text.slice(0, at), calls: JSON.parse(text.slice(at + 4)) };
      came.push(request);
      behave(socket, request);
    });
  };
  const server = secure ? createSecureServer(NOBODYS, meet) : createServer(meet);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const close = () =>
    new Promise<void>((resolve) => {
      for (const socket of sockets) socket.destroy();
      server.close(() => resolve());
    });
  const { port } = server.address() as AddressInfo;
  const made: Stand = { url: `${secure ? "https" : "http"}://127.0.0.1:${port}/`, came, close };
  standing.add(made);
  return made;
}

export const HEAD = (size: number, status = "200 OK", more = "") =>
  `HTTP/1.1 ${status}\r\nContent-Type: application/json\r\nContent-Length: ${size}\r\n${more}\r\n`;

/** An HTTP answer with this text in it. */
export const say = (socket: Socket, text: string, status?: string, more?: string) =>
  void socket.end(HEAD(Buffer.byteLength(text), status, more) + text);

/** The right form for answers to these questions; the first block is the test network's. */
export const answered = (calls: readonly Call[], result: (call: Call) => unknown) =>
  calls.map((call) => ({
    jsonrpc: "2.0",
    id: call.id,
    result: call.method === "get_block_hash" && call.params[0] === "0x0" ? FIRST_BLOCK : result(call),
  }));

/** Sends a text a few bytes at a time, without a pause that a limit for silence would notice. */
export function drip(socket: Socket, text: string, every = 5): void {
  let at = 0;
  const next = () => {
    if (socket.destroyed || at >= text.length) return;
    socket.write(text[at++]!);
    setTimeout(next, every);
  };
  next();
}

/**
 * Everything that a broken or hostile node does on the wire, and what Ringi calls it. `right` is a complete and right
 * answer: what's wrong is only how it's sent.
 */
export const HOSTILE: Readonly<Record<string, { trouble: Trouble; how: (socket: Socket, right: string) => void }>> = {
  "says nothing at all": { trouble: "too-slow", how: () => {} },
  "stops in the middle of the headers": {
    trouble: "too-slow",
    how: (socket, right) => void socket.write(HEAD(right.length).slice(0, 30)),
  },
  "stops after the headers": { trouble: "too-slow", how: (socket, right) => void socket.write(HEAD(right.length)) },
  "stops in the middle of the answer": {
    trouble: "too-slow",
    how: (socket, right) => void socket.write(HEAD(right.length) + right.slice(0, right.length / 2)),
  },
  "sends its headers one byte at a time": {
    trouble: "too-slow",
    how: (socket, right) => drip(socket, HEAD(right.length) + right),
  },
  "sends its answer one byte at a time": {
    trouble: "too-slow",
    how: (socket, right) => {
      socket.write(HEAD(right.length));
      drip(socket, right);
    },
  },
  "sends headers for ever": {
    trouble: "nonsense",
    how: (socket) => void socket.write(`HTTP/1.1 200 OK\r\n${"X-More: more and more\r\n".repeat(1000)}`),
  },
  "closes at once": { trouble: "unreachable", how: (socket) => void socket.destroy() },
  "closes in the middle of the answer": {
    trouble: "unreachable",
    how: (socket, right) => void socket.end(HEAD(right.length) + right.slice(0, right.length / 2)),
  },
  "closes in the middle, and never said how long it is": {
    trouble: "nonsense",
    how: (socket, right) => void socket.end(`HTTP/1.1 200 OK\r\n\r\n${right.slice(0, right.length / 2)}`),
  },
  "sends more than Ringi takes": {
    trouble: "too-large",
    how: (socket, right) => {
      const much = right + " ".repeat(2 * LITTLE.bytes);
      socket.end(HEAD(much.length) + much);
    },
  },
  "sends more and more, and never said how long it is": {
    trouble: "too-large",
    how: (socket, right) => void socket.end(`HTTP/1.1 200 OK\r\n\r\n${right}${" ".repeat(2 * LITTLE.bytes)}`),
  },
  "is asked too often": { trouble: "http-status", how: (socket, right) => say(socket, right, "429 Too Many Requests") },
  "is broken inside": { trouble: "http-status", how: (socket, right) => say(socket, right, "500 Internal Server Error") },
  "sends Ringi somewhere else": {
    trouble: "http-status",
    how: (socket, right) => say(socket, right, "307 Temporary Redirect", "Location: http://127.0.0.1:1/\r\n"),
  },
  "doesn't speak HTTP": { trouble: "nonsense", how: (socket) => void socket.end("220 mail.example ESMTP\r\n") },
  "sends a web page": { trouble: "nonsense", how: (socket) => say(socket, "<!doctype html><title>Hello</title>") },
  "sends bytes that aren't text": {
    trouble: "nonsense",
    how: (socket, right) => {
      const bytes = Buffer.from(right.replace("2.0", "2.\xff"), "latin1");
      socket.write(HEAD(bytes.length));
      socket.end(bytes);
    },
  },
};
