// A relay that a program can connect to: what `Keeper` does, behind a port of this computer.

import { WebSocketServer } from "ws";

import { CLOCK } from "../../src/post/clock.ts";
import { Keeper } from "./keeper.ts";

export interface Front {
  readonly keeper: Keeper;
  readonly close: () => void;
}

/** A server for such connections, on a port that's free. */
export const openServer = (): Promise<WebSocketServer> =>
  new Promise((resolve) => {
    const server = new WebSocketServer({ host: "127.0.0.1", port: 0 }, () => resolve(server));
  });

export async function openFront(): Promise<Front> {
  const server = await openServer();
  const keeper = new Keeper(`ws://127.0.0.1:${server.address().port}/`, CLOCK, () => Math.floor(Date.now() / 1_000));
  server.on("connection", (socket) => {
    socket.on("error", () => {});
    if (keeper.isDown) return socket.terminate();
    const guest = keeper.meet(
      (message) => socket.send(JSON.stringify(message)),
      () => socket.terminate(),
    );
    socket.on("message", (data) => guest.hear(String(data)));
    socket.on("close", () => guest.gone());
  });
  return {
    keeper,
    close: () => {
      for (const socket of server.clients) socket.terminate();
      server.close();
    },
  };
}
