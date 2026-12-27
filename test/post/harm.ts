// Relays on this computer that do nothing but harm: each one kind of it, up to ten thousand messages in a second, for as
// long as somebody listens.

import { WebSocket } from "ws";

import { publicKeyOf, type NostrEvent } from "../../src/nostr/event.ts";
import { KEPT, PASSING, wrap } from "../../src/post/wrap.ts";
import { openServer } from "./front.ts";

/** The next message for whoever has asked this question, or nothing: then it hangs up. */
type Harm = (question: string, reader: string, count: number) => string | undefined;

const now = (): number => Math.floor(Date.now() / 1_000);
const other = publicKeyOf(new Uint8Array(32).fill(77));

/** Real wraps, each made once: that costs a signature. So there are a hundred of each kind, again and again. */
const made = new Map<string, NostrEvent>();
function real(reader: string, name: string, time = now(), kind: typeof KEPT | typeof PASSING = KEPT): NostrEvent {
  const event = made.get(`${reader} ${name}`) ?? wrap(`rubbish ${name}`, reader, time, kind);
  made.set(`${reader} ${name}`, event);
  return event;
}
const given = (question: string, event: unknown): string => JSON.stringify(["EVENT", question, event]);

export const HARMS: Readonly<Record<string, Harm>> = {
  "the same wrap for ever": (question, reader) => given(question, real(reader, "0")),
  "something else under a real one's id": (question, reader, count) =>
    given(question, { ...real(reader, "0"), content: `${count}` }),
  "new ids without end, all forged": (question, reader, count) =>
    given(question, { ...real(reader, "0"), id: count.toString(16).padStart(64, "0") }),
  "wraps for somebody else": (question, _, count) => given(question, real(other, `${count % 50}`)),
  "real wraps with rubbish in them": (question, reader, count) => given(question, real(reader, `${count % 100}`)),
  "far in the future": (question, reader, count) => {
    const time = now() + 40 * 365 * 86_400;
    return given(question, real(reader, `later ${count % 100}`, time, count % 2 === 0 ? KEPT : PASSING));
  },
  "broken messages": (_, __, count) => ['["EVENT"', "null", '["EOSE",{}]', "\u0000", '["OK",1,2,3]', "[[[[[[[["][count % 6],
  "as large as it gets": (question) => given(question, { content: "x".repeat(130_000) }),
  "answers that nobody waits for": (_, __, count) => JSON.stringify(["OK", count.toString(16).padStart(64, "0"), true, ""]),
  "it hangs up at once": () => undefined,
};

export interface Harmful {
  readonly address: string;
  /** How often somebody asked it something, what it sent, and how often the other side had enough. */
  readonly visits: number;
  readonly sent: number;
  readonly gone: number;
  readonly close: () => void;
}

export async function openHarmful(kind: string): Promise<Harmful> {
  const server = await openServer();
  const count = { visits: 0, sent: 0, gone: 0 };
  server.on("connection", (socket) => {
    let isMine = false;
    const harm = (question: string, reader: string): void => {
      if (socket.readyState !== WebSocket.OPEN) return;
      for (let i = 0; i < 50 && socket.bufferedAmount < 1_000_000; i += 1) {
        const text = HARMS[kind]!(question, reader, (count.sent += 1));
        if (text === undefined) {
          isMine = true;
          return socket.terminate();
        }
        socket.send(text);
      }
      setTimeout(() => harm(question, reader), 5);
    };
    socket.on("error", () => {});
    socket.on("close", () => void (count.gone += isMine ? 0 : 1));
    let isBusy = false;
    socket.on("message", (data) => {
      const [type, question, filter] = JSON.parse(String(data)) as [string, string, { "#p"?: string[] } | undefined];
      const [reader] = filter?.["#p"] ?? [];
      if (type !== "REQ" || reader === undefined || isBusy) return;
      isBusy = true;
      count.visits += 1;
      harm(question, reader);
    });
  });
  return {
    address: `ws://127.0.0.1:${server.address().port}/`,
    get visits() {
      return count.visits;
    },
    get sent() {
      return count.sent;
    },
    get gone() {
      return count.gone;
    },
    close: () => {
      for (const socket of server.clients) socket.terminate();
      server.close();
    },
  };
}
