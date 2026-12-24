/// <reference path="./ws.d.ts" />
// One connection to a relay. Whatever comes over the wire, no more than the limits say is held here. How long
// something may take is up to whoever has the connection: they cut it.
//
// Node has a client of its own for this. Its largest message is 128 MiB, and only a program that installs Node's HTTP
// library once more can change that. Nor can it stop reading, or end a connection that the other side keeps open.

import { WebSocket } from "ws";

import { SOCKET, type SocketLimits } from "./limits.ts";

/** What happens on a connection. */
export interface Ears {
  readonly opened: () => void;
  /** Something came: a message, or an empty text for what isn't one, like the answer to `ping`. */
  readonly text: (text: string) => void;
  /** It's over, or it never came about. Nothing is heard after that. */
  readonly closed: () => void;
}

export interface Line {
  readonly send: (text: string) => void;
  /** Asks for a sign of life. */
  readonly ping: () => void;
  /** Reads no further, so that what the relay sends has to wait on its side. A little may still come. */
  readonly hold: () => void;
  readonly release: () => void;
  /** Ends it at once. Nothing is heard after that, not even `closed`. */
  readonly cut: () => void;
}

export type Dial = (address: string, on: Ears) => Line;

/**
 * Whether Ringi connects to this address. The relays stand in the group's settings, so whoever made the group chose
 * them: nobody gets a connection without encryption out of us, and no other service on this computer is called. Only the
 * tests' relays are on this computer.
 */
export function isRelay(address: string, areTests = false): boolean {
  const url = URL.parse(address);
  if (url === null || url.username !== "" || url.password !== "" || url.hash !== "") return false;
  return url.protocol === "wss:" || (areTests && url.protocol === "ws:" && url.hostname === "127.0.0.1");
}

export function dialWith(limits: SocketLimits, areTests = false): Dial {
  return (address, on) => {
    let isOver = false;
    const unlessOver =
      <T extends unknown[]>(what: (...of: T) => void) =>
      (...of: T) => {
        if (!isOver) what(...of);
      };
    const end = unlessOver(() => {
      isOver = true;
      on.closed();
    });
    if (!isRelay(address, areTests)) {
      queueMicrotask(end);
      return { send: end, ping: end, hold: () => {}, release: () => {}, cut: () => void (isOver = true) };
    }

    const socket = new WebSocket(address, {
      agent: false,
      headers: { "User-Agent": "Mozilla/5.0" },
      // Said out loud, so that no setting in the environment can switch the check of the certificate off.
      rejectUnauthorized: true,
      followRedirects: false,
      // A small compressed message can become a huge one.
      perMessageDeflate: false,
      maxPayload: limits.message,
      maxFragments: limits.pieces,
      maxBufferedChunks: limits.pieces,
      closeTimeout: 1_000,
    });
    socket.on("open", unlessOver(on.opened));
    // Nostr has text only. The rest is let known too, because it costs time as well: somebody has to count it.
    const heard = unlessOver((text: string) => on.text(text));
    socket.on("message", (data, isBinary) => heard(isBinary ? "" : data.toString()));
    socket.on("ping", () => heard(""));
    socket.on("pong", () => heard(""));
    // Whatever goes wrong ends in `close` too, a second later at most, and nothing is heard in between.
    socket.on("error", () => {});
    socket.on("close", end);

    const whenOpen = (what: () => void) => () => {
      if (!isOver && socket.readyState === WebSocket.OPEN) what();
    };
    return {
      send: (text) =>
        whenOpen(() => {
          socket.send(text);
          // It takes our messages and doesn't read them.
          if (socket.bufferedAmount > limits.waiting) socket.terminate();
        })(),
      ping: whenOpen(() => socket.ping()),
      hold: whenOpen(() => socket.pause()),
      release: whenOpen(() => socket.resume()),
      cut: () => {
        isOver = true;
        socket.terminate();
      },
    };
  };
}

export const dial: Dial = dialWith(SOCKET);
