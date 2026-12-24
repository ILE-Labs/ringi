// Relays on this computer, down to the bytes on the wire: they hang, break off, send without end, or send rubbish.

import "./only-here.ts";

import { createHash } from "node:crypto";
import { createServer, type AddressInfo, type Socket } from "node:net";
import { createServer as createSecureServer } from "node:tls";

import { CLOCK, type Clock } from "../../src/post/clock.ts";
import type { SocketLimits } from "../../src/post/limits.ts";
import { NOBODYS } from "../chain/servers.ts";

/** Small limits, so that a test of a limit is short and sends little. */
export const LITTLE: SocketLimits = { message: 64 * 1024, pieces: 32, waiting: 256 * 1024 };

/** The real clock, so many times faster: a pause of a minute is over in a second. */
export const faster = (times: number): Clock => ({
  now: () => performance.now() * times,
  after: (milliseconds, what) => CLOCK.after(milliseconds / times, what),
});

export interface Stand {
  readonly address: string;
  /** The heads of the requests that came, and the bytes after them. */
  readonly came: string[];
  readonly sockets: ReadonlySet<Socket>;
  readonly close: () => Promise<void>;
}

const standing = new Set<Stand>();
export async function closeAll(): Promise<void> {
  await Promise.all([...standing].map((stand) => stand.close()));
  standing.clear();
}

export const upgrade = (head: string, more = ""): string => {
  const key = /^sec-websocket-key: (.*)$/im.exec(head)?.[1] ?? "";
  const accept = createHash("sha1").update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
  return (
    "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
    `Sec-WebSocket-Accept: ${accept}\r\n${more}\r\n`
  );
};

/** One frame as a server sends it (RFC 6455, section 5.2): not masked, whole unless `more` is to follow. */
export function frame(payload: string | Buffer, opcode = 1, more = false): Buffer {
  const body = Buffer.from(payload);
  const head = Buffer.alloc(body.length < 126 ? 2 : body.length < 65_536 ? 4 : 10);
  head[0] = (more ? 0 : 0x80) | opcode;
  head[1] = body.length < 126 ? body.length : body.length < 65_536 ? 126 : 127;
  if (head.length === 4) head.writeUInt16BE(body.length, 2);
  if (head.length === 10) head.writeBigUInt64BE(BigInt(body.length), 2);
  return Buffer.concat([head, body]);
}

/** The text in the client's frames, as far as they're whole. Good enough for what a test sends. */
export function framesIn(bytes: Buffer): { readonly texts: string[]; readonly opcodes: number[] } {
  const texts: string[] = [];
  const opcodes: number[] = [];
  let at = 0;
  while (at + 6 <= bytes.length) {
    const short = bytes[at + 1]! & 127;
    const head = short === 126 ? 4 : short === 127 ? 10 : 2;
    const size = short === 126 ? bytes.readUInt16BE(at + 2) : short === 127 ? Number(bytes.readBigUInt64BE(at + 2)) : short;
    const mask = bytes.subarray(at + head, at + head + 4);
    const body = bytes.subarray(at + head + 4, at + head + 4 + size);
    if (body.length < size) break;
    opcodes.push(bytes[at]! & 15);
    texts.push(Buffer.from(body.map((byte, i) => byte ^ mask[i % 4]!)).toString());
    at += head + 4 + size;
  }
  return { texts, opcodes };
}

export interface Client {
  readonly socket: Socket;
  readonly head: string;
  /** The texts that came from this client so far. */
  readonly texts: () => readonly string[];
  readonly opcodes: () => readonly number[];
  readonly say: (...message: readonly unknown[]) => void;
}

export interface More {
  /** Has the socket as soon as somebody calls; then nothing is read. */
  readonly greet?: (socket: Socket) => void;
  /** Instead of the right answer to the request for a connection. */
  readonly answer?: (socket: Socket, head: string) => void;
  /** Doesn't close its side when the client has closed theirs. */
  readonly lingers?: boolean;
  /** Speaks TLS, with a certificate that nobody vouches for. */
  readonly secure?: boolean;
}

/** A server that opens a connection as it should, then does what `behave` says. */
export async function stand(behave: (client: Client) => void, more: More = {}): Promise<Stand> {
  const sockets = new Set<Socket>();
  const came: string[] = [];
  const meet = (socket: Socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => {});
    if (more.greet !== undefined) return more.greet(socket);
    let bytes = Buffer.alloc(0);
    let at = -1;
    socket.on("data", (part) => {
      bytes = Buffer.concat([bytes, part]);
      if (at >= 0) return;
      at = bytes.indexOf("\r\n\r\n");
      if (at < 0) return;
      const head = bytes.toString("latin1", 0, at);
      came.push(head);
      if (more.answer !== undefined) return more.answer(socket, head);
      socket.write(upgrade(head));
      behave({
        socket,
        head,
        texts: () => framesIn(bytes.subarray(at + 4)).texts,
        opcodes: () => framesIn(bytes.subarray(at + 4)).opcodes,
        say: (...message) => void socket.write(frame(JSON.stringify(message))),
      });
    });
  };
  const server = more.secure
    ? createSecureServer(NOBODYS, meet)
    : createServer({ allowHalfOpen: more.lingers ?? false }, meet);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const close = () =>
    new Promise<void>((resolve) => {
      for (const socket of sockets) socket.destroy();
      server.close(() => resolve());
    });
  const address = `${more.secure ? "wss" : "ws"}://127.0.0.1:${port}/`;
  const made: Stand = { address, came, sockets, close };
  standing.add(made);
  return made;
}

/** Writes again and again, as fast as the other side takes it. */
export function endlessly(socket: Socket, make: () => Buffer | string): void {
  const go = () => {
    while (!socket.destroyed && socket.write(make()));
  };
  socket.on("drain", go);
  go();
}
