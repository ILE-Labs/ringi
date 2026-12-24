// No test of the messages between members may reach a real relay, not even while somebody has switched a defence off to
// see a test fail. Whatever imports this can connect to this computer only.

import { Socket } from "node:net";

const connect = Socket.prototype.connect;

Socket.prototype.connect = function (this: Socket, ...given: unknown[]) {
  // Node hands its own calls on as one list: the options, then what's to be called.
  const first: unknown = Array.isArray(given[0]) ? (given[0] as unknown[])[0] : given[0];
  const host = typeof first === "object" ? (first as { host?: unknown } | null)?.host : given[1];
  if (host !== "127.0.0.1") {
    process.nextTick(() => this.destroy(new Error(`a test wanted to connect to ${String(host)}`)));
    return this;
  }
  return Reflect.apply(connect, this, given) as Socket;
} as typeof connect;
